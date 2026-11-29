// Run-scene look that is not gameplay: one bounded wet-asphalt rooftop (baked once into a
// canvas at half resolution, drawn at 2x like the pixel art), neon perimeter lines, grounded
// shadows under every body and thin red aim lines while a shooter telegraphs. It only reads
// positions; hitboxes and timings live in the gameplay systems.
import Phaser from 'phaser';
import { SOV } from '../data/sovereign.js';

const ARENA_KEY = 'sov-arena';
const K = 2; // texture pixel = 2 world px

function bake(scene) {
    if (scene.textures.exists(ARENA_KEY)) return;
    const w = SOV.WORLD_W / K;
    const h = SOV.WORLD_H / K;
    const tex = scene.textures.createCanvas(ARENA_KEY, w, h);
    const ctx = tex.getContext();
    let seed = 1337;
    const r = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);

    // Asphalt base with fine grain.
    ctx.fillStyle = '#1a1b24';
    ctx.fillRect(0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (r() - 0.5) * 16;
        d[i] += n; d[i + 1] += n; d[i + 2] += n * 1.3;
    }
    ctx.putImageData(img, 0, 0);

    const blob = (x, y, rad, color) => {
        const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    };
    // Low-frequency wear: darker damp patches and dry, lighter ones.
    for (let i = 0; i < 46; i++) blob(r() * w, r() * h, 60 + r() * 140, r() < 0.6 ? 'rgba(0,0,0,0.3)' : 'rgba(120,130,160,0.04)');

    // Neon spill from the perimeter tubes onto the wet floor.
    const spill = (x0, y0, x1, y1, color) => {
        const g = ctx.createLinearGradient(x0, y0, x1, y1);
        g.addColorStop(0, color);
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0) || w, Math.abs(y1 - y0) || h);
    };
    spill(0, 0, 0, 70, 'rgba(0,240,255,0.10)');
    spill(0, h, 0, h - 70, 'rgba(255,42,109,0.10)');
    spill(0, 0, 70, 0, 'rgba(255,42,109,0.08)');
    spill(w, 0, w - 70, 0, 'rgba(0,240,255,0.08)');

    // Cracks: short jagged dark polylines.
    ctx.lineWidth = 1;
    for (let i = 0; i < 70; i++) {
        let x = r() * w;
        let y = r() * h;
        let a = r() * Math.PI * 2;
        ctx.strokeStyle = 'rgba(2,2,6,0.85)';
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0, n = 3 + Math.floor(r() * 6); k < n; k++) {
            a += (r() - 0.5) * 1.4;
            x += Math.cos(a) * (4 + r() * 10);
            y += Math.sin(a) * (4 + r() * 10);
            ctx.lineTo(x, y);
        }
        ctx.stroke();
    }

    // Rooftop details painted flat: drains, a faded helipad ring around the spawn point.
    for (let i = 0; i < 18; i++) {
        const x = Math.floor(r() * (w - 40)) + 20;
        const y = Math.floor(r() * (h - 40)) + 20;
        ctx.fillStyle = 'rgba(0,0,0,0.6)';
        ctx.fillRect(x, y, 8, 8);
        ctx.fillStyle = 'rgba(140,150,180,0.10)';
        for (let k = 1; k < 8; k += 2) ctx.fillRect(x + 1, y + k, 6, 1);
    }
    ctx.strokeStyle = 'rgba(220,230,255,0.05)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 120, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(w / 2 - 24, h / 2 - 34); ctx.lineTo(w / 2 - 24, h / 2 + 34);
    ctx.moveTo(w / 2 + 24, h / 2 - 34); ctx.lineTo(w / 2 + 24, h / 2 + 34);
    ctx.moveTo(w / 2 - 24, h / 2); ctx.lineTo(w / 2 + 24, h / 2);
    ctx.stroke();

    // Rain puddles: dark ellipses mirroring vertical neon smears, with a faint lit rim.
    const neon = ['0,240,255', '255,42,109', '177,77,255'];
    for (let i = 0; i < 34; i++) {
        const x = 40 + r() * (w - 80);
        const y = 40 + r() * (h - 80);
        const rx = 14 + r() * 46;
        const ry = rx * (0.32 + r() * 0.2);
        ctx.save();
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = 'rgba(6,8,16,0.75)';
        ctx.fillRect(x - rx, y - ry, rx * 2, ry * 2);
        for (let k = 0, n = 1 + Math.floor(r() * 3); k < n; k++) {
            const c = neon[Math.floor(r() * neon.length)];
            const sx = x - rx + r() * rx * 2;
            const g = ctx.createLinearGradient(0, y - ry, 0, y + ry);
            g.addColorStop(0, `rgba(${c},0.22)`);
            g.addColorStop(1, `rgba(${c},0)`);
            ctx.fillStyle = g;
            ctx.fillRect(sx, y - ry, 2 + r() * 5, ry * 2);
        }
        ctx.restore();
        ctx.strokeStyle = 'rgba(150,210,255,0.10)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.ellipse(x, y, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.75);
        ctx.stroke();
    }
    tex.refresh();
}

export class ArenaRenderer {
    constructor(scene) {
        this.scene = scene;
        bake(scene);
        scene.add.image(0, 0, ARENA_KEY).setOrigin(0).setScale(K).setDepth(-5);

        // Perimeter: an outer cyan tube and an inner magenta one, glow built from wide faint strokes.
        const g = scene.add.graphics().setDepth(2).setBlendMode(Phaser.BlendModes.ADD);
        const tube = (inset, color) => {
            for (const [lw, a] of [[18, 0.05], [10, 0.1], [5, 0.25], [2, 0.95]]) {
                g.lineStyle(lw, color, a);
                g.strokeRect(inset, inset, SOV.WORLD_W - inset * 2, SOV.WORLD_H - inset * 2);
            }
        };
        tube(10, 0x00f0ff);
        tube(28, 0xff2a6d);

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
