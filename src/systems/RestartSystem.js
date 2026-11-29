// Zero-latency restart: R (or death, after its short slow fade) plays a 200 ms VHS glitch,
// then restarts the run (R) or opens the Game Over summary (death). The glitch uses camera
// post-FX on WebGL (barrel warp + colour split) and plain overlay shapes everywhere, so the
// Canvas renderer gets the same timing without the shader part.
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';

export class RestartSystem {
    constructor(scene) {
        this.scene = scene;
        this.busy = false;
        this.fx = [];
        this.overlay = null;
        this.timer = null;
        scene.events.once('shutdown', this.destroy, this);
    }

    destroy() {
        if (this.timer) this.timer.remove(false);
        this.timer = null;
        this.clearFx();
    }

    clearFx() {
        const cam = this.scene.cameras && this.scene.cameras.main;
        if (cam && cam.postFX) for (const f of this.fx) cam.postFX.remove(f);
        this.fx = [];
        if (this.overlay) this.overlay.destroy();
        this.overlay = null;
    }

    /** Plays the VHS glitch, then calls `done`. */
    vhs(done) {
        const scene = this.scene;
        const cam = scene.cameras.main;
        const flashing = !scene.settings || scene.settings.get('flashing') !== 'Off';
        if (scene.renderer && scene.renderer.type === Phaser.WEBGL && cam.postFX) {
            try {
                this.fx.push(cam.postFX.addBarrel(1.08));
                const cm = cam.postFX.addColorMatrix();
                cm.desaturate();
                this.fx.push(cm);
            } catch (_) { /* FX pipeline missing: overlay only */ }
        }
        const c = scene.add.container(0, 0).setScrollFactor(0).setDepth(5000);
        const W = SOV.VIEW_W;
        const H = SOV.VIEW_H;
        c.add(scene.add.tileSprite(0, 0, W, H, 'sov_scan').setOrigin(0));
        for (let i = 0; i < 6; i++) {
            const y = Math.random() * H;
            c.add(scene.add.rectangle(0, y, W, 4 + Math.random() * 18, i % 2 ? 0xff2bd6 : 0x66e0ff, flashing ? 0.35 : 0.12).setOrigin(0));
        }
        if (flashing) c.add(scene.add.rectangle(0, 0, W, H, 0xffffff, 0.12).setOrigin(0));
        this.overlay = c;
        // Real-time timer: the scene clock is never scaled, so 200 ms is 200 ms.
        this.timer = scene.time.delayedCall(SOV.VHS_MS, () => {
            this.timer = null;
            done();
        });
    }

    /** R: restart the run now. */
    restart(data) {
        if (this.busy) return false;
        this.busy = true;
        this.scene.fsm.restarting();
        this.scene.events.emit('run:restart');
        this.vhs(() => this.scene.scene.restart(data));
        return true;
    }

    /** Death: after the slow fade, glitch into Game Over. */
    death(summary) {
        if (this.busy) return false;
        this.busy = true;
        this.scene.time.delayedCall(SOV.DEATH_SLOW_MS, () => {
            this.scene.fsm.restarting();
            this.vhs(() => {
                this.scene.scene.stop('SovHud');
                this.scene.scene.start('SovGameOver', summary);
            });
        });
        return true;
    }
}
