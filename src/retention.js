// Retention layer for Neon Katana (the main game): Data-Cache tiers, the Game Over
// recap and NEXT UNLOCK line, the Daily Run seed and its per-hero board, hero
// Mastery ranks and the Assist settings. Pure functions and data, no Phaser:
// GameScene, the menu and save.js call in, and tests import it directly.

// ----- Data-Cache tiers (chests) -----
// shardMult multiplies the chest's shards; sound is an existing SoundFX method.
export const CACHE_TIERS = [
    { id: 'common',    name: 'COMMON',    weight: 0.70, shardMult: 1, flashColor: 0x66e0ff, sound: 'playChest' },
    { id: 'rare',      name: 'RARE',      weight: 0.22, shardMult: 2, flashColor: 0x66ffaa, sound: 'playShard' },
    { id: 'epic',      name: 'EPIC',      weight: 0.07, shardMult: 3, flashColor: 0xff007f, sound: 'playTeleport' },
    { id: 'legendary', name: 'LEGENDARY', weight: 0.01, shardMult: 5, flashColor: 0xffe600, sound: 'playVictory' },
];
export const CACHE_REVEAL_MS = 400;

/** One tier from rng() in [0, 1). The last tier catches any roll past the cumulative sum. */
export function rollCacheTier(rng) {
    const r = rng();
    let cum = 0;
    for (const tier of CACHE_TIERS) {
        cum += tier.weight;
        if (r < cum) return tier;
    }
    return CACHE_TIERS[CACHE_TIERS.length - 1];
}

// ----- Game Over recap -----

/**
 * The near-miss line. A run that ended 1-2 waves short of the best wave says so;
 * otherwise the lowest HP survived (below 35%); otherwise a clean run.
 */
export function closestCall({ wave = 0, bestWave = 0, minHpFrac = 1 } = {}) {
    const short = bestWave - wave;
    if (short >= 1 && short <= 2) return `CLOSEST CALL: ${short} WAVE${short > 1 ? 'S' : ''} SHORT OF YOUR BEST (${bestWave})`;
    if (minHpFrac > 0 && minHpFrac < 0.35) return `CLOSEST CALL: SURVIVED ON ${Math.max(1, Math.round(minHpFrac * 100))}% HP`;
    return 'CLOSEST CALL: NONE. A CLEAN RUN';
}

/** Deflect accuracy in %: parries out of parries + hits taken (0 when neither happened). */
export const deflectAccuracy = (parries, hitsTaken) =>
    parries + hitsTaken > 0 ? Math.round((100 * parries) / (parries + hitsTaken)) : 0;

/** The recap lines above the NEXT UNLOCK line. */
export function buildRecapLines(r) {
    const lines = [
        `WAVES ${r.wave}  ·  KILLS ${r.kills}  ·  BEST COMBO x${r.maxCombo}`,
        `DEFLECT ${deflectAccuracy(r.parries, r.hitsTaken)}%  ·  DAMAGE DEALT ${Math.round(r.damageDealt)}`,
        closestCall(r),
    ];
    if (r.assistUsed) lines.push('ASSIST ON: not ranked on the Daily board or for Mastery');
    return lines;
}

// ----- NEXT UNLOCK line -----

export const ALL_UNLOCKED_LINE = 'ALL ARMORY UPGRADES UNLOCKED — PURSUE HIGH SCORES';

/**
 * The cheapest unowned weapon or unmaxed upgrade level (a tie goes to the weapon).
 * weapons: [{ name, cost, owned }], upgrades: [{ name, cost, level, max }].
 */
export function buildRetentionLine({ shards = 0, weapons = [], upgrades = [] }) {
    let best = null;
    for (const w of weapons) if (!w.owned && w.cost > 0 && (!best || w.cost < best.cost)) best = w;
    for (const u of upgrades) if (u.level < u.max && (!best || u.cost < best.cost)) best = u;
    return best ? `NEXT UNLOCK: ${best.name} — ${shards}/${best.cost} SHARDS` : ALL_UNLOCKED_LINE;
}

// ----- Daily Run -----

/** YYYYMMDD for a local calendar day (the Daily Run seed and day id). */
export const dayId = (date = new Date()) => date.getFullYear() * 10000 + (date.getMonth() + 1) * 100 + date.getDate();
export const DAILY_BOARD_SIZE = 5;

/** Board order: deeper wave first, then more kills, then the faster time. */
const better = (a, b) => b.wave - a.wave || b.kills - a.kills || a.timeMs - b.timeMs;

/**
 * Today's board with `entry` added, best first, top DAILY_BOARD_SIZE. Older days'
 * entries drop off (each day has its own seed). Assist runs never enter.
 */
export function addDailyEntry(board, entry) {
    const today = board.filter((e) => e.day === entry.day);
    if (entry.assistUsed) return today;
    return [...today, { day: entry.day, wave: entry.wave, kills: entry.kills, timeMs: entry.timeMs }]
        .sort(better)
        .slice(0, DAILY_BOARD_SIZE);
}

// ----- Hero Mastery -----

export const MASTERY_RANKS = [5, 8, 11, 14]; // waves completed for ranks I-IV
export const MASTERY_NAMES = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Rank for one run: one per threshold met, plus one for a no-hit run that met any (max V). */
export function heroMasteryRank(wavesCompleted, noHit = false) {
    const rank = MASTERY_RANKS.filter((w) => wavesCompleted >= w).length;
    return rank > 0 && noHit ? rank + 1 : rank;
}

// ----- Assist settings (Celeste-style: adjustable, never shamed) -----

export const ASSIST_DEFAULTS = Object.freeze({ parryWindowDeltaMs: 0, damageTakenMult: 1, autoAimStrength: 0 });
export const PARRY_DELTA_RANGE = [-40, 80];
export const DAMAGE_TAKEN_OPTIONS = [0.5, 0.75, 1];

/** Clean assist settings: out-of-range or junk values fall back to the defaults. */
export function sanitizeAssist(raw) {
    const a = raw && typeof raw === 'object' ? raw : {};
    const [lo, hi] = PARRY_DELTA_RANGE;
    const p = Number(a.parryWindowDeltaMs);
    const aim = Number(a.autoAimStrength);
    return {
        parryWindowDeltaMs: Number.isFinite(p) ? Math.round(Math.min(hi, Math.max(lo, p))) : 0,
        damageTakenMult: DAMAGE_TAKEN_OPTIONS.includes(a.damageTakenMult) ? a.damageTakenMult : 1,
        autoAimStrength: Number.isFinite(aim) ? Math.min(1, Math.max(0, aim)) : 0,
    };
}

/** True when any assist setting differs from the default (the run is then flagged). */
export const assistActive = (a) =>
    a.parryWindowDeltaMs !== 0 || a.damageTakenMult !== 1 || a.autoAimStrength !== 0;

/** Extra parry window in ms: the hero's bonus plus the assist delta (stacks additively). */
export const parryWindowBonus = (heroBonusMs, assist) => (heroBonusMs || 0) + assist.parryWindowDeltaMs;
