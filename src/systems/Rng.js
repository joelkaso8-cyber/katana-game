// Seeded randomness. Every gameplay roll draws from one module-level stream (rand / shuffle);
// GameScene.create reseeds it with the run seed, so a Daily Run replays the same rolls.
// Run seeds come from the clock (src/runState.js); Math.random() is left to sound and cosmetic VFX.

/** FNV-1a: a string seed (e.g. a date key) as an unsigned 32-bit number. */
export function stringToSeed(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
}

/** mulberry32: a fast 32-bit seeded generator. Accepts a number or a string seed. Returns () => float in [0, 1). */
export function createRng(seed = 0) {
    let s = (typeof seed === 'string' ? stringToSeed(seed) : seed) >>> 0;
    const next = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return next;
}

let gameRng = createRng(Date.now() >>> 0);
export function seedGameRng(seed) { gameRng = createRng(seed); }
export const rand = () => gameRng();
/** In-place Fisher-Yates shuffle on the main-game stream. */
export function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}
