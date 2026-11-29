// Neon splatter: one RenderTexture for the whole arena (half resolution, drawn at 2x),
// so thousands of kill marks cost one texture. Stamps are queued and at most 40 are drawn
// per frame; the rest wait for the next frames. drawCount counts stamps drawn since the
// last clear(), which runs on every wave:start.
import { SOV } from '../data/sovereign.js';

const MAX_QUEUE = 400;

export class SplatterManager {
    constructor(scene, depth = 1) {
        this.scene = scene;
        const k = SOV.SPLATTER_SCALE;
        this.rt = scene.add.renderTexture(0, 0, SOV.WORLD_W / k, SOV.WORLD_H / k)
            .setOrigin(0)
            .setScale(k)
            .setDepth(depth)
            .setAlpha(0.85);
        this.stamp = scene.make.image({ x: 0, y: 0, key: 'sov_splat0' }, false);
        this.queue = [];
        this.drawCount = 0;
        this.frameDraws = 0;
        this.peakFrameDraws = 0;
        this.density = 1;           // armory splatterDensity
        this.maxDraws = SOV.SPLATTER_MAX_DRAWS_PER_FRAME; // PerfGuard lowers it on slow devices
        scene.events.once('shutdown', this.destroy, this);
    }

    destroy() {
        this.queue.length = 0;
        if (this.stamp) this.stamp.destroy();
        this.stamp = null;
    }

    /** Queues a splatter burst at a world point. `dir` (radians) skews it away from the hit. */
    splat(x, y, color, size = 1, dir = null) {
        const n = Math.max(1, Math.round((2 + size) * this.density));
        for (let i = 0; i < n && this.queue.length < MAX_QUEUE; i++) {
            const spread = 6 + i * 7 * size;
            const a = dir === null ? Math.random() * Math.PI * 2 : dir + (Math.random() - 0.5) * 1.4;
            this.queue.push({
                x: x + Math.cos(a) * spread * Math.random(),
                y: y + Math.sin(a) * spread * Math.random(),
                color,
                scale: (0.5 + Math.random() * 0.7) * size,
                rot: Math.random() * Math.PI * 2,
                key: `sov_splat${i % 3}`,
            });
        }
    }

    /** Draws up to 40 queued stamps. Call once per frame. */
    flush() {
        this.frameDraws = 0;
        if (!this.queue.length || !this.stamp) return;
        const k = SOV.SPLATTER_SCALE;
        const n = Math.min(this.maxDraws, this.queue.length);
        const batch = this.queue.splice(0, n);
        for (const s of batch) {
            this.stamp.setTexture(s.key).setTint(s.color).setScale(s.scale / k).setRotation(s.rot).setAlpha(0.75);
            this.rt.draw(this.stamp, s.x / k, s.y / k);
            this.frameDraws++;
            this.drawCount++;
        }
        this.peakFrameDraws = Math.max(this.peakFrameDraws, this.frameDraws);
    }

    clear() {
        this.rt.clear();
        this.queue.length = 0;
        this.drawCount = 0;
    }
}
