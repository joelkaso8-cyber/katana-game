// Neon Katana: designs the regular enemies' pixel art and writes it to
// src/art/enemyFrames.js as string-row matrices (one character per pixel), which
// src/art/enemySprites.js renders at boot. Each enemy below is drawn from
// hand-placed shapes (coordinates chosen per pose), never from noise, and every
// run writes the same bytes.
//
//   node scripts/gen-enemy-art.mjs                   write src/art/enemyFrames.js
//   node scripts/gen-enemy-art.mjs --preview <png>   also write a 4x preview sheet
//
// Palette characters (shared by every enemy, src/art/enemySprites.js BASE_PALETTE):
//   '.' transparent   '1' #1A1D2E gunmetal / outline   '2' #3A3F5C steel
//   '3' #8A90B5 rim highlight   'w' #FFFFFF energy core / glint   'a' 'b' per-enemy neon accents
// Frames face right, feet (or the hover line) at the bottom. Order per enemy:
// idle 2, move 4, attack 4 (0-1 wind-up, 2-3 strike), death 3.
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'src/art/enemyFrames.js');
export const STATES = [['idle', 2], ['move', 4], ['attack', 4], ['death', 3]];

// ------------------------------------------------------------ drawing helpers
const grid = (w, h) => Array.from({ length: h }, () => Array(w).fill('.'));
function put(g, x, y, c) {
    x = Math.round(x);
    y = Math.round(y);
    if (y >= 0 && y < g.length && x >= 0 && x < g[0].length) g[y][x] = c;
}
function rect(g, x, y, w, h, c) {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(g, x + i, y + j, c);
}
function line(g, x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
        put(g, x0, y0, c);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) { err += dy; x0 += sx; }
        if (e2 <= dx) { err += dx; y0 += sy; }
    }
}
const path = (g, pts, c) => { for (let i = 1; i < pts.length; i++) line(g, ...pts[i - 1], ...pts[i], c); };
/** A path drawn with a t x t square brush. */
function thick(g, pts, c, t = 2) {
    for (let j = 0; j < t; j++) for (let i = 0; i < t; i++) path(g, pts.map(([x, y]) => [x + i, y + j]), c);
}
function ellipse(g, cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++) {
        for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
            if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) put(g, x, y, c);
        }
    }
}
/** Literal rows at (x, y); '.' leaves what is under it. */
function stamp(g, x, y, rows) {
    rows.forEach((r, j) => [...r].forEach((c, i) => { if (c !== '.') put(g, x + i, y + j, c); }));
}
/** Recolours pixels inside a rectangle: map { from: to }. */
function recolor(g, x, y, w, h, map) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
        const c = g[j]?.[i];
        if (c !== undefined && map[c]) g[j][i] = map[c];
    }
}
/** A 1 px gunmetal outline around everything drawn (4-neighbourhood). */
function outline(g) {
    const h = g.length, w = g[0].length;
    const src = g.map((r) => r.slice());
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (src[y][x] !== '.') continue;
        const n = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => {
            const c = src[y + dy]?.[x + dx];
            return c !== undefined && c !== '.' && c !== '1';
        });
        if (n) g[y][x] = '1';
    }
    return g;
}
function shifted(g, dx, dy) {
    const out = grid(g[0].length, g.length);
    g.forEach((r, y) => r.forEach((c, x) => { if (c !== '.') put(out, x + dx, y + dy, c); }));
    return out;
}
// Death: an ordered (Bayer) dissolve, so the collapse reads as the body disintegrating.
const BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]];
function dissolve(g, level) {
    g.forEach((r, y) => r.forEach((c, x) => { if (c !== '.' && BAYER[y % 4][x % 4] < level) r[x] = '.'; }));
    return g;
}
function sparks(g, pts) {
    for (const [x, y, c] of pts) {
        put(g, x, y, c);
        if (c === 'w') { put(g, x - 1, y, 'b'); put(g, x + 1, y, 'b'); }
    }
}
/** The three death frames from the idle pose: overheat flash, slump + dissolve, debris. */
function deathFrames(draw, w, h) {
    const base = draw('idle', 0);
    const hot = base.map((r) => r.map((c) => (c === '2' ? '3' : c === '3' ? 'w' : c === 'b' ? 'a' : c)));
    sparks(hot, [[Math.round(w * 0.3), Math.round(h * 0.35), 'w'], [Math.round(w * 0.7), Math.round(h * 0.5), 'w'], [Math.round(w * 0.5), Math.round(h * 0.2), 'a']]);
    const slump = dissolve(shifted(base, 0, Math.round(h * 0.12)), 6);
    sparks(slump, [[Math.round(w * 0.25), Math.round(h * 0.45), 'w'], [Math.round(w * 0.75), Math.round(h * 0.3), 'a'], [Math.round(w * 0.55), Math.round(h * 0.6), 'w']]);
    const debris = dissolve(shifted(base, 0, Math.round(h * 0.3)), 12);
    for (const [x, ww] of [[0.2, 3], [0.42, 4], [0.66, 3]]) rect(debris, Math.round(w * x), h - 2, ww, 2, '2');
    sparks(debris, [[Math.round(w * 0.3), h - 4, 'a'], [Math.round(w * 0.6), h - 6, 'w'], [Math.round(w * 0.8), h - 3, 'a']]);
    return [hot, slump, debris];
}

// ------------------------------------------------------------ the enemies
const ENEMIES = {};

// swarm (32x32): low cyber-arachnid, six splayed legs, red compound eyes, snapping mandibles.
ENEMIES.swarm = {
    w: 32, h: 32, accents: { a: '#FF0055', b: '#FFE600' },
    draw(state, f) {
        const g = grid(32, 32);
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const lean = state === 'attack' ? [-1, -1, 2, 2][f] : 0;
        // [hip, knee, foot] per leg; tripod gait: legs 0, 2, 4 step together, then 1, 3, 5.
        const legs = [
            [[9, 23], [4, 17], [1, 31]], [[11, 25], [7, 19], [5, 31]], [[13, 26], [11, 21], [9, 31]],
            [[18, 26], [20, 21], [22, 31]], [[20, 25], [24, 19], [26, 31]], [[22, 23], [27, 17], [30, 31]],
        ];
        legs.forEach(([hip, knee, foot], i) => {
            const lift = state === 'move' && ((f === 0 && i % 2 === 0) || (f === 2 && i % 2 === 1)) ? 1 : 0;
            const k = [knee[0] + lean, knee[1] + bob - lift * 2];
            const ft = [foot[0] + lift * 2, foot[1] - lift * 2];
            path(g, [[hip[0] + lean, hip[1] + bob], k, ft], '2');
            put(g, k[0], k[1], '3');
            put(g, ft[0], ft[1], 'a');
        });
        const y = 23 + bob;
        const x = lean;
        ellipse(g, 12 + x, y, 7, 4, '2');            // abdomen
        ellipse(g, 21 + x, y, 4.5, 3, '2');          // head
        line(g, 7 + x, y - 3, 15 + x, y - 3, '3');   // rim light on the dome
        line(g, 18 + x, y - 2, 22 + x, y - 2, '3');
        for (const sx of [8, 11, 14]) line(g, sx + x, y - 1, sx + x, y + 2, 'b'); // hazard bands
        const eyeHot = state === 'attack' && f === 1;
        stamp(g, 21 + x, y - 1, [eyeHot ? 'ww.' : 'aw.', 'aaa', '.a.']); // compound eyes
        const open = state === 'attack' && f < 2;
        stamp(g, 25 + x, y - 2, open ? ['..3', '3..', '...', '3..', '..3'] : ['.3.', '..3', '...', '..3', '.3.']);
        if (state === 'attack' && f === 2) sparks(g, [[29 + x, y, 'w']]);
        return outline(g);
    },
};

// drone (36x36): legless octagonal mine-drone, hazard stripes, rotor, unstable plasma core.
ENEMIES.drone = {
    w: 36, h: 36, accents: { a: '#FF6600', b: '#FFE600' },
    draw(state, f) {
        const g = grid(36, 36);
        const bob = state === 'idle' ? f : state === 'move' ? [0, -1, 0, 1][f] : 0;
        const cy = 21 + bob;
        // Octagon shell: a rectangle with the corners cut.
        for (let y = -8; y <= 8; y++) {
            const cut = Math.max(0, Math.abs(y) - 4);
            for (let x = -10 + cut; x <= 10 - cut; x++) {
                const ring = Math.abs(y) >= 6 || Math.abs(x) >= 8 - Math.max(0, Math.abs(y) - 4);
                put(g, 18 + x, cy + y, ring ? (((x + y + 40) % 6) < 3 ? 'b' : '2') : '2');
            }
        }
        line(g, 12, cy - 8, 24, cy - 8, '3');
        // Core: steady orange, swelling and going white-hot in the wind-up, a flash on detonation.
        const r = state === 'attack' ? [4, 5.5, 6.5, 5][f] : 3;
        ellipse(g, 18, cy, r, r, 'a');
        ellipse(g, 18, cy, Math.max(1, r - 2), Math.max(1, r - 2), state === 'attack' && f >= 1 ? 'w' : 'b');
        put(g, 18, cy, 'w');
        if (state === 'attack' && f >= 2) {
            sparks(g, [[5, cy - 6, 'w'], [31, cy - 5, 'w'], [4, cy + 6, 'a'], [32, cy + 7, 'a'], [18, cy + 11, 'w']]);
        }
        // Rotor mast + blades: long and short alternate so they read as spinning.
        rect(g, 17, cy - 12, 2, 4, '2');
        const spin = (state === 'idle' ? f : f) % 2 === 0;
        if (spin) line(g, 6, cy - 13, 30, cy - 13, '3');
        else line(g, 12, cy - 13, 24, cy - 13, '3');
        put(g, 18, cy - 13, 'w');
        // Thruster glow under the hull.
        line(g, 16, cy + 10, 20, cy + 10, (f + (state === 'move' ? 1 : 0)) % 2 ? 'a' : 'b');
        return outline(g);
    },
};

// aegis (48x48): heavy riot trooper behind a full-height curved energy tower shield,
// stun baton raised behind it.
ENEMIES.aegis = {
    w: 48, h: 48, accents: { a: '#00F0FF', b: '#0066FF' },
    draw(state, f) {
        const g = grid(48, 48);
        const step = state === 'move' ? [0, 1, 0, -1][f] : 0;
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const push = state === 'attack' ? [-2, -2, 3, 3][f] : 0;
        // Baton behind: handle from the rear hand up and back, crackling tip.
        const raise = state === 'attack' && f < 2 ? 3 : 0;
        thick(g, [[14 + push, 25 + bob], [9 + push, 10 + bob - raise]], '2', 2);
        const tipX = 8 + push, tipY = 7 + bob - raise;
        rect(g, tipX - 1, tipY - 1, 3, 3, 'b');
        put(g, tipX, tipY, 'w');
        const arcs = (f + (state === 'attack' ? 1 : 0)) % 2 === 0 ? [[-3, -2], [3, -3], [-2, 3]] : [[3, 1], [-3, 0], [1, -4]];
        for (const [dx, dy] of arcs) put(g, tipX + dx, tipY + dy, 'a');
        // Legs: thick, planted, boots.
        rect(g, 14 + step + push, 36 + bob, 5, 11 - bob, '2');
        rect(g, 22 - step + push, 36 + bob, 5, 11 - bob, '2');
        rect(g, 13 + step + push, 45, 7, 2, '1');
        rect(g, 21 - step + push, 45, 7, 2, '1');
        // Torso + shoulder pauldrons + helmet with a visor slit.
        rect(g, 12 + push, 20 + bob, 18, 17, '2');
        rect(g, 10 + push, 19 + bob, 8, 6, '3');
        line(g, 12 + push, 30 + bob, 29 + push, 30 + bob, 'b');
        rect(g, 17 + push, 10 + bob, 11, 10, '2');
        line(g, 17 + push, 10 + bob, 27 + push, 10 + bob, '3');
        line(g, 22 + push, 14 + bob, 27 + push, 14 + bob, 'a');
        // Tower shield: full height, bulging forward in the middle.
        const sx = 31 + push;
        for (let y = 3; y <= 46; y++) {
            const mid = Math.abs(y - 25);
            const front = sx + 11 - Math.floor(mid / 8);
            const back = sx + 2 + Math.floor(mid / 10);
            for (let x = back; x <= front; x++) {
                const edge = x === back || x === front || y === 3 || y === 46;
                put(g, x, y, edge ? 'a' : y % 5 === 0 ? 'a' : 'b');
            }
        }
        line(g, sx + 4, 6, sx + 4, 14, 'w');
        if (state === 'attack' && f >= 2) for (let y = 8; y <= 42; y += 6) put(g, sx + 13 - Math.floor(Math.abs(y - 25) / 8), y, 'w');
        return outline(g);
    },
};

// gunner (52x52): wide-stance hunched exo-frame, tall ammo-drum backpack, long
// underslung rotary minigun with muzzle flash on the strike frames.
ENEMIES.gunner = {
    w: 52, h: 52, accents: { a: '#FF007F', b: '#FFE600' },
    draw(state, f) {
        const g = grid(52, 52);
        const step = state === 'move' ? [0, 2, 0, -2][f] : 0;
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const kick = state === 'attack' && f >= 2 ? -1 : 0;
        // Wide legs: hip -> knee -> boot.
        thick(g, [[21 + kick, 35 + bob], [16 + step, 43], [13 + step, 49]], '2', 3);
        thick(g, [[28 + kick, 35 + bob], [34 - step, 43], [37 - step, 49]], '2', 3);
        rect(g, 10 + step, 49, 7, 3, '1');
        rect(g, 35 - step, 49, 7, 3, '1');
        // Ammo drum backpack: tall, banded.
        rect(g, 8 + kick, 9 + bob, 10, 26, '2');
        line(g, 8 + kick, 9 + bob, 17 + kick, 9 + bob, '3');
        for (const y of [14, 20, 26]) line(g, 8 + kick, y + bob, 17 + kick, y + bob, 'b');
        put(g, 10 + kick, 31 + bob, 'a');
        // Hunched torso leaning forward + low head.
        for (let y = 0; y < 16; y++) rect(g, 17 + kick + Math.floor((15 - y) / 4), 20 + y + bob, 14, 1, '2');
        line(g, 20 + kick, 20 + bob, 33 + kick, 20 + bob, '3');
        rect(g, 30 + kick, 15 + bob, 7, 7, '2');
        line(g, 33 + kick, 18 + bob, 36 + kick, 18 + bob, 'a');
        // Ammo belt from the drum to the gun.
        path(g, [[17 + kick, 28 + bob], [24 + kick, 33 + bob], [30 + kick, 32 + bob]], 'b');
        // Minigun: housing + six-barrel cluster, 17 px past the body.
        rect(g, 28 + kick, 28 + bob, 8, 8, '1');
        rect(g, 29 + kick, 29 + bob, 6, 6, '2');
        const spin = state === 'attack' ? f % 2 : 0;
        for (let i = 0; i < 5; i++) line(g, 36 + kick, 29 + i + bob, 47 + kick, 29 + i + bob, (i + spin) % 2 ? '2' : '3');
        rect(g, 46 + kick, 29 + bob, 2, 5, '1');
        if (state === 'attack' && f < 2) rect(g, 31 + kick, 31 + bob, 2, 2, f ? 'w' : 'a');
        if (state === 'attack' && f >= 2) {
            stamp(g, 48 + kick, 27 + bob, f === 2 ? ['.b..', 'bwwa', 'wwwb', 'bwwa', '.b..'] : ['b...', '.wa.', 'bwwb', '.wa.', 'b...']);
        }
        return outline(g);
    },
};

// stalker (48x48): crouched cyber-mantis, reverse-jointed legs, twin swept-back
// blade arms, slit visor, trailing shadow wisps.
ENEMIES.stalker = {
    w: 48, h: 48, accents: { a: '#B000FF', b: '#FF007F' },
    draw(state, f) {
        const g = grid(48, 48);
        const step = state === 'move' ? [0, 2, 0, -2][f] : 0;
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        // Shadow wisps behind (tattered, drifting).
        const drift = (state === 'move' ? f : f * 2) % 4;
        for (const [x, y, len] of [[3, 26, 5], [1, 30, 6], [4, 34, 4], [2, 38, 3]]) {
            line(g, x + ((drift + y) % 3), y + bob, x + len + ((drift + y) % 3), y + bob, (y / 2) % 2 ? 'a' : '2');
        }
        // Reverse-jointed legs: hip -> knee (back) -> ankle (forward) -> toe.
        for (const [hx, s] of [[18, step], [24, -step]]) {
            thick(g, [[hx, 33 + bob], [hx - 6 + s, 39], [hx - 2 + s, 46], [hx + 3 + s, 46]], '2', 2);
            put(g, hx - 6 + s, 39, '3');
        }
        // Low wedge torso leaning forward.
        for (let y = 0; y < 9; y++) rect(g, 11 + y, 24 + y + bob - Math.floor(y / 2), 20 - y, 1, '2');
        line(g, 12, 24 + bob, 30, 24 + bob - 2, '3');
        // Narrow head with two visor slits.
        rect(g, 30, 19 + bob, 7, 5, '2');
        put(g, 37, 21 + bob, '2');
        line(g, 32, 20 + bob, 35, 20 + bob, 'a');
        line(g, 33, 22 + bob, 36, 22 + bob, 'b');
        // Twin blade arms. Rest: swept back over the shoulders. Wind-up: raised higher.
        // Strike: swung forward and down with a slash trail.
        const back = [[27, 23], [26, 16], [22, 10], [16, 7], [11, 8]];
        const high = [[27, 23], [25, 13], [20, 6], [13, 3], [8, 5]];
        const fwd = [[29, 24], [35, 18], [41, 20], [45, 27], [44, 33]];
        const pose = state === 'attack' ? (f < 2 ? high : fwd) : back;
        const sway = state === 'idle' ? f : 0;
        thick(g, pose.map(([x, y]) => [x, y + bob + sway]), 'a', 2);
        path(g, pose.map(([x, y]) => [x - 1, y + bob + sway + 2]), '3');
        thick(g, pose.map(([x, y]) => [x - 3, y + bob + 3]), 'b', 1);
        if (state === 'attack' && f >= 2) path(g, [[38, 13 + f - 2], [46, 22], [46, 34]], 'w');
        return outline(g);
    },
};

// sniper (52x52): tall hooded rail-marksman, tattered cloak, a 38 px rail rifle held
// level, its chamber charging on the wind-up frames.
ENEMIES.sniper = {
    w: 52, h: 52, accents: { a: '#00F0FF', b: '#FF2244' },
    draw(state, f) {
        const g = grid(52, 52);
        const sway = state === 'move' ? [0, 1, 0, -1][f] : state === 'idle' ? f : 0;
        // Cloak: narrow at the hood, widening to a jagged hem.
        for (let y = 12; y <= 49; y++) {
            const half = 3 + Math.floor((y - 12) / 6);
            const lean = y > 40 ? sway : 0;
            rect(g, 25 - half + lean, y, half * 2 + 1, 1, '2');
        }
        for (let x = 17; x <= 34; x++) {
            const tooth = (x + (state === 'move' ? f : sway)) % 4;
            if (tooth < 2) rect(g, x + sway, 50, 1, tooth ? 1 : 2, '2');
        }
        line(g, 23, 14, 18, 46, '3');                // cloak fold light
        // Pointed hood, shadowed face, one red eye.
        for (let y = 3; y <= 14; y++) {
            const half = Math.min(5, Math.floor((y - 3) / 2) + 1);
            rect(g, 25 - half, y, half * 2 + 1, 1, '2');
        }
        put(g, 25, 2, '2');
        rect(g, 25, 8, 4, 4, '1');
        put(g, 27, 9, state === 'attack' && f < 2 ? 'w' : 'b');
        // Rail rifle: stock at the shoulder, chamber, long barrel with a rail line.
        const recoil = state === 'attack' && f >= 2 ? -2 : 0;
        rect(g, 14 + recoil, 23, 9, 3, '1');            // stock
        rect(g, 23 + recoil, 22, 9, 5, '2');            // receiver
        line(g, 32 + recoil, 23, 51 + recoil, 23, '3'); // barrel
        line(g, 32 + recoil, 24, 51 + recoil, 24, '2');
        line(g, 26 + recoil, 21, 48 + recoil, 21, 'a'); // rail
        line(g, 22, 27, 20, 33, '2');                   // grip hand
        const charge = state === 'attack' && f < 2;
        rect(g, 26 + recoil, 23, 5, 3, charge ? (f ? 'w' : 'a') : 'b');
        if (charge) sparks(g, [[28, 19 - f, 'a']]);
        if (state === 'attack' && f >= 2) {
            line(g, 40, 22, 51, 22, f === 2 ? 'w' : 'a');
            line(g, 36, 25, 51, 25, 'b');
        }
        return outline(g);
    },
};

// rusher (40x48): lean blade-runner sprinting forward, arm-blade out, scarf streaming.
ENEMIES.rusher = {
    w: 40, h: 48, accents: { a: '#00FF9C', b: '#FFE600' },
    draw(state, f) {
        const g = grid(40, 48);
        const run = state === 'move' ? f : 0;
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const lunge = state === 'attack' ? [-2, -2, 3, 4][f] : 0;
        // Legs: sprint cycle (4 poses), idle stance.
        const legPoses = [
            [[[18, 31], [23, 38], [21, 46]], [[17, 31], [13, 38], [8, 43]]],
            [[[18, 31], [20, 39], [19, 46]], [[17, 31], [15, 39], [13, 46]]],
            [[[18, 31], [13, 38], [8, 43]], [[17, 31], [23, 38], [21, 46]]],
            [[[18, 31], [15, 39], [13, 46]], [[17, 31], [20, 39], [19, 46]]],
        ];
        const legs = state === 'move' ? legPoses[run] : [[[18, 31], [21, 39], [23, 46]], [[16, 31], [14, 39], [12, 46]]];
        for (const pts of legs) thick(g, pts.map(([x, y]) => [x + lunge, y + (y < 40 ? bob : 0)]), '2', 2);
        // Torso leaning forward, head low, visor.
        for (let y = 0; y < 13; y++) rect(g, 14 + Math.floor((12 - y) / 3) + lunge, 18 + y + bob, 8, 1, '2');
        line(g, 18 + lunge, 18 + bob, 23 + lunge, 18 + bob, '3');
        rect(g, 20 + lunge, 11 + bob, 6, 7, '2');
        line(g, 23 + lunge, 13 + bob, 26 + lunge, 13 + bob, 'a');
        put(g, 21 + lunge, 11 + bob, '3');
        // Scarf streaming back (flutters).
        const flap = (f + (state === 'move' ? 1 : 0)) % 2;
        path(g, [[20 + lunge, 18 + bob], [13 + lunge, 17 + bob + flap], [6 + lunge, 19 + bob - flap], [2 + lunge, 18 + bob + flap]], 'b');
        path(g, [[20 + lunge, 19 + bob], [12 + lunge, 19 + bob + flap], [5 + lunge, 21 + bob]], 'b');
        // Arm-blade: held low and forward; raised back for the wind-up; thrust on the strike.
        const arm = state === 'attack'
            ? (f < 2 ? [[21, 21], [16, 16], [12, 10]] : [[22, 21], [29, 22], [38, 22]])
            : [[21, 21], [26, 26], [33, 24]];
        thick(g, arm.map(([x, y]) => [x + (state === 'attack' ? 0 : lunge), y + bob]), '2', 2);
        const [tx, ty] = arm[2];
        line(g, tx + (state === 'attack' ? 0 : lunge), ty + bob, arm[1][0], arm[1][1] + bob, 'a');
        if (state === 'attack' && f >= 2) sparks(g, [[38, 21 + bob, 'w']]);
        return outline(g);
    },
};

// brute (64x68): hulking shock-mech, huge shoulders and fists, short legs; the
// slam raises both fists overhead, then drives them into the floor.
ENEMIES.brute = {
    w: 64, h: 68, accents: { a: '#FF8A00', b: '#FFE600' },
    draw(state, f) {
        const g = grid(64, 68);
        const step = state === 'move' ? [0, 2, 0, -2][f] : 0;
        const bob = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const crouch = state === 'attack' && f >= 2 ? 4 : 0;
        // Short thick legs.
        rect(g, 21 + step, 50 + bob, 8, 16 - bob, '2');
        rect(g, 36 - step, 50 + bob, 8, 16 - bob, '2');
        rect(g, 19 + step, 64, 12, 4, '1');
        rect(g, 34 - step, 64, 12, 4, '1');
        // Hunched barrel torso, reactor glow in the chest.
        ellipse(g, 32, 38 + bob + crouch, 16, 14, '2');
        line(g, 20, 26 + bob + crouch, 44, 26 + bob + crouch, '3');
        ellipse(g, 34, 40 + bob + crouch, 4, 4, 'a');
        put(g, 34, 40 + bob + crouch, state === 'attack' && f < 2 ? 'w' : 'b');
        // Small sunken head between the shoulders.
        rect(g, 35, 21 + bob + crouch, 8, 7, '2');
        line(g, 39, 23 + bob + crouch, 42, 23 + bob + crouch, 'a');
        // Shoulders: big pauldrons with hazard stripes.
        for (const cx of [18, 46]) {
            ellipse(g, cx, 28 + bob + crouch, 9, 7, '2');
            line(g, cx - 6, 23 + bob + crouch, cx + 6, 23 + bob + crouch, '3');
            for (let i = -4; i <= 4; i += 4) line(g, cx + i, 25 + bob + crouch, cx + i + 2, 31 + bob + crouch, 'b');
        }
        // Arms + fists: hanging (rest / walk), overhead (wind-up), slammed down (strike).
        const fists = state === 'attack'
            ? (f < 2 ? [[14, 6 - f * 2], [50, 6 - f * 2]] : [[12, 56], [52, 56]])
            : [[10 + step, 50 + bob], [54 - step, 50 + bob]];
        for (const [i, [fx, fy]] of fists.entries()) {
            const sx = i ? 48 : 16;
            thick(g, [[sx, 30 + bob + crouch], [fx, fy + 4]], '2', 5);
            rect(g, fx - 5, fy, 11, 10, '2');
            line(g, fx - 5, fy, fx + 5, fy, '3');
            line(g, fx - 4, fy + 8, fx + 4, fy + 8, 'a');
        }
        if (state === 'attack' && f >= 2) {
            for (const x of [2, 6, 58, 62]) line(g, x, 66, x + (x < 32 ? -1 : 1), 60 - (f - 2) * 3, f === 2 ? 'w' : 'a');
            line(g, 0, 67, 63, 67, 'b');
        }
        return outline(g);
    },
};

// turret (48x72): stationary pylon, armoured tripod base, rotating gun head with a
// single eye; the barrel glows on the wind-up and flashes on the shot.
ENEMIES.turret = {
    w: 48, h: 72, accents: { a: '#FF3344', b: '#FFE600' },
    draw(state, f) {
        const g = grid(48, 72);
        const scan = state === 'idle' ? f : state === 'move' ? f % 2 : 0;
        const recoil = state === 'attack' && f >= 2 ? -2 : 0;
        // Tripod base.
        for (let y = 0; y < 10; y++) rect(g, 12 - y, 60 + y, 24 + y * 2, 1, '2');
        line(g, 6, 70, 41, 70, '1');
        for (const x of [10, 22, 34]) rect(g, x, 62, 4, 2, 'b');
        // Column with status lights.
        rect(g, 18, 26, 12, 35, '2');
        line(g, 18, 26, 18, 60, '3');
        for (const y of [32, 40, 48, 56]) put(g, 26, y, (y / 8 + scan) % 2 ? 'a' : '1');
        // Gun head: armoured box, eye, barrel forward.
        rect(g, 10 + recoil, 10, 26, 16, '2');
        line(g, 10 + recoil, 10, 35 + recoil, 10, '3');
        rect(g, 26 + recoil, 14, 6, 5, '1');
        rect(g, 27 + recoil + scan, 15, 3, 3, 'a');
        put(g, 28 + recoil + scan, 16, 'w');
        rect(g, 36 + recoil, 19, 10, 4, '3');
        line(g, 36 + recoil, 22, 45 + recoil, 22, '2');
        rect(g, 12 + recoil, 6, 4, 4, '2');            // sensor mast
        put(g, 13 + recoil, 4, scan ? 'a' : 'b');
        if (state === 'attack' && f < 2) line(g, 37, 20, 37 + f * 4 + 4, 20, f ? 'w' : 'a');
        if (state === 'attack' && f >= 2) stamp(g, 44, 18, f === 2 ? ['.b..', 'bww.', 'www.', 'bww.', '.b..', '....'] : ['b...', '.wa.', 'bww.', '.wa.', 'b...', '....']);
        return outline(g);
    },
};

// ------------------------------------------------------------ output
function framesOf(e) {
    const out = {};
    for (const [state, n] of STATES) {
        out[state] = state === 'death'
            ? deathFrames(e.draw.bind(e), e.w, e.h)
            : Array.from({ length: n }, (_, f) => e.draw(state, f));
    }
    return out;
}

const all = Object.fromEntries(Object.entries(ENEMIES).map(([k, e]) => [k, { ...e, frames: framesOf(e) }]));

let js = '// Generated by scripts/gen-enemy-art.mjs: edit the drawing there and re-run it.\n';
js += '// Regular enemies, one string row per pixel row (palette: src/art/enemySprites.js).\n';
js += '// Frames per enemy: idle 2, move 4, attack 4 (0-1 wind-up, 2-3 strike), death 3.\n';
js += '/* eslint-disable */\nexport const ENEMY_ART = {\n';
for (const [k, e] of Object.entries(all)) {
    js += `${k}: {\nw: ${e.w}, h: ${e.h}, accents: ${JSON.stringify(e.accents).replace(/"(\w)":/g, '$1: ').replace(/,/g, ', ').replace(/"/g, "'")},\nframes: {\n`;
    for (const [state] of STATES) {
        js += `${state}: [\n`;
        for (const fr of e.frames[state]) js += `[\n${fr.map((r) => `'${r.join('')}',`).join('\n')}\n],\n`;
        js += '],\n';
    }
    js += '},\n},\n';
}
js += '};\n';
writeFileSync(OUT, js.replace(/\n/g, '\r\n'));
console.log('wrote', OUT, (js.length / 1024).toFixed(0) + ' KB');

// ------------------------------------------------------------ preview (optional)
const pi = process.argv.indexOf('--preview');
if (pi > 0) {
    const S = 4, GAP = 4;
    const BASE = { '1': '#1A1D2E', '2': '#3A3F5C', '3': '#8A90B5', w: '#FFFFFF' };
    const list = Object.values(all);
    const W = Math.max(...list.map((e) => 13 * (e.w + GAP))) * S;
    const H = list.reduce((s, e) => s + (e.h + GAP) * S, 0);
    const buf = Buffer.alloc(W * H * 4);
    for (let i = 0; i < W * H; i++) buf.writeUInt32BE(0x0a0b14ff, i * 4);
    let oy = 0;
    for (const e of list) {
        const pal = { ...BASE, ...e.accents };
        const frames = STATES.flatMap(([s]) => e.frames[s]);
        frames.forEach((fr, fi) => {
            const ox = fi * (e.w + GAP) * S;
            fr.forEach((row, y) => row.forEach((c, x) => {
                if (c === '.') return;
                const v = parseInt(pal[c].slice(1), 16);
                for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
                    const p = ((oy + y * S + j) * W + ox + x * S + i) * 4;
                    buf[p] = v >> 16; buf[p + 1] = (v >> 8) & 255; buf[p + 2] = v & 255; buf[p + 3] = 255;
                }
            }));
        });
        oy += (e.h + GAP) * S;
    }
    const raw = Buffer.alloc((W * 4 + 1) * H);
    for (let y = 0; y < H; y++) buf.copy(raw, y * (W * 4 + 1) + 1, y * W * 4, (y + 1) * W * 4);
    const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
    const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 6;
    writeFileSync(process.argv[pi + 1], Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
    console.log('preview', process.argv[pi + 1]);
}
