// Cyber Arena map dressing (maps.js art.fx): rain, wet-floor neon reflections,
// glowing signs, specimen vats with electric arcs, neon scroll frames and drifting
// motes. Purely cosmetic: no bodies, no damage (the maps' real hazards live in
// src/biomeHazards.js). Everything moves on world time (Arena.update passes it),
// so it slows in slow-mo and freezes in hit-stop and pauses like the parallax.
//
// Depths: signs, scrolls and vats sit at -8.5 (in front of the art layers and the
// lighting wash, behind the floor and the fighters); reflections at 0.4 (on the
// floor tiles, under the ledge rims); rain at 2 and motes at 3 (behind the fighters).
import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { addGlow, glowEnabled } from './glow.js';

const BACK = -8.5;
const FLOOR_Y = CONFIG.GROUND_TOP;

// Deterministic jitter (no Math.random, so screenshots and tests repeat).
function rng(seed) {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export class ArenaAtmosphere {
    constructor(scene) {
        this.scene = scene;
        this.objects = [];
        this.glowTargets = [];   // [{ obj, color }]
        this.fx = null;
        this.t = 0;
        this.rain = null;
        this.motes = null;
        this.reflections = null;
        this.vats = [];
        this.arc = null;
        this.arcsFired = 0;
        this.signs = [];
    }

    /** Builds the dressing for one map's art.fx (null clears it). */
    build(fx) {
        this.clear();
        this.fx = fx || null;
        if (!fx) return;
        const r = rng(7);
        if (fx.signs) for (const sg of fx.signs) this.buildSign(sg);
        if (fx.scrolls) for (const sc of fx.scrolls) this.buildScroll(sc);
        if (fx.vats) for (const v of fx.vats) this.buildVat(v, r);
        if (fx.arcs) {
            this.arc = { g: this.keep(this.scene.add.graphics().setDepth(BACK + 0.2).setBlendMode(Phaser.BlendModes.ADD)), next: fx.arcs.every * 0.5, life: 0, index: 0 };
        }
        if (fx.reflections) this.buildReflections(fx);
        if (fx.rain) {
            const W = CONFIG.ARENA_WIDTH;
            const H = CONFIG.ARENA_HEIGHT;
            const drops = Array.from({ length: fx.rain.count }, () => ({ x: r() * W, y: r() * H, len: 10 + r() * 10 }));
            this.rain = { g: this.keep(this.scene.add.graphics().setScrollFactor(0).setDepth(2)), drops, cfg: fx.rain };
        }
        if (fx.motes) {
            const W = CONFIG.ARENA_WIDTH;
            const H = CONFIG.ARENA_HEIGHT;
            const dots = Array.from({ length: fx.motes.count }, () => ({ x: r() * W, y: r() * H, vx: 4 + r() * 10, vy: -3 - r() * 6, phase: r() * 6 }));
            this.motes = { g: this.keep(this.scene.add.graphics().setScrollFactor(0).setDepth(3).setBlendMode(Phaser.BlendModes.ADD)), dots, cfg: fx.motes };
        }
        this.refreshGlow();
        this.update(0);
    }

    keep(obj) {
        this.objects.push(obj);
        return obj;
    }

    buildSign({ x, y, w, h, color, text }) {
        const s = this.scene;
        const box = this.keep(s.add.rectangle(x, y, w, h, 0x0a0b14, 0.85).setStrokeStyle(2, color, 1).setDepth(BACK));
        const halo = this.keep(s.add.rectangle(x, y, w + 16, h + 16, color, 0.08).setDepth(BACK - 0.05).setBlendMode(Phaser.BlendModes.ADD));
        const vertical = h > w;
        const label = this.keep(s.add.text(x, y, vertical ? text.split('').join('\n') : text, {
            fontFamily: CONFIG.UI_FONT, fontSize: vertical ? '22px' : '18px', fontStyle: 'bold',
            color: `#${color.toString(16).padStart(6, '0')}`, align: 'center', lineSpacing: 2,
        }).setOrigin(0.5).setDepth(BACK + 0.05));
        this.glowTargets.push({ obj: label, color });
        this.signs.push({ box, halo, label, base: 1, seed: x });
    }

    buildScroll({ x, y, w, h, color }) {
        const s = this.scene;
        this.keep(s.add.rectangle(x, y, w, h, 0x1a1230, 0.95).setStrokeStyle(3, color, 1).setDepth(BACK));
        this.keep(s.add.rectangle(x, y, w + 18, h + 18, color, 0.07).setDepth(BACK - 0.05).setBlendMode(Phaser.BlendModes.ADD));
        const g = this.keep(s.add.graphics().setDepth(BACK + 0.05));
        // Brush strokes: a few vertical marks, like characters on the scroll.
        g.lineStyle(3, 0xe8dcff, 0.55);
        for (let i = 0; i < 3; i++) {
            const yy = y - h / 2 + 18 + i * (h - 30) / 3;
            g.lineBetween(x - 6, yy, x + 6, yy + 4);
            g.lineBetween(x, yy - 4, x, yy + 12);
        }
        g.fillStyle(0x2a1e30, 1).fillRect(x - w / 2 - 4, y - h / 2 - 6, w + 8, 5);
    }

    buildVat({ x, w, h, color }, r) {
        const s = this.scene;
        const top = FLOOR_Y - h;
        this.keep(s.add.rectangle(x, FLOOR_Y - h / 2, w + 28, h + 24, color, 0.07).setDepth(BACK - 0.05).setBlendMode(Phaser.BlendModes.ADD));
        this.keep(s.add.rectangle(x, FLOOR_Y - h / 2, w, h, 0x0c1a16, 0.95).setDepth(BACK));
        const fluid = this.keep(s.add.rectangle(x, FLOOR_Y - (h - 24) / 2 - 10, w - 10, h - 24, color, 0.55).setDepth(BACK + 0.02));
        this.keep(s.add.rectangle(x - w / 2 + 8, FLOOR_Y - (h - 24) / 2 - 10, 4, h - 24, 0xc8ffe0, 0.35).setDepth(BACK + 0.03));
        this.keep(s.add.rectangle(x, top + 5, w + 8, 10, 0x1e2e2a).setDepth(BACK + 0.04));
        this.keep(s.add.rectangle(x, FLOOR_Y - 6, w + 8, 12, 0x1e2e2a).setDepth(BACK + 0.04));
        const bubbles = Array.from({ length: 5 }, () => ({
            obj: this.keep(s.add.circle(x - w / 2 + 8 + r() * (w - 16), FLOOR_Y - 14 - r() * (h - 40), 2, 0xc8ffe0, 0.8).setDepth(BACK + 0.03)),
            speed: 12 + r() * 18,
        }));
        this.vats.push({ x, w, h, top, fluid, bubbles, color });
    }

    buildReflections(fx) {
        // Neon smears on the wet street below each sign (or spread evenly with no signs).
        const g = this.keep(this.scene.add.graphics().setDepth(0.4).setBlendMode(Phaser.BlendModes.ADD));
        const xs = fx.signs && fx.signs.length
            ? fx.signs.map((sg) => [sg.x, sg.color])
            : fx.reflections.colors.map((c, i) => [300 + i * 700, c]);
        for (const [x, color] of xs) {
            for (let k = 0; k < 10; k++) {
                const w = 34 - k * 3;
                g.fillStyle(color, 0.22 - k * 0.018);
                g.fillRect(x - w / 2 + (k % 2 ? 3 : -3), fx.reflections.y + 2 + k * 3, w, 2);
            }
        }
        this.reflections = g;
    }

    /** Adds or removes the selective glow on the signs (follows the G toggle). */
    refreshGlow() {
        const on = glowEnabled();
        for (const t of this.glowTargets) {
            if (!t.obj.active) continue;
            if (on && !t.fx) t.fx = addGlow(t.obj, t.color, 1.5);
            else if (!on && t.fx && t.obj.preFX) {
                t.obj.preFX.remove(t.fx);
                t.fx = null;
            }
        }
    }

    /** dt: world time (ms) from Arena.update. */
    update(dt) {
        if (!this.fx) return;
        this.t += dt;
        const t = this.t;
        const cam = this.scene.cameras.main;
        // Signs: a steady glow with a rare two-frame flicker each.
        for (const sg of this.signs) {
            const off = Math.floor((t + sg.seed * 13) / 90) % 41 === 0;
            sg.label.setAlpha(off ? 0.35 : 1);
            sg.halo.setAlpha(off ? 0.02 : 0.08);
        }
        if (this.reflections) this.reflections.setAlpha(0.75 + 0.25 * Math.sin(t / 300));
        for (const v of this.vats) {
            v.fluid.setAlpha(0.5 + 0.08 * Math.sin(t / 260 + v.x));
            for (const b of v.bubbles) {
                b.obj.y -= (b.speed * dt) / 1000;
                if (b.obj.y < v.top + 18) b.obj.y = FLOOR_Y - 16;
            }
        }
        if (this.arc) this.updateArc(dt);
        if (this.rain) {
            const { g, drops, cfg } = this.rain;
            const rad = Phaser.Math.DegToRad(cfg.angle);
            const vx = Math.sin(rad) * cfg.speed;
            const vy = Math.cos(rad) * cfg.speed;
            const W = CONFIG.ARENA_WIDTH;
            const H = CONFIG.ARENA_HEIGHT;
            g.clear();
            g.lineStyle(1, cfg.color, cfg.alpha);
            for (const d of drops) {
                d.x += (vx * dt) / 1000;
                d.y += (vy * dt) / 1000;
                if (d.y > H) { d.y -= H + 20; d.x = (d.x + 397) % W; }
                if (d.x > W) d.x -= W;
                // The drops are screen-space; shift them with the camera a little (parallax).
                const sx = ((d.x - cam.scrollX * 0.2) % W + W) % W;
                g.lineBetween(sx, d.y, sx - Math.sin(rad) * d.len, d.y - Math.cos(rad) * d.len);
            }
        }
        if (this.motes) {
            const { g, dots, cfg } = this.motes;
            const W = CONFIG.ARENA_WIDTH;
            const H = CONFIG.ARENA_HEIGHT;
            g.clear();
            for (const m of dots) {
                m.x = (m.x + (m.vx * dt) / 1000 + W) % W;
                m.y += (m.vy * dt) / 1000;
                if (m.y < 0) m.y += H;
                g.fillStyle(cfg.color, cfg.alpha * (0.5 + 0.5 * Math.sin(t / 700 + m.phase)));
                g.fillRect(((m.x - cam.scrollX * 0.3) % W + W) % W, m.y, 2, 2);
            }
        }
    }

    /** Bio-Lab: every `every` ms an arc jumps between one pair of vats, then fades. */
    updateArc(dt) {
        const a = this.arc;
        const cfg = this.fx.arcs;
        a.next -= dt;
        if (a.life > 0) {
            a.life -= dt;
            a.g.setAlpha(Math.max(0, a.life / 220));
            if (a.life <= 0) a.g.clear();
        }
        if (a.next > 0) return;
        a.next = cfg.every;
        const [x0, x1] = cfg.pairs[a.index % cfg.pairs.length];
        a.index += 1;
        const v0 = this.vats.find((v) => v.x === x0);
        const v1 = this.vats.find((v) => v.x === x1);
        const y0 = v0 ? v0.top + 6 : FLOOR_Y - 150;
        const y1 = v1 ? v1.top + 6 : FLOOR_Y - 150;
        const r = rng(a.index * 31);
        a.g.clear().setAlpha(1);
        for (const [w, color, alpha] of [[5, cfg.color, 0.5], [2, cfg.color2, 1]]) {
            a.g.lineStyle(w, color, alpha);
            a.g.beginPath();
            a.g.moveTo(x0, y0);
            const n = 9;
            for (let k = 1; k < n; k++) {
                const f = k / n;
                const sag = Math.sin(f * Math.PI) * 40;
                a.g.lineTo(x0 + (x1 - x0) * f + (r() - 0.5) * 10, y0 + (y1 - y0) * f - sag + (r() - 0.5) * 22);
            }
            a.g.lineTo(x1, y1);
            a.g.strokePath();
        }
        a.life = 220;
        this.arcsFired += 1;
    }

    clear() {
        for (const o of this.objects) if (o && o.active) o.destroy();
        this.objects = [];
        this.glowTargets = [];
        this.signs = [];
        this.vats = [];
        this.rain = null;
        this.motes = null;
        this.reflections = null;
        this.arc = null;
        this.fx = null;
    }
}
