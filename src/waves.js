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
export const DIFFICULTY_GROWTH = 0.09;
export const BASE_DIFFICULTY = 1.0;
export const POST_BOSS_HEAL_FRACTION = 0.27;
// Every boss wave but the last heals on clear (the last one ends the stage).
export const POST_BOSS_HEAL_WAVES = Object.freeze(BOSS_WAVES.slice(0, -1));

// enemyBudget is a weighted sum: a regular enemy costs 1, an Elite 3, a Warden 8.
export const ENEMY_WEIGHTS = Object.freeze({ grunt: 1, elite: 3, warden: 8 });

// Waves 1-4: short, readable fights with a snappy cadence.
export const ONBOARDING = Object.freeze({
    lastWave: 4,
    hpScale: 0.6,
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

/** Non-boss difficulty multiplier: 1 on wave 1, +DIFFICULTY_GROWTH per wave after it. */
export function waveDifficulty(wave) {
    return BASE_DIFFICULTY * (1 + DIFFICULTY_GROWTH * (wave - 1));
}

/** 'boss' | 'warden' | 'fight' for a 1-based wave of a 30-wave stage. */
export function waveKind(wave) {
    if (BOSS_WAVES.includes(wave)) return 'boss';
    if (wave === W10_WARDEN_WAVE) return 'warden';
    return 'fight';
}

export const isOnboardingWave = (wave) => wave >= 1 && wave <= ONBOARDING.lastWave;

/**
 * Spawn rules for a wave. Onboarding waves carry their caps; later fights are as
 * authored (null = no cap) and only scale through `difficulty`.
 */
export function waveParams(wave) {
    const onboarding = isOnboardingWave(wave);
    return {
        wave,
        kind: waveKind(wave),
        difficulty: waveDifficulty(wave),
        onboarding,
        hpScale: onboarding ? ONBOARDING.hpScale : 1,
        enemyBudget: onboarding ? ONBOARDING.enemyBudget : null,
        maxConcurrent: onboarding ? ONBOARDING.maxConcurrent : null,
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
