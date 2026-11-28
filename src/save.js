// Save schema v2 (Phase J): achievements, True Ending and lifetime stats.
//
// v1 is the set of separate neon_katana_* keys (shards, upgrade levels, weapons,
// equipped weapon, mute, records, intro). v2 keeps every v1 key exactly where it
// is (the game reads them directly), and adds:
//   neon_katana_schema_version  "2"
//   neon_katana_save_v2         JSON { schemaVersion, trueEndingUnlocked, achievements, lifetime }
// Later phases extend the same v2 record with sparse fields: they are absent until
// first written, so every older v2 record stays valid as it is (no version bump).
//   Phase K: selectedHeat (0-5), heat { unlocked, bestCleared }
//   Phase L: archive [runs, newest first], career { runs, victories, trueEndings, kills },
//            mastery { WEAPON_ID: { kills, clears, bestHeat } }, achievements.inferno / .bladeMaster
// migrateSave() runs on boot. It never touches a v1 key and is idempotent: once
// the version is 2 and the record parses, it does nothing. Every read and write
// goes through Storage, so blocked or corrupted storage never throws.
import { CONFIG, Storage } from './config.js';
import { clampHeat, HEAT_MAX } from './heat.js';

export const SAVE_SCHEMA_VERSION = 2;

const KEYS = CONFIG.STORAGE_KEYS;

export const ACHIEVEMENTS = {
    trueEnding:   { id: 'trueEnding',   title: 'TRUE ENDING',   desc: 'Defeat Dr. Vance on wave 30' },
    parryMaster:  { id: 'parryMaster',  title: 'PARRY MASTER',  desc: 'Land 25 parries (all runs)', goal: 25 },
    chronosGod:   { id: 'chronosGod',   title: 'CHRONOS GOD',   desc: 'Defeat Dr. Vance on wave 30 at Heat 3+, or untouched in the fight' },
    shardHoarder: { id: 'shardHoarder', title: 'SHARD HOARDER', desc: 'Reach a peak of 500 Chronos Shards', goal: 500 },
    // Phase L (sparse: stored once first written)
    inferno:      { id: 'inferno',      title: 'INFERNO',       desc: 'Clear wave 30 at Heat 5' },
    bladeMaster:  { id: 'bladeMaster',  title: 'BLADE MASTER',  desc: 'Reach Mastery III with any weapon', goal: CONFIG.MASTERY_RANKS[2] },
};

// Achievements added after Phase J live in the record only once written.
const SPARSE_ACHIEVEMENTS = ['inferno', 'bladeMaster'];
const RUN_RESULTS = ['victory', 'defeat'];

/** A fresh v2 record (what a brand-new or freshly migrated save starts with). */
export function defaultSaveV2() {
    return {
        schemaVersion: 2,
        trueEndingUnlocked: false,
        achievements: {
            parryMaster:  { unlocked: false, progress: 0 },
            chronosGod:   { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 },
            trueEnding:   { unlocked: false },
        },
        lifetime: {
            totalParries: 0,
            peakShards: 0,
        },
    };
}

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const heatOrNone = (v) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? clampHeat(n) : -1;
};

function achievementEntry(id, src = {}) {
    const entry = { unlocked: src.unlocked === true };
    if (ACHIEVEMENTS[id].goal) entry.progress = count(src.progress);
    return entry;
}

/** One archived run, cleaned. Junk entries become null and are dropped. */
function normalizeRun(r) {
    if (!isObj(r)) return null;
    return {
        at: count(r.at),
        result: RUN_RESULTS.includes(r.result) ? r.result : 'defeat',
        wave: Math.max(1, Math.min(CONFIG.WAVES.length, count(r.wave) || 1)),
        heat: clampHeat(r.heat),
        timeMs: count(r.timeMs),
        kills: count(r.kills),
        maxCombo: count(r.maxCombo),
        shards: count(r.shards),
        weapon: CONFIG.WEAPONS[r.weapon] ? r.weapon : CONFIG.DEFAULT_WEAPON,
        trueEnding: r.trueEnding === true,
    };
}

/** Fills a parsed record into the v2 shape: bad fields fall back to defaults, good ones stay. */
function normalize(raw) {
    const save = defaultSaveV2();
    if (!raw || typeof raw !== 'object') return save;
    save.trueEndingUnlocked = raw.trueEndingUnlocked === true;
    const a = raw.achievements && typeof raw.achievements === 'object' ? raw.achievements : {};
    for (const id of Object.keys(save.achievements)) {
        const src = a[id] && typeof a[id] === 'object' ? a[id] : {};
        save.achievements[id].unlocked = src.unlocked === true;
        if ('progress' in save.achievements[id]) save.achievements[id].progress = count(src.progress);
    }
    const l = raw.lifetime && typeof raw.lifetime === 'object' ? raw.lifetime : {};
    save.lifetime.totalParries = count(l.totalParries);
    save.lifetime.peakShards = count(l.peakShards);
    if (save.achievements.trueEnding.unlocked) save.trueEndingUnlocked = true;
    // Sparse extensions: copied (and cleaned) only when the record has them.
    if ('selectedHeat' in raw) save.selectedHeat = clampHeat(raw.selectedHeat);
    if (isObj(raw.heat)) {
        save.heat = { unlocked: clampHeat(raw.heat.unlocked), bestCleared: heatOrNone(raw.heat.bestCleared) };
    }
    for (const id of SPARSE_ACHIEVEMENTS) {
        if (isObj(a[id])) save.achievements[id] = achievementEntry(id, a[id]);
    }
    if (Array.isArray(raw.archive)) {
        save.archive = raw.archive.map(normalizeRun).filter(Boolean).slice(0, CONFIG.ARCHIVE_MAX);
    }
    if (isObj(raw.career)) {
        const c = raw.career;
        save.career = { runs: count(c.runs), victories: count(c.victories), trueEndings: count(c.trueEndings), kills: count(c.kills) };
    }
    if (isObj(raw.mastery)) {
        save.mastery = {};
        for (const id of CONFIG.WEAPON_ORDER) {
            const m = raw.mastery[id];
            if (isObj(m)) save.mastery[id] = { kills: count(m.kills), clears: count(m.clears), bestHeat: heatOrNone(m.bestHeat) };
        }
    }
    return save;
}

function readRecord() {
    const raw = Storage.getString(KEYS.SAVE_V2);
    if (raw === null) return null;
    try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
        return null;
    }
}

/** The current v2 save (defaults when nothing valid is stored). Never writes. */
export function loadSave() {
    return normalize(readRecord());
}

export function writeSave(save) {
    return Storage.setString(KEYS.SAVE_V2, JSON.stringify(normalize(save)));
}

/** Stored schema version: 1 for any save written before Phase J. */
export function schemaVersion() {
    const v = Storage.getNumber(KEYS.SCHEMA_VERSION);
    return v === null ? 1 : v;
}

/**
 * v1 -> v2. Leaves every v1 key untouched, writes the v2 record (seeding the
 * peak-shard stat from the current balance) and sets the version to 2.
 * Returns { migrated, save }. A second run is a no-op (migrated: false).
 */
export function migrateSave() {
    const existing = readRecord();
    if (schemaVersion() >= SAVE_SCHEMA_VERSION && existing && existing.schemaVersion >= SAVE_SCHEMA_VERSION) {
        return { migrated: false, save: normalize(existing) };
    }
    const save = normalize(existing); // a damaged v2 record keeps whatever still parses
    const shards = count(Storage.getNumber(KEYS.SHARDS));
    save.lifetime.peakShards = Math.max(save.lifetime.peakShards, shards);
    save.achievements.shardHoarder.progress = Math.min(save.lifetime.peakShards, ACHIEVEMENTS.shardHoarder.goal);
    writeSave(save);
    Storage.setNumber(KEYS.SCHEMA_VERSION, SAVE_SCHEMA_VERSION);
    return { migrated: true, save };
}

/** Marks an achievement unlocked. True only the first time (that's when the toast fires). */
export function unlockAchievement(id) {
    if (!ACHIEVEMENTS[id]) return false;
    const save = loadSave();
    const entry = save.achievements[id] || (save.achievements[id] = achievementEntry(id));
    if (entry.unlocked) return false;
    entry.unlocked = true;
    if (id === 'trueEnding') save.trueEndingUnlocked = true;
    writeSave(save);
    return true;
}

export function isUnlocked(id) {
    return !!(ACHIEVEMENTS[id] && loadSave().achievements[id]?.unlocked);
}

/** Every achievement in display order with { def, unlocked, progress } (progress only when it has a goal). */
export function achievementList(save = loadSave()) {
    return Object.values(ACHIEVEMENTS).map((def) => {
        const e = save.achievements[def.id] || achievementEntry(def.id);
        return { def, unlocked: e.unlocked, progress: def.goal ? Math.min(e.progress ?? 0, def.goal) : null };
    });
}

/** One successful parry. Returns the ids unlocked by it ([] or ['parryMaster']). */
export function recordParry() {
    const save = loadSave();
    save.lifetime.totalParries += 1;
    const goal = ACHIEVEMENTS.parryMaster.goal;
    save.achievements.parryMaster.progress = Math.min(save.lifetime.totalParries, goal);
    writeSave(save);
    if (save.lifetime.totalParries >= goal && unlockAchievement('parryMaster')) return ['parryMaster'];
    return [];
}

/** The shard balance after a gain. Tracks the peak; returns ids it unlocked. */
export function recordShards(balance) {
    const save = loadSave();
    const goal = ACHIEVEMENTS.shardHoarder.goal;
    if (count(balance) > save.lifetime.peakShards) {
        save.lifetime.peakShards = count(balance);
        save.achievements.shardHoarder.progress = Math.min(save.lifetime.peakShards, goal);
        writeSave(save);
    }
    if (save.lifetime.peakShards >= goal && unlockAchievement('shardHoarder')) return ['shardHoarder'];
    return [];
}

export function setTrueEnding(value = true) {
    const save = loadSave();
    save.trueEndingUnlocked = value === true;
    return writeSave(save);
}

// ----- Heat (Phase K) -----

/** { selected, unlocked, bestCleared }: a fresh save is Heat 0, nothing cleared. */
export function getHeatState(save = loadSave()) {
    const unlocked = save.heat ? save.heat.unlocked : 0;
    const bestCleared = save.heat ? save.heat.bestCleared : -1;
    return { selected: Math.min(save.selectedHeat ?? 0, unlocked), unlocked, bestCleared };
}

/** Selects a Heat level for the next run. Returns it, or null when it is locked or not a number. */
export function setSelectedHeat(level) {
    if (!Number.isFinite(Number(level))) return null;
    const save = loadSave();
    const h = clampHeat(level);
    if (h > getHeatState(save).unlocked) return null;
    save.selectedHeat = h;
    return writeSave(save) ? h : null;
}

/** A full clear at `heat`: records it and unlocks the next level. Returns the newly unlocked level or null. */
export function recordHeatClear(heat) {
    const save = loadSave();
    const h = clampHeat(heat);
    const state = save.heat || { unlocked: 0, bestCleared: -1 };
    state.bestCleared = Math.max(state.bestCleared, h);
    const next = Math.min(HEAT_MAX, h + 1);
    const unlockedNow = next > state.unlocked ? next : null;
    if (unlockedNow !== null) state.unlocked = next;
    save.heat = state;
    writeSave(save);
    return unlockedNow;
}

// ----- Run Archive, career and weapon Mastery (Phase L) -----

/** Mastery rank 0-5 for a lifetime kill count (CONFIG.MASTERY_RANKS thresholds). */
export function masteryRank(kills) {
    let rank = 0;
    for (const need of CONFIG.MASTERY_RANKS) if (kills >= need) rank++;
    return rank;
}

/** { kills, clears, bestHeat, rank, next } for a weapon (next = kills for the next rank, or null at V). */
export function getMastery(weaponId, save = loadSave()) {
    const m = (save.mastery && save.mastery[weaponId]) || { kills: 0, clears: 0, bestHeat: -1 };
    const rank = masteryRank(m.kills);
    return { ...m, rank, next: CONFIG.MASTERY_RANKS[rank] ?? null };
}

export function getArchive(save = loadSave()) {
    return save.archive ? save.archive.slice() : [];
}

export function getCareer(save = loadSave()) {
    return save.career ? { ...save.career } : { runs: 0, victories: 0, trueEndings: 0, kills: 0 };
}

/**
 * Banks a run in one write. 'victory' and 'defeat' are archived (newest first,
 * CONFIG.ARCHIVE_MAX kept) and counted in the career totals; 'abandoned' (a
 * mid-run restart) only banks the weapon's Mastery kills. `cleared` (Dr. Vance
 * fell on wave 30) also counts a clear for the weapon. Returns
 * { entry, rankUp, achievements }: rankUp is the new Mastery rank or null, and
 * achievements lists the ids this run unlocked (each only once).
 */
export function finishRun(run = {}) {
    const save = loadSave();
    const weapon = CONFIG.WEAPONS[run.weapon] ? run.weapon : CONFIG.DEFAULT_WEAPON;
    const heat = clampHeat(run.heat);
    const kills = count(run.kills);
    const cleared = run.cleared === true;

    save.mastery = save.mastery || {};
    const m = save.mastery[weapon] || { kills: 0, clears: 0, bestHeat: -1 };
    const rankBefore = masteryRank(m.kills);
    m.kills += kills;
    if (cleared) {
        m.clears += 1;
        m.bestHeat = Math.max(m.bestHeat, heat);
    }
    save.mastery[weapon] = m;
    const rankAfter = masteryRank(m.kills);

    let entry = null;
    if (RUN_RESULTS.includes(run.result)) {
        entry = normalizeRun({ ...run, at: run.at ?? Date.now(), weapon, heat });
        save.archive = [entry, ...(save.archive || [])].slice(0, CONFIG.ARCHIVE_MAX);
        const c = getCareer(save);
        c.runs += 1;
        if (entry.result === 'victory') c.victories += 1;
        if (entry.trueEnding) c.trueEndings += 1;
        c.kills += kills;
        save.career = c;
    }

    const goal = ACHIEVEMENTS.bladeMaster.goal;
    const bestKills = Math.max(0, ...Object.values(save.mastery).map((x) => x.kills));
    const bm = save.achievements.bladeMaster || achievementEntry('bladeMaster');
    bm.progress = Math.min(bestKills, goal);
    save.achievements.bladeMaster = bm;
    writeSave(save);

    const achievements = [];
    if (bestKills >= goal && unlockAchievement('bladeMaster')) achievements.push('bladeMaster');
    if (cleared && heat >= HEAT_MAX && unlockAchievement('inferno')) achievements.push('inferno');
    return { entry, rankUp: rankAfter > rankBefore ? rankAfter : null, achievements };
}

// Storage hooks the Phase I code already calls with optional chaining:
// Storage.setTrueEnding?.(true) and Storage.save?.selectedHeat (undefined until the
// player picks a Heat in the menu; the game itself reads getHeatState()).
Storage.setTrueEnding = setTrueEnding;
if (!Object.getOwnPropertyDescriptor(Storage, 'save')) {
    Object.defineProperty(Storage, 'save', { get: loadSave, configurable: true, enumerable: false });
}
