// Rain: a screen-space overlay of thin streaks (<= 200) that follows the camera. Not a
// parallax layer and not gameplay: PerfGuard may lower `limit` on slow devices.
import { SOV } from '../data/sovereign.js';

export const RAIN_MAX = 200;

export class RainSystem {
    constructor(scene, depth = 40) {
        this.scene = scene;
        this.limit = RAIN_MAX;   // PerfGuard's level
        this.cap = RAIN_MAX;     // the map's atmosphere (0 = no rain)
        this.drops = [];
        for (let i = 0; i < RAIN_MAX; i++) {
            const d = scene.add.image(Math.random() * SOV.VIEW_W, Math.random() * SOV.VIEW_H, 'fx-rain')
                .setScrollFactor(0).setDepth(depth).setScale(2, 2 + Math.random() * 2).setRotation(0.18).setAlpha(0.5);
            d.speed = 700 + Math.random() * 500;
            this.drops.push(d);
        }
    }

    get active() { return Math.min(this.limit, this.cap, this.drops.length); }

    /** realDt in seconds: rain keeps falling in slow-mo, just slower (it is atmosphere). */
    update(realDt, timeScale = 1) {
        const k = realDt * (0.4 + 0.6 * timeScale);
        for (let i = 0; i < this.drops.length; i++) {
            const d = this.drops[i];
            const on = i < this.limit && i < this.cap;
            if (d.visible !== on) d.setVisible(on);
            if (!on) continue;
            d.y += d.speed * k;
            d.x -= d.speed * 0.18 * k;
            if (d.y > SOV.VIEW_H + 20) { d.y = -20; d.x = Math.random() * (SOV.VIEW_W + 120); }
            if (d.x < -20) d.x += SOV.VIEW_W + 40;
        }
    }
}
