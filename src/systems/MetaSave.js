// Persistent Neon Sovereign progress under 'neon_sovereign_v1_meta' (schema version 1).
// load() never throws: no record -> defaults; corrupt JSON, an unknown version or broken
// fields -> defaults for what is broken, plus a single console.warn. It never migrates a
// different version silently. Saves happen on wave clear, elite/boss kill (cores), purchase,
// style change and run end. Blocked storage keeps working in memory.
// Loadout keys selectedHero / selectedAbility were added later (additive, same version 1): a
// save without them silently gets the defaults and keeps everything else.
// Loadout validation runs on load and on every save: an unknown hero or ability id, or a weapon
// style that is unknown or not owned, falls back to its default (kairo / neon_katana / phase_blink).
// Map keys (Part 1, additive, same version 1): selectedMap (unknown -> neon_rooftops) and mapBest
// ({ mapId: highest wave cleared on that map }). Written only once used, so a fresh save keeps
// the original shape; a save without them loads silently and reads as the defaults.
import { SOV } from '../data/sovereign.js';
import { ARMORY_UPGRADES } from '../data/armory.js';
import { KATANA_STYLES } from '../data/katanaStyles.js';
import { HEROES, HERO_KITS, DEFAULT_HERO } from '../data/sovereignHeroes.js';
import { ABILITIES, DEFAULT_ABILITY } from '../data/sovereignAbilities.js';
import { SOV_MAPS, DEFAULT_SOV_MAP } from '../data/sovereignMaps.js';

export const META_KEY = 'neon_sovereign_v1_meta';

export function defaultMeta() {
    return {
        version: 1,
        cores: 0,
        upgrades: Object.fromEntries(ARMORY_UPGRADES.map((u) => [u.id, 0])),
        unlockedStyles: ['neon_katana'],
        selectedStyle: 'neon_katana',
        selectedHero: DEFAULT_HERO,
        selectedAbility: DEFAULT_ABILITY,
        clearedWaves: [],
        highScore: 0,
        lastRunSummary: null,
    };
}

const isInt = (v) => Number.isInteger(v) && v >= 0;

/** Valid loadout for save data `d`: unknown ids and unowned styles fall back to the defaults. */
export function sanitizeLoadout(d, want = d) {
    const owned = Array.isArray(d.unlockedStyles) ? d.unlockedStyles : ['neon_katana'];
    return {
        selectedHero: HEROES[want.selectedHero] ? want.selectedHero : DEFAULT_HERO,
        selectedStyle: KATANA_STYLES[want.selectedStyle] && owned.includes(want.selectedStyle) ? want.selectedStyle : 'neon_katana',
        selectedAbility: ABILITIES[want.selectedAbility] ? want.selectedAbility : DEFAULT_ABILITY,
    };
}

/**
 * The loadout one run uses. An explicit `characterId` other than the saved hero (debug hook,
 * tests) equips that character's kit: its starting weapon (when owned, else the Neon Katana)
 * and its signature ability. Otherwise the saved picks. Run-only: the save is not changed.
 */
export function resolveRunLoadout(d, req = {}) {
    const id = req && req.characterId;
    if (id && HEROES[id] && id !== d.selectedHero) {
        const k = HERO_KITS[id];
        return sanitizeLoadout(d, { selectedHero: id, selectedStyle: k.startingWeaponId, selectedAbility: k.signatureAbility });
    }
    return sanitizeLoadout(d);
}

export class MetaSave {
    constructor() {
        this.data = this.load();
    }

    /** Never throws: anything unexpected while reading gives the defaults. */
    load() {
        let res;
        try {
            res = this.parse();
        } catch (_) {
            res = { data: defaultMeta(), problem: 'unreadable save' };
        }
        if (res.problem) console.warn(`[MetaSave] ${res.problem}; defaults used`);
        return res.data;
    }

    /** { data, problem }: problem is null for a clean (or absent) save. */
    parse() {
        const d = defaultMeta();
        const out = (problem = null) => ({ data: d, problem });
        let raw;
        try {
            raw = window.localStorage.getItem(META_KEY);
        } catch (_) {
            return out(); // storage blocked: play from defaults
        }
        if (raw === null) return out();
        let parsed;
        try {
            parsed = JSON.parse(raw);
        } catch (_) {
            return out('corrupt save');
        }
        if (!parsed || typeof parsed !== 'object' || parsed.version !== 1) {
            return out('unknown save version');
        }
        let repaired = false;
        const take = (key, ok) => {
            if (key in parsed && ok(parsed[key])) d[key] = parsed[key];
            else repaired = true;
        };
        take('cores', isInt);
        take('highScore', isInt);
        take('clearedWaves', (v) => Array.isArray(v) && v.every(isInt));
        take('unlockedStyles', (v) => Array.isArray(v) && v.every((s) => KATANA_STYLES[s]));
        take('lastRunSummary', (v) => v === null || typeof v === 'object');
        if (!d.unlockedStyles.includes('neon_katana')) d.unlockedStyles.unshift('neon_katana');
        if (KATANA_STYLES[parsed.selectedStyle] && d.unlockedStyles.includes(parsed.selectedStyle)) d.selectedStyle = parsed.selectedStyle;
        else repaired = true;
        // Additive loadout keys: absent = legacy save (defaults, no warning); present but unknown = repaired.
        if ('selectedHero' in parsed) { if (HEROES[parsed.selectedHero]) d.selectedHero = parsed.selectedHero; else repaired = true; }
        if ('selectedAbility' in parsed) { if (ABILITIES[parsed.selectedAbility]) d.selectedAbility = parsed.selectedAbility; else repaired = true; }
        if ('selectedMap' in parsed) { if (SOV_MAPS[parsed.selectedMap]) d.selectedMap = parsed.selectedMap; else repaired = true; }
        if ('mapBest' in parsed) {
            const mb = parsed.mapBest;
            d.mapBest = {};
            if (mb && typeof mb === 'object') for (const [id, w] of Object.entries(mb)) { if (SOV_MAPS[id] && isInt(w)) d.mapBest[id] = w; else repaired = true; }
            else repaired = true;
        }
        const up = parsed.upgrades && typeof parsed.upgrades === 'object' ? parsed.upgrades : null;
        if (!up) repaired = true;
        for (const id of Object.keys(d.upgrades)) {
            if (up && isInt(up[id]) && up[id] <= SOV.UPGRADE_COSTS.length) d.upgrades[id] = up[id];
            else repaired = true;
        }
        return out(repaired ? 'missing or invalid fields' : null);
    }

    save() {
        Object.assign(this.data, sanitizeLoadout(this.data));
        if ('selectedMap' in this.data && !SOV_MAPS[this.data.selectedMap]) this.data.selectedMap = DEFAULT_SOV_MAP;
        try {
            window.localStorage.setItem(META_KEY, JSON.stringify(this.data));
            return true;
        } catch (_) {
            return false;
        }
    }

    addCores(n) {
        this.data.cores += Math.max(0, Math.floor(n));
        this.save();
    }

    spend(n) {
        if (this.data.cores < n) return false;
        this.data.cores -= n;
        return true;
    }

    isFirstClear(wave) { return wave > 0 && !this.data.clearedWaves.includes(wave); }

    markCleared(wave) {
        if (!this.isFirstClear(wave)) return;
        this.data.clearedWaves.push(wave);
        this.save();
    }

    /**
     * Sets the whole loadout at once (validated: unknown or unowned picks fall back to the
     * defaults) and saves. Returns the loadout actually stored.
     */
    saveLoadout(want = {}) {
        Object.assign(this.data, sanitizeLoadout(this.data, want || {}));
        this.save();
        return sanitizeLoadout(this.data);
    }

    /** Loadout setters (main menu): validated, saved at once. Return false for unknown ids. */
    selectHero(id) {
        if (!HEROES[id]) return false;
        this.data.selectedHero = id;
        this.save();
        return true;
    }

    selectAbility(id) {
        if (!ABILITIES[id]) return false;
        this.data.selectedAbility = id;
        this.save();
        return true;
    }

    /** Selects an owned style (buying happens in the Armory). */
    selectStyle(id) {
        if (!KATANA_STYLES[id] || !this.data.unlockedStyles.includes(id)) return false;
        this.data.selectedStyle = id;
        this.save();
        return true;
    }

    /** Map pick (main menu): validated, saved at once. False for an unknown id. */
    selectMap(id) {
        if (!SOV_MAPS[id]) return false;
        this.data.selectedMap = id;
        this.save();
        return true;
    }

    /** The picked map (neon_rooftops until one is picked). */
    get selectedMap() { return SOV_MAPS[this.data.selectedMap] ? this.data.selectedMap : DEFAULT_SOV_MAP; }

    /** Highest wave cleared on a map (0 when none). */
    mapBest(mapId) { return (this.data.mapBest && this.data.mapBest[mapId]) || 0; }

    /** A map is cleared once its wave 5 boss falls (mapBest >= SOV.BOSS_EVERY). */
    isMapCleared(mapId) { return this.mapBest(mapId) >= SOV.BOSS_EVERY; }

    /** Records a cleared wave on a map (the menu's clear status); never lowers the best. */
    recordMapWave(mapId, wave) {
        if (!SOV_MAPS[mapId] || !(wave > this.mapBest(mapId))) return;
        this.data.mapBest = { ...(this.data.mapBest || {}), [mapId]: wave };
        this.save();
    }

    recordRun(summary, score) {
        this.data.highScore = Math.max(this.data.highScore, score);
        this.data.lastRunSummary = { ...summary, score, at: Date.now() };
        this.save();
    }
}
