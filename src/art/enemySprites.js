// Enemy, mini-boss, Warden and campaign-boss sprite sheets, rendered once at boot from
// the string-row matrices in public/assets/enemies/enemy-frames.json (designed in
// scripts/gen-enemy-art.mjs; the Phaser loader fetches it in preloadSprites, so the
// frame data stays out of the JS bundle). Each palette character is decoded to a
// 32-bit RGBA value once; frames are written straight into an ImageData buffer and
// blitted with putImageData (no per-pixel fillRect).
//
// A frame that fails validation (wrong height, a row of the wrong width, a character
// missing from the palette) never throws: it logs "Invalid sprite frame [...]" and
// that cell becomes a magenta / black 4x4 checkerboard, so the game still boots. If
// the file itself fails to load, no sheet is built and enemies keep the kit sprite.

export const BASE_PALETTE = { '.': 'rgba(0,0,0,0)', '1': '#1A1D2E', '2': '#3A3F5C', '3': '#8A90B5', w: '#FFFFFF' };
// [state, frames, fps, repeat]. Sheet columns follow this order: idle 0-1, move 2-5, attack 6-9, death 10-12.
export const ENEMY_STATES = [['idle', 2, 4, -1], ['move', 4, 8, -1], ['attack', 4, 8, 0], ['death', 3, 8, 0]];
export const ENEMY_FRAMES_KEY = 'nk-enemy-frames';
export const ENEMY_FRAMES_URL = 'assets/enemies/enemy-frames.json';
export const enemyArtKey = (type) => `nk-enemy-${type}`;
/** Timing of the last generation (tests read it): { ms, sheets, invalid }. */
export const ENEMY_ART_STATS = { ms: 0, sheets: 0, invalid: 0 };

const LITTLE_ENDIAN = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
function packHex(hex) {
    if (hex.startsWith('rgba')) return 0;
    const v = parseInt(hex.slice(1), 16);
    const [r, g, b] = [v >> 16, (v >> 8) & 255, v & 255];
    return LITTLE_ENDIAN ? ((255 << 24) | (b << 16) | (g << 8) | r) >>> 0 : ((r << 24) | (g << 16) | (b << 8) | 255) >>> 0;
}
const MAGENTA = packHex('#FF00FF');
const BLACK = packHex('#000000');

/** The enemy's palette, characters -> packed RGBA (base + its accents). */
export function resolvePalette(accents = {}) {
    const out = {};
    for (const [c, hex] of Object.entries({ ...BASE_PALETTE, ...accents })) out[c] = packHex(hex);
    return out;
}

/** -1 if the frame is valid, else the first bad row (frame.length mismatch reports row frame.length). */
export function invalidRow(frame, w, h, palette) {
    if (!Array.isArray(frame)) return 0;
    for (let r = 0; r < h; r++) {
        const row = frame[r];
        if (typeof row !== 'string' || row.length !== w) return r;
        for (let i = 0; i < w; i++) if (!(row[i] in palette)) return r;
    }
    return frame.length === h ? -1 : h;
}

/**
 * One enemy's sheet: every state's frames side by side on a canvas. Returns
 * { canvas, invalid } (invalid = frames replaced by the checkerboard).
 */
export function renderSheet(type, art) {
    const { w, h } = art;
    const palette = resolvePalette(art.accents);
    const frames = ENEMY_STATES.flatMap(([state, n]) => Array.from({ length: n }, (_, i) => [state, i, art.frames?.[state]?.[i]]));
    const W = w * frames.length;
    const image = new ImageData(W, h);
    const px = new Uint32Array(image.data.buffer);
    let invalid = 0;
    frames.forEach(([state, i, frame], col) => {
        const ox = col * w;
        const bad = invalidRow(frame, w, h, palette);
        if (bad >= 0) {
            invalid++;
            console.error(`Invalid sprite frame [${type}:${state}:${i}] at row ${bad}`);
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) px[y * W + ox + x] = ((x >> 2) + (y >> 2)) % 2 ? BLACK : MAGENTA;
            return;
        }
        for (let y = 0; y < h; y++) {
            const row = frame[y];
            const base = y * W + ox;
            for (let x = 0; x < w; x++) px[base + x] = palette[row[x]];
        }
    });
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = h;
    canvas.getContext('2d').putImageData(image, 0, 0);
    return { canvas, invalid };
}

/**
 * Adds every regular enemy's sheet (frames named 0..12) and its idle / move / attack /
 * death animations. Textures and animations are global, so a second call is a no-op.
 */
export function createEnemySprites(scene) {
    const all = scene.cache.json.get(ENEMY_FRAMES_KEY);
    if (!all) return;
    const t0 = performance.now();
    let sheets = 0;
    let invalid = 0;
    for (const [type, art] of Object.entries(all)) {
        const key = enemyArtKey(type);
        if (scene.textures.exists(key)) continue;
        const sheet = renderSheet(type, art);
        invalid += sheet.invalid;
        const tex = scene.textures.addCanvas(key, sheet.canvas);
        const count = ENEMY_STATES.reduce((s, [, n]) => s + n, 0);
        for (let i = 0; i < count; i++) tex.add(i, 0, i * art.w, 0, art.w, art.h);
        let start = 0;
        for (const [state, n, frameRate, repeat] of ENEMY_STATES) {
            const anim = `${key}-${state}`;
            if (!scene.anims.exists(anim)) {
                scene.anims.create({ key: anim, frames: scene.anims.generateFrameNumbers(key, { start, end: start + n - 1 }), frameRate, repeat });
            }
            start += n;
        }
        sheets++;
    }
    if (sheets) Object.assign(ENEMY_ART_STATS, { ms: performance.now() - t0, sheets, invalid });
}
