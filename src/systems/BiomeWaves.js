// Biome wave source (Phase 3). One function the GameScene asks for "wave N of
// this run": a specific biome reads its finite list from src/data/biomeWaves.js,
// Endless Rotation generates the wave. No Phaser, no randomness, no clock, so the
// same (runConfig, waveIndex) always gives the same wave (tests rely on it).
//
// waveAt() returns { index, mapId, cycle, warden, enemies, elite, last, total }
//   enemies: { <SPAWNABLE type>: count } (empty for a Warden wave)
//   cycle:   Wardens already met in this run (finite) / biomes cleared (endless)
//   last:    true on the final wave of a finite run (its portal is the exit)
//   total:   wave count of a finite run, null for Endless
import { BIOME_WAVES, ENDLESS_WAVES, SPAWNABLE } from '../data/biomeWaves.js';
import { MAPS } from '../data/maps.js';

export function isBiomeRun(runConfig) {
    return !!runConfig && (runConfig.mode === 'biome' || runConfig.mode === 'endless');
}

function finiteWave(runConfig, index) {
    const list = BIOME_WAVES[runConfig.mapId].waves;
    const def = list[index];
    if (!def) return null;
    const cycle = list.slice(0, index).filter((w) => w.warden).length;
    return {
        index, mapId: runConfig.mapId, cycle, warden: !!def.warden,
        enemies: def.warden ? {} : { ...def.enemies }, elite: def.elite ?? 0,
        last: index === list.length - 1, total: list.length,
    };
}

function endlessWave(runConfig, index) {
    const E = ENDLESS_WAVES;
    const rotation = runConfig.rotation && runConfig.rotation.length ? runConfig.rotation : Object.keys(MAPS);
    const cycle = Math.floor(index / E.wavesPerBiome);
    const pos = index % E.wavesPerBiome;
    const mapId = rotation[cycle % rotation.length];
    const warden = pos === E.wavesPerBiome - 1;
    const enemies = {};
    if (!warden) {
        // Archetypes first (their share is reserved under the cap), then the basic types.
        const wanted = cycle >= E.archetypesFromCycle ? Math.floor(E.archetypesPerCycle * (cycle - E.archetypesFromCycle + 1) + 0.5) : 0;
        const extra = Math.min(wanted, Math.floor(E.maxEnemiesPerWave / 2));
        for (let k = 0; k < extra; k++) {
            const type = E.archetypes[(cycle + k) % E.archetypes.length];
            enemies[type] = (enemies[type] ?? 0) + 1;
        }
        let total = extra;
        for (const type of SPAWNABLE) {
            if (E.archetypes.includes(type)) continue;
            const n = Math.round((E.base[type] ?? 0) + (E.perCycle[type] ?? 0) * cycle + (E.perFight[type] ?? 0) * pos);
            const capped = Math.max(0, Math.min(n, E.maxEnemiesPerWave - total));
            if (capped > 0) { enemies[type] = capped; total += capped; }
        }
    }
    const elite = Math.min(E.elite.max, E.elite.base + E.elite.perCycle * cycle);
    return { index, mapId, cycle, warden, enemies, elite: warden ? 0 : elite, last: false, total: null };
}

/** Wave `index` (0-based) of a biome run, or null past the end of a finite list. */
export function waveAt(runConfig, index) {
    if (!isBiomeRun(runConfig) || index < 0) return null;
    return runConfig.mode === 'endless' ? endlessWave(runConfig, index) : finiteWave(runConfig, index);
}

/** The Warden for a wave: the biome's maps.js biomeWarden, escalated by the wave's cycle. */
export function wardenFor(wave) {
    const W = MAPS[wave.mapId].biomeWarden;
    const E = ENDLESS_WAVES;
    return {
        ...W,
        hp: W.hp + W.hpPerCycle * wave.cycle,
        telegraphMult: Math.max(E.wardenTelegraphMin, E.wardenTelegraphPerCycle ** wave.cycle),
        cycle: wave.cycle,
    };
}
