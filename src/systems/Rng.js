// Seeded randomness. Every gameplay roll draws from one module-level stream (rand / shuffle);
// GameScene.create reseeds it with the run seed, so a Daily Run replays the same rolls.
// Math.random() is used only to pick a fresh run seed, plus for sound and cosmetic VFX elsewhere.

/** mulberry32: a fast 32-bit seeded generator. Returns () => float in [0, 1). */
export function createRng(seed = 0) {
    let s = seed >>> 0;
    const next = () => {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    return next;
}

/** A fresh run seed (the only gameplay-adjacent Math.random: it picks the seed, nothing else). */
export const randomSeed = () => Math.floor(Math.random() * 0x100000000) >>> 0;

let gameRng = createRng(randomSeed());
export function seedGameRng(seed) { gameRng = createRng(seed >>> 0); }
export const rand = () => gameRng();
/** In-place Fisher-Yates shuffle on the main-game stream. */
export function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}
