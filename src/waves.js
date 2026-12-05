// Wave structure: the single source of truth for every 30-wave stage (the story
// campaign and each finite biome run). Pure data and pure functions: no Phaser, no
// CONFIG import (config.js builds CONFIG.WAVES from this file), no randomness.
//
// Waves are 1-based here (wave 1 = waveIndex 0 in the GameScene).
//   W1-4        onboarding: ONBOARDING caps (HP x0.6, budget 8, 6 at once, 1 Elite, no swarm)
//   BOSS_WAVES  campaign bosses (bossCadence), each with its own minion cap
//   W10         the stage's Warden milestone (a biome Warden, never a campaign boss)
//   the rest    fights; regular enemies scale with waveDifficulty(wave)
// Later modes import these constants; nobody re-implements the formula or the lists.
import { MAPS, MAP_ORDER } from './data/maps.js';

export const WAVE_COUNT = 30;
export const BOSS_WAVES = Object.freeze([5, 15, 20, 25, 30]);
export const W10_WARDEN_WAVE = 10;
export const BASE_DIFFICULTY = 1.0;
// Roguelike rebalance (2026-12-05): one lever each, on top of the wave curves below.
export const ENEMY_HP_MULT = 1.75;    // regular enemies: a W1 rusher takes ~4 base hits, a W30 one ~10
export const ENEMY_DAMAGE_MULT = 1.25; // regular enemies' hits (a 20 rusher hit lands for 25 on W1)
export const BOSS_HP_MULT = 1.75;     // campaign bosses, the Phantom, Dr. Vance and every Warden

// Three tiers: waves 1-10 teach, 11-20 build, 21-30 peak. Each wave adds its tier's
// growth (enemy HP only) and speedGrowth, so later tiers climb slower: HP never turns
// into a sponge. Tiers also allow a few more enemies and enemy shots at once.
// Pressure comes from aggression instead (see the three bands below): attack
// cadence, projectile speed and a small damage step. Past wave 30 (Endless) HP
// keeps climbing by ENDLESS_GROWTH per wave and the rest holds at the W30 values.
export const WAVE_TIERS = Object.freeze([
    Object.freeze({ lastWave: 10, growth: 0.09, speedGrowth: 0.02, maxConcurrent: 8, maxProjectiles: 8 }),
    Object.freeze({ lastWave: 20, growth: 0.06, speedGrowth: 0.012, maxConcurrent: 10, maxProjectiles: 10 }),
    Object.freeze({ lastWave: 30, growth: 0.03, speedGrowth: 0.006, maxConcurrent: 12, maxProjectiles: 12 }),
]);
export const DIFFICULTY_GROWTH = WAVE_TIERS[0].growth;
export const ENDLESS_GROWTH = 0.02;

// Aggression bands: W1-5 fair onboarding, W6-15 the step change, W16-30 high pressure.
// Per wave inside a band: damage (+ of base hit), attack cooldown (- of base), projectile speed (+).
export const AGGRESSION_BANDS = Object.freeze([
    Object.freeze({ lastWave: 5, damage: 0.015, cooldown: 0, projectile: 0 }),
    Object.freeze({ lastWave: 15, damage: 0.01, cooldown: 0.025, projectile: 0.02 }),
    Object.freeze({ lastWave: 30, damage: 0.005, cooldown: 0.005, projectile: 0.005 }),
]);

// Readability floors: no attack cooldown and no wind-up gets shorter than these at
// any wave, so every attack still reads and can be parried.
export const ATTACK_COOLDOWN_FLOOR_MS = 400;
export const TELEGRAPH_FLOOR_MS = 300;
export const POST_BOSS_HEAL_FRACTION = 0.15;
// Every boss wave but the last heals on clear (the last one ends the stage).
export const POST_BOSS_HEAL_WAVES = Object.freeze(BOSS_WAVES.slice(0, -1));

// enemyBudget is a weighted sum: a regular enemy costs 1, an Elite 3, a Warden 8.
export const ENEMY_WEIGHTS = Object.freeze({ grunt: 1, elite: 3, warden: 8 });

// Waves 1-4: short, readable fights with a snappy cadence.
export const ONBOARDING = Object.freeze({
    lastWave: 4,
    hpScale: 1,           // no HP discount any more (the rebalance): small budgets keep waves 1-4 short
    enemyBudget: 8,
    maxConcurrent: 6,
    maxElites: 1,
    swarmEvents: false,   // no 'swarm' enemies (they spawn as drones instead)
    intermissionMs: 600,  // vs CONFIG.WAVE_INTERMISSION_MS later
});

// Most minions alive at once beside a boss; they arrive one at a time, every
// BOSS_MINION_STAGGER_MS, while the boss lives. 0 = a pure duel.
export const BOSS_MINION_CAPS = Object.freeze({ 5: 0, 15: 4, 20: 0, 25: 6, 30: 8 });
export const BOSS_MINION_STAGGER_MS = 2500;
export const BOSS_MINION_TYPES = Object.freeze(['rusher', 'gunner']);

// W30 fallback HP when a stage repeats its W20 boss (see buildCadence).
export const W30_REUSE_HP_MULT = 1.5;

const clampWave = (wave) => Math.min(WAVE_COUNT, Math.max(1, wave));

/** The WAVE_TIERS entry for a 1-based wave (waves past 30 use the last tier). */
export const waveTier = (wave) => WAVE_TIERS.find((t) => clampWave(wave) <= t.lastWave);

/** Sum of a tier field over waves 2..wave: every wave adds its own tier's step. */
function tieredGrowth(wave, key) {
    let total = 0;
    for (let w = 2; w <= clampWave(wave); w++) total += waveTier(w)[key];
    return total;
}

/**
 * Non-boss HP multiplier: 1 on wave 1, 1.81 on W10, 2.41 on W20, 2.71 on W30, then
 * +ENDLESS_GROWTH per wave (Endless and recycled bosses ask past W30): strictly rising.
 */
export function waveDifficulty(wave) {
    return BASE_DIFFICULTY * (1 + tieredGrowth(wave, 'growth') + ENDLESS_GROWTH * Math.max(0, wave - WAVE_COUNT));
}

/** Sum of an AGGRESSION_BANDS field over waves 2..wave (holds at W30). */
function bandSum(wave, key) {
    let total = 0;
    for (let w = 2; w <= clampWave(wave); w++) total += AGGRESSION_BANDS.find((b) => w <= b.lastWave)[key];
    return total;
}

/** Damage multiplier on a regular enemy's hit: ENEMY_DAMAGE_MULT x (1 on W1, 1.06 on W5, 1.16 on W15, 1.235 on W30). */
export const waveDamageMult = (wave) => ENEMY_DAMAGE_MULT * (1 + bandSum(wave, 'damage'));

/** Attack-cooldown multiplier: 1 through W5, 0.75 on W15, 0.70 on W25, 0.675 on W30 (the 400 ms floor still applies). */
export const waveCooldownMult = (wave) => 1 - bandSum(wave, 'cooldown');

/** Enemy projectile speed multiplier: 1 through W5, 1.2 on W15, 1.275 on W30. */
export const waveProjectileMult = (wave) => 1 + bandSum(wave, 'projectile');

/** Regular-enemy speed multiplier: 1.18 on W10, 1.30 on W20, 1.36 on W30. */
export function waveSpeedMult(wave) {
    return 1 + tieredGrowth(wave, 'speedGrowth');
}

/** An attack cooldown scaled by waveCooldownMult, never below ATTACK_COOLDOWN_FLOOR_MS. */
export function attackCooldownMs(baseMs, mult = 1) {
    return Math.max(ATTACK_COOLDOWN_FLOOR_MS, baseMs * mult);
}

/** A wind-up after any scaling (Endless Wardens, enraged bosses): never below TELEGRAPH_FLOOR_MS. */
export const telegraphMs = (ms) => Math.max(TELEGRAPH_FLOOR_MS, ms);

/** 'boss' | 'warden' | 'fight' for a 1-based wave of a 30-wave stage. */
export function waveKind(wave) {
    if (BOSS_WAVES.includes(wave)) return 'boss';
    if (wave === W10_WARDEN_WAVE) return 'warden';
    return 'fight';
}

// Glitch Market: a shop beat after the chip draft on every 5th wave except the last.
export const MARKET_WAVES = Object.freeze([5, 10, 15, 20, 25]);
export const isMarketWave = (wave) => MARKET_WAVES.includes(wave);

/**
 * Target combat time for a 1-based wave, in seconds { min, max }: fights 45-90 s,
 * every 5th wave (the stage's mid-bosses) 60-90 s, every 10th (Warden / big boss) 120-240 s.
 * Telemetry only: GameScene logs each wave's real combat time against it (waveLog); it never
 * changes spawn counts (that needs live playtests).
 */
export function waveLengthBudget(wave) {
    if (wave % 10 === 0) return { min: 120, max: 240 };
    if (wave % 5 === 0) return { min: 60, max: 90 };
    return { min: 45, max: 90 };
}

export const isOnboardingWave = (wave) => wave >= 1 && wave <= ONBOARDING.lastWave;

/**
 * Spawn rules for a wave. Onboarding waves carry their own caps; later fights keep
 * their authored size (no budget) under their tier's concurrency and shot caps.
 */
export function waveParams(wave) {
    const onboarding = isOnboardingWave(wave);
    const tier = waveTier(wave);
    return {
        wave,
        kind: waveKind(wave),
        difficulty: waveDifficulty(wave),
        speedMult: waveSpeedMult(wave),
        cooldownMult: waveCooldownMult(wave),
        damageMult: waveDamageMult(wave),
        projectileMult: waveProjectileMult(wave),
        maxProjectiles: tier.maxProjectiles,
        onboarding,
        hpScale: onboarding ? ONBOARDING.hpScale : 1,
        enemyBudget: onboarding ? ONBOARDING.enemyBudget : null,
        maxConcurrent: onboarding ? ONBOARDING.maxConcurrent : tier.maxConcurrent,
        maxElites: onboarding ? ONBOARDING.maxElites : null,
        swarmEvents: !onboarding,
        intermissionMs: onboarding ? ONBOARDING.intermissionMs : null,
        minionCap: BOSS_MINION_CAPS[wave] ?? 0,
    };
}

/** Weighted cost of `count` regular enemies of which `elites` are Elites. */
export function budgetCost(count, elites = 0) {
    return (count - elites) * ENEMY_WEIGHTS.grunt + elites * ENEMY_WEIGHTS.elite;
}

/**
 * Applies a wave's onboarding rules to a spawn queue (enemy type ids), in place:
 * swarms become drones when swarm events are off, and the queue is trimmed from
 * the end until it fits the budget with room for the allowed Elites.
 */
export function fitQueue(queue, wave) {
    const p = waveParams(wave);
    if (!p.swarmEvents) for (let i = 0; i < queue.length; i++) if (queue[i] === 'swarm') queue[i] = 'drone';
    if (p.enemyBudget !== null) {
        const elites = (n) => Math.min(n, p.maxElites ?? n);
        while (queue.length > 0 && budgetCost(queue.length, elites(queue.length)) > p.enemyBudget) queue.pop();
    }
    return queue;
}

// ---------------------------------------------------------------- wave state

// GameScene.waveState: 'spawning' (telegraphs landing) -> 'active' -> 'intermission'
// (cleared: perks, shop, comms) -> the next wave; or 'portal' (a biome gate holds the
// run) or 'complete' (the stage is won: input released, nothing advances again).
// Counts: scheduledCount (every enemy the wave has planned, incl. backlog, boss
// minions and Splitter clones), spawnedCount (of those, live so far) and
// aliveWaveEnemies (on the field now).

/** A wave is done only when every scheduled enemy has spawned and none is alive. */
export const isWaveComplete = ({ scheduledCount, spawnedCount, aliveWaveEnemies }) =>
    spawnedCount === scheduledCount && aliveWaveEnemies === 0;

/** Enemies still to beat this wave: not yet spawned plus alive. */
export const waveRemaining = ({ scheduledCount, spawnedCount, aliveWaveEnemies }) =>
    scheduledCount - spawnedCount + aliveWaveEnemies;

/** The HUD line under "WAVE n / 30": progress while fighting, a cue between waves. */
export function waveProgressLabel(s) {
    if (s.waveState === 'spawning' || s.waveState === 'active') {
        return s.scheduledCount > 0 ? `ENEMIES LEFT ${waveRemaining(s)} / ${s.scheduledCount}` : '';
    }
    if (s.waveState === 'intermission') return 'WAVE CLEARED';
    if (s.waveState === 'portal') return 'ENTER THE PORTAL';
    if (s.waveState === 'complete') return `ALL ${WAVE_COUNT} WAVES CLEARED`;
    return '';
}

// ---------------------------------------------------------------- bosses

// Campaign bosses by id. Each entry is the spawnBoss option set (kind picks the
// class in enemy.js; no kind = the hovering BossEnemy).
export const CAMPAIGN_BOSSES = Object.freeze({
    SLUM_ENFORCER: Object.freeze({ id: 'SLUM_ENFORCER', name: 'SLUM ENFORCER', hp: 20, fireMs: 2000, tint: 0xff8a5a }),
    VAULT_GUARDIAN: Object.freeze({ id: 'VAULT_GUARDIAN', name: 'VAULT GUARDIAN', hp: 40, fireMs: 1400, tint: 0xff5a5a }),
    // HP scales with the wave: PHANTOM_BASE_HP x (wave / 10).
    CHRONOS_PHANTOM: Object.freeze({ id: 'CHRONOS_PHANTOM', kind: 'phantom', name: 'CHRONOS PHANTOM', tint: 0xa066ff }),
    WARDEN_PRIME: Object.freeze({ id: 'WARDEN_PRIME', name: 'WARDEN PRIME', hp: 60, fireMs: 1100, tint: 0xff3a6a }),
    DR_VANCE: Object.freeze({ id: 'DR_VANCE', kind: 'vance', name: 'DR. VANCE', hp: 80, tint: 0x66e0ff }),
});

// The five campaign bosses in BOSS_WAVES order (one per boss wave).
export const CAMPAIGN_BOSS_ORDER = Object.freeze(['SLUM_ENFORCER', 'VAULT_GUARDIAN', 'CHRONOS_PHANTOM', 'WARDEN_PRIME', 'DR_VANCE']);

// The campaign has no biome of its own; its W10 milestone is the Neon Rooftops Warden.
export const CAMPAIGN_STAGE_ID = 'CAMPAIGN';
export const CAMPAIGN_WARDEN_ID = 'NEON_SENTINEL';

/** Biome Warden ids, and the map each one belongs to. */
export const WARDEN_MAP = Object.freeze(Object.fromEntries(MAP_ORDER.map((id) => [MAPS[id].biomeWarden.id, id])));
export const wardenMapOf = (wardenId) => WARDEN_MAP[wardenId] ?? null;

/**
 * One stage's cadence: wave -> boss/warden id for waves 5/10/15/20/25/30.
 * `bosses` lists the stage's campaign bosses in BOSS_WAVES order. A stage with
 * fewer than BOSS_WAVES.length unique bosses fills W30 by reusing its W20 boss at
 * W30_REUSE_HP_MULT (1.5x) HP (see bossHpMult); every stage below has all five, so
 * today the fallback is a guard for future stages, covered by tests.
 */
export function buildCadence(bosses, wardenId) {
    const unique = [...new Set(bosses)];
    const cadence = { [W10_WARDEN_WAVE]: wardenId };
    // Short lists repeat their last boss for the waves they cannot fill...
    BOSS_WAVES.forEach((wave, i) => { cadence[wave] = unique[Math.min(i, unique.length - 1)]; });
    // ...and W30 always reuses the W20 boss then (1.5x HP via bossHpMult).
    if (unique.length < BOSS_WAVES.length) cadence[30] = cadence[20];
    return cadence;
}

/** stage id -> { 5, 10, 15, 20, 25, 30 } -> boss or Warden id. */
export const bossCadence = Object.freeze(Object.fromEntries([
    [CAMPAIGN_STAGE_ID, Object.freeze(buildCadence(CAMPAIGN_BOSS_ORDER, CAMPAIGN_WARDEN_ID))],
    ...MAP_ORDER.map((id) => [id, Object.freeze(buildCadence(CAMPAIGN_BOSS_ORDER, MAPS[id].biomeWarden.id))]),
]));

/** HP multiplier for a stage's boss wave: W30_REUSE_HP_MULT when W30 repeats the W20 boss. */
export function bossHpMult(stageId, wave, cadence = bossCadence[stageId]) {
    return cadence && wave === 30 && cadence[30] === cadence[20] ? W30_REUSE_HP_MULT : 1;
}

/**
 * spawnBoss options for a campaign boss wave of a stage. Returns null for the W10
 * Warden and fights. A reused W30 boss gets its HP multiplied (hpMult).
 */
export function campaignBossFor(stageId, wave) {
    const cadence = bossCadence[stageId];
    if (!cadence || waveKind(wave) !== 'boss') return null;
    const def = CAMPAIGN_BOSSES[cadence[wave]];
    const hpMult = bossHpMult(stageId, wave);
    return hpMult === 1 ? { ...def } : { ...def, hpMult };
}

/**
 * The campaign's 30 waves: `fights` (24 authored fight waves, in order) with the
 * boss waves and the W10 Warden filled in from bossCadence. CONFIG.WAVES uses it.
 */
export function buildStageWaves(stageId, fights) {
    const out = [];
    let f = 0;
    for (let wave = 1; wave <= WAVE_COUNT; wave++) {
        const kind = waveKind(wave);
        if (kind === 'boss') out.push({ boss: campaignBossFor(stageId, wave) });
        else if (kind === 'warden') out.push({ boss: { id: bossCadence[stageId][wave], warden: bossCadence[stageId][wave] } });
        else out.push(fights[f++]);
    }
    if (f !== fights.length) throw new Error(`buildStageWaves: ${fights.length} fights for ${f} fight slots`);
    return out;
}

/** Which of a biome's authored fight templates a fight wave uses (one per 5-wave block). */
export function fightTemplateIndex(wave, templates) {
    return Math.min(templates - 1, Math.floor((wave - 1) / 5));
}
