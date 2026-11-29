// Portal (Phase 3): the gate a Warden leaves behind. kind 'exit' ends a finite
// biome run; kind 'next' (Endless Rotation) leads to the next biome. It stands on
// the floor, ignores heroes for PORTAL.armMs after opening (so nobody falls in by
// accident), then any standing hero touching it enters. Arm time is run time, so
// it waits through dialogue-free pauses like the perk cards.
import { CONFIG } from './config.js';
import { PORTAL } from './data/biomeWaves.js';

export class Portal {
    constructor(scene, x, { kind, label }) {
        this.scene = scene;
        this.kind = kind;
        this.x = Math.max(PORTAL.margin, Math.min(CONFIG.WORLD_WIDTH - PORTAL.margin, x));
        this.y = CONFIG.GROUND_TOP - PORTAL.height / 2;
        this.armedAt = scene.runTime + PORTAL.armMs;
        this.entered = false;
        const color = kind === 'exit' ? PORTAL.exitColor : PORTAL.color;
        this.outer = scene.add.ellipse(this.x, this.y, PORTAL.width, PORTAL.height).setStrokeStyle(4, color, 1).setDepth(8);
        this.inner = scene.add.ellipse(this.x, this.y, PORTAL.width * 0.7, PORTAL.height * 0.8, color, 0.25).setDepth(8);
        this.text = scene.add.text(this.x, this.y - PORTAL.height / 2 - 14, label, {
            fontFamily: CONFIG.UI_FONT, fontSize: '13px', fontStyle: 'bold', color: `#${color.toString(16).padStart(6, '0')}`,
        }).setOrigin(0.5).setDepth(12);
        scene.tweens.add({ targets: this.inner, scaleX: 0.6, alpha: 0.5, yoyo: true, repeat: -1, duration: 420 });
    }

    get armed() {
        return this.scene.runTime >= this.armedAt;
    }

    /** The first standing hero inside the portal (once armed), or null. Fires once. */
    check() {
        if (this.entered || !this.armed) return null;
        const r = { x: this.x - PORTAL.width / 2, y: this.y - PORTAL.height / 2, w: PORTAL.width, h: PORTAL.height };
        for (const pl of this.scene.livePlayers()) {
            const s = pl.sprite;
            const inside = s.x > r.x && s.x < r.x + r.w && s.y > r.y && s.y < r.y + r.h;
            if (inside) {
                this.entered = true;
                return pl;
            }
        }
        return null;
    }

    destroy() {
        this.scene.tweens.killTweensOf(this.inner);
        for (const o of [this.outer, this.inner, this.text]) if (o && o.active) o.destroy();
    }
}
