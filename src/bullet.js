import { CONFIG } from './config.js';

export class Bullet {
    constructor(scene, x, y, vx, vy) {
        this.scene = scene;
        this.spawnedAt = performance.now();
        this.deflected = false;

        this.sprite = scene.add.circle(
            x, y,
            CONFIG.BULLET_SIZE / 2,
            CONFIG.BULLET_COLOR
        );
        this.sprite.setDepth(12);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setAllowGravity(false);
        this.sprite.body.setVelocity(vx, vy);
    }

    deflect(fromX, facing, targetX) {
        if (this.deflected) return false;
        this.deflected = true;
        this.spawnedAt = performance.now();
        this.sprite.setFillStyle(CONFIG.BULLET_DEFLECT_COLOR);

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
        if (!s || s.destroyed) return true;
        if (performance.now() - this.spawnedAt > CONFIG.BULLET_LIFETIME) return true;
        return s.x < -20 || s.x > CONFIG.ARENA_WIDTH + 20 || s.y < -20 || s.y > CONFIG.ARENA_HEIGHT + 20;
    }

    destroy() {
        if (this.sprite && !this.sprite.destroyed) this.sprite.destroy();
    }
}