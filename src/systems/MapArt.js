// Procedural map art (Part 1): one floor texture per map, one texture per landmark / prop kind
// and one particle "mote" per map, each painted once into its own canvas texture (cached by key).
// Nothing here recolours a shared texture with setTint: every map and kind has its own pixels.
// Floors are painted at half resolution and drawn at 2x (K), like the pixel art; landmark and
// prop canvases too. The Neon Rooftops floor is the original rooftop bake, unchanged ('sov-arena').
import { SOV } from '../data/sovereign.js';

export const K = 2; // texture pixel = 2 world px

const lcg = (seed) => () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
const css = (n, a = 1) => `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;

function canvas(scene, key, w, h, paint) {
    if (scene.textures.exists(key)) return key;
    const tex = scene.textures.createCanvas(key, w, h);
    paint(tex.getContext(), w, h);
    tex.refresh();
    return key;
}

function grain(ctx, w, h, r, amp, tint = [1, 1, 1.3]) {
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
        const n = (r() - 0.5) * amp;
        d[i] += n * tint[0]; d[i + 1] += n * tint[1]; d[i + 2] += n * tint[2];
    }
    ctx.putImageData(img, 0, 0);
}

function blob(ctx, x, y, rad, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
}

function crack(ctx, r, x, y, color, width = 1, steps = 6, len = 10) {
    let a = r() * Math.PI * 2;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0, n = 3 + Math.floor(r() * steps); k < n; k++) {
        a += (r() - 0.5) * 1.4;
        x += Math.cos(a) * (4 + r() * len);
        y += Math.sin(a) * (4 + r() * len);
        ctx.lineTo(x, y);
    }
    ctx.stroke();
}

// ----- Floors -----

/** The original wet-asphalt rooftop (Phase 1 ArenaRenderer bake), byte for byte. */
function paintRooftops(ctx, w, h) {
    const r = lcg(1337);
    ctx.fillStyle = '#1a1b24';
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, r, 16);
    for (let i = 0; i < 46; i++) blob(ctx, r() * w, r() * h, 60 + r() * 140, r() < 0.6 ? 'rgba(0,0,0,0.3)' : 'rgba(120,130,160,0.04)');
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
    for (let i = 0; i < 70; i++) crack(ctx, r, r() * w, r() * h, 'rgba(2,2,6,0.85)');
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
}

/** Cracked obsidian flagstones, ember light in the seams, gravel at the edges, a plaza ring. */
function paintCourtyard(ctx, w, h) {
    const r = lcg(4242);
    ctx.fillStyle = '#0e0b10';
    ctx.fillRect(0, 0, w, h);
    const T = 48; // flagstone: 96 world px
    for (let ty = 0; ty < h; ty += T) {
        for (let tx = 0; tx < w; tx += T) {
            const v = Math.floor(r() * 10);
            ctx.fillStyle = `rgb(${22 + v},${17 + v},${26 + v})`;
            ctx.fillRect(tx + 1, ty + 1, T - 2, T - 2);
            ctx.fillStyle = 'rgba(190,160,230,0.07)'; // bevel: lit top-left edge
            ctx.fillRect(tx + 1, ty + 1, T - 2, 1);
            ctx.fillRect(tx + 1, ty + 1, 1, T - 2);
            ctx.fillStyle = 'rgba(0,0,0,0.35)';
            ctx.fillRect(tx + 1, ty + T - 2, T - 2, 1);
            if (r() < 0.25) { // a glassy sheen on some stones
                ctx.fillStyle = 'rgba(140,110,200,0.06)';
                ctx.fillRect(tx + 6 + Math.floor(r() * 20), ty + 6 + Math.floor(r() * 20), 10, 3);
            }
        }
    }
    ctx.fillStyle = '#060408'; // grout
    for (let t = 0; t < w; t += T) { ctx.fillRect(t, 0, 1, h); ctx.fillRect(0, t, w, 1); }
    grain(ctx, w, h, r, 12, [1.1, 0.9, 1.1]);
    for (let i = 0; i < 30; i++) blob(ctx, r() * w, r() * h, 50 + r() * 120, 'rgba(0,0,0,0.28)');
    // Ember cracks: dark seam with a warm glow around it.
    for (let i = 0; i < 46; i++) {
        const x = r() * w;
        const y = r() * h;
        const seed = Math.floor(r() * 1e9) + 1; // same path twice: wide glow, then the bright seam
        crack(ctx, lcg(seed), x, y, 'rgba(255,106,42,0.10)', 4, 7, 14);
        crack(ctx, lcg(seed), x, y, 'rgba(255,120,60,0.35)', 1, 7, 14);
    }
    // Gravel bands at the walls.
    for (let i = 0; i < 9000; i++) {
        const edge = Math.floor(r() * 4);
        const d = Math.pow(r(), 2) * 60;
        const t = r() * w;
        const [x, y] = edge === 0 ? [t, d] : edge === 1 ? [t, h - d] : edge === 2 ? [d, t] : [w - d, t];
        const v = 40 + Math.floor(r() * 40);
        ctx.fillStyle = `rgb(${v},${v - 6},${v})`;
        ctx.fillRect(Math.floor(x), Math.floor(y), 1, 1);
    }
    ctx.strokeStyle = 'rgba(255,140,80,0.08)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 230, 0, Math.PI * 2);
    ctx.stroke();
}

/** Mossy earth, a flagstone path north-south through two gates, roots from the sacred tree, petals. */
function paintShrine(ctx, w, h) {
    const r = lcg(9090);
    ctx.fillStyle = '#121a12';
    ctx.fillRect(0, 0, w, h);
    grain(ctx, w, h, r, 14, [0.8, 1.2, 0.7]);
    for (let i = 0; i < 60; i++) blob(ctx, r() * w, r() * h, 40 + r() * 120, r() < 0.55 ? 'rgba(52,96,44,0.22)' : 'rgba(64,46,28,0.18)');
    // Grass tufts.
    for (let i = 0; i < 4200; i++) {
        const x = Math.floor(r() * w);
        const y = Math.floor(r() * h);
        ctx.fillStyle = r() < 0.5 ? '#2c4a26' : '#3d6332';
        ctx.fillRect(x, y, 1, 2 + Math.floor(r() * 2));
    }
    // Roots from the sacred tree (world 560, 760).
    const tx = 280;
    const ty = 380;
    for (let i = 0; i < 14; i++) {
        let x = tx;
        let y = ty;
        let a = r() * Math.PI * 2;
        ctx.strokeStyle = i % 3 ? 'rgba(59,42,28,0.9)' : 'rgba(84,60,38,0.9)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, y);
        for (let k = 0; k < 9; k++) {
            a += (r() - 0.5) * 0.7;
            x += Math.cos(a) * 14;
            y += Math.sin(a) * 14;
            ctx.lineTo(x, y);
            ctx.lineWidth = Math.max(1, 3 - k * 0.3);
        }
        ctx.stroke();
    }
    // Flagstone path along x = w/2, broken and mossy.
    for (let y = 0; y < h; y += 26 + Math.floor(r() * 8)) {
        for (const side of [-1, 1]) {
            if (r() < 0.12) continue; // a missing stone
            const sw = 22 + Math.floor(r() * 10);
            const x = w / 2 + side * (sw / 2 + 1) - sw / 2 + Math.floor((r() - 0.5) * 6);
            const v = 50 + Math.floor(r() * 16);
            ctx.fillStyle = `rgb(${v},${v + 3},${v - 4})`;
            ctx.fillRect(x, y, sw, 20);
            ctx.fillStyle = 'rgba(255,255,240,0.06)';
            ctx.fillRect(x, y, sw, 1);
            ctx.fillStyle = 'rgba(60,110,50,0.45)';
            ctx.fillRect(x + Math.floor(r() * sw * 0.6), y + 16, 6 + Math.floor(r() * 8), 4);
        }
    }
    // Fallen petals.
    for (let i = 0; i < 500; i++) {
        ctx.fillStyle = r() < 0.7 ? 'rgba(255,183,213,0.55)' : 'rgba(255,240,245,0.5)';
        ctx.fillRect(Math.floor(r() * w), Math.floor(r() * h), 2, 1);
    }
}

const FLOORS = { neon_rooftops: paintRooftops, obsidian_courtyard: paintCourtyard, shrine_ruins: paintShrine };

/** Bakes the map's floor into map.floorKey (once) and returns the key. */
export function bakeFloor(scene, map) {
    return canvas(scene, map.floorKey, SOV.WORLD_W / K, SOV.WORLD_H / K, FLOORS[map.id]);
}

// ----- Landmarks (half-res canvases, drawn at 2x; origin at the base) -----

const shadow = (ctx, x, y, rx, ry) => {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
};

const LANDMARKS = {
    water_tower: [90, 112, (c) => {
        shadow(c, 45, 104, 40, 8);
        c.fillStyle = '#2a2c36';
        for (const x of [14, 30, 60, 76]) c.fillRect(x, 54, 3, 50); // legs
        c.fillRect(14, 74, 65, 2);
        c.fillStyle = '#3b3f4d';
        c.fillRect(10, 16, 70, 42); // tank
        c.fillStyle = '#4a5061';
        c.beginPath(); c.ellipse(45, 16, 35, 8, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = '#20222b';
        for (let x = 16; x < 80; x += 8) c.fillRect(x, 20, 1, 36);
        c.fillStyle = 'rgba(0,240,255,0.7)'; c.fillRect(10, 16, 2, 42); // cyan rim light
        c.fillStyle = 'rgba(150,80,40,0.5)'; c.fillRect(40, 30, 10, 3); c.fillRect(58, 44, 6, 2); // rust
    }],
    ac_unit: [58, 52, (c) => {
        shadow(c, 29, 46, 26, 5);
        c.fillStyle = '#4a4f5c'; c.fillRect(4, 10, 50, 34);
        c.fillStyle = '#5c6272'; c.fillRect(4, 10, 50, 4);
        c.fillStyle = '#23262f'; c.beginPath(); c.arc(29, 28, 12, 0, Math.PI * 2); c.fill();
        c.strokeStyle = '#6b7183'; c.lineWidth = 1;
        for (let a = 0; a < 4; a++) { c.beginPath(); c.moveTo(29, 28); c.lineTo(29 + Math.cos(a * 1.57) * 11, 28 + Math.sin(a * 1.57) * 11); c.stroke(); }
        c.fillStyle = 'rgba(255,42,109,0.6)'; c.fillRect(48, 14, 3, 3);
    }],
    antenna_mast: [24, 116, (c) => {
        shadow(c, 12, 110, 10, 3);
        c.strokeStyle = '#555a68'; c.lineWidth = 1;
        for (let y = 10; y < 108; y += 8) { c.beginPath(); c.moveTo(7, y); c.lineTo(17, y + 8); c.moveTo(17, y); c.lineTo(7, y + 8); c.stroke(); }
        c.fillStyle = '#6a7080'; c.fillRect(6, 8, 2, 102); c.fillRect(16, 8, 2, 102);
        c.fillStyle = '#ff2244'; c.fillRect(10, 2, 4, 4);
        c.fillStyle = 'rgba(255,34,68,0.35)'; c.fillRect(8, 0, 8, 8);
    }],
    neon_billboard: [150, 80, (c) => {
        shadow(c, 75, 74, 70, 5);
        c.fillStyle = '#2d303b';
        for (const x of [36, 74, 112]) c.fillRect(x, 46, 4, 30);
        c.fillStyle = '#0c0d14'; c.fillRect(6, 4, 138, 44);
        c.strokeStyle = 'rgba(255,42,109,0.95)'; c.lineWidth = 2; c.strokeRect(8, 6, 134, 40);
        c.fillStyle = 'rgba(0,240,255,0.9)';
        for (const [x, w] of [[20, 18], [44, 10], [60, 26], [92, 14], [112, 20]]) { c.fillRect(x, 16, w, 3); c.fillRect(x, 28, Math.max(4, w - 6), 3); }
        c.fillStyle = 'rgba(255,42,109,0.12)'; c.fillRect(0, 0, 150, 52);
    }],
    obsidian_pillar: [48, 110, (c) => {
        shadow(c, 24, 102, 22, 6);
        c.fillStyle = '#16121c'; c.fillRect(8, 10, 32, 92);
        c.fillStyle = '#241d2e'; c.fillRect(8, 10, 10, 92);
        c.fillStyle = 'rgba(170,130,255,0.25)'; c.fillRect(10, 12, 2, 86); // glassy edge
        c.fillStyle = '#2b2236'; c.fillRect(4, 4, 40, 8); c.fillRect(4, 98, 40, 6);
        c.fillStyle = 'rgba(255,106,42,0.8)'; c.fillRect(26, 40, 1, 14); c.fillRect(27, 54, 1, 9); c.fillRect(22, 70, 1, 10);
    }],
    stone_lantern: [38, 66, (c) => {
        shadow(c, 19, 60, 16, 4);
        c.fillStyle = '#4b4a52'; c.fillRect(8, 50, 22, 8); c.fillRect(14, 30, 10, 20);
        c.fillStyle = '#5d5c66'; c.fillRect(6, 18, 26, 14);
        c.fillStyle = '#ff8a3d'; c.fillRect(12, 21, 14, 8); // firebox
        c.fillStyle = 'rgba(255,138,61,0.35)'; c.fillRect(8, 17, 22, 16);
        c.fillStyle = '#3c3b43'; c.beginPath(); c.moveTo(2, 18); c.lineTo(19, 6); c.lineTo(36, 18); c.fill();
        c.fillStyle = '#5d5c66'; c.fillRect(17, 2, 4, 5);
    }],
    obsidian_gate: [170, 96, (c) => {
        shadow(c, 85, 88, 80, 6);
        c.fillStyle = '#16121c'; c.fillRect(14, 22, 26, 68); c.fillRect(130, 22, 26, 68);
        c.fillStyle = '#241d2e'; c.fillRect(14, 22, 8, 68); c.fillRect(130, 22, 8, 68);
        c.fillStyle = '#2b2236'; c.fillRect(4, 10, 162, 14);
        c.fillStyle = 'rgba(255,106,42,0.85)'; c.fillRect(70, 16, 30, 2);
        c.fillStyle = 'rgba(170,130,255,0.25)'; c.fillRect(4, 10, 162, 1);
    }],
    torii_gate: [130, 104, (c) => {
        shadow(c, 65, 98, 60, 5);
        c.fillStyle = '#a8352a'; c.fillRect(14, 26, 8, 72); c.fillRect(108, 26, 8, 72); // posts
        c.fillStyle = '#c8463a'; c.fillRect(14, 26, 3, 72); c.fillRect(108, 26, 3, 72);
        c.fillStyle = '#9b2f25'; c.fillRect(8, 34, 114, 6); // nuki
        c.fillStyle = '#1d1b1a'; c.fillRect(2, 14, 126, 8); // kasagi
        c.fillRect(0, 12, 6, 4); c.fillRect(124, 12, 6, 4);
        c.fillStyle = '#c8463a'; c.fillRect(6, 22, 118, 4);
        c.fillStyle = '#e9e2cf'; c.fillRect(60, 26, 10, 8); // plaque
        c.fillStyle = 'rgba(60,110,50,0.7)'; c.fillRect(14, 88, 8, 10); c.fillRect(108, 84, 8, 14); // moss
    }],
    sacred_tree: [124, 132, (c) => {
        shadow(c, 62, 122, 56, 10);
        c.fillStyle = '#3b2a1c'; c.fillRect(52, 66, 20, 58);
        c.fillStyle = '#54402a'; c.fillRect(52, 66, 6, 58);
        for (const [x, y, rr, col] of [[40, 50, 30, '#1f3a1e'], [84, 48, 30, '#1f3a1e'], [62, 30, 34, '#264a24'], [36, 32, 22, '#2d5a2a'], [88, 30, 22, '#2d5a2a'], [62, 56, 28, '#21401f']]) {
            c.fillStyle = col; c.beginPath(); c.arc(x, y, rr, 0, Math.PI * 2); c.fill();
        }
        c.fillStyle = 'rgba(212,255,138,0.25)';
        for (let i = 0; i < 26; i++) c.fillRect(30 + ((i * 37) % 64), 12 + ((i * 23) % 50), 2, 2); // dapples
        c.fillStyle = '#d8cfae'; c.fillRect(48, 80, 28, 3); // shimenawa rope
        c.fillStyle = '#f3efe2'; c.fillRect(54, 83, 3, 6); c.fillRect(66, 83, 3, 6);
    }],
    broken_shrine: [96, 86, (c) => {
        shadow(c, 48, 80, 44, 6);
        c.fillStyle = '#4a3624'; c.fillRect(14, 36, 68, 42);
        c.fillStyle = '#5e4630'; for (let x = 16; x < 80; x += 8) c.fillRect(x, 38, 2, 38);
        c.fillStyle = '#1d1b1a'; c.beginPath(); c.moveTo(4, 38); c.lineTo(40, 12); c.lineTo(60, 22); c.lineTo(52, 30); c.lineTo(92, 38); c.fill();
        c.fillStyle = '#0c0b0a'; c.fillRect(38, 52, 18, 26); // doorway
        c.fillStyle = 'rgba(60,110,50,0.8)'; c.fillRect(10, 70, 20, 8); c.fillRect(66, 30, 14, 6);
    }],
    stone_stele: [28, 56, (c) => {
        shadow(c, 14, 51, 12, 3);
        c.fillStyle = '#55584f'; c.fillRect(6, 6, 16, 44);
        c.fillStyle = '#6a6d62'; c.fillRect(6, 6, 4, 44);
        c.fillStyle = '#34362f'; for (let y = 12; y < 44; y += 5) c.fillRect(12, y, 6, 1);
        c.fillStyle = 'rgba(60,110,50,0.8)'; c.fillRect(6, 40, 16, 8);
    }],
};

/** Texture key of a landmark kind, painted on first use. */
export function landmarkTexture(scene, kind) {
    const [w, h, paint] = LANDMARKS[kind];
    return canvas(scene, `sov-lm-${kind}`, w, h, (c) => paint(c));
}

// ----- Props (flat ground decor) -----

const PROPS = {
    vent_grate: [18, 18, (c) => {
        c.fillStyle = '#0b0c12'; c.fillRect(1, 1, 16, 16);
        c.fillStyle = '#3a3f4f'; for (let y = 3; y < 16; y += 3) c.fillRect(2, y, 14, 1);
        c.fillStyle = 'rgba(0,240,255,0.25)'; c.fillRect(1, 1, 16, 1);
    }],
    railing: [560, 8, (c) => {
        c.fillStyle = '#4b5162'; c.fillRect(0, 1, 560, 2);
        for (let x = 0; x < 560; x += 20) c.fillRect(x, 1, 2, 7);
        c.fillStyle = 'rgba(0,240,255,0.35)'; c.fillRect(0, 0, 560, 1);
    }],
    cable_run: [84, 12, (c) => {
        c.strokeStyle = '#111318'; c.lineWidth = 2;
        c.beginPath(); c.moveTo(0, 6); for (let x = 0; x <= 84; x += 12) c.lineTo(x, 6 + Math.sin(x / 9) * 4); c.stroke();
    }],
    rune_circle: [150, 150, (c) => {
        c.strokeStyle = 'rgba(255,140,80,0.22)'; c.lineWidth = 2;
        c.beginPath(); c.arc(75, 75, 70, 0, Math.PI * 2); c.stroke();
        c.beginPath(); c.arc(75, 75, 52, 0, Math.PI * 2); c.stroke();
        c.fillStyle = 'rgba(255,140,80,0.3)';
        for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; c.fillRect(75 + Math.cos(a) * 61 - 2, 75 + Math.sin(a) * 61 - 2, 4, 4); }
    }],
    gravel_rake: [72, 40, (c) => {
        c.strokeStyle = 'rgba(120,110,125,0.35)'; c.lineWidth = 1;
        for (let y = 4; y < 40; y += 6) { c.beginPath(); c.moveTo(2, y); c.bezierCurveTo(24, y - 4, 48, y + 4, 70, y); c.stroke(); }
    }],
    ember_crack: [44, 22, (c) => {
        c.strokeStyle = 'rgba(255,106,42,0.18)'; c.lineWidth = 5;
        c.beginPath(); c.moveTo(2, 12); c.lineTo(14, 8); c.lineTo(24, 14); c.lineTo(42, 6); c.stroke();
        c.strokeStyle = 'rgba(255,160,80,0.85)'; c.lineWidth = 1; c.stroke();
    }],
    root_cluster: [56, 32, (c) => {
        c.strokeStyle = '#3b2a1c'; c.lineWidth = 3;
        for (const [a, b, d] of [[4, 28, 52], [10, 4, 46], [2, 16, 54]]) { c.beginPath(); c.moveTo(a, b); c.quadraticCurveTo(28, 16, d, b < 16 ? 26 : 6); c.stroke(); }
    }],
    moss_stone: [24, 18, (c) => {
        c.fillStyle = '#4a4d45'; c.fillRect(2, 4, 20, 12);
        c.fillStyle = '#3d6332'; c.fillRect(2, 4, 12, 4);
    }],
    petal_drift: [32, 22, (c) => {
        c.fillStyle = 'rgba(255,183,213,0.8)';
        for (const [x, y] of [[3, 4], [9, 12], [15, 6], [21, 15], [26, 9], [12, 18]]) c.fillRect(x, y, 3, 2);
    }],
};

/** Texture key of a prop kind, painted on first use. */
export function propTexture(scene, kind) {
    const [w, h, paint] = PROPS[kind];
    return canvas(scene, `sov-prop-${kind}`, w, h, (c) => paint(c));
}

// ----- Atmosphere motes (one texture per map) -----

const MOTES = {
    neon_mist: [8, 8, (c, col) => { blob(c, 4, 4, 4, css(col, 0.9)); }],
    ember: [4, 4, (c, col) => { c.fillStyle = css(col, 1); c.fillRect(1, 1, 2, 2); c.fillStyle = css(col, 0.4); c.fillRect(0, 1, 4, 2); c.fillRect(1, 0, 2, 4); }],
    firefly: [6, 6, (c, col) => { blob(c, 3, 3, 3, css(col, 1)); c.fillStyle = '#ffffff'; c.fillRect(2, 2, 2, 2); }],
};

/** Texture key of a map's particle mote ('sov-mote-<mapId>'), painted on first use. */
export function moteTexture(scene, map) {
    const m = map.atmosphere.mote;
    const [w, h, paint] = MOTES[m.kind];
    return canvas(scene, `sov-mote-${map.id}`, w, h, (c) => paint(c, m.colors[0]));
}

// ----- Named mini-bosses (Part 2): 'sov-mb-<id>', frames f0 (move) and f1 (attack), 48 x 48 at 2x -----

const MB = 48;

function px(c, col, x, y, w = 1, h = 1) { c.fillStyle = col; c.fillRect(x, y, w, h); }

const MINIBOSS_ART = {
    // A lean combat frame with a cyan visor slit and a long arc-blade arm; f1 lunges, blade forward, sparking.
    overclocked_enforcer: (c, f, o) => {
        const lean = f ? 3 : 0;
        px(c, 'rgba(0,0,0,0.4)', o + 12, 42, 24, 3);
        px(c, '#1b1f2b', o + 18 + lean, 26, 12, 14);          // torso
        px(c, '#2b3244', o + 18 + lean, 26, 4, 14);
        px(c, '#11141c', o + 17 + lean, 39, 5, 6); px(c, '#11141c', o + 26 + lean, 39, 5, 6); // legs
        px(c, '#232a3a', o + 19 + lean, 15, 11, 11);          // head
        px(c, '#5ef2ff', o + 21 + lean, 19, 8, 2);            // visor
        px(c, '#d8fbff', o + 24 + lean, 19, 2, 2);
        px(c, '#5ef2ff', o + 17 + lean, 28, 1, 10);           // energy seam
        const bx = o + 30 + lean;
        if (f) { px(c, '#5ef2ff', bx, 30, 16, 2); px(c, '#e8fdff', bx + 2, 30, 12, 1); for (const [x, y] of [[bx + 6, 27], [bx + 12, 33], [bx + 15, 28]]) px(c, '#9ffcff', x, y, 2, 1); }
        else { px(c, '#5ef2ff', bx, 14, 2, 18); px(c, '#e8fdff', bx, 16, 1, 14); }
    },
    // A hooded stone priest with a lantern staff; f1 raises the lantern, brighter, with a rune ring.
    lantern_warden: (c, f, o) => {
        px(c, 'rgba(0,0,0,0.4)', o + 12, 43, 24, 3);
        px(c, '#3a3640', o + 15, 22, 18, 22);                  // robe
        px(c, '#4c4754', o + 15, 22, 5, 22);
        px(c, '#2a2730', o + 17, 12, 14, 12);                  // hood
        px(c, '#0c0a10', o + 20, 16, 8, 6);                    // face shadow
        px(c, '#ffb347', o + 21, 18, 2, 1); px(c, '#ffb347', o + 25, 18, 2, 1); // eyes
        const ly = f ? 4 : 14;
        px(c, '#6b5a40', o + 35, ly + 6, 2, 38 - ly);          // staff
        px(c, '#5d5c66', o + 32, ly, 8, 7);                    // lantern
        px(c, f ? '#ffe0a0' : '#ff8a3d', o + 34, ly + 2, 4, 3);
        if (f) { c.strokeStyle = 'rgba(255,179,71,0.8)'; c.lineWidth = 1; c.beginPath(); c.arc(o + 36, ly + 3, 9, 0, Math.PI * 2); c.stroke(); }
    },
    // A crow-winged tengu in a red long-nosed mask, roots trailing from its feet; f1 folds the wings to dive.
    rootbound_tengu: (c, f, o) => {
        px(c, 'rgba(0,0,0,0.35)', o + 14, 43, 20, 3);
        if (f) { px(c, '#14161a', o + 14, 14, 6, 20); px(c, '#14161a', o + 28, 14, 6, 20); }
        else { px(c, '#14161a', o + 2, 16, 14, 8); px(c, '#14161a', o + 32, 16, 14, 8); px(c, '#1e2128', o + 4, 24, 10, 4); px(c, '#1e2128', o + 34, 24, 10, 4); }
        px(c, '#2a2f26', o + 18, 18, 12, 16);                  // body
        px(c, '#c8463a', o + 19, 9, 10, 9);                    // mask
        px(c, '#c8463a', o + 28, 12, 6, 3);                    // long nose
        px(c, '#f3efe2', o + 21, 11, 2, 2); px(c, '#f3efe2', o + 25, 11, 2, 2);
        px(c, '#d4ff8a', o + 20, 33, 2, 6); px(c, '#3b2a1c', o + 26, 34, 2, 7); px(c, '#3b2a1c', o + 17, 36, 2, 5); // root tendrils
    },
};

/** Texture key of a named mini-boss ('sov-mb-<id>', frames 'f0' / 'f1'), painted on first use. */
export function minibossTexture(scene, type) {
    const key = `sov-mb-${type}`;
    if (scene.textures.exists(key)) return key;
    const tex = scene.textures.createCanvas(key, MB * 2, MB);
    const ctx = tex.getContext();
    for (const f of [0, 1]) MINIBOSS_ART[type](ctx, f, f * MB);
    tex.add('f0', 0, 0, 0, MB, MB);
    tex.add('f1', 0, MB, 0, MB, MB);
    tex.refresh();
    return key;
}

/** The recovery pickup a named mini-boss drops ('sov-pickup-recovery'). */
export function pickupTexture(scene) {
    return canvas(scene, 'sov-pickup-recovery', 14, 14, (c) => {
        blob(c, 7, 7, 7, 'rgba(120,255,170,0.55)');
        px(c, '#eafff0', 6, 3, 2, 8);
        px(c, '#eafff0', 3, 6, 8, 2);
        px(c, '#5effa0', 6, 6, 2, 2);
    });
}
