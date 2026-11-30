// Neon Katana: generates the sprite sheets and arena layers for the four extra
// characters (Phantom, Volt, Raze, Wraith) and arenas (Skyrail Rooftop, Reactor
// Core, Data Spire, Junkyard Slums). No dependencies: pixels go into RGBA buffers,
// written as PNG with node:zlib. Re-running gives the same bytes.
//
//   node scripts/gen-nk-assets.mjs            write every file, then verify them
//   node scripts/gen-nk-assets.mjs --verify   only verify what is on disk
//
// Characters match the existing kit (public/sheets/player-*.png): 32x32 frames,
// figure ~30 px tall, feet on the bottom row, facing right, body centre 1.5 px left
// of the frame centre, 1 px dark outline. One sheet per hero, one row per animation
// (CHAR_ROWS below; the game reads the same table from src/data/characters.js).
//
// Arenas: sky / mid / fg layers at 480x320 (the size of the kit's bg-far.png) plus a
// 16x16 platform tile. Skyrail's three layers are ansimuz's "Synth Cities: City
// Skyline" (CC0), copied from tmp/ when present (see public/assets/arenas/CREDITS.md).
import { deflateSync, inflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CHAR_DIR = join(ROOT, 'public/assets/characters');
const ARENA_DIR = join(ROOT, 'public/assets/arenas');

export const FRAME = 32;
// Row order of every character sheet: [animation, frame count]. 8 columns wide.
export const CHAR_ROWS = [['idle', 4], ['run', 8], ['jump', 3], ['fall', 2], ['slash', 4], ['dash', 4], ['hit', 2], ['death', 6]];
const COLS = 8;

// ---------------------------------------------------------------- PNG + pixels

const CRC = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
});
const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}
function encodePng(img) {
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(img.w, 0);
    ihdr.writeUInt32BE(img.h, 4);
    ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
    const raw = Buffer.alloc(img.h * (1 + img.w * 4));
    for (let y = 0; y < img.h; y++) {
        raw[y * (1 + img.w * 4)] = 0;
        Buffer.from(img.d.buffer, y * img.w * 4, img.w * 4).copy(raw, y * (1 + img.w * 4) + 1);
    }
    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
    ]);
}

/** Parses a PNG: checks the signature and every CRC, inflates the image data. Throws on any fault. */
export function readPng(buf) {
    if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
    let o = 8;
    let w = 0; let h = 0; let depth = 0; let type = 0;
    const idat = [];
    for (;;) {
        const len = buf.readUInt32BE(o);
        const t = buf.toString('ascii', o + 4, o + 8);
        const data = buf.subarray(o + 8, o + 8 + len);
        if (crc32(buf.subarray(o + 4, o + 8 + len)) !== buf.readUInt32BE(o + 8 + len)) throw new Error(`bad CRC in ${t}`);
        if (t === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; }
        if (t === 'IDAT') idat.push(data);
        o += 12 + len;
        if (t === 'IEND') break;
    }
    const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
    const rowBytes = Math.ceil((w * channels * depth) / 8);
    const raw = inflateSync(Buffer.concat(idat));
    if (raw.length !== h * (rowBytes + 1)) throw new Error(`image data is ${raw.length} bytes, expected ${h * (rowBytes + 1)}`);
    return { w, h, type, depth };
}

class Img {
    constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); }
    px(x, y, c, a = 255) {
        x = Math.round(x); y = Math.round(y);
        if (x < 0 || y < 0 || x >= this.w || y >= this.h || a <= 0) return;
        const i = (y * this.w + x) * 4;
        const r = (c >> 16) & 255; const g = (c >> 8) & 255; const b = c & 255;
        if (a >= 255 || this.d[i + 3] === 0) {
            this.d[i] = r; this.d[i + 1] = g; this.d[i + 2] = b; this.d[i + 3] = Math.max(this.d[i + 3], a);
            return;
        }
        const k = a / 255;
        this.d[i] = this.d[i] * (1 - k) + r * k;
        this.d[i + 1] = this.d[i + 1] * (1 - k) + g * k;
        this.d[i + 2] = this.d[i + 2] * (1 - k) + b * k;
        this.d[i + 3] = Math.min(255, this.d[i + 3] + a * (1 - this.d[i + 3] / 255));
    }
    alpha(x, y) { return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.d[(y * this.w + x) * 4 + 3]; }
    rect(x, y, w, h, c, a = 255) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c, a); }
    line(x0, y0, x1, y1, c, a = 255, thick = 1) {
        x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
        const dx = Math.abs(x1 - x0); const dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1; const sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
            if (thick > 1) this.rect(x0 - ((thick - 1) >> 1), y0 - ((thick - 1) >> 1), thick, thick, c, a);
            else this.px(x0, y0, c, a);
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= dy) { err += dy; x0 += sx; }
            if (e2 <= dx) { err += dx; y0 += sy; }
        }
    }
    disc(cx, cy, r, c, a = 255) {
        for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) this.px(cx + x, cy + y, c, a);
    }
    ring(cx, cy, r, c, a = 255) {
        for (let t = 0; t < 360; t += 2) this.px(cx + Math.cos((t * Math.PI) / 180) * r, cy + Math.sin((t * Math.PI) / 180) * r, c, a);
    }
    /** Copies `src` into this image at (ox, oy). */
    blit(src, ox, oy) {
        for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
            const i = (y * src.w + x) * 4;
            const a = src.d[i + 3];
            if (a) this.px(ox + x, oy + y, (src.d[i] << 16) | (src.d[i + 1] << 8) | src.d[i + 2], a);
        }
    }
    /** 1 px outline (4-neighbour) around every opaque pixel. */
    outline(c) {
        const mark = [];
        for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
            if (this.alpha(x, y)) continue;
            if (this.alpha(x - 1, y) > 128 || this.alpha(x + 1, y) > 128 || this.alpha(x, y - 1) > 128 || this.alpha(x, y + 1) > 128) mark.push([x, y]);
        }
        for (const [x, y] of mark) this.px(x, y, c);
    }
}

// Deterministic noise (no Math.random: the files are byte-stable).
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
const mix = (c1, c2, k) => {
    const ch = (s) => Math.round(((c1 >> s) & 255) * (1 - k) + ((c2 >> s) & 255) * k);
    return (ch(16) << 16) | (ch(8) << 8) | ch(0);
};

// ---------------------------------------------------------------- characters

const OUTLINE = 0x07070d;

// Silhouette and palette per hero. build: torso half-width, height, shoulder pads.
export const HEROES = {
    phantom: {
        accent: 0xb26bff, glow: 0xe8d2ff, dark: 0x30245a, mid: 0x5a4690, light: 0x957fd8, skin: 0xd4c8f4,
        torso: 3, shoulder: 0, head: 'hood', legs: 'slim', weapon: 'twinDaggers', extra: 'scarf',
    },
    volt: {
        accent: 0x3ef0ff, accent2: 0xffd166, glow: 0xd8fdff, dark: 0x22384a, mid: 0x3d6888, light: 0x7fb2d4, skin: 0xdceaf4,
        torso: 4, shoulder: 2, head: 'crest', legs: 'armored', weapon: 'polearm', extra: 'aura',
    },
    raze: {
        accent: 0xff5a3c, accent2: 0xffb347, glow: 0xffc4a8, dark: 0x43261c, mid: 0x7a4632, light: 0xb67a52, skin: 0xecb894,
        torso: 4, shoulder: 1, head: 'mohawk', legs: 'heavy', weapon: 'gauntlets', extra: 'belt',
    },
    wraith: {
        accent: 0x6affd4, glow: 0xd2fff2, dark: 0x1a3a36, mid: 0x2f6660, light: 0x5aa89c, skin: 0xc4ece2,
        torso: 3, shoulder: 0, head: 'cowl', legs: 'cloak', weapon: 'orb', extra: 'tatters',
    },
    // Cyber Arena heroes.
    swordsman: {
        // Teal-grey plate, plum undersuit, gold scarf, cyan visor and katana edge.
        accent: 0xffe600, pants: 0x6e2852, pantsDark: 0x441834, glow: 0x00f0ff, dark: 0x263634, mid: 0x46605c, light: 0x7fa49c, skin: 0xd8b090,
        blade: 0x00f0ff, bladeGlow: 0xc8fcff,
        torso: 4, shoulder: 2, head: 'topknot', legs: 'armored', weapon: 'katana', extra: 'scarf',
    },
    cyberninja: {
        // Black suit with pink circuit traces, pink visor and blade.
        accent: 0xff007f, glow: 0xff8ac4, dark: 0x2a2538, mid: 0x3e3852, light: 0x625a7c, skin: 0x3e3852,
        blade: 0xff007f, bladeGlow: 0xffc4e2,
        torso: 3, shoulder: 1, head: 'mask', legs: 'slim', weapon: 'katana', extra: 'circuits',
    },
};

/** Pose per animation frame: hip height, lean, leg phase, arm/weapon angles, effects. */
function pose(anim, f, n) {
    const t = f / n;
    const p = { bob: 0, lean: 0, crouch: 0, stride: 0, phase: 0, armF: 0.35, armB: -0.25, weapon: -0.6, smear: 0, streak: 0, flash: false, dissolve: 0, fallen: 0, air: false, tuck: 0 };
    switch (anim) {
    case 'idle':
        p.bob = f === 1 || f === 2 ? 1 : 0;
        p.armF = 0.3 + (f % 2) * 0.05;
        p.weapon = -0.7;
        break;
    case 'run':
        p.phase = t * Math.PI * 2;
        p.stride = 1;
        p.bob = Math.abs(Math.sin(p.phase)) > 0.7 ? -1 : 0;
        p.lean = 1;
        p.armF = 0.35 + Math.sin(p.phase) * 0.6;
        p.armB = -0.25 - Math.sin(p.phase) * 0.6;
        p.weapon = -0.4;
        break;
    case 'jump':
        p.air = true;
        p.crouch = f === 0 ? 2 : 0;
        p.tuck = f === 0 ? 0 : f === 1 ? 2 : 1;
        p.bob = f === 0 ? 1 : -1;
        p.armF = -0.6 - f * 0.2;
        p.armB = -0.9;
        p.weapon = -1.2;
        break;
    case 'fall':
        p.air = true;
        p.tuck = 0;
        p.stride = 0.5;
        p.phase = f * Math.PI;
        p.armF = -1.1 + f * 0.15;
        p.armB = -1.3;
        p.weapon = -1.0;
        break;
    case 'slash':
        p.lean = f >= 1 ? 2 : -1;
        p.crouch = f === 1 || f === 2 ? 1 : 0;
        p.armF = [-1.4, 0.4, 1.1, 0.6][f];
        p.armB = [-0.6, 0.2, 0.4, 0.0][f];
        p.weapon = [-2.2, -0.2, 0.9, 0.5][f];
        p.smear = f === 1 ? 1 : f === 2 ? 0.6 : 0;
        break;
    case 'dash':
        p.lean = 3;
        p.crouch = 1;
        p.stride = 0.8;
        p.phase = Math.PI * 0.5;
        p.armF = 0.9;
        p.armB = -1.2;
        p.weapon = 0.2;
        p.streak = 1 - f * 0.15;
        break;
    case 'hit':
        p.lean = -2;
        p.flash = f === 0;
        p.armF = -0.6;
        p.armB = -1.0;
        p.weapon = -1.4;
        break;
    case 'death':
        p.fallen = Math.min(1, f / 3);
        p.dissolve = Math.max(0, (f - 2) / 3);
        p.lean = -2;
        p.armF = -0.9;
        p.weapon = -1.8;
        break;
    default: break;
    }
    return p;
}

function drawHero(def, anim, f, n) {
    const p = pose(anim, f, n);
    const body = new Img(FRAME, FRAME);
    const fx = new Img(FRAME, FRAME);
    const cx = 14 + p.lean * 0.5;  // body centre: 1.5 px left of the frame centre
    const ground = 31;
    const legLen = def.legs === 'heavy' ? 9 : 10;
    const hipY = ground - legLen - 1 + p.crouch + p.bob - (p.air ? 1 : 0);
    const torsoH = def.legs === 'heavy' ? 9 : 10;
    const shoulderY = hipY - torsoH;
    const headY = shoulderY - 7;
    const w = def.torso;

    // Legs (two), hidden under the cloak for the wraith.
    const legW = def.legs === 'heavy' || def.legs === 'armored' ? 3 : 2;
    const legs = [0, Math.PI].map((off) => {
        const s = Math.sin(p.phase + off) * p.stride;
        const footX = cx + s * 4 + (off ? -1 : 1);
        const footY = ground - (p.air ? 2 + p.tuck : Math.max(0, -Math.cos(p.phase + off) * p.stride * 2));
        const kneeX = (cx + footX) / 2 + 1.5 + p.tuck;
        const kneeY = (hipY + footY) / 2 - p.tuck;
        return { footX, footY, kneeX, kneeY, back: off !== 0 };
    });
    if (def.legs !== 'cloak') {
        for (const L of legs) {
            const c = def.pants ? (L.back ? def.pantsDark : def.pants) : (L.back ? def.dark : def.mid);
            body.line(cx + (L.back ? -1 : 0), hipY, L.kneeX, L.kneeY, c, 255, legW + 1);
            body.line(L.kneeX, L.kneeY, L.footX, L.footY, c, 255, legW + 1);
            body.rect(Math.round(L.footX) - 1, Math.round(L.footY) - 1, 3 + (legW > 1 ? 1 : 0), 2, def.dark);
            if (def.legs === 'armored') body.px(L.kneeX, L.kneeY, def.light);
        }
    }

    // Back arm.
    const shX = cx;
    const handAt = (ang, len = 6) => ({ x: shX + Math.cos(ang) * len, y: shoulderY + 1 + Math.sin(ang) * len });
    const hb = handAt(p.armB + Math.PI * 0.5 - 0.2);
    body.line(shX - 1, shoulderY + 1, hb.x - 1, hb.y, def.dark, 255, 3);

    // Torso.
    if (def.legs === 'cloak') {
        // Long cloak to the ground, jagged hem that sways.
        for (let y = shoulderY; y <= ground - 1 - p.bob; y++) {
            const k = (y - shoulderY) / (ground - shoulderY);
            const half = Math.round(w + k * 4 + (anim === 'run' || anim === 'dash' ? k * 2 : 0));
            const sway = Math.round(Math.sin(p.phase + k * 3) * k * 1.5) - (anim === 'dash' ? Math.round(k * 3) : 0);
            for (let x = -half; x <= half; x++) {
                const hemCut = y > ground - 4 && ((x + f) % 3 === 0);
                if (!hemCut) body.px(cx + x + sway, y, x < -half + 2 ? def.dark : x > half - 2 ? def.light : def.mid);
            }
        }
    } else {
        body.rect(cx - w, shoulderY, w * 2 + 1, torsoH + 1, def.mid);
        body.rect(cx - w, shoulderY, 1, torsoH + 1, def.dark);
        body.rect(cx + w, shoulderY + 1, 1, torsoH - 1, def.light);
        if (def.shoulder) {
            body.rect(cx - w - def.shoulder, shoulderY - 1, def.shoulder + 1, 3, def.light);
            body.rect(cx + w, shoulderY - 1, def.shoulder + 1, 3, def.light);
        }
        if (def.extra === 'belt') for (let i = -w; i <= w; i += 2) body.px(cx + i, hipY - 1, def.accent2);
    }
    // Accent stripe down the chest.
    fx.line(cx + 1, shoulderY + 2, cx + 1, shoulderY + Math.min(5, torsoH - 2), def.accent, 200);

    // Head.
    const hx = cx - 2;
    body.rect(hx, headY, 6, 6, def.mid);
    body.rect(hx + 1, headY, 4, 1, def.light);  // rounded top, lit from the front-left
    body.rect(hx + 3, headY + 2, 3, 2, def.skin);
    if (def.head === 'hood') {
        body.rect(hx - 1, headY - 1, 6, 2, def.dark);
        body.px(hx - 2, headY, def.dark);
        body.px(hx - 1, headY + 3, def.dark);
    } else if (def.head === 'crest') {
        body.rect(hx, headY - 1, 5, 1, def.light);
        body.rect(hx + 1, headY - 3, 2, 2, def.accent2);
    } else if (def.head === 'mohawk') {
        for (let i = 0; i < 4; i++) body.px(hx + i, headY - 1 - (i % 2), def.accent);
    } else if (def.head === 'cowl') {
        body.rect(hx - 1, headY - 1, 7, 3, def.dark);
        body.rect(hx - 1, headY + 2, 1, 4, def.dark);
    } else if (def.head === 'topknot') {
        body.rect(hx, headY - 1, 5, 2, 0x1a1414);          // hair
        body.rect(hx + 1, headY - 3, 2, 2, 0x1a1414);      // the knot
        body.px(hx - 1, headY + 1, 0x1a1414);
    } else if (def.head === 'mask') {
        body.rect(hx - 1, headY - 1, 7, 7, def.dark);      // full helmet
        body.rect(hx, headY - 1, 5, 1, def.light);
    }
    // Visor / eyes glow (outside the outline pass, so it reads as light).
    if (def.head === 'topknot' || def.head === 'mask') fx.rect(hx + 1, headY + 2, 5, 1, def.glow);
    fx.rect(hx + 3, headY + 2, 2, 1, def.head === 'cowl' ? def.accent : def.glow);
    if (def.head === 'cowl') fx.px(hx + 2, headY + 2, def.accent);

    // Scarf (phantom): trails behind, longer when moving.
    if (def.extra === 'scarf') {
        const len = anim === 'run' || anim === 'dash' ? 7 : 4;
        for (let i = 0; i < len; i++) body.px(cx - 2 - i, shoulderY - 1 + Math.round(Math.sin(i * 0.9 + f) * 1) + (i >> 2), i % 2 ? def.accent : mix(def.accent, def.dark, 0.4));
    }

    // Front arm + weapon.
    const hf = handAt(p.armF + Math.PI * 0.5 - 0.6);
    body.line(shX + 1, shoulderY + 1, hf.x, hf.y, def.mid, 255, 3);
    body.line(shX + 1, shoulderY + 1, hf.x, hf.y, def.light, 255, 1);
    const wa = p.weapon;
    const dir = { x: Math.cos(wa), y: Math.sin(wa) };
    if (def.weapon === 'twinDaggers') {
        fx.line(hf.x, hf.y, hf.x + dir.x * 5, hf.y + dir.y * 5, def.accent);
        fx.px(hf.x + dir.x * 5, hf.y + dir.y * 5, def.glow);
        const back = { x: Math.cos(wa + 0.9), y: Math.sin(wa + 0.9) };
        fx.line(hb.x - 1, hb.y, hb.x - 1 + back.x * 4, hb.y + back.y * 4, mix(def.accent, def.dark, 0.25));
    } else if (def.weapon === 'polearm') {
        const tail = { x: hf.x - dir.x * 7, y: hf.y - dir.y * 7 };
        const tip = { x: hf.x + dir.x * 11, y: hf.y + dir.y * 11 };
        body.line(tail.x, tail.y, tip.x, tip.y, def.accent2, 255, 1);
        fx.line(tip.x, tip.y, tip.x + dir.x * 4, tip.y + dir.y * 4, def.accent);
        fx.px(tip.x + dir.x * 4, tip.y + dir.y * 4, def.glow);
    } else if (def.weapon === 'gauntlets') {
        body.rect(hf.x - 1, hf.y - 1, 4, 4, def.dark);
        fx.rect(hf.x, hf.y, 2, 2, def.accent);
        body.rect(hb.x - 2, hb.y - 1, 3, 3, def.dark);
        fx.px(hb.x - 1, hb.y, def.accent2);
    } else if (def.weapon === 'orb') {
        fx.disc(hf.x + 1, hf.y, 1, def.accent);
        fx.px(hf.x + 1, hf.y, def.glow);
        fx.ring(hf.x + 1, hf.y, 3, def.accent, 90);
    } else if (def.weapon === 'katana') {
        // Short dark grip, then a long glowing edge with a bright tip.
        const grip = { x: hf.x - dir.x * 3, y: hf.y - dir.y * 3 };
        body.line(grip.x, grip.y, hf.x + dir.x, hf.y + dir.y, 0x2a1e24, 255, 1);
        const tip = { x: hf.x + dir.x * 12, y: hf.y + dir.y * 12 };
        fx.line(hf.x + dir.x * 2, hf.y + dir.y * 2, tip.x, tip.y, def.blade);
        fx.px(tip.x, tip.y, def.bladeGlow);
        fx.px(hf.x + dir.x * 2, hf.y + dir.y * 2, def.accent); // guard
    }
    if (def.extra === 'circuits' && def.legs !== 'cloak') {
        // Pink circuit traces down the suit: chest, arm and both legs.
        fx.line(cx - w + 1, shoulderY + 1, cx - w + 1, hipY - 2, def.accent, 210);
        fx.px(cx - w + 2, shoulderY + 4, def.glow);
        fx.line(shX + 1, shoulderY + 1, (shX + 1 + hf.x) / 2, (shoulderY + 1 + hf.y) / 2, def.accent, 180);
        for (const L of legs) fx.line(L.kneeX, L.kneeY, L.footX, L.footY - 1, def.accent, L.back ? 110 : 200);
    }

    // Effects.
    if (p.smear) {
        // Slash arc in front of the hero.
        const r = def.weapon === 'polearm' ? 13 : def.weapon === 'gauntlets' ? 8 : 10;
        for (let a = -1.6; a <= 1.0; a += 0.07) {
            const k = (a + 1.6) / 2.6;
            fx.px(cx + 2 + Math.cos(a) * r, shoulderY + 4 + Math.sin(a) * r, k > 0.5 ? def.glow : def.accent, Math.round(255 * p.smear * (0.4 + k * 0.6)));
            fx.px(cx + 2 + Math.cos(a) * (r - 1), shoulderY + 4 + Math.sin(a) * (r - 1), def.accent, Math.round(160 * p.smear));
        }
        if (def.weapon === 'gauntlets') fx.disc(cx + 9, shoulderY + 4, 2, def.accent2, 200);
        if (def.weapon === 'orb') fx.line(cx + 4, shoulderY + 3, cx + 15, shoulderY + 3, def.accent, 220);
    }
    if (p.streak) {
        for (let i = 0; i < 4; i++) {
            const y = shoulderY + 2 + i * 4;
            fx.line(cx - 6 - i, y, cx - 14 + i * 2 - f, y, def.accent, Math.round(200 * p.streak));
        }
    }
    if (def.extra === 'aura' && (anim === 'idle' || anim === 'slash' || anim === 'dash')) {
        const r = rng(f * 31 + anim.length);
        for (let i = 0; i < 5; i++) fx.px(cx - 6 + r() * 13, shoulderY - 2 + r() * 18, i % 2 ? def.accent : def.accent2, 170);
    }
    if (def.extra === 'tatters') {
        const r = rng(f * 7 + anim.length * 3);
        for (let i = 0; i < 3; i++) fx.px(cx - 5 + r() * 10, ground - 2 - r() * 4, def.accent, 120);
    }

    body.outline(OUTLINE);
    const out = new Img(FRAME, FRAME);
    // Death: tip over (rotate the composite around the feet), then dissolve into accent motes.
    const parts = [body, fx];
    for (const layer of parts) {
        for (let y = 0; y < FRAME; y++) for (let x = 0; x < FRAME; x++) {
            const i = (y * FRAME + x) * 4;
            const a = layer.d[i + 3];
            if (!a) continue;
            let tx = x; let ty = y;
            if (p.fallen) {
                const ang = -p.fallen * Math.PI * 0.45;
                const rx = x - cx; const ry = y - ground;
                tx = cx + rx * Math.cos(ang) - ry * Math.sin(ang);
                ty = ground + rx * Math.sin(ang) + ry * Math.cos(ang);
                ty = Math.min(ground, ty);
            }
            const col = (layer.d[i] << 16) | (layer.d[i + 1] << 8) | layer.d[i + 2];
            if (p.dissolve && ((x * 7 + y * 13) % 10) / 10 < p.dissolve) {
                if ((x + y) % 4 === 0) out.px(tx, ty - p.dissolve * 6, def.accent, Math.round(200 * (1 - p.dissolve)));
                continue;
            }
            out.px(tx, ty, p.flash ? 0xffffff : col, a);
        }
    }
    return out;
}

function heroSheet(def) {
    const sheet = new Img(COLS * FRAME, CHAR_ROWS.length * FRAME);
    CHAR_ROWS.forEach(([anim, n], row) => {
        for (let f = 0; f < n; f++) sheet.blit(drawHero(def, anim, f, n), f * FRAME, row * FRAME);
    });
    return sheet;
}

// ---------------------------------------------------------------- arenas

const LW = 480;
const LH = 320;

function gradient(img, top, bottom) {
    for (let y = 0; y < img.h; y++) {
        const c = mix(top, bottom, y / (img.h - 1));
        for (let x = 0; x < img.w; x++) img.px(x, y, c);
    }
}
/** Silhouette skyline: blocks with lit windows, tiled seamlessly over the width. */
function blocks(img, seed, { color, minH, maxH, minW, maxW, base = LH, lit = null, litChance = 0.2, litAlpha = 200 }) {
    const r = rng(seed);
    let x = 0;
    while (x < img.w) {
        const bw = Math.round(minW + r() * (maxW - minW));
        const bh = Math.round(minH + r() * (maxH - minH));
        img.rect(x, base - bh, Math.min(bw, img.w - x), bh, color);
        if (lit) {
            for (let wy = base - bh + 4; wy < base - 4; wy += 5) {
                for (let wx = x + 2; wx < x + bw - 2 && wx < img.w; wx += 4) if (r() < litChance) img.rect(wx, wy, 2, 2, lit, litAlpha);
            }
        }
        x += bw + Math.round(r() * 6);
    }
}

function reactorLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x0c0503, 0x3a1206);
    const r = rng(11);
    for (let i = 0; i < 6; i++) { // smokestacks
        const x = 20 + i * 80 + Math.round(r() * 20);
        const h = 90 + Math.round(r() * 80);
        sky.rect(x, LH - h, 10, h, 0x1e0d08);
        for (let s = 0; s < 14; s++) sky.disc(x + 5 + Math.round(Math.sin(s) * 4) + s * 2, LH - h - 6 - s * 6, 3 + (s >> 2), 0x2a120a, 120);
    }
    for (let y = 150; y < LH; y += 7) sky.rect(0, y, LW, 1, 0xff7a2e, 18); // heat shimmer
    const mid = new Img(LW, LH);
    blocks(mid, 12, { color: 0x24140e, minH: 90, maxH: 190, minW: 30, maxW: 70, lit: 0xff8a3a, litChance: 0.12 });
    // Forge core ring and pipes.
    mid.disc(240, 150, 46, 0x1a0c08);
    mid.ring(240, 150, 40, 0xff7a2e, 220);
    mid.ring(240, 150, 30, 0xffc27a, 160);
    mid.disc(240, 150, 14, 0xffb050, 200);
    for (let i = 0; i < 5; i++) mid.rect(0, 210 + i * 18, LW, 4, 0x2e1a12);
    const fg = new Img(LW, LH);
    for (let x = 0; x < LW; x += 120) { // girders
        fg.rect(x + 10, 180, 14, 140, 0x140a07);
        for (let y = 190; y < LH; y += 22) fg.line(x + 10, y, x + 24, y + 22, 0x24130d, 255, 2);
        for (let c = 0; c < 9; c++) fg.rect(x + 60, c * 9, 3, 6, 0x1c0f0a); // chain
    }
    fg.rect(0, 300, LW, 20, 0x120806);
    for (let x = 4; x < LW; x += 24) fg.rect(x, 302, 10, 2, 0xff5a1e, 200);
    return { sky, mid, fg };
}

function dataspireLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x010805, 0x062a1a);
    const r = rng(21);
    for (let col = 0; col < LW; col += 6) { // falling code columns
        const len = 6 + Math.round(r() * 20);
        const y0 = Math.round(r() * LH);
        for (let i = 0; i < len; i++) if (r() < 0.7) sky.rect(col, (y0 + i * 5) % LH, 2, 3, 0x1aff8c, Math.round(30 + (i / len) * 90));
    }
    blocks(sky, 22, { color: 0x03130c, minH: 60, maxH: 150, minW: 20, maxW: 40 });
    const mid = new Img(LW, LH);
    for (let x = 8; x < LW; x += 64) { // server towers
        mid.rect(x, 40, 44, LH - 40, 0x07201a);
        mid.rect(x, 40, 2, LH - 40, 0x0f3a2c);
        for (let y = 50; y < LH - 6; y += 8) {
            mid.rect(x + 5, y, 34, 5, 0x0b2a20);
            for (let led = 0; led < 4; led++) if (r() < 0.55) mid.px(x + 8 + led * 8, y + 2, led % 3 ? 0x39ff88 : 0xb8ffd8);
        }
    }
    const fg = new Img(LW, LH);
    for (let i = 0; i < 7; i++) { // hanging cables
        const x0 = i * 70 + 10;
        for (let x = 0; x < 70; x++) fg.rect(x0 + x, Math.round(18 + Math.sin((x / 70) * Math.PI) * (20 + i * 3)), 1, 2, 0x02100a);
    }
    for (let x = 0; x < LW; x += 160) fg.rect(x + 140, 0, 8, LH, 0x041a10);
    fg.rect(0, 304, LW, 16, 0x020c08);
    for (let x = 0; x < LW; x += 8) fg.px(x, 305, 0x39ff88);
    return { sky, mid, fg };
}

function junkyardLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x14061a, 0x3a1a2c);
    for (let y = 170; y < 230; y++) sky.rect(0, y, LW, 1, 0xffb347, Math.round(26 * Math.sin(((y - 170) / 60) * Math.PI))); // amber smog band
    const r = rng(31);
    const mid = new Img(LW, LH);
    // Scrap heaps: overlapping mounds with jagged edges.
    for (let i = 0; i < 9; i++) {
        const cx = i * 60 + Math.round(r() * 30);
        const h = 70 + Math.round(r() * 70);
        for (let x = -60; x <= 60; x++) {
            const top = LH - h * (1 - (x / 60) ** 2) + Math.round(r() * 4);
            mid.rect(((cx + x) % LW + LW) % LW, Math.round(top), 1, LH - Math.round(top), 0x241426);
        }
    }
    // Crane.
    mid.rect(330, 60, 8, 200, 0x1a0e1c);
    mid.line(334, 64, 440, 90, 0x1a0e1c, 255, 4);
    mid.line(430, 90, 430, 150, 0x2a1a2a);
    // Neon sign hung beside the crane, below the HUD band: layer rows above ~160 land
    // under the HUD's bars at the start of a run, and a flat bright block there reads as
    // a UI glitch. A framed sign with lit letters reads as a sign.
    mid.rect(380, 168, 52, 18, 0x1a0e1c);
    mid.rect(382, 170, 48, 14, 0x2a0f22);
    for (let i = 0; i < 6; i++) mid.rect(385 + i * 7 + (i > 2 ? 2 : 0), 173, 4, 8, 0xff3fa4, 220); // lit letters
    mid.line(406, 150, 406, 168, 0x2a1a2a); // hanger
    const fg = new Img(LW, LH);
    for (let i = 0; i < 6; i++) {
        const x0 = i * 90 + Math.round(r() * 20);
        for (let x = 0; x < 70; x++) {
            const top = 292 - Math.round(Math.sin((x / 70) * Math.PI) * (22 + r() * 6));
            fg.rect(x0 + x, top, 1, LH - top, 0x150a16);
        }
        fg.disc(x0 + 35, 270, 2, i % 2 ? 0xffb347 : 0xff3fa4); // hazmat lights
        fg.disc(x0 + 35, 270, 5, i % 2 ? 0xffb347 : 0xff3fa4, 60);
    }
    return { sky, mid, fg };
}

// Cyber Arena backdrops. Base dark #0A0B14; neon comes from signs and windows only.
function cybercityLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x07070f, 0x1c0c2c);
    const r = rng(51);
    // Far towers with sparse pink / cyan windows, and a low magenta haze band.
    blocks(sky, 52, { color: 0x0e0e1c, minH: 120, maxH: 260, minW: 24, maxW: 56, lit: 0x5ad8ff, litChance: 0.08, litAlpha: 140 });
    for (let y = 230; y < 290; y++) sky.rect(0, y, LW, 1, 0xff007f, Math.round(18 * Math.sin(((y - 230) / 60) * Math.PI)));
    const mid = new Img(LW, LH);
    // Alley facades: window grids, AC units, fire-escape rails, hanging cables.
    let x = 0;
    while (x < LW) {
        const bw = 60 + Math.round(r() * 50);
        const top = 40 + Math.round(r() * 60);
        mid.rect(x, top, bw, LH - top, x % 2 ? 0x141428 : 0x18162e);
        for (let wy = top + 10; wy < LH - 30; wy += 16) {
            for (let wx = x + 6; wx < x + bw - 10; wx += 14) {
                const lit = r();
                const c = lit < 0.12 ? 0xff4fa8 : lit < 0.24 ? 0x4fe6ff : lit < 0.3 ? 0xffd25a : 0x221f3a;
                mid.rect(wx, wy, 8, 9, c, lit < 0.3 ? 170 : 255);
            }
        }
        if (r() < 0.6) { // fire escape
            for (let fy = top + 30; fy < LH - 40; fy += 48) {
                mid.rect(x + 4, fy, bw - 8, 2, 0x2c2a44);
                for (let fx = x + 4; fx < x + bw - 4; fx += 6) mid.rect(fx, fy - 8, 1, 8, 0x2c2a44);
            }
        }
        mid.rect(x + bw - 18, top + 20 + Math.round(r() * 60), 14, 10, 0x2a2840); // AC unit
        x += bw + 4;
    }
    for (let i = 0; i < 5; i++) { // cables across the alley
        const x0 = i * 100;
        for (let cx = 0; cx < 100; cx++) mid.px(x0 + cx, Math.round(30 + i * 6 + Math.sin((cx / 100) * Math.PI) * 18), 0x0a0a14);
    }
    const fg = new Img(LW, LH);
    // Near alley walls, crates, bags and the wet street with neon smears.
    for (let i = 0; i < 4; i++) {
        const x0 = i * 120 + Math.round(r() * 30);
        fg.rect(x0, 262, 26, 20, 0x15131f);             // crate
        fg.rect(x0 + 2, 264, 22, 1, 0x2a2638);
        fg.disc(x0 + 46, 276, 8, 0x0f0d17);              // trash bag
        fg.px(x0 + 44, 270, 0x3a3650);
    }
    fg.rect(0, 284, LW, 36, 0x0a0b14);
    const smear = [0xff007f, 0x00f0ff, 0xffe600];
    for (let i = 0; i < 26; i++) {
        const sx = Math.round(r() * LW);
        const c = smear[i % 3];
        for (let k = 0; k < 10; k++) fg.rect(sx + ((k % 2) ? 1 : 0), 288 + k * 3, 6 - Math.floor(k / 2), 1, c, 90 - k * 8);
    }
    return { sky, mid, fg };
}

function dojoLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x0a0818, 0x1c1434);
    // Ceiling beams across the top.
    for (let y = 0; y < 40; y += 12) sky.rect(0, y, LW, 6, 0x24183a);
    for (let x = 0; x < LW; x += 80) sky.rect(x, 0, 8, 46, 0x2c1e44);
    const mid = new Img(LW, LH);
    // Shoji door panels lit from behind (pale violet), dark wooden posts between them.
    for (let x = 0; x < LW; x += 96) {
        mid.rect(x, 70, 8, LH - 70, 0x2a1a2e);                      // post
        mid.rect(x + 8, 70, 88, LH - 90, 0x3a2c5a);                 // panel back
        for (let gy = 78; gy < LH - 24; gy += 22) {
            for (let gx = x + 12; gx < x + 92; gx += 20) mid.rect(gx, gy, 17, 19, 0x8a70c0, 120);
        }
        mid.rect(x + 8, 70, 88, 3, 0x2a1a2e);
    }
    mid.rect(0, 64, LW, 8, 0x2a1a2e);                              // lintel
    const fg = new Img(LW, LH);
    // Hanging lanterns and the raised tatami edge.
    for (let i = 0; i < 4; i++) {
        const x0 = 60 + i * 120;
        fg.line(x0, 0, x0, 40, 0x140c1c);
        fg.disc(x0, 50, 9, 0x2a1626);
        fg.disc(x0, 50, 6, 0xff5aa8, 120);
        fg.rect(x0 - 6, 41, 12, 2, 0x140c1c);
    }
    fg.rect(0, 296, LW, 24, 0x1a1226);
    for (let x = 0; x < LW; x += 40) fg.rect(x, 296, 2, 24, 0x0e0a16);
    fg.rect(0, 296, LW, 2, 0x00f0ff, 120);
    return { sky, mid, fg };
}

function biolabLayers() {
    const sky = new Img(LW, LH);
    gradient(sky, 0x020606, 0x06221a);
    for (let i = 0; i < 6; i++) sky.rect(0, 20 + i * 14, LW, 4, 0x0a1a16);   // overhead pipes
    for (let x = 0; x < LW; x += 60) sky.rect(x, 0, 6, 110, 0x081812);
    const r = rng(61);
    const mid = new Img(LW, LH);
    // Specimen vats: glass tube, green fluid, bubbles, metal caps; consoles between.
    for (let x = 20; x < LW; x += 120) {
        const vx = x;
        mid.rect(vx, 120, 40, 170, 0x0c1a16);
        mid.rect(vx + 4, 140, 32, 146, 0x00ff66, 110);
        mid.rect(vx + 4, 140, 6, 146, 0x9dffc8, 70);
        for (let b = 0; b < 6; b++) mid.disc(vx + 10 + Math.round(r() * 20), 160 + Math.round(r() * 110), 1, 0xc8ffe0, 200);
        mid.rect(vx - 2, 112, 44, 10, 0x1e2e2a);
        mid.rect(vx - 2, 286, 44, 12, 0x1e2e2a);
        // Console with two screens.
        mid.rect(vx + 58, 220, 44, 70, 0x0e1c18);
        mid.rect(vx + 62, 226, 16, 12, 0x00ff66, 150);
        mid.rect(vx + 82, 226, 16, 12, 0x00f0ff, 120);
        for (let k = 0; k < 4; k++) mid.px(vx + 64 + k * 8, 250, k % 2 ? 0xffe600 : 0x00ff66);
    }
    const fg = new Img(LW, LH);
    for (let i = 0; i < 6; i++) { // hanging cables
        const x0 = i * 80 + 10;
        for (let x = 0; x < 80; x++) fg.rect(x0 + x, Math.round(14 + Math.sin((x / 80) * Math.PI) * (16 + i * 3)), 1, 2, 0x020a08);
    }
    for (let x = 0; x < LW; x += 160) fg.rect(x + 120, 0, 10, LH, 0x041410);
    fg.rect(0, 300, LW, 20, 0x030a08);
    for (let x = 0; x < LW; x += 12) fg.px(x, 301, 0x00ff66);
    return { sky, mid, fg };
}

function tile(kind) {
    const t = new Img(16, 16);
    if (kind === 'skyrail') {
        t.rect(0, 0, 16, 16, 0x1d2236);
        t.rect(0, 0, 16, 2, 0x3a4468);
        t.rect(0, 2, 16, 1, 0xff4fa3);
        for (let x = 1; x < 16; x += 5) t.rect(x, 6, 3, 1, 0x2c3350);
        t.rect(0, 15, 16, 1, 0x0b0d16);
        t.px(2, 9, 0x66e0ff); t.px(10, 12, 0x66e0ff, 160);
    } else if (kind === 'reactor') {
        t.rect(0, 0, 16, 16, 0x2a1a14);
        t.rect(0, 0, 16, 2, 0x4a2e22);
        for (let x = 0; x < 16; x += 4) t.rect(x, 3, 1, 12, 0x1a0f0b);
        t.rect(0, 8, 16, 1, 0xff7a2e, 220);
        t.px(2, 4, 0x6e4a38); t.px(13, 4, 0x6e4a38);
        t.rect(0, 15, 16, 1, 0x120806);
    } else if (kind === 'cybercity') {
        // Wet asphalt / steel grating: dark, a pink rim and two cyan glints.
        t.rect(0, 0, 16, 16, 0x15141f);
        t.rect(0, 0, 16, 2, 0x2c2a40);
        t.rect(0, 2, 16, 1, 0xff007f, 200);
        for (let x = 2; x < 16; x += 6) t.rect(x, 7, 3, 1, 0x232136);
        t.px(4, 11, 0x00f0ff, 160); t.px(12, 13, 0x00f0ff, 110);
        t.rect(0, 15, 16, 1, 0x0a0b14);
    } else if (kind === 'dojo') {
        // Tatami: pale straw weave with a dark cloth border.
        t.rect(0, 0, 16, 16, 0x8a8a52);
        for (let y = 3; y < 15; y += 2) t.rect(0, y, 16, 1, 0x767644);
        t.rect(0, 0, 16, 2, 0x2a1e30);
        t.rect(0, 2, 16, 1, 0x00f0ff, 140);
        t.rect(15, 2, 1, 14, 0x5e5e38);
        t.rect(0, 15, 16, 1, 0x2a1e30);
    } else if (kind === 'biolab') {
        // Steel grate with a green conduit.
        t.rect(0, 0, 16, 16, 0x16221e);
        t.rect(0, 0, 16, 2, 0x2e403a);
        for (let x = 1; x < 16; x += 3) t.rect(x, 3, 1, 11, 0x0c1612);
        t.rect(0, 9, 16, 1, 0x00ff66, 200);
        t.px(3, 5, 0xffe600, 180);
        t.rect(0, 15, 16, 1, 0x050a0a);
    } else if (kind === 'dataspire') {
        t.rect(0, 0, 16, 16, 0x07201a);
        t.rect(0, 0, 16, 2, 0x0f3a2c);
        t.line(1, 6, 7, 6, 0x39ff88, 200); t.line(7, 6, 7, 11, 0x39ff88, 200); t.line(7, 11, 15, 11, 0x39ff88, 200);
        t.px(1, 6, 0xb8ffd8);
        t.rect(0, 15, 16, 1, 0x02100a);
    } else {
        t.rect(0, 0, 16, 16, 0x3a2422);
        for (let x = 0; x < 16; x += 3) t.rect(x, 2, 1, 13, 0x2a1818); // corrugation
        t.rect(0, 0, 16, 2, 0x5a3a2e);
        for (let x = 0; x < 16; x += 4) t.rect(x, 12, 2, 2, (x / 4) % 2 ? 0xffb347 : 0x1a0e0e); // hazard stripe
        t.px(5, 6, 0x6e4a3a); t.px(11, 8, 0x241414);
        t.rect(0, 15, 16, 1, 0x150a0a);
    }
    return t;
}

/** Destructible scrap cover (Junkyard): a 32x32 junk pile, outlined like the heroes. */
function scrapCover() {
    const img = new Img(32, 32);
    const r = rng(41);
    for (let i = 0; i < 9; i++) {
        const w = 6 + Math.round(r() * 9);
        const h = 4 + Math.round(r() * 6);
        img.rect(Math.round(r() * (32 - w)), 31 - h - Math.round(r() * 14), w, h, [0x4a2e2a, 0x3a2a3a, 0x5a4030, 0x2e2230][i % 4]);
    }
    img.rect(2, 26, 28, 6, 0x3a2422);
    for (let x = 3; x < 29; x += 6) img.rect(x, 28, 3, 2, 0xffb347);
    img.outline(OUTLINE);
    return img;
}

// ---------------------------------------------------------------- write + verify

const ANSIMUZ = join(ROOT, 'tmp/street/cyberpunk-street-files/Assets/city skyline/Layers');
const CYBER_ARENAS = { cybercity: cybercityLayers, dojo: dojoLayers, biolab: biolabLayers };
const TILED = ['skyrail', 'reactor', 'dataspire', 'junkyard', ...Object.keys(CYBER_ARENAS)];

function files() {
    const out = [];
    for (const [id, def] of Object.entries(HEROES)) out.push([join(CHAR_DIR, `${id}.png`), () => heroSheet(def)]);
    const gen = { reactor: reactorLayers, dataspire: dataspireLayers, junkyard: junkyardLayers, ...CYBER_ARENAS };
    for (const [id, make] of Object.entries(gen)) {
        let layers = null;
        for (const part of ['sky', 'mid', 'fg']) out.push([join(ARENA_DIR, `${id}_${part}.png`), () => { layers = layers || make(); return layers[part]; }]);
    }
    for (const id of TILED) out.push([join(ARENA_DIR, `${id}_tiles.png`), () => tile(id)]);
    out.push([join(ARENA_DIR, 'junkyard_scrap.png'), scrapCover]);
    return out;
}

/** Every file the game loads from public/assets (the verify list). */
export const ALL_FILES = [
    ...Object.keys(HEROES).map((id) => `characters/${id}.png`),
    ...TILED.flatMap((id) => ['sky', 'mid', 'fg', 'tiles'].map((p) => `arenas/${id}_${p}.png`)),
    'arenas/junkyard_scrap.png',
];

function verify() {
    let bad = 0;
    for (const rel of ALL_FILES) {
        const path = join(ROOT, 'public/assets', rel);
        try {
            const { w, h } = readPng(readFileSync(path));
            const isSheet = rel.startsWith('characters/');
            if (isSheet && (w % FRAME || h % FRAME || w / FRAME !== COLS || h / FRAME !== CHAR_ROWS.length)) throw new Error(`sheet is ${w}x${h}`);
            console.log(`ok  ${rel}  ${w}x${h}`);
        } catch (e) {
            bad++;
            console.log(`BAD ${rel}  ${e.message}`);
        }
    }
    if (bad) { console.error(`${bad} file(s) failed`); process.exit(1); }
}

if (!process.argv.includes('--verify')) {
    mkdirSync(CHAR_DIR, { recursive: true });
    mkdirSync(ARENA_DIR, { recursive: true });
    for (const [path, make] of files()) writeFileSync(path, encodePng(make()));
    // Skyrail: ansimuz City Skyline (CC0) when the downloaded pack is in tmp/; the
    // committed copies stay otherwise.
    const map = { sky: 'back.png', mid: 'buildings.png', fg: 'front.png' };
    for (const [part, src] of Object.entries(map)) {
        const from = join(ANSIMUZ, src);
        const to = join(ARENA_DIR, `skyrail_${part}.png`);
        if (existsSync(from)) copyFileSync(from, to);
        else if (!existsSync(to)) throw new Error(`missing ${to}: download the CC0 pack into tmp/ first (see CREDITS.md)`);
    }
}
verify();
