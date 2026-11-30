import { CONFIG } from './config.js';

export class TimeController {
    constructor(scene, { maxEnergy = 100 } = {}) {
        this.scene = scene;
        this.slowmoActive = false;
        this.maxEnergy = maxEnergy; // raised by the Slow-mo Capacity upgrade
        this.slowmoEnergy = maxEnergy;
        this.hitstopEndRealTime = 0;
        this.currentBoost = 1;
        this.drainMultiplier = 1; // Chronos Overflow lowers it
        this.rechargeMult = 1;    // shard shop FOCUS raises it (this run only)
    }

    triggerHitstop(ms) {
        this.hitstopEndRealTime = Math.max(
            this.hitstopEndRealTime,
            performance.now() + ms
        );
    }

    isInHitstop() {
        return performance.now() < this.hitstopEndRealTime;
    }

    getPlayerVelocityBoost() {
        return this.currentBoost;
    }

    update(isHeld, deltaMs, freezeWorld = false) {
        if (freezeWorld) return;
        if (this.slowmoActive && isHeld && this.slowmoEnergy > 0) {
            this.slowmoEnergy -= (CONFIG.SLOWMO_DRAIN * this.drainMultiplier * deltaMs) / 1000;
            if (this.slowmoEnergy <= 0) {
                this.slowmoEnergy = 0;
                this.slowmoActive = false;
            }
        } else if (!this.slowmoActive && isHeld && this.slowmoEnergy >= CONFIG.SLOWMO_MIN_ACTIVATE) {
            this.slowmoActive = true;
            this.slowmoEnergy -= (CONFIG.SLOWMO_DRAIN * this.drainMultiplier * deltaMs) / 1000;
        } else if (!isHeld) {
            this.slowmoActive = false;
            this.slowmoEnergy = Math.min(
                this.maxEnergy,
                this.slowmoEnergy + (CONFIG.SLOWMO_RECHARGE * this.rechargeMult * deltaMs) / 1000
            );
        }

        const maxBoost = CONFIG.PLAYER_SLOWMO_FACTOR / CONFIG.WORLD_TIMESCALE;
        const targetBoost = this.slowmoActive ? maxBoost : 1;
        if (!this.isInHitstop() && this.currentBoost !== targetBoost) {
            const maxStep = ((maxBoost - 1) * deltaMs) / CONFIG.BOOST_BLEND_MS;
            const diff = targetBoost - this.currentBoost;
            if (Math.abs(diff) <= maxStep) {
                this.currentBoost = targetBoost;
            } else {
                this.currentBoost += Math.sign(diff) * maxStep;
            }
        }

        if (this.isInHitstop()) {
            if (!this.scene.physics.world.isPaused) {
                this.scene.physics.world.pause();
            }
            this.scene.tweens.timeScale = 0;
        } else {
            if (this.scene.physics.world.isPaused) {
                this.scene.physics.world.resume();
            }
            this.scene.physics.world.timeScale = this.slowmoActive
                ? 1 / CONFIG.WORLD_TIMESCALE
                : 1;
            this.scene.tweens.timeScale = this.slowmoActive
                ? CONFIG.WORLD_TIMESCALE
                : 1;
        }
    }
}