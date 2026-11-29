// Procedural cyberpunk pixel art for Neon Sovereign. Every sprite is drawn pixel by pixel
// into a grid, given a dark outline and a 1 px neon glow, then written into a Phaser
// CanvasTexture as a horizontal strip of frames (frame names 0..n-1, so
// anims.generateFrameNumbers works). No image files, no network.
//
//   PixelArtFactory.use(scene.textures)
//   PixelArtFactory.generatePlayer('katana' | 'twin' | 'odachi' | 'spear', hero)  (64 x 64)
//   PixelArtFactory.generateWeaponIcons()  -> 'weapon-<style id>'
//   PixelArtFactory.generateEnemy('rusher' | 'shooter' | 'shielded' | 'stalker' | 'sniper' | 'swarm' | 'brute' | 'splitter')
//   PixelArtFactory.generateBoss('chrono_enforcer' | 'volt_behemoth' | 'crimson_samurai')
//   PixelArtFactory.generateBackgroundLayers()  -> ['bg-skyline', 'bg-bridges', 'bg-near', 'bg-floor']
//
// Sprites face right; the game flips them (flipX) toward their target.

import { createRng as rng } from './Rng.js';
import { HERO_KITS } from '../data/sovereignHeroes.js';

export const PALETTE = {
    bgDeep: '#0a0a1a', bgMid: '#141430', silhouette: '#1a1a3e', silhouetteLight: '#2a2a5e',
    neonCyan: '#00f0ff', neonPink: '#ff2a6d', neonYellow: '#ffe14a', neonPurple: '#b14dff',
    skin: '#ffd9c2', shadow: '#08081a', blade: '#e8f6ff',
    // Hero accents and the rail-spear shaft. Pure white is reserved for the Dash-Slash smear core.
    neonAqua: '#00ffff', neonMagenta: '#ff00ff', neonAmber: '#ffaa00', neonEmerald: '#2bffb0', neonViolet: '#9900ff', white: '#ffffff',
};
const P = PALETTE;

/** Katana style ids (save data) -> pixel-art style names. */
export const STYLE_ART = { neon_katana: 'katana', twin_daggers: 'twin', heavy_odachi: 'odachi', rail_spear: 'spear' };
export const PLAYER_STYLES = ['katana', 'twin', 'odachi', 'spear'];
/** Player frame size (px); drawn at scale 1. */
export const PLAYER_FRAME = 64;
/** Animation name -> frame count. */
export const PLAYER_ANIMS = { idle: 4, run: 6, slash: 4, 'dash-slash': 4, parry: 2, hit: 3, death: 3 };
/**
 * Texture / animation key of a player animation for a weapon style and hero. KAIRO keeps the
 * original keys ('player-idle', 'player-idle-twin'); other heroes add a suffix ('player-idle-vex',
 * 'player-idle-twin-nyx').
 */
export const playerKey = (anim, style = 'katana', hero = 'kairo') =>
    `player-${anim}${style === 'katana' ? '' : `-${style}`}${hero === 'kairo' ? '' : `-${hero}`}`;

// ----- Pixel grid -----

const rgbCache = new Map();
function rgb(hex) {
    let c = rgbCache.get(hex);
    if (!c) {
        const n = parseInt(hex.slice(1), 16);
        c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
        rgbCache.set(hex, c);
    }
    return c;
}
/** Linear mix of two palette colours (shading only; the inputs always come from PALETTE). */
function mix(a, b, t) {
    const x = rgb(a);
    const y = rgb(b);
    return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}
const rad = (deg) => (deg * Math.PI) / 180;

class Grid {
    constructor(w, h) {
        this.w = w;
        this.h = h;
        const n = w * h;
        this.rgba = new Uint8ClampedArray(n * 4);
        this.solid = new Uint8Array(n);
        this.emit = new Uint8Array(n);
    }

    /** o.emit: neon (gets a glow), o.a: alpha, o.solid=false: no outline (glass, glow). */
    set(x, y, hex, o = {}) {
        x = Math.round(x);
        y = Math.round(y);
        if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
        const i = y * this.w + x;
        const [r, g, b] = rgb(hex);
        this.rgba.set([r, g, b, o.a ?? 255], i * 4);
        this.solid[i] = o.solid === false ? 0 : 1;
        this.emit[i] = o.emit ? 1 : 0;
    }

    rect(x, y, w, h, hex, o) {
        for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, hex, o);
    }

    line(x0, y0, x1, y1, hex, o, thick = 1) {
        x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
        const dx = Math.abs(x1 - x0);
        const dy = -Math.abs(y1 - y0);
        const sx = x0 < x1 ? 1 : -1;
        const sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        for (;;) {
            this.set(x0, y0, hex, o);
            if (thick > 1) { this.set(x0 + 1, y0, hex, o); this.set(x0, y0 + 1, hex, o); }
            if (x0 === x1 && y0 === y1) break;
            const e2 = 2 * err;
            if (e2 >= dy) { err += dy; x0 += sx; }
            if (e2 <= dx) { err += dx; y0 += sy; }
        }
    }

    /** A line from (x, y) along `deg` (0 = right, -90 = up) of length len. Returns the end point. */
    ray(x, y, deg, len, hex, o, thick = 1) {
        const ex = x + Math.cos(rad(deg)) * len;
        const ey = y + Math.sin(rad(deg)) * len;
        this.line(x, y, ex, ey, hex, o, thick);
        return { x: ex, y: ey };
    }

    ellipse(cx, cy, rx, ry, hex, o) {
        for (let y = -ry; y <= ry; y++) {
            for (let x = -rx; x <= rx; x++) {
                if ((x * x) / (rx * rx + 0.6) + (y * y) / (ry * ry + 0.6) <= 1) this.set(cx + x, cy + y, hex, o);
            }
        }
    }

    disc(cx, cy, r, hex, o) { this.ellipse(cx, cy, r, r, hex, o); }

    /** Arc band (smears): radii r0..r1, angles a0..a1 degrees. */
    arc(cx, cy, r0, r1, a0, a1, hex, o) {
        for (let y = -r1; y <= r1; y++) {
            for (let x = -r1; x <= r1; x++) {
                const d = Math.hypot(x, y);
                const a = (Math.atan2(y, x) * 180) / Math.PI;
                if (d >= r0 && d <= r1 + 0.4 && a >= a0 && a <= a1) this.set(cx + x, cy + y, hex, o);
            }
        }
    }

    /** Recolours every solid, non-neon pixel toward `hex` (hit flash). */
    tintSolids(hex, t) {
        const [r, g, b] = rgb(hex);
        for (let i = 0; i < this.solid.length; i++) {
            if (!this.solid[i] || this.emit[i]) continue;
            const k = i * 4;
            this.rgba[k] += (r - this.rgba[k]) * t;
            this.rgba[k + 1] += (g - this.rgba[k + 1]) * t;
            this.rgba[k + 2] += (b - this.rgba[k + 2]) * t;
        }
    }

    /** Empty pixels next to neon get a soft glow; next to anything solid, a dark outline. */
    finish(outline = true) {
        const { w, h } = this;
        const src = new Uint8ClampedArray(this.rgba);
        const solid = new Uint8Array(this.solid);
        const emit = new Uint8Array(this.emit);
        const filled = (i) => src[i * 4 + 3] > 0;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (filled(i)) continue;
                let glow = -1;
                let edge = false;
                for (let dy = -1; dy <= 1; dy++) {
                    for (let dx = -1; dx <= 1; dx++) {
                        const nx = x + dx;
                        const ny = y + dy;
                        if (nx < 0 || ny < 0 || nx >= w || ny >= h || (!dx && !dy)) continue;
                        const j = ny * w + nx;
                        if (emit[j]) glow = j;
                        else if (solid[j] && (!dx || !dy)) edge = true;
                    }
                }
                if (glow >= 0) {
                    this.rgba.set([src[glow * 4], src[glow * 4 + 1], src[glow * 4 + 2], 90], i * 4);
                } else if (edge && outline) {
                    this.rgba.set([...rgb(P.shadow), 255], i * 4);
                }
            }
        }
        return this;
    }

    /** Neon rim: empty pixels touching the sprite (4-way) get `hex`, so it pops off the dark floor. */
    rim(hex, a = 210) {
        const { w, h } = this;
        const filled = (x, y) => x >= 0 && y >= 0 && x < w && y < h && this.rgba[(y * w + x) * 4 + 3] > 120;
        const [r, g, b] = rgb(hex);
        const out = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                if (filled(x, y)) continue;
                if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) out.push((y * w + x) * 4);
            }
        }
        for (const k of out) this.rgba.set([r, g, b, a], k);
        return this;
    }

    /** Top-left light: solid, non-neon pixels with an empty pixel above or to the left take `hex`. */
    rimLight(hex, t = 0.55) {
        const { w, h } = this;
        const empty = (x, y) => x < 0 || y < 0 || this.rgba[(y * w + x) * 4 + 3] < 120;
        const [r, g, b] = rgb(hex);
        const lit = [];
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = y * w + x;
                if (!this.solid[i] || this.emit[i] || this.rgba[i * 4 + 3] < 120) continue;
                if (empty(x, y - 1) || empty(x - 1, y)) lit.push(i * 4);
            }
        }
        for (const k of lit) {
            this.rgba[k] += (r - this.rgba[k]) * t;
            this.rgba[k + 1] += (g - this.rgba[k + 1]) * t;
            this.rgba[k + 2] += (b - this.rgba[k + 2]) * t;
        }
        return this;
    }

    blit(img, ox) {
        for (let y = 0; y < this.h; y++) {
            const row = (y * img.width + ox) * 4;
            img.data.set(this.rgba.subarray(y * this.w * 4, (y + 1) * this.w * 4), row);
        }
    }
}

const NEON = { emit: true };
const GLASS = (a) => ({ emit: true, solid: false, a });

// ----- Player heroes (64 x 64, drawn at scale 1: the same 64 px on screen as the old 32 px at 2x) -----
//
// One rig, four silhouettes (hero) x four weapons. Light comes from the top-left: no full dark
// outline, instead solid edges that face up or left get a rim of the hero accent (Grid.rimLight).
// Pure #ffffff appears only in the Dash-Slash: the visor flares white in every Dash-Slash frame
// (the head does not move during the dash, so per hero that brightest pixel sits in the same
// cell with the same RGBA in all its frames) and the smear frame adds a white core.

/** Hero silhouettes (data/sovereignHeroes.js `silhouette`). */
const HERO_ART = {
    // glint: visor flare cell (offset from the head centre) lit pure white in every Dash-Slash frame.
    kairo: { accent: P.neonAqua, head: 'kasa', body: 'haori', legs: 'hakama', trail: 'scarf', glint: [3, 1] },
    vex: { accent: P.neonMagenta, head: 'hood', body: 'sleek', legs: 'slim', trail: 'hoodtail', glint: [3, 0] },
    titan09: { accent: P.neonAmber, head: 'helm', body: 'plate', legs: 'boots', trail: 'none', glint: [1, -1] },
    nyx: { accent: P.neonEmerald, accent2: P.neonCyan, head: 'cowl', body: 'cloak', legs: 'cloak', trail: 'hem', glint: [2, 0] },
};
export const HERO_IDS = Object.keys(HERO_ART);

/** Weapon art per style (STYLE_ART names). */
const STYLE_DEF = {
    katana: { tint: P.neonCyan, len: 26, thick: 1, stance: 0, twin: false },
    twin: { tint: P.neonPink, len: 13, thick: 1, stance: 0, twin: true },
    odachi: { tint: P.neonPurple, len: 38, thick: 2, stance: 3, twin: false },
    spear: { tint: P.neonCyan, shaft: P.neonViolet, len: 46, thick: 1, stance: 2, spear: true },
};

function playerPose(anim, f) {
    switch (anim) {
        case 'idle': return { bob: [0, 0, 1, 1][f], lean: 0, step: -1, arm: 35, scarf: f, visor: f % 2 };
        case 'run': return { bob: [0, 1, 1, 0, 1, 1][f], lean: 2, step: f, arm: 25, scarf: f * 2 + 3, run: true };
        case 'slash': return { bob: 0, lean: 1, step: -1, arm: [-125, -70, 35, 70][f], scarf: f, smear: f === 2 };
        case 'dash-slash': return { bob: 1, lean: 4, step: 2, arm: [-20, 10, 30, 45][f], scarf: 8, run: true, dashSmear: f === 1, streak: f < 3, glint: true };
        case 'parry': return { bob: 0, lean: 0, step: -1, arm: -90, scarf: 1, guard: true, flash: f === 1 };
        case 'hit': return { bob: 1, lean: [-3, -2, -1][f], step: -1, arm: 110, scarf: 5, white: f === 0 ? 0.85 : 0 };
        case 'death': return { death: f };
        default: return { bob: 0, lean: 0, step: -1, arm: 35, scarf: 0 };
    }
}

const TONE = { hi: P.silhouetteLight, mid: mix(P.silhouette, P.silhouetteLight, 0.5), lo: P.silhouette, deep: P.shadow };

/** A limb `w` px thick (parallel lines). */
function limb(g, x0, y0, x1, y1, col, w) {
    for (let i = 0; i < w; i++) g.line(x0 + i, y0, x1 + i, y1, col);
}

/** Polygon fill (even-odd scanline) for cloaks, hats and plates. */
function poly(g, pts, col, o) {
    const ys = pts.map((p) => p.y);
    for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
        const xs = [];
        for (let i = 0; i < pts.length; i++) {
            const a = pts[i];
            const b = pts[(i + 1) % pts.length];
            if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
        }
        xs.sort((m, n) => m - n);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.round(xs[k]); x <= Math.round(xs[k + 1]); x++) g.set(x, y, col, o);
    }
}

/** Blade (or spear) from the hand along `deg`: hilt + tsuba behind, edge highlight, weapon-tint tip. */
function drawWeapon(g, s, hx, hy, deg) {
    if (s.spear) {
        g.ray(hx, hy, deg + 180, 12, s.shaft, {}, 2);                    // butt of the shaft
        const neck = g.ray(hx, hy, deg, s.len - 10, s.shaft, {}, 2);
        g.ray(neck.x, neck.y, deg, 10, s.tint, NEON, 2);                   // plasma tip
        g.set(neck.x, neck.y, P.blade, NEON);
        return neck;
    }
    g.ray(hx, hy, deg + 180, 5, P.shadow, {}, 2);                          // grip
    const gx = Math.cos(rad(deg + 90)) * 2;
    const gy = Math.sin(rad(deg + 90)) * 2;
    g.line(hx - gx, hy - gy, hx + gx, hy + gy, P.neonYellow);              // tsuba
    const end = g.ray(hx, hy, deg, s.len, P.blade, NEON, s.thick);
    const edge = s.glow ? mix(mix(P.blade, s.tint, 0.5), s.glow, 0.5) : mix(P.blade, s.tint, 0.5); // hero kit weapon glow
    g.ray(hx + Math.cos(rad(deg - 90)), hy + Math.sin(rad(deg - 90)), deg, s.len - 3, edge, NEON); // edge
    g.set(end.x, end.y, s.tint, NEON);
    return end;
}

function drawLegs(g, h, s, p, hipX, hipY) {
    const legs = [0, 1].map((k) => {
        if (p.step < 0) return { x: hipX + (k ? 9 + s.stance * 2 : -9 - s.stance * 2), knee: hipX + (k ? 8 : -4), lift: 0 };
        const ph = ((p.step + k * 3) / 6) * Math.PI * 2;
        const x = hipX + 2 + Math.round(Math.sin(ph) * 9);
        return { x, knee: Math.round((hipX + x) / 2 + 2), lift: Math.max(0, Math.round(Math.cos(ph) * 4)) };
    });
    if (h.legs === 'cloak') {
        // Cloak drape hides the legs; only boot tips show under the hem.
        legs.forEach((leg) => g.rect(leg.x - 2, 59 - leg.lift, 5, 2, TONE.deep));
        return;
    }
    const w = h.legs === 'boots' ? 5 : h.legs === 'slim' ? 3 : 4;
    legs.forEach((leg, k) => {
        const col = k ? TONE.hi : TONE.lo;   // back leg in shadow
        const kneeY = hipY + 10;
        limb(g, hipX - 2 + k * 3, hipY, leg.knee, kneeY, col, w);
        limb(g, leg.knee, kneeY, leg.x, 58 - leg.lift, k ? TONE.mid : TONE.lo, w - 1);
        if (h.legs === 'boots') {
            g.rect(leg.x - 2, 56 - leg.lift, 8, 4, TONE.mid);
            g.rect(leg.x - 1, 57 - leg.lift, 6, 1, h.accent, NEON);
        } else g.rect(leg.x - 1, 59 - leg.lift, w + 2, 2, TONE.deep);
    });
    if (h.legs === 'hakama') {
        // Wide hakama skirt over the thighs, two tones.
        poly(g, [{ x: hipX - 6, y: hipY - 1 }, { x: hipX + 8, y: hipY - 1 }, { x: hipX + 12, y: hipY + 11 }, { x: hipX - 10, y: hipY + 11 }], TONE.lo);
        poly(g, [{ x: hipX, y: hipY - 1 }, { x: hipX + 8, y: hipY - 1 }, { x: hipX + 12, y: hipY + 11 }, { x: hipX + 2, y: hipY + 11 }], TONE.mid);
    }
}

function drawTrail(g, h, p, x, y, L) {
    if (h.trail === 'scarf') {
        // Multi-segment scarf: every segment sways on its own phase, accent near the neck.
        for (let i = 0; i < 14; i++) {
            const sx = x - i * 2 + L;
            const sy = y + Math.round(Math.sin((i + p.scarf) * 0.8) * (i / 4)) + (p.run ? 0 : Math.round(i / 3));
            const col = i < 3 ? h.accent : mix(h.accent, P.neonPurple, i / 16);
            g.rect(sx, sy, 2, 2, col, NEON);
        }
    } else if (h.trail === 'hoodtail') {
        for (let i = 0; i < 10; i++) {
            const sx = x - 2 - i * 2 + L;
            const sy = y - 4 + Math.round(Math.sin((i + p.scarf) * 0.9) * (i / 5)) + (p.run ? 0 : i);
            g.rect(sx, sy, 2, i < 6 ? 2 : 1, i < 8 ? TONE.lo : h.accent, i < 8 ? {} : NEON);
        }
    }
}

function drawTorso(g, h, p, hipX, hipY, bob, L) {
    const tx = hipX - 6 + Math.round(L / 2);
    const ty = 22 + bob;
    if (h.body === 'cloak') {
        // Full cloak from the shoulders to the shins, hem fluttering; at most 8 px out from the body.
        const flutter = Math.round(Math.sin(p.scarf * 0.9) * 2);
        poly(g, [{ x: tx + 1, y: ty - 1 }, { x: tx + 12, y: ty - 1 }, { x: tx + 17, y: 57 }, { x: tx - 6 + flutter, y: 57 + (flutter & 1) }], TONE.lo);
        poly(g, [{ x: tx + 6, y: ty }, { x: tx + 12, y: ty }, { x: tx + 17, y: 57 }, { x: tx + 7, y: 57 }], TONE.mid);
        g.line(tx + 7, ty + 2, tx + 9, 56, TONE.hi);
        g.line(tx - 5 + flutter, 56, tx + 16, 56, h.accent, NEON);           // glowing hem
        return { tx, ty, tw: 13, shX: tx + 11, shY: ty + 3 };
    }
    const tw = h.body === 'plate' ? 15 : h.body === 'sleek' ? 10 : 13;
    // Three tones: shadowed back panel, mid body, lit front panel.
    g.rect(tx, ty, tw, 19, TONE.mid);
    g.rect(tx, ty, 3, 19, TONE.lo);
    g.rect(tx + tw - 4, ty + 2, 4, 15, TONE.hi);
    if (h.body === 'haori') {
        // Layered haori: outer coat tails past the hips, crossed collar in the accent.
        g.rect(tx - 3, ty + 12, 4, 12, TONE.lo);
        g.rect(tx + tw - 2, ty + 14, 3, 8, TONE.mid);
        g.line(tx + 3, ty + 1, tx + tw - 2, ty + 10, h.accent, NEON);
        g.line(tx + tw - 3, ty + 1, tx + 6, ty + 8, mix(h.accent, P.silhouetteLight, 0.5));
        g.rect(tx, ty + 15, tw, 2, TONE.deep);                                 // obi
    } else if (h.body === 'sleek') {
        g.line(tx - 2, ty, tx + tw + 2, ty - 2, TONE.hi);                       // sharp shoulder line
        g.line(tx + 2, ty + 4, tx + 2, ty + 17, h.accent, NEON);
    } else if (h.body === 'plate') {
        // Pauldrons: 5 px past the torso on each side.
        g.ellipse(tx - 2, ty + 2, 5, 4, TONE.mid);
        g.ellipse(tx + tw + 2, ty + 2, 5, 4, TONE.hi);
        g.set(tx + tw + 2, ty + 1, h.accent, NEON);
        g.set(tx - 2, ty + 1, h.accent, NEON);
        g.rect(tx + 2, ty + 7, tw - 4, 2, h.accent, NEON);                     // chest bar
    }
    return { tx, ty, tw, shX: tx + tw - 2, shY: ty + 3 };
}

function drawHead(g, h, p, hx, hy) {
    const visor = p.visor ? mix(h.accent, P.blade, 0.4) : h.accent;
    if (h.head === 'kasa') {
        g.rect(hx - 4, hy - 2, 9, 8, TONE.lo);                                 // face under the hat
        g.rect(hx + 1, hy + 1, 5, 2, visor, NEON);                             // visor slit
        // Conical cyber-kasa, brim 26 px wide, three tones.
        for (let r = 0; r < 8; r++) {
            const half = 2 + Math.round(r * 1.6);
            g.rect(hx - half, hy - 10 + r, half * 2 + 1, 1, r < 3 ? TONE.hi : r < 6 ? TONE.mid : TONE.lo);
        }
        g.line(hx - 13, hy - 2, hx + 13, hy - 2, mix(h.accent, P.silhouetteLight, 0.6)); // brim edge
    } else if (h.head === 'hood') {
        g.disc(hx, hy, 6, TONE.lo);
        g.ellipse(hx - 2, hy - 3, 5, 4, TONE.mid);
        g.line(hx - 5, hy - 6, hx - 10, hy - 2, TONE.lo);                      // hood point
        g.rect(hx + 1, hy, 5, 2, visor, NEON);
        g.rect(hx + 2, hy + 2, 3, 1, mix(visor, P.silhouette, 0.4), NEON);
    } else if (h.head === 'helm') {
        g.rect(hx - 6, hy - 7, 12, 12, TONE.mid);
        g.rect(hx - 6, hy - 7, 12, 3, TONE.hi);
        g.rect(hx - 6, hy - 4, 3, 9, TONE.lo);
        g.rect(hx - 4, hy - 1, 11, 2, visor, NEON);                            // visor bar
        g.rect(hx - 2, hy + 4, 8, 2, TONE.lo);                                 // chin guard
    } else {
        g.disc(hx, hy, 6, TONE.lo);
        g.ellipse(hx - 1, hy - 2, 5, 5, TONE.mid);
        g.rect(hx + 1, hy, 3, 1, visor, NEON);                                 // split visor:
        g.rect(hx + 4, hy, 3, 1, h.accent2 || h.accent, NEON);                 // emerald | cyan
    }
}

function drawHero(g, heroId, style, anim, f) {
    const h = HERO_ART[heroId];
    const s = { ...STYLE_DEF[style], glow: `#${HERO_KITS[heroId].palette.weaponGlow.toString(16).padStart(6, '0')}` };
    const p = playerPose(anim, f);
    if (p.death !== undefined) return drawHeroDeath(g, h, s, p.death);
    const bob = p.bob * 2;
    const L = p.lean * 2;
    const hipX = 30 + Math.round(L / 2);
    const hipY = 40 + bob;
    drawTrail(g, h, p, hipX - 2, 25 + bob, L);
    drawLegs(g, h, s, p, hipX, hipY);
    const t = drawTorso(g, h, p, hipX, hipY, bob, L);
    const hx = hipX + 2 + L;
    const hy = 15 + bob;
    drawHead(g, h, p, hx, hy);
    // Blade arm forward (weight on the back leg in the stance).
    const hand = { x: t.shX + Math.cos(rad(p.arm)) * 7, y: t.shY + Math.sin(rad(p.arm)) * 7 + 1 };
    limb(g, t.shX, t.shY, hand.x, hand.y, TONE.lo, 3);
    g.rect(hand.x - 1, hand.y - 1, 3, 3, P.skin);
    if (p.guard) {
        drawWeapon(g, s, hx + 6, 44 + bob, -90);
        if (s.twin) drawWeapon(g, s, hx + 10, 44 + bob, -70);
    } else {
        drawWeapon(g, s, hand.x, hand.y, p.arm);
        if (s.twin) drawWeapon(g, s, t.tx, 34 + bob, 180 - p.arm);
    }
    if (p.smear) {
        g.arc(t.shX, t.shY, s.len - 4, s.len + 4, -125, 70, P.blade, GLASS(230));
        g.arc(t.shX, t.shY, s.len + 4, s.len + 6, -125, 70, s.tint, GLASS(220));
    }
    if (p.dashSmear) {
        // The brightest frame in the game: a full-width blade smear, a pure white core, speed streaks.
        g.ellipse(34, 32, 30, 20, P.blade, GLASS(255));
        g.ellipse(36, 32, 16, 8, P.white, GLASS(255));
        g.arc(28, 34, 18, 30, -70, 70, s.tint, GLASS(255));
        for (let y = 12; y < 56; y += 4) g.line(0, y, 12 + (y % 12), y, s.tint, GLASS(230));
    } else if (p.streak) {
        for (let y = 20; y < 52; y += 6) g.line(0, y, 8 + (y % 10), y, s.tint, GLASS(160));
    }
    if (p.flash) {
        g.line(hx + 6, 8 + bob, hx + 6, 40 + bob, P.blade, GLASS(255));
        g.line(hx - 6, 24 + bob, hx + 18, 24 + bob, P.blade, GLASS(255));
        for (const [dx, dy] of [[-8, -8], [8, -8], [-8, 8], [8, 8]]) g.set(hx + 6 + dx, 24 + bob + dy, s.tint, NEON);
    }
    g.finish(false);
    g.rimLight(h.accent);
    if (p.white) g.tintSolids('#ffffff', p.white);
    if (p.glint) {
        // Drawn last (over the smear): the Dash-Slash's brightest pixel, fixed per hero.
        const [gx, gy] = h.glint;
        g.set(hx + gx, hy + gy, P.white, NEON);
        g.set(hx + gx + 1, hy + gy, P.white, NEON);
    }
}

function drawHeroDeath(g, h, s, f) {
    if (f < 2) {
        const drop = f ? 10 : 4;
        limb(g, 26, 44 + drop, 22, 60, TONE.lo, 4);
        limb(g, 34, 44 + drop, 40, 60, TONE.hi, 4);
        g.rect(24 - f * 4, 26 + drop, 13, 18 - drop / 2, TONE.mid);
        g.disc(28 - f * 6, 20 + drop, 6, TONE.lo);
        g.rect(30 - f * 6, 19 + drop, 4, 2, h.accent, NEON);
        g.ray(38, 40 + drop, 40 + f * 30, s.len, s.spear ? s.shaft : P.blade, NEON);
    } else {
        g.rect(12, 52, 28, 8, TONE.mid);    // lying body
        g.rect(8, 56, 8, 4, TONE.lo);       // legs
        g.disc(44, 55, 6, TONE.lo);
        g.rect(44, 53, 4, 2, h.accent, NEON);
        g.line(48, 61, 48 + s.len, 61, s.spear ? s.shaft : P.blade, NEON); // dropped weapon
        g.line(12, 50, 36, 50, h.accent, GLASS(200)); // fading trim
    }
    g.finish(false);
    g.rimLight(h.accent);
}

/** Armory thumbnail of a weapon: the weapon laid diagonally across 64 x 64. */
function drawWeaponIcon(g, style) {
    const s = STYLE_DEF[style];
    const len = Math.min(s.len, 40);
    const k = s.spear ? 1 : len / s.len;
    const t = { ...s, len: Math.round(s.len * k) };
    if (s.twin) {
        drawWeapon(g, t, 18, 46, -45);
        drawWeapon(g, t, 30, 52, -45);
    } else drawWeapon(g, s.spear ? { ...s, len: 48 } : t, s.spear ? 12 : 14, s.spear ? 54 : 50, -45);
    g.finish();
}

// ----- Enemies (32 x 32) -----

function drawRusher(g, anim, f) {
    const lunge = anim === 'lunge';
    const stretch = lunge ? [1, 3, 2][f] : 0;
    const bob = lunge ? 0 : [0, 1, 0, 1][f];
    // Three scuttling legs per side.
    for (let k = 0; k < 3; k++) {
        const ph = lunge ? 0 : Math.sin(((f + k * 1.3) / 4) * Math.PI * 2);
        const x = 10 + k * 4 + stretch;
        g.line(x, 22 + bob, x - 2 + Math.round(ph * 2), 29, P.silhouette, {});
        g.set(x - 2 + Math.round(ph * 2), 30, P.neonPink, NEON);
    }
    // Hunched carapace.
    g.ellipse(14 + stretch, 19 + bob, 7 + stretch, 5 - (lunge ? 1 : 0), P.silhouette);
    g.line(9 + stretch, 15 + bob, 19 + stretch, 15 + bob, P.silhouetteLight);
    for (let k = 0; k < 3; k++) g.set(10 + k * 4 + stretch, 16 + bob, P.neonPink, NEON); // spine lights
    // Low head with one red eye.
    g.disc(22 + stretch, 19 + bob, 2, P.silhouetteLight);
    g.set(23 + stretch, 19 + bob, P.neonPink, NEON);
    // Blade arms.
    const reach = lunge ? 9 : 5;
    g.line(19 + stretch, 21 + bob, 21 + stretch + reach, 22 + bob - (lunge ? 1 : 0), P.neonPink, NEON);
    g.line(18 + stretch, 23 + bob, 19 + stretch + reach, 26 + bob - (lunge ? 2 : 0), P.blade, NEON);
    if (lunge) for (let y = 15; y < 26; y += 3) g.line(0, y, 3 + stretch * 2, y, P.neonPink, GLASS(140));
    g.finish();
}

function drawShooter(g, anim, f) {
    const fire = anim === 'fire';
    const bob = fire ? 0 : [0, -1, -1, 0][f];
    // Thruster flame instead of legs.
    const flame = fire ? 2 : [3, 4, 2, 3][f];
    g.line(15, 24 + bob, 15, 24 + bob + flame, P.neonPurple, NEON);
    g.line(17, 24 + bob, 17, 24 + bob + flame - 1, P.neonCyan, NEON);
    // Slim torso and a pelvis plate.
    g.rect(13, 13 + bob, 6, 9, P.silhouetteLight);
    g.rect(12, 21 + bob, 8, 3, P.silhouette);
    g.line(13, 17 + bob, 18, 17 + bob, P.neonPurple, NEON);
    // Head with a wide visor.
    g.rect(13, 6 + bob, 6, 6, P.silhouette);
    g.rect(14, 8 + bob, 6, 2, P.neonPurple, NEON);
    // Shoulder cannon.
    g.rect(17, 10 + bob, 9, 3, P.silhouetteLight);
    g.rect(25, 10 + bob, 2, 3, P.shadow);
    if (fire && f === 0) g.set(27, 11 + bob, P.neonYellow, NEON);
    if (fire && f === 1) {
        g.line(27, 11, 31, 11, P.blade, NEON);
        g.line(28, 8, 30, 14, P.neonYellow, NEON);
        g.line(28, 14, 30, 8, P.neonYellow, NEON);
    }
    g.finish();
}

function drawShielded(g, f) {
    const bob = [0, 1, 0, 1][f];
    const step = [0, 2, 0, -2][f];
    g.rect(10 + step, 24 + bob, 4, 6 - bob, P.silhouette);
    g.rect(18 - step, 24 + bob, 4, 6 - bob, P.silhouette);
    g.rect(9 + step, 29, 6, 2, P.shadow);
    g.rect(17 - step, 29, 6, 2, P.shadow);
    // Bulky torso and pauldrons.
    g.rect(8, 11 + bob, 16, 14, P.silhouetteLight);
    g.rect(5, 10 + bob, 5, 6, P.silhouette);
    g.rect(22, 10 + bob, 5, 6, P.silhouette);
    g.rect(11, 15 + bob, 10, 2, P.neonYellow, NEON);
    g.rect(5, 16 + bob, 4, 8, P.silhouette); // heavy fists
    g.rect(23, 16 + bob, 4, 8, P.silhouette);
    // Small sunk head with a yellow slit.
    g.rect(13, 6 + bob, 6, 5, P.silhouette);
    g.rect(15, 8 + bob, 4, 1, P.neonYellow, NEON);
    g.finish();
}

function hexPoints(cx, cy, r) {
    return Array.from({ length: 6 }, (_, i) => ({ x: cx + Math.cos(rad(60 * i - 90)) * r, y: cy + Math.sin(rad(60 * i - 90)) * r }));
}

function drawShield(g, f) {
    const pts = hexPoints(16, 16, 14);
    g.ellipse(16, 16, 12, 12, P.neonCyan, GLASS(f ? 40 : 55));
    for (let i = 0; i < 6; i++) {
        const a = pts[i];
        const b = pts[(i + 1) % 6];
        g.line(a.x, a.y, b.x, b.y, P.neonCyan, GLASS(f ? 190 : 230));
    }
    // Inner honeycomb cells shimmer between two patterns.
    const inner = hexPoints(16, 16, 6);
    for (let i = f; i < 6; i += 2) g.line(inner[i].x, inner[i].y, pts[i].x, pts[i].y, P.neonCyan, GLASS(140));
}

function drawShieldBreak(g, f) {
    if (f === 0) {
        g.arc(16, 16, 12, 14, -180, 180, P.blade, GLASS(220));
        g.arc(16, 16, 9, 11, -180, 180, P.neonCyan, GLASS(140));
        return;
    }
    const r = rng(7 + f);
    for (let i = 0; i < 18; i++) {
        const a = r() * Math.PI * 2;
        const d = 8 + f * 5 + r() * 4;
        const x = 16 + Math.cos(a) * d;
        const y = 16 + Math.sin(a) * d;
        g.line(x, y, x + Math.cos(a + 1) * 2, y + Math.sin(a + 1) * 2, P.neonCyan, GLASS(f === 1 ? 230 : 120));
    }
}

// ----- Bosses (64 x 64) -----

function drawChrono(g, f) {
    const cx = 32;
    const cy = 30;
    const flap = Math.sin((f / 6) * Math.PI * 2);
    // Wings: pink left, cyan right (the duality).
    for (let k = 0; k < 5; k++) {
        const lift = Math.round(flap * 4) - k * 2;
        g.line(cx - 8, cy - 2, cx - 20 - k * 2, cy - 14 + k * 5 - lift, P.neonPink, NEON);
        g.line(cx + 8, cy - 2, cx + 20 + k * 2, cy - 14 + k * 5 - lift, P.neonCyan, NEON);
    }
    // Floating robe.
    for (let y = 0; y < 18; y++) g.line(cx - 6 - y / 3, cy + 10 + y, cx + 6 + y / 3, cy + 10 + y, y % 5 === 4 ? P.silhouetteLight : P.silhouette);
    // Clockwork ring with rotating teeth and two hands.
    g.disc(cx, cy, 11, P.silhouetteLight);
    g.disc(cx, cy, 8, P.bgMid);
    for (let t = 0; t < 10; t++) {
        const a = (t / 10) * Math.PI * 2 + (f / 6) * (Math.PI / 5);
        g.rect(cx + Math.cos(a) * 12 - 1, cy + Math.sin(a) * 12 - 1, 2, 2, t % 2 ? P.neonPink : P.neonCyan, NEON);
    }
    g.ray(cx, cy, -90 + f * 60, 7, P.neonCyan, NEON);
    g.ray(cx, cy, -90 + f * 10, 5, P.neonPink, NEON);
    // Masked head with split eyes.
    g.disc(cx, cy - 17, 5, P.silhouette);
    g.set(cx - 2, cy - 17, P.neonPink, NEON);
    g.set(cx + 2, cy - 17, P.neonCyan, NEON);
    g.rect(cx - 1, cy - 24, 2, 3, P.neonYellow, NEON); // crown spike
    g.finish();
}

function drawVolt(g, anim, f) {
    const slam = anim === 'slam';
    // Treads.
    g.rect(4, 50, 56, 9, P.silhouette);
    for (let x = 4 + ((f * 3) % 6); x < 60; x += 6) g.rect(x, 51, 2, 7, P.shadow);
    g.rect(4, 49, 56, 1, P.silhouetteLight);
    // Hull and cab.
    g.rect(8, 33, 48, 16, P.silhouetteLight);
    g.rect(8, 40, 48, 2, P.neonYellow, NEON);
    g.rect(20, 21, 22, 12, P.silhouette);
    g.rect(24, 25, 14, 3, P.neonYellow, NEON); // visor slit
    // Twin coil horns with crackling arcs between them.
    for (const hx of [14, 47]) {
        g.rect(hx, 12, 4, 21, P.silhouette);
        for (let y = 14; y < 32; y += 4) g.rect(hx - 1, y, 6, 1, P.silhouetteLight);
    }
    const r = rng(100 + f + (slam ? 50 : 0));
    let px = 16;
    let py = 11;
    for (let x = 18; x <= 48; x += 3) {
        const ny = 8 + Math.round(r() * 6);
        g.line(px, py, x, ny, P.neonYellow, NEON);
        px = x;
        py = ny;
    }
    // Hammer arm: raised for slam frames 0-1, down with an impact on 2.
    const up = slam ? [-60, -80, 30, 10][f] : 20;
    const tip = g.ray(54, 36, up, 10, P.silhouette, {}, 2);
    g.rect(tip.x - 3, tip.y - 3, 7, 7, P.silhouetteLight);
    g.rect(tip.x - 1, tip.y - 1, 3, 3, P.neonYellow, NEON);
    if (slam && f === 2) {
        for (let k = 0; k < 7; k++) g.ray(tip.x, 60, -150 + k * 20, 6 + (k % 3) * 2, P.neonYellow, NEON);
    }
    g.finish();
}

function drawSamurai(g, anim, f) {
    const iai = anim === 'iai';
    const sway = iai ? 0 : [0, 1, 1, 0][f];
    const crouch = iai ? [3, 1, 0, 0][f] : 0;
    // Cape fluttering behind.
    for (let y = 18; y < 50; y++) {
        const w = Math.round((y - 18) / 5) + 2 + sway;
        g.line(26 - w - Math.round(Math.sin(y / 4 + f) * 1.5), y + crouch, 26, y + crouch, P.silhouette);
    }
    // Long legs and hakama.
    g.rect(27, 40 + crouch, 4, 20 - crouch, P.silhouette);
    g.rect(33, 40 + crouch, 4, 20 - crouch, P.silhouetteLight);
    g.rect(25, 40 + crouch, 14, 8, P.silhouetteLight);
    g.rect(26, 59, 6, 2, P.shadow);
    g.rect(32, 59, 6, 2, P.shadow);
    // Torso with crossed neon cords.
    g.rect(27, 22 + crouch, 11, 18, P.silhouetteLight);
    g.line(27, 22 + crouch, 37, 38 + crouch, P.neonPink, NEON);
    g.line(37, 22 + crouch, 27, 38 + crouch, P.neonPink, NEON);
    // Kabuto helmet with a crest.
    g.disc(32, 16 + crouch, 5, P.silhouette);
    g.rect(31, 16 + crouch, 6, 2, P.neonPink, NEON); // eye slit
    g.line(28, 11 + crouch, 24, 5 + crouch, P.neonYellow, NEON);
    g.line(36, 11 + crouch, 40, 5 + crouch, P.neonYellow, NEON);
    // Sheath at the hip; the iai draw pulls the blade with a red trail.
    g.line(28, 38 + crouch, 14, 44 + crouch, P.shadow, {}, 2);
    if (!iai || f === 0) {
        g.line(38, 30 + crouch, 42, 34 + crouch, P.silhouette, {}, 2); // hand on hilt
        g.line(28, 38 + crouch, 25, 39 + crouch, P.blade, NEON);
    } else if (f === 1) {
        g.line(38, 30, 63, 30, P.blade, NEON, 2);
        g.arc(30, 36, 18, 22, -80, 10, P.neonPink, GLASS(220));
        for (let y = 26; y < 36; y += 2) g.line(0, y, 20, y, P.neonPink, GLASS(130));
    } else {
        const deg = f === 2 ? -60 : -20;
        g.ray(40, 28, deg, 20, P.blade, NEON, 2);
        g.arc(40, 28, 16, 20, -60, 20, P.neonPink, GLASS(f === 2 ? 190 : 90));
    }
    g.finish();
}

// ----- Background layers (power-of-two, tile seamlessly: every pattern wraps with period = width) -----

function skyline(w, h) {
    const g = new Grid(w, h);
    for (let y = 0; y < h; y++) g.rect(0, y, w, 1, mix(P.bgDeep, P.bgMid, Math.min(1, y / (h * 0.8))));
    const r = rng(11);
    let x = 0;
    while (x < w) {
        const bw = Math.min(w - x, 10 + Math.floor(r() * 18));
        const top = 40 + Math.floor(r() * 60);
        g.rect(x, top, bw - 1, h - top - 8, r() < 0.5 ? P.silhouette : P.silhouetteLight);
        for (let wy = top + 3; wy < h - 12; wy += 4) {
            for (let wx = x + 2; wx < x + bw - 3; wx += 3) {
                if (r() < 0.14) g.set(wx, wy, r() < 0.6 ? P.neonCyan : P.neonPink, { a: 220 });
            }
        }
        if (r() < 0.4) g.set(x + Math.floor(bw / 2), top - 1, P.neonPink, { a: 255 }); // antenna light
        x += bw;
    }
    for (let y = h - 8; y < h; y++) g.rect(0, y, w, 1, P.bgDeep); // haze band: the vertical repeat is seamless too
    return g;
}

function bridges(w, h) {
    const g = new Grid(w, h);
    const deck = 92;
    for (let x = 0; x < w; x++) {
        const y = Math.round(60 - 26 * Math.sin((Math.PI * x) / w)); // 0 at both edges: wraps
        g.rect(x, y, 1, 3, P.silhouetteLight);
        if (x % 16 === 0) g.line(x, y + 3, x, deck, P.silhouette);
        g.rect(x, deck, 1, 4, P.silhouette);
        if (x % 8 === 0) g.set(x, deck + 1, P.neonPurple, { a: 200 });
    }
    const board = (bx, by, bw, bh, col) => {
        g.rect(bx, by, bw, bh, P.bgDeep, { a: 230 });
        for (let i = 0; i < bw; i++) { g.set(bx + i, by, col); g.set(bx + i, by + bh - 1, col); }
        for (let j = 0; j < bh; j++) { g.set(bx, by + j, col); g.set(bx + bw - 1, by + j, col); }
        const r = rng(bx);
        for (let j = by + 3; j < by + bh - 3; j += 3) for (let i = bx + 3; i < bx + bw - 3; i++) if (r() < 0.55) g.set(i, j, col, { a: 200 });
        g.line(bx + bw / 2, by + bh, bx + bw / 2, deck, P.silhouette);
    };
    board(40, 100, 40, 18, P.neonYellow);
    board(168, 98, 34, 22, P.neonPurple);
    return g;
}

function near(w, h) {
    const g = new Grid(w, h);
    // Gantry: a truss whose diagonals repeat every 16 px (256 / 16 = whole periods).
    g.rect(0, 18, w, 2, P.silhouetteLight);
    g.rect(0, 30, w, 2, P.silhouetteLight);
    for (let x = 0; x < w; x += 16) { g.line(x, 20, x + 8, 30, P.silhouette); g.line(x + 8, 30, x + 16, 20, P.silhouette); }
    for (let x = 4; x < w; x += 32) g.set(x, 32, P.neonYellow);
    for (const [px, pw] of [[24, 12], [150, 16]]) {
        g.rect(px, 0, pw, h, P.silhouette);
        g.rect(px, 0, 1, h, P.neonCyan, { a: 200 });
        for (let y = 8; y < h; y += 24) g.rect(px + 2, y, pw - 4, 2, P.silhouetteLight);
    }
    return g;
}

function wetFloor(w, h) {
    const g = new Grid(w, h);
    // Semi-transparent dark glass, so the city layers below show through.
    g.rect(0, 0, w, h, P.bgDeep, { a: 196 });
    for (let i = 0; i < w; i += 32) for (let y = 0; y < h; y++) g.set(i, y, P.silhouette, { a: 200 });
    for (let j = 0; j < h; j += 32) for (let x = 0; x < w; x++) g.set(x, j, P.silhouette, { a: 200 });
    // Mirrored neon smears: vertical reflections that fade, wrapping in y.
    const r = rng(23);
    const cols = [P.neonCyan, P.neonPink, P.neonPurple, P.neonYellow];
    for (let k = 0; k < 10; k++) {
        const x = Math.floor(r() * w);
        const y0 = Math.floor(r() * h);
        const len = 12 + Math.floor(r() * 30);
        const col = cols[k % 4];
        for (let i = 0; i < len; i++) {
            const a = Math.round(120 * (1 - i / len));
            g.set(x, (y0 + i) % h, col, { a });
            if (i % 3 === 0) g.set((x + 1) % w, (y0 + i) % h, col, { a: a / 2 });
        }
    }
    return g;
}

// ----- Phase 2 archetypes -----
// stalker / sniper 32 x 32, swarm 16 x 16 (all drawn at 2x), brute / splitter 48 x 48 mini-bosses (2x).

function drawStalker(g, anim, f) {
    const shimmer = anim === 'shimmer';
    const strike = anim === 'strike';
    const o = shimmer ? { a: [200, 130, 70][f] } : {};
    const glow = { ...NEON, ...o };
    const bob = anim === 'walk' ? [0, 1, 0, 1][f] : 0;
    const step = anim === 'walk' ? [0, 2, 0, -2][f] : 0;
    const lean = strike ? 3 : 1;
    // Digitigrade legs.
    g.line(13 + step, 22 + bob, 11 + step, 29, P.silhouette, o);
    g.line(18 - step, 22 + bob, 20 - step, 29, P.silhouette, o);
    // Hunched, narrow torso and a ragged half-cape.
    g.ellipse(15 + lean, 17 + bob, 4, 6, P.silhouetteLight, o);
    for (let k = 0; k < 4; k++) g.line(10 + lean, 13 + bob + k, 7 + lean - k, 22 + bob + k, P.silhouette, o);
    // Long skull with twin emerald eyes.
    g.ellipse(18 + lean, 9 + bob, 3, 3, P.silhouette, o);
    g.set(19 + lean, 9 + bob, P.neonEmerald, glow);
    g.set(21 + lean, 9 + bob, P.neonEmerald, glow);
    // Mantis blade arm: folded on the walk, thrust out on the strike.
    if (strike) {
        g.line(19, 15, 30, 13 - f, P.neonEmerald, NEON);
        g.line(19, 16, 29, 16 - f, P.blade, NEON);
        if (f === 1) for (let y = 10; y < 22; y += 3) g.line(2, y, 8, y, P.neonEmerald, GLASS(150));
    } else {
        g.line(18 + lean, 15 + bob, 22 + lean, 19 + bob, P.neonEmerald, glow);
        g.line(22 + lean, 19 + bob, 24 + lean, 12 + bob, P.blade, glow);
    }
    if (shimmer) for (let k = 0; k < 6; k++) g.set(8 + ((k * 7 + f * 5) % 16), 6 + ((k * 11 + f * 3) % 22), P.neonEmerald, GLASS(200));
    g.finish(!shimmer);
}

function drawSniper(g, anim, f) {
    const charge = anim === 'charge';
    const step = charge ? 0 : [0, 1, 0, -1][f];
    // Long stilt legs.
    g.line(14 + step, 21, 12 + step, 30, P.silhouette, {});
    g.line(17 - step, 21, 19 - step, 30, P.silhouette, {});
    // Thin coat and a hooded head with a single scope eye.
    g.rect(13, 11, 5, 11, P.silhouetteLight);
    g.line(12, 12, 11, 22, P.silhouette, {});
    g.rect(13, 5, 5, 5, P.silhouette);
    g.set(17, 7, P.neonYellow, NEON);
    // Rail rifle across the body, muzzle forward; charging glows down the barrel.
    g.rect(10, 14, 20, 2, P.silhouette);
    g.rect(16, 12, 4, 2, P.silhouetteLight); // scope
    g.set(19, 12, P.neonYellow, NEON);
    g.line(22, 14, 29, 14, charge ? P.neonYellow : P.silhouetteLight, charge ? NEON : {});
    if (charge) {
        g.set(30, 14, f ? P.blade : P.neonYellow, NEON);
        if (f) g.line(30, 12, 30, 16, P.neonYellow, GLASS(200));
    }
    g.finish();
}

function drawSwarm(g, anim, f) {
    const lunge = anim === 'lunge';
    const stretch = lunge ? f + 1 : 0;
    const flick = lunge ? 0 : f;
    const orange = mix(P.neonPink, P.neonYellow, 0.45);
    // Tiny drone-bug: round shell, twitching legs, one hot eye.
    g.ellipse(7 + stretch, 8, 3 + stretch, 2, P.silhouetteLight);
    g.line(5, 10, 3 - flick, 13, P.silhouette, {});
    g.line(8, 10, 9 + flick, 13, P.silhouette, {});
    g.line(5, 6, 3 + flick, 3, P.silhouette, {});
    g.set(10 + stretch, 8, orange, NEON);
    g.set(6 + stretch, 6, orange, NEON);
    if (lunge) g.line(0, 8, 2 + stretch, 8, orange, GLASS(150));
    g.finish();
}

function drawBrute(g, anim, f) {
    const slam = anim === 'slam';
    const bob = slam ? 0 : [0, 1, 0, 1][f];
    const step = slam ? 0 : [0, 3, 0, -3][f];
    // Trunk legs.
    g.rect(15 + step, 34 + bob, 7, 12 - bob, P.silhouette);
    g.rect(27 - step, 34 + bob, 7, 12 - bob, P.silhouette);
    g.rect(13 + step, 44, 10, 3, P.shadow);
    g.rect(25 - step, 44, 10, 3, P.shadow);
    // Hulking chest plate with a furnace core.
    g.ellipse(24, 26 + bob, 13, 10, P.silhouetteLight);
    g.rect(16, 22 + bob, 16, 3, mix(P.silhouette, P.silhouetteLight, 0.5));
    g.disc(24, 28 + bob, 3, P.neonPink, NEON);
    // Small head sunk between the shoulders, amber visor.
    g.rect(20, 11 + bob, 8, 6, P.silhouette);
    g.rect(21, 13 + bob, 6, 1, P.neonAmber, NEON);
    // Fists: down at the sides, raised overhead, then driven into the ground.
    const fist = slam ? [[8, 6], [8, 6], [10, 38]][f] : [6, 26 + bob];
    for (const side of [-1, 1]) {
        const fx = side < 0 ? fist[0] : 48 - fist[0] - 9;
        g.line(side < 0 ? 13 : 35, 20 + bob, fx + 4, fist[1] + 3, P.silhouette, {}, 2);
        g.rect(fx, fist[1], 9, 8, P.silhouetteLight);
        g.rect(fx + 1, fist[1] + 6, 7, 1, P.neonAmber, NEON);
    }
    if (slam && f === 2) for (let x = 2; x < 46; x += 4) g.set(x, 47, P.neonPink, GLASS(220));
    g.finish();
}

function drawSplitter(g, f) {
    const wob = [0, 1, 0, -1][f];
    // Twin-lobed bio-mech, a glowing seam down the middle where it splits.
    g.ellipse(17 - wob, 24, 10, 13 + wob, P.silhouetteLight);
    g.ellipse(31 + wob, 24, 10, 13 - wob, P.silhouette);
    g.line(24, 11, 24, 37, P.neonViolet, NEON);
    g.line(23, 15, 25, 33, P.neonCyan, NEON);
    g.set(15 - wob, 20, P.neonCyan, NEON);
    g.set(33 + wob, 20, P.neonViolet, NEON);
    // Stub legs and grasping hooks.
    for (const x of [14, 20, 28, 34]) g.line(x, 36, x + (x < 24 ? -2 : 2), 43 + (f % 2), P.silhouette, {});
    g.line(8 - wob, 22, 3, 18, P.neonViolet, NEON);
    g.line(40 + wob, 22, 45, 18, P.neonViolet, NEON);
    g.finish();
}

// ----- Texture registration -----

// Rim colour of everything hostile (heroes get a top-left accent rim instead, see drawHero).
const RIM_ENEMY = P.neonPink;

/** Every enemy sheet set generateAll draws. */
export const ENEMY_KINDS = ['rusher', 'shooter', 'shielded', 'stalker', 'sniper', 'swarm', 'brute', 'splitter'];

export const PixelArtFactory = {
    textures: null,

    use(textureManager) {
        this.textures = textureManager;
        return this;
    },

    /** Draws `frames` grids with draw(grid, i) into one horizontal-strip CanvasTexture. */
    strip(key, fw, fh, frames, draw, rim = null) {
        const tm = this.textures;
        if (tm.exists(key)) return key;
        const tex = tm.createCanvas(key, fw * frames, fh);
        const ctx = tex.getContext();
        const img = ctx.createImageData(fw * frames, fh);
        for (let i = 0; i < frames; i++) {
            const g = new Grid(fw, fh);
            draw(g, i);
            if (rim) g.rim(rim);
            g.blit(img, i * fw);
        }
        ctx.putImageData(img, 0, 0);
        for (let i = 0; i < frames; i++) tex.add(i, 0, i * fw, 0, fw, fh);
        tex.refresh();
        return key;
    },

    generatePlayer(style, hero = 'kairo') {
        if (!STYLE_DEF[style]) throw new Error(`unknown player style ${style}`);
        if (!HERO_ART[hero]) throw new Error(`unknown hero ${hero}`);
        const F = PLAYER_FRAME;
        return Object.entries(PLAYER_ANIMS).map(([anim, n]) => this.strip(playerKey(anim, style, hero), F, F, n, (g, i) => drawHero(g, hero, style, anim, i)));
    },

    /** Armory thumbnails: 'weapon-<style id>' (64 x 64). */
    generateWeaponIcons() {
        return Object.entries(STYLE_ART).map(([id, art]) => this.strip(`weapon-${id}`, 64, 64, 1, (g) => drawWeaponIcon(g, art)));
    },

    generateEnemy(kind) {
        if (kind === 'rusher') {
            return [this.strip('enemy-rusher-scuttle', 32, 32, 4, (g, i) => drawRusher(g, 'scuttle', i), RIM_ENEMY),
                this.strip('enemy-rusher-lunge', 32, 32, 3, (g, i) => drawRusher(g, 'lunge', i), RIM_ENEMY)];
        }
        if (kind === 'shooter') {
            return [this.strip('enemy-shooter-hover', 32, 32, 4, (g, i) => drawShooter(g, 'hover', i), RIM_ENEMY),
                this.strip('enemy-shooter-fire', 32, 32, 2, (g, i) => drawShooter(g, 'fire', i), RIM_ENEMY)];
        }
        if (kind === 'shielded') {
            return [this.strip('enemy-shielded-walk', 32, 32, 4, (g, i) => drawShielded(g, i), RIM_ENEMY),
                this.strip('enemy-shielded-shield', 32, 32, 2, (g, i) => drawShield(g, i)),
                this.strip('enemy-shielded-break', 32, 32, 3, (g, i) => drawShieldBreak(g, i))];
        }
        if (kind === 'stalker') {
            return [this.strip('enemy-stalker-walk', 32, 32, 4, (g, i) => drawStalker(g, 'walk', i), RIM_ENEMY),
                this.strip('enemy-stalker-shimmer', 32, 32, 3, (g, i) => drawStalker(g, 'shimmer', i)),
                this.strip('enemy-stalker-strike', 32, 32, 2, (g, i) => drawStalker(g, 'strike', i), RIM_ENEMY)];
        }
        if (kind === 'sniper') {
            return [this.strip('enemy-sniper-walk', 32, 32, 4, (g, i) => drawSniper(g, 'walk', i), RIM_ENEMY),
                this.strip('enemy-sniper-charge', 32, 32, 2, (g, i) => drawSniper(g, 'charge', i), RIM_ENEMY)];
        }
        if (kind === 'swarm') {
            return [this.strip('enemy-swarm-skitter', 16, 16, 3, (g, i) => drawSwarm(g, 'skitter', i), RIM_ENEMY),
                this.strip('enemy-swarm-lunge', 16, 16, 2, (g, i) => drawSwarm(g, 'lunge', i), RIM_ENEMY)];
        }
        if (kind === 'brute') {
            return [this.strip('enemy-brute-walk', 48, 48, 4, (g, i) => drawBrute(g, 'walk', i), RIM_ENEMY),
                this.strip('enemy-brute-slam', 48, 48, 3, (g, i) => drawBrute(g, 'slam', i), RIM_ENEMY)];
        }
        if (kind === 'splitter') return [this.strip('enemy-splitter-walk', 48, 48, 4, drawSplitter, RIM_ENEMY)];
        throw new Error(`unknown enemy ${kind}`);
    },

    generateBoss(kind) {
        if (kind === 'chrono_enforcer') return [this.strip('boss-chrono_enforcer', 64, 64, 6, drawChrono, RIM_ENEMY)];
        if (kind === 'volt_behemoth') {
            return [this.strip('boss-volt_behemoth', 64, 64, 4, (g, i) => drawVolt(g, 'idle', i), RIM_ENEMY),
                this.strip('boss-volt_behemoth-slam', 64, 64, 4, (g, i) => drawVolt(g, 'slam', i), RIM_ENEMY)];
        }
        if (kind === 'crimson_samurai') {
            return [this.strip('boss-crimson_samurai', 64, 64, 4, (g, i) => drawSamurai(g, 'idle', i), RIM_ENEMY),
                this.strip('boss-crimson_samurai-iai', 64, 64, 4, (g, i) => drawSamurai(g, 'iai', i), RIM_ENEMY)];
        }
        throw new Error(`unknown boss ${kind}`);
    },

    /** The 4 parallax layers (far -> floor), each 256 px wide so they wrap with REPEAT. */
    generateBackgroundLayers() {
        const layers = [['bg-skyline', 256, 128, skyline], ['bg-bridges', 256, 128, bridges], ['bg-near', 256, 128, near], ['bg-floor', 256, 128, wetFloor]];
        for (const [key, w, h, fn] of layers) {
            this.strip(key, w, h, 1, (g) => {
                const src = fn(w, h);
                g.rgba.set(src.rgba);
            });
        }
        this.strip('fx-rain', 1, 8, 1, (g) => { for (let y = 0; y < 8; y++) g.set(0, y, P.blade, { a: 40 + y * 22 }); });
        return layers.map((l) => l[0]);
    },

    /**
     * Everything the mode needs at boot. Player sheets: KAIRO in every weapon (the original keys);
     * other heroes are drawn on demand (SovereignPlayer -> generatePlayer, ~6 ms a set), since a
     * run uses one hero and one weapon and all 16 sets would hold ~7 MB of textures.
     */
    generateAll(heroes = ['kairo']) {
        for (const h of heroes) for (const s of PLAYER_STYLES) this.generatePlayer(s, h);
        this.generateWeaponIcons();
        for (const e of ENEMY_KINDS) this.generateEnemy(e);
        for (const b of ['chrono_enforcer', 'volt_behemoth', 'crimson_samurai']) this.generateBoss(b);
        return this.generateBackgroundLayers();
    },
};
