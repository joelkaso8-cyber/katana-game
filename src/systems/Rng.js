// Seeded randomness for Neon Sovereign. Every gameplay roll (spawn mix, elite rolls, spawn
// points, crits, perk drafts, shrines, enemy timer jitter) goes through a generator made here:
//   run:  createRng(runSeed)                     scene.rng
//   wave: createRng(waveSeed(runSeed, wave))     WaveDirector (composition + elite rolls)
// Math.random() is used only above this factory (randomSeed picks a run seed) and for cosmetic
// effects (particles, rain, splatter, VHS lines, the music pad's detune).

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

/** Wave seed: runSeed + wave * 7919 (a prime, so neighbouring waves never share a stream). */
export const WAVE_SEED_STEP = 7919;
export const waveSeed = (runSeed, wave) => (runSeed + wave * WAVE_SEED_STEP) >>> 0;

/** A fresh run seed (the only gameplay-adjacent Math.random: it picks the seed, nothing else). */
export const randomSeed = () => Math.floor(Math.random() * 0x100000000) >>> 0;

/** Integer in [min, max] from rng. */
export const rngInt = (rng, min, max) => min + Math.floor(rng() * (max - min + 1));

/** Weighted pick from { key: weight } with rng (keys in insertion order). */
export function rngPick(rng, weights) {
    let total = 0;
    for (const k in weights) total += weights[k];
    let r = rng() * total;
    let last = null;
    for (const k in weights) {
        last = k;
        r -= weights[k];
        if (r < 0) return k;
    }
    return last;
}

// Neon Katana (the main game) draws every gameplay roll from one module-level stream.
// GameScene.create reseeds it with the run seed, so a Daily Run replays the same rolls.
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
