// Loadout (Phase 2): the four picks for the next run and the RunConfig built
// from them. Every option list comes from the src/data registries; nothing here
// names a specific character, weapon, ability or biome.
//
// Persistence reuses the existing save slots with the preserved IDs:
//   character -> save v2 selectedCharacter (Phase S)   weapon -> EQUIPPED_WEAPON (Armory)
//   ability   -> save v2 selectedAbility (new, sparse) biome  -> save v2 selectedBiome (new, sparse)
// Locked or unknown picks never reach a run: resolveRunConfig() swaps them for
// the registry defaults.
import { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER_ID } from './data/characters.js';
import { WEAPON_ORDER, DEFAULT_WEAPON_ID } from './data/weapons.js';
import { ABILITY_ORDER, DEFAULT_ABILITY_ID } from './data/abilities.js';
import { BIOME_OPTIONS, DEFAULT_BIOME_OPTION_ID, MAPS } from './data/maps.js';
import { getCharacterState, ownsCharacter, selectCharacter, getAbilityBiomePicks, setAbilityBiomePicks, loadSave, isStageUnlocked } from './save.js';
import { isWeaponUnlocked, getEquippedWeapon, equipWeapon } from './upgrades.js';
import { createRng } from './systems/Rng.js';

export const LOADOUT_SLOTS = ['character', 'weapon', 'ability', 'biome'];

/** Option ids per slot, in registry order. */
export function loadoutOptions() {
    return {
        character: CHARACTER_ORDER.slice(),
        weapon: WEAPON_ORDER.slice(),
        ability: ABILITY_ORDER.slice(),
        biome: BIOME_OPTIONS.map((o) => o.id),
    };
}

/** Which options can be picked right now (characters, weapons and stages can be locked: save v3 unlocks). */
export function availability() {
    const save = loadSave();
    const state = getCharacterState(save);
    return {
        character: Object.fromEntries(CHARACTER_ORDER.map((id) => [id, ownsCharacter(id, state)])),
        weapon: Object.fromEntries(WEAPON_ORDER.map((id) => [id, isWeaponUnlocked(id)])),
        ability: Object.fromEntries(ABILITY_ORDER.map((id) => [id, true])),
        biome: Object.fromEntries(BIOME_OPTIONS.map((o) => [o.id, isStageUnlocked(o.id, save)])),
    };
}

export const DEFAULT_LOADOUT = Object.freeze({
    character: DEFAULT_CHARACTER_ID,
    weapon: DEFAULT_WEAPON_ID,
    ability: DEFAULT_ABILITY_ID,
    biome: DEFAULT_BIOME_OPTION_ID,
});

/**
 * The saved loadout (each slot falls back to its default when missing or locked).
 * With no ability saved yet, the character's startingAbilityId is used.
 */
export function getLoadout() {
    const picks = getAbilityBiomePicks();
    const character = getCharacterState().selected;
    const starting = CHARACTERS[character] ? CHARACTERS[character].startingAbilityId : DEFAULT_ABILITY_ID;
    return sanitizeLoadout({
        character,
        weapon: getEquippedWeapon(),
        ability: picks.ability ?? starting,
        biome: picks.biome,
    });
}

/** Replaces every empty, unknown or locked slot with its default. */
export function sanitizeLoadout(raw = {}) {
    const opts = loadoutOptions();
    const avail = availability();
    const out = {};
    for (const slot of LOADOUT_SLOTS) {
        const id = raw && raw[slot];
        out[slot] = opts[slot].includes(id) && avail[slot][id] ? id : DEFAULT_LOADOUT[slot];
    }
    return out;
}

/** Writes all four picks. Returns the loadout that was actually stored. */
export function saveLoadout(raw) {
    const l = sanitizeLoadout(raw);
    selectCharacter(l.character);
    equipWeapon(l.weapon);
    setAbilityBiomePicks({ ability: l.ability, biome: l.biome });
    return l;
}

/** A random pick per slot among the available options. rng: () => [0, 1). */
const loadoutRng = createRng(Date.now() >>> 0);
export function randomLoadout(rng = loadoutRng) {
    const opts = loadoutOptions();
    const avail = availability();
    const out = {};
    for (const slot of LOADOUT_SLOTS) {
        const pool = opts[slot].filter((id) => avail[slot][id]);
        out[slot] = pool.length ? pool[Math.floor(rng() * pool.length) % pool.length] : DEFAULT_LOADOUT[slot];
    }
    return out;
}

/**
 * The object GameScene runs on. mode: 'campaign' | 'biome' | 'endless'.
 * mapId: the biome to build (null for the campaign); rotation: the Endless order.
 */
export function resolveRunConfig(raw) {
    const l = sanitizeLoadout(raw);
    const option = BIOME_OPTIONS.find((o) => o.id === l.biome);
    const rotation = option.mode === 'endless' ? option.rotation.filter((id) => MAPS[id]) : [];
    const mapId = option.mode === 'biome' ? option.mapId : option.mode === 'endless' ? rotation[0] : null;
    return {
        characterId: l.character,
        weaponId: l.weapon,
        abilityId: l.ability,
        biomeId: l.biome,
        mode: option.mode,
        mapId,
        rotation,
        swapEveryWaves: option.swapEveryWaves ?? null,
    };
}
