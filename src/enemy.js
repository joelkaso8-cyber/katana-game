import { CONFIG } from './config.js';

/**
 * Training dummy. Takes knockback, flashes on hit, dies after ENEMY_MAX_HP hits
 * and respawns. When knocked away and settled, it tweens back to its spawn.
 * Its timers run on world time: slowed in slow-mo, frozen in hit-stop.
 */
export class Enemy {
    constructor(scene, x, y) {
        this.scene = scene;
        this.spawnX = x;
        this.spawnY = y;

        this.sprite = scene.add.rectangle(
            x, y,
            CONFIG.ENEMY_WIDTH,
            CONFIG.ENEMY_HEIGHT,
            CONFIG.ENEMY_COLOR
        );
        this.sprite.setDepth(8);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);

        this.hp = CONFIG.ENEMY_MAX_HP;
        this.dead = false;
        this.returning = false;
        this.hitIframes = 0;
        this.flashTimer = 0;
        this.respawnTimer = 0;
        this.idleTimer = 0;
    }

    worldDelta(delta) {
        const world = this.scene.physics.world;
        return world.isPaused ? 0 : delta / world.timeScale;
    }

    update(delta) {
        const dt = this.worldDelta(delta);
        const body = this.sprite.body;

        if (this.hitIframes > 0) this.hitIframes -= dt;

        if (this.flashTimer > 0) {
            this.flashTimer -= dt;
            if (this.flashTimer <= 0 && !this.dead) {
                this.sprite.setFillStyle(CONFIG.ENEMY_COLOR);
            }
        }

        if (this.dead) {
            this.respawnTimer -= dt;
            if (this.respawnTimer <= 0) this.respawn();
            return;
        }

        if (this.returning) return;

        // Ground friction so knockback settles.
        const onGround = body.blocked.down || body.touching.down;
        if (onGround) body.velocity.x *= 0.85;

        const settled = onGround && Math.abs(body.velocity.x) < 5;
        const away =
            Math.abs(this.sprite.x - this.spawnX) > 4 ||
            Math.abs(this.sprite.y - this.spawnY) > 4;

        if (settled && away) {
            this.idleTimer += dt;
            if (this.idleTimer >= CONFIG.ENEMY_RETURN_DELAY) this.returnToSpawn();
        } else {
            this.idleTimer = 0;
        }
    }

    /** Returns true if the hit landed. */
    takeHit(fromX) {
        if (this.dead || this.returning || this.hitIframes > 0) return false;

        this.hp--;
        this.hitIframes = CONFIG.ENEMY_HIT_IFRAMES;
        this.flashTimer = CONFIG.ENEMY_FLASH_TIME;
        this.idleTimer = 0;
        this.sprite.setFillStyle(CONFIG.ENEMY_HIT_COLOR);

        const dir = Math.sign(this.sprite.x - fromX) || 1;
        this.sprite.body.setVelocity(
            dir * CONFIG.ENEMY_KNOCKBACK_X,
            CONFIG.ENEMY_KNOCKBACK_Y
        );

        if (this.hp <= 0) this.die();
        return true;
    }

    die() {
        this.dead = true;
        this.respawnTimer = CONFIG.ENEMY_RESPAWN_DELAY;
        this.sprite.setAlpha(0.25);
    }

    respawn() {
        this.dead = false;
        this.hp = CONFIG.ENEMY_MAX_HP;
        this.sprite.setFillStyle(CONFIG.ENEMY_COLOR);
        this.sprite.setAlpha(1);
        this.returnToSpawn();
    }

    returnToSpawn() {
        const body = this.sprite.body;
        this.returning = true;
        this.idleTimer = 0;
        body.setVelocity(0, 0);
        body.enable = false;

        this.scene.tweens.add({
            targets: this.sprite,
            x: this.spawnX,
            y: this.spawnY,
            duration: CONFIG.ENEMY_RETURN_DURATION,
            ease: 'Sine.easeInOut',
            onComplete: () => {
                body.enable = true;
                body.reset(this.spawnX, this.spawnY);
                this.returning = false;
            },
        });
    }
}
