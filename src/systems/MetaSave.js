// Persistent Neon Sovereign progress under 'neon_sovereign_v1_meta' (schema version 1).
// load() never throws: no record -> defaults; corrupt JSON, an unknown version or broken
// fields -> defaults for what is broken, plus a single console.warn. It never migrates a
// different version silently. Saves happen on wave clear, elite/boss kill (cores), purchase,
// style change and run end. Blocked storage keeps working in memory.
import { SOV } from '../data/sovereign.js';
import { ARMORY_UPGRADES } from '../data/armory.js';
import { KATANA_STYLES } from '../data/katanaStyles.js';

export const META_KEY = 'neon_sovereign_v1_meta';

export function defaultMeta() {
    return {
        version: 1,
        cores: 0,
        upgrades: Object.fromEntries(ARMORY_UPGRADES.map((u) => [u.id, 0])),
        unlockedStyles: ['neon_katana'],
        selectedStyle: 'neon_katana',
        clearedWaves: [],
        highScore: 0,
        lastRunSummary: null,
    };
}

const isInt = (v) => Number.isInteger(v) && v >= 0;

export class MetaSave {
    constructor() {
        this.data = this.load();
    }

    load() {
        const { data, problem } = this.parse();
        if (problem) console.warn(`[MetaSave] ${problem}; defaults used`);
        return data;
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
        const up = parsed.upgrades && typeof parsed.upgrades === 'object' ? parsed.upgrades : null;
        if (!up) repaired = true;
        for (const id of Object.keys(d.upgrades)) {
            if (up && isInt(up[id]) && up[id] <= SOV.UPGRADE_COSTS.length) d.upgrades[id] = up[id];
            else repaired = true;
        }
        return out(repaired ? 'missing or invalid fields' : null);
    }

    save() {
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

    recordRun(summary, score) {
        this.data.highScore = Math.max(this.data.highScore, score);
        this.data.lastRunSummary = { ...summary, score, at: Date.now() };
        this.save();
    }
}
