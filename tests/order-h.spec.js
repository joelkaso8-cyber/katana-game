// Order H: difficulty and balance. Pure checks in Node (no browser).
import { test, expect } from '@playwright/test';
import {
    POST_BOSS_HEAL_FRACTION, WAVE_COUNT, waveDifficulty, waveDamageMult, waveCooldownMult, waveProjectileMult,
    ATTACK_COOLDOWN_FLOOR_MS, AGGRESSION_BANDS,
} from '../src/waves.js';
import { CONFIG } from '../src/config.js';
import { CHARACTERS } from '../src/data/characters.js';

const hitsToKill = (hp, hit) => Math.ceil(hp / hit);

test('a. POST_BOSS_HEAL_FRACTION is the single shared 0.25', () => {
    expect(POST_BOSS_HEAL_FRACTION).toBe(0.25);
});

test('survivability: a fresh hero dies in 3-4 standard hits and 2 boss hits; a max-HP-upgraded hero lasts longer', () => {
    const fresh = CONFIG.PLAYER_MAX_HP;
    expect(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE)).toBeGreaterThanOrEqual(3);
    expect(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE)).toBeLessThanOrEqual(4);
    expect(hitsToKill(fresh, CONFIG.BOSS_SHOT_DAMAGE)).toBe(2);
    expect(hitsToKill(fresh, CONFIG.PHANTOM_DASH_DAMAGE)).toBe(2);
    expect(hitsToKill(fresh, CONFIG.VANCE_LUNGE_DAMAGE)).toBe(2);
    const upgraded = fresh + CONFIG.UPGRADE_MAX_LEVEL * CONFIG.UPGRADE_HP_PER_LEVEL;
    expect(hitsToKill(upgraded, CONFIG.RUSHER_DAMAGE)).toBeGreaterThan(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE));
});

test('b. waveDifficulty is strictly monotonic W1 < W10 < W20 < W30 < W31 < W35 < W40, with sane bounds', () => {
    const w = [1, 10, 20, 30, 31, 35, 40].map(waveDifficulty);
    for (let i = 1; i < w.length; i++) expect(w[i], `step ${i}`).toBeGreaterThan(w[i - 1]);
    expect(w[0]).toBe(1);
    expect(w[3]).toBeCloseTo(2.71, 9);
    expect(w[6]).toBeLessThan(3.2);                   // no cliff or spike past W30
    expect(w[4] - w[3]).toBeLessThan(0.1);
    for (let n = 2; n <= 45; n++) expect(waveDifficulty(n) / waveDifficulty(n - 1) - 1, `W${n}`).toBeLessThanOrEqual(0.15); // HP growth <= 15%/wave
});

test('aggression bands: onboarding is gentle, cooldowns shrink 2-3% per wave on W6-15 and reach ~30% by W25', () => {
    for (let n = 2; n <= 5; n++) {
        expect(waveDamageMult(n) / waveDamageMult(n - 1) - 1, `W${n}`).toBeLessThanOrEqual(0.1);
        expect(waveCooldownMult(n), `W${n}`).toBe(1);
    }
    for (let n = 6; n <= 15; n++) {
        const step = waveCooldownMult(n - 1) - waveCooldownMult(n);
        expect(step, `W${n}`).toBeGreaterThanOrEqual(0.02);
        expect(step, `W${n}`).toBeLessThanOrEqual(0.03);
    }
    expect(waveCooldownMult(25)).toBeCloseTo(0.7, 9);
    for (let n = 2; n <= 45; n++) {
        expect(waveCooldownMult(n)).toBeLessThanOrEqual(waveCooldownMult(n - 1));
        expect(waveProjectileMult(n)).toBeGreaterThanOrEqual(waveProjectileMult(n - 1));
        expect(waveDamageMult(n)).toBeGreaterThanOrEqual(waveDamageMult(n - 1));
    }
    expect(AGGRESSION_BANDS.map((b) => b.lastWave)).toEqual([5, 15, 30]);
    expect(ATTACK_COOLDOWN_FLOOR_MS).toBe(400);
});

test('d. no non-boss enemy hits for 100% of a fresh hero, on any wave, for any character', () => {
    const hits = [
        CONFIG.RUSHER_DAMAGE, CONFIG.BULLET_DAMAGE, CONFIG.DRONE_DAMAGE, CONFIG.TURRET_SHOT_DAMAGE,
        ...Object.values(CONFIG.ARCHETYPES).map((d) => d.damage),
    ];
    const heroes = Object.values(CHARACTERS).map((c) => Math.round(CONFIG.PLAYER_MAX_HP * c.stats.hp) / (c.stats.damageTaken ?? 1));
    const fresh = Math.min(...heroes);
    for (let n = 1; n <= WAVE_COUNT + 15; n++) {
        for (const base of hits) {
            const hit = Math.round(base * waveDamageMult(n));
            expect(hit, `W${n} base ${base}`).toBeLessThan(fresh * 0.6); // also keeps every regular hit under 60%
        }
    }
});

test('W10+ compositions pair rushdown with ranged threats, so corner camping is punished', () => {
    for (let n = 11; n <= WAVE_COUNT; n++) {
        const w = CONFIG.WAVES[n - 1];
        if (w.boss) continue;
        expect(w.rushers, `W${n} rushers`).toBeGreaterThan(0);
        expect(w.gunners + w.turrets, `W${n} ranged`).toBeGreaterThan(0);
    }
});
