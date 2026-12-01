// Test fixture: a save v3 record with every character, weapon and stage unlocked.
import { CHARACTER_ORDER } from '../../src/data/characters.js';
import { WEAPON_ORDER } from '../../src/data/weapons.js';
import { BIOME_OPTIONS } from '../../src/data/maps.js';

/**
 * A v3-shaped save OBJECT (callers JSON.stringify it into neon_katana_save_v2) with
 * everything unlocked, currency.shards 0 and empty bestiary, progress and daily runs.
 * overrides replace defaults at the top-level key; to unlock additional characters
 * without losing defaults, pass a full `unlocks` object.
 * @param {object} [overrides]
 */
export function makeUnlockedSave(overrides = {}) {
    const base = {
        schemaVersion: 3,
        trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 },
            chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 },
            trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        currency: { shards: 0 },
        unlocks: {
            characters: CHARACTER_ORDER.slice(),
            weapons: WEAPON_ORDER.slice(),
            stages: BIOME_OPTIONS.map((o) => o.id),
            trails: ['default'],
        },
        progress: { perStage: {} },
        bestiary: { encountered: [], killsByEnemyId: {} },
        runs: { dailyBest: {}, dailyActive: { dateKey: null, snapshot: null } },
        deaths: { byStage: {} },
        settings: { musicVolume: 80, sfxVolume: 80, screenShake: 100, keybinds: {} },
    };
    return { ...base, ...overrides };
}
