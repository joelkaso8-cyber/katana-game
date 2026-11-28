import { CONFIG } from './config.js';

/**
 * Owns the final physics time scale. Composed of:
 *  - slow-mo (physics world slows, player velocity/gravity boosted to 0.85x)
 *  - hit-stop (physics paused; real-time timer guarantees it terminates)
 */
export class TimeController {
    constructor(scene) {
        this.scene = scene;
        this.slowmoActive = false;
        this.slowmoEnergy = 100;         // 0..100
        this.hitstopEndRealTime = 0;     // performance.now() timestamp
    }

    triggerHitstop(ms) {
        this.hitstopEndRealTime = performance.now() + ms;
    }

    isInHitstop() {
        return performance.now() < this.hitstopEndRealTime;
    }

    /**
     * Multiplier to apply to player velocity & gravity commands so the
     * player feels 0.85x while the world is 0.35x.
     */
    getPlayerVelocityBoost() {
        return this.slowmoActive
            ? CONFIG.PLAYER_SLOWMO_FACTOR / CONFIG.WORLD_TIMESCALE
            : 1;
    }

    update(isHeld, deltaMs) {
        // --- Slow-mo energy bookkeeping ---
        if (this.slowmoActive && isHeld && this.slowmoEnergy > 0) {
            this.slowmoEnergy -= (CONFIG.SLOWMO_DRAIN * deltaMs) / 1000;
            if (this.slowmoEnergy <= 0) {
                this.slowmoEnergy = 0;
                this.slowmoActive = false;
            }
        } else if (!this.slowmoActive && isHeld && this.slowmoEnergy >= CONFIG.SLOWMO_MIN_ACTIVATE) {
            this.slowmoActive = true;
            this.slowmoEnergy -= (CONFIG.SLOWMO_DRAIN * deltaMs) / 1000;
        } else if (!isHeld) {
            this.slowmoActive = false;
            this.slowmoEnergy = Math.min(
                100,
                this.slowmoEnergy + (CONFIG.SLOWMO_RECHARGE * deltaMs) / 1000
            );
        }

        // --- Apply physics time state ---
        if (this.isInHitstop()) {
            if (!this.scene.physics.world.isPaused) {
                this.scene.physics.world.pause();
            }
        } else {
            if (this.scene.physics.world.isPaused) {
                this.scene.physics.world.resume();
            }
            // Note: Phaser's `physics.world.timeScale` is INVERTED:
            //   timeScale > 1 → slower.
            this.scene.physics.world.timeScale = this.slowmoActive
                ? 1 / CONFIG.WORLD_TIMESCALE
                : 1;
        }

        // Scene tweens run on the scene clock (real time), not the physics clock.
        // Mirror slow-mo onto them so the enemy's return-to-spawn animation
        // visually matches the rest of the world.
        this.scene.tweens.timeScale = this.slowmoActive
            ? CONFIG.WORLD_TIMESCALE
            : 1;
    }
}