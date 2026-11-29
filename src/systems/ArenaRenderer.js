// Run-scene look that is not gameplay: the map's floor (MapArt.bakeFloor: baked once into a
// canvas at half resolution, drawn at 2x like the pixel art), perimeter lines in the map's colours,
// grounded shadows under every body and thin red aim lines while a shooter telegraphs. It only reads
// positions; hitboxes and timings live in the gameplay systems.
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';
import { getSovMap } from '../data/sovereignMaps.js';
import { K, bakeFloor } from './MapArt.js';

export class ArenaRenderer {
    constructor(scene, map = getSovMap()) {
        this.scene = scene;
        this.floor = scene.add.image(0, 0, bakeFloor(scene, map)).setOrigin(0).setScale(K).setDepth(-5);

        // Perimeter: an outer cyan tube and an inner magenta one, glow built from wide faint strokes.
        const g = scene.add.graphics().setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
        const tube = (inset, color) => {
            for (const [lw, a] of [[18, 0.05], [10, 0.1], [5, 0.25], [2, 0.95]]) {
                g.lineStyle(lw, color, a);
                g.strokeRect(inset, inset, SOV.WORLD_W - inset * 2, SOV.WORLD_H - inset * 2);
            }
        };
        const [outer, inner] = map.atmosphere.border;
        tube(10, outer);
        tube(28, inner);

        this.shadows = scene.add.graphics().setDepth(3);
        this.lines = scene.add.graphics().setDepth(13).setBlendMode(Phaser.BlendModes.ADD);
    }

    /** Redraws shadows and aim lines from the current positions. */
    update() {
        const s = this.scene;
        const sh = this.shadows;
        const ln = this.lines;
        sh.clear();
        ln.clear();
        sh.fillStyle(0x000000, 0.7);
        const foot = (spr, r) => {
            const fw = Math.max(r * 2.3, spr.displayWidth * 0.42);
            sh.fillEllipse(spr.x, spr.y + spr.displayHeight * 0.36, fw, fw * 0.36);
        };
        const p = s.player;
        if (p && !p.dead) foot(p.sprite, p.r);
        const now = s.simNow;
        const def = SOV.ENEMY_TYPES.shooter;
        for (const e of s.enemies.list) {
            if (!e.alive || !e.visible) continue;
            foot(e, e.r);
            if (e.type === 'sniper' && e.ai === 'charge') {
                // Rail sightline: visible the whole 800 ms charge, locked (and brighter) for the last 400.
                const D = SOV.ENEMIES.sniper;
                const left = e.aiUntil - now;
                const locked = left <= D.sightlineMinMs;
                ln.lineStyle(locked ? 2 : 1, left < 150 ? 0xffffff : D.color, locked ? 0.9 : 0.35 + 0.3 * (1 - left / D.chargeMs));
                ln.lineBetween(e.x, e.y, e.x + e.dirX * 900, e.y + e.dirY * 900);
            }
            if (e.type === 'shooter' && now < e.telegraphUntil && p) {
                const t = 1 - (e.telegraphUntil - now) / def.telegraphMs;
                const dx = p.x - e.x;
                const dy = p.y - e.y;
                const len = Math.hypot(dx, dy) || 1;
                const reach = Math.min(len, def.range + 60);
                ln.lineStyle(1, 0xff2244, 0.3 + 0.6 * t);
                ln.lineBetween(e.x, e.y, e.x + (dx / len) * reach, e.y + (dy / len) * reach);
            }
        }
    }
}
