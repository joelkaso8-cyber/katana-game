import { CONFIG } from './config.js';

export class Bullet {
    // opts: { size, color, fromBoss, damage } — defaults are the gunner bullet.
    constructor(scene, x, y, vx, vy, opts = {}) {
        this.scene = scene;
        this.spawnedAt = performance.now();
        this.deflected = false;
        this.size = opts.size ?? CONFIG.BULLET_SIZE;
        this.fromBoss = !!opts.fromBoss;
        this.damage = opts.damage ?? CONFIG.BULLET_DAMAGE;
        this.owner = opts.owner ?? null; // the enemy that fired it (damage attribution)

        this.sprite = scene.add.circle(
            x, y,
            this.size / 2,
            opts.color ?? CONFIG.BULLET_COLOR
        );
        this.sprite.setDepth(12);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setAllowGravity(false);
        this.sprite.body.setVelocity(vx, vy);
    }

    /**
     * Sends the bullet back. Without `aim` it flies horizontally toward targetX
     * (gunner bullets); with `aim` = {x, y} it flies straight at that point
     * (boss shots go back at the boss).
     */
    deflect(fromX, facing, targetX, aim = null) {
        if (this.deflected) return false;
        this.deflected = true;
        this.spawnedAt = performance.now();
        this.sprite.setFillStyle(CONFIG.BULLET_DEFLECT_COLOR);

        if (aim) {
            const dx = aim.x - this.sprite.x;
            const dy = aim.y - this.sprite.y;
            const len = Math.hypot(dx, dy) || 1;
            this.sprite.body.setVelocity(
                (dx / len) * CONFIG.BULLET_DEFLECT_SPEED,
                (dy / len) * CONFIG.BULLET_DEFLECT_SPEED
            );
            return true;
        }

        let dir = facing;
        if (targetX !== undefined && targetX !== fromX) {
            dir = Math.sign(targetX - fromX) || facing;
        }
        this.sprite.body.setVelocityX(dir * CONFIG.BULLET_DEFLECT_SPEED);
        this.sprite.body.setVelocityY(0);
        return true;
    }

    isExpired() {
        const s = this.sprite;
        if (!s || !s.active) return true;
        if (performance.now() - this.spawnedAt > CONFIG.BULLET_LIFETIME) return true;
        return s.x < -20 || s.x > CONFIG.WORLD_WIDTH + 20 || s.y < -20 || s.y > CONFIG.WORLD_HEIGHT + 20;
    }

    destroy() {
        if (this.sprite && this.sprite.active) this.sprite.destroy();
    }
}
