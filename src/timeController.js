// Hit-stop: a short real-time freeze of physics and tweens on big hits.
export class TimeController {
    constructor(scene) {
        this.scene = scene;
        this.hitstopEndRealTime = 0;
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
