// Phase 3: biome wave lists (finite), the Endless generator and Warden escalation,
// in Node (pure data + pure functions, no page).
import { test, expect } from '@playwright/test';
import { BIOME_WAVES, ENDLESS_WAVES, SPAWNABLE, WARDEN_RULES, PORTAL } from '../src/data/biomeWaves.js';
import { MAPS, MAP_ORDER, BIOME_OPTIONS, WARDEN_EVERY_WAVES } from '../src/data/maps.js';
import { waveAt, wardenFor, isBiomeRun } from '../src/systems/BiomeWaves.js';
import { WAVE_COUNT, BOSS_WAVES, W10_WARDEN_WAVE, bossCadence } from '../src/waves.js';

const finite = (mapId) => ({ mode: 'biome', mapId, rotation: [] });
const endless = () => {
    const o = BIOME_OPTIONS.find((x) => x.mode === 'endless');
    return { mode: 'endless', mapId: o.rotation[0], rotation: o.rotation };
};
const count = (w) => Object.values(w.enemies).reduce((a, b) => a + b, 0);

test('every biome authors six fight templates of spawnable enemies', () => {
    expect(Object.keys(BIOME_WAVES).sort()).toEqual([...MAP_ORDER].sort());
    for (const id of MAP_ORDER) {
        const list = BIOME_WAVES[id].fights;
        expect(list).toHaveLength(6);
        list.forEach((w, i) => {
            expect(w.warden, `${id} fight ${i + 1}`).toBeUndefined();
            for (const t of Object.keys(w.enemies)) expect(SPAWNABLE, `${id} fight ${i + 1}`).toContain(t);
            expect(w.elite).toBeGreaterThanOrEqual(0);
        });
    }
});

test('waveAt (finite): 30 waves, the Warden on 10, cadence bosses on 5/15/20/25/30, the last flagged, past the end null', () => {
    for (const id of MAP_ORDER) {
        const rc = finite(id);
        const waves = Array.from({ length: WAVE_COUNT }, (_, i) => waveAt(rc, i));
        expect(waves.filter((w) => w.warden).map((w) => [w.index, w.cycle])).toEqual([[W10_WARDEN_WAVE - 1, 0]]);
        expect(waves.filter((w) => w.boss).map((w) => [w.index + 1, w.boss.id])).toEqual(BOSS_WAVES.map((n) => [n, bossCadence[id][n]]));
        expect(waves.map((w) => w.last)).toEqual(waves.map((_, i) => i === WAVE_COUNT - 1));
        expect(waves.every((w) => w.total === WAVE_COUNT && w.mapId === id)).toBe(true);
        expect(count(waves[0])).toBeGreaterThanOrEqual(2);
        // Fight waves use the template of their 5-wave block.
        expect(waves[0].enemies).toEqual(BIOME_WAVES[id].fights[0].enemies);
        expect(waves[28].enemies).toEqual(BIOME_WAVES[id].fights[5].enemies);
        expect(waveAt(rc, WAVE_COUNT)).toBeNull();
    }
    expect(waveAt({ mode: 'campaign' }, 0)).toBeNull();
    expect(isBiomeRun({ mode: 'campaign' })).toBe(false);
});

test('Endless generator: rotates biomes, a Warden closes each, waves grow and stay capped', () => {
    const rc = endless();
    const W = ENDLESS_WAVES.wavesPerBiome;
    expect(W).toBe(WARDEN_EVERY_WAVES);
    expect(W).toBe(BIOME_OPTIONS.find((x) => x.mode === 'endless').swapEveryWaves);
    const waves = Array.from({ length: W * 12 }, (_, i) => waveAt(rc, i));
    waves.forEach((w, i) => {
        expect(w.cycle).toBe(Math.floor(i / W));
        expect(w.mapId).toBe(rc.rotation[w.cycle % rc.rotation.length]);
        expect(w.warden).toBe(i % W === W - 1);
        expect(w.last).toBe(false);
        expect(w.total).toBeNull();
        if (!w.warden) {
            expect(count(w)).toBeGreaterThanOrEqual(2);
            expect(count(w)).toBeLessThanOrEqual(ENDLESS_WAVES.maxEnemiesPerWave);
            for (const t of Object.keys(w.enemies)) expect(SPAWNABLE).toContain(t);
        }
    });
    // Fight 0 of each cycle never shrinks; archetypes join from archetypesFromCycle.
    const firsts = waves.filter((_, i) => i % W === 0);
    for (let c = 1; c < firsts.length; c++) expect(count(firsts[c])).toBeGreaterThanOrEqual(count(firsts[c - 1]));
    const hasArch = (w) => ENDLESS_WAVES.archetypes.some((a) => w.enemies[a]);
    expect(firsts.slice(0, ENDLESS_WAVES.archetypesFromCycle).some(hasArch)).toBe(false);
    expect(firsts.slice(ENDLESS_WAVES.archetypesFromCycle).every(hasArch)).toBe(true);
    // Elite chance rises per cycle up to its cap.
    const elites = firsts.map((w) => w.elite);
    for (let c = 1; c < elites.length; c++) expect(elites[c]).toBeGreaterThanOrEqual(elites[c - 1]);
    expect(Math.max(...elites)).toBeLessThanOrEqual(ENDLESS_WAVES.elite.max);
    // Deterministic.
    expect(waveAt(rc, 25)).toEqual(waveAt(rc, 25));
});

test('Warden escalation: hp grows per cycle, telegraphs shorten to a floor', () => {
    for (const id of MAP_ORDER) {
        const base = MAPS[id].biomeWarden;
        const at = (cycle) => wardenFor({ mapId: id, cycle });
        expect(at(0).hp).toBe(base.hp);
        expect(at(3).hp).toBe(base.hp + 3 * base.hpPerCycle);
        expect(at(0).telegraphMult).toBe(1);
        expect(at(1).telegraphMult).toBeLessThan(1);
        expect(at(50).telegraphMult).toBe(ENDLESS_WAVES.wardenTelegraphMin);
        expect(at(2)).toMatchObject({ id: base.id, name: base.name, base: base.base, cycle: 2 });
    }
    expect(WARDEN_RULES.bonusPerkDrafts).toBeGreaterThanOrEqual(0);
    expect(PORTAL.armMs).toBeGreaterThan(0);
});
