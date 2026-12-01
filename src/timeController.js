// Hit-stop: a short real-time freeze of physics and tweens on big hits. The focus
// energy pool below is still read by run upgrades until those are removed.
export class TimeController {
    constructor(scene, { maxEnergy = 100 } = {}) {
        this.scene = scene;
        this.maxEnergy = maxEnergy;
        this.slowmoEnergy = maxEnergy;
        this.hitstopEndRealTime = 0;
        this.drainMultiplier = 1;
        this.rechargeMult = 1;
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

    update(deltaMs, freezeWorld = false) {
        if (freezeWorld) return;
        if (this.isInHitstop()) {
            if (!this.scene.physics.world.isPaused) {
                this.scene.physics.world.pause();
            }
            this.scene.tweens.timeScale = 0;
        } else {
            if (this.scene.physics.world.isPaused) {
                this.scene.physics.world.resume();
            }
            this.scene.physics.world.timeScale = 1;
            this.scene.tweens.timeScale = 1;
        }
    }
}
