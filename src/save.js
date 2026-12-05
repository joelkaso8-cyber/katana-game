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
//   Phase M: flags { vanceHitless }, achievements.phantomBlade / .neonLegend
//   Phase S: selectedCharacter, unlockedCharacters [ids], bestWave (highest wave completed)
//   Loadout (Phase 2): selectedAbility (an ABILITIES id), selectedBiome (a BIOME_OPTIONS id).
//            The character stays in selectedCharacter, the weapon in EQUIPPED_WEAPON.
//   Retention: assist { parryWindowDeltaMs, damageTakenMult, autoAimStrength },
//            heroMastery { HERO_ID: rank 0-5 }, daily { lastDay, daysPlayed, boards { HERO_ID: [top 5] } }
// Save schema v3 (Order B) keeps the same record key and adds the keys of the
// Order 0 table (defaultSave): currency.shards (the Shard balance now lives here,
// not in neon_katana_shards), unlocks { characters, weapons, stages, trails },
// progress.perStage, bestiary, runs { dailyBest, dailyActive }, deaths.byStage and
// settings. unlockedCharacters (v2) became unlocks.characters.
// Unlocks: item i of STAGE_ORDER / CHARACTER_ORDER / WEAPON_ORDER (i >= 1) is free once
// stage i - 1 is completed (wave 30); stages are never bought (rebalance), heroes and weapons also with Shards.
// migrateSave() runs on boot: v1 -> v2 -> v3, idempotent, never touching a v1 key.
// A record that doesn't parse is copied to save_backup_<ISO date> (at most 3 kept,
// none older than 7 days), logged with console.error, and replaced by a fresh v3 save.
// Save schema v4 (Protocol Chips, M1) adds two keys to the v3 record and nothing else:
//   chips { unlocked [chip ids: the draft pool, the 4 starter commons + Shard purchases], seen [offered], mastery { CHIP_ID: picks },
//           sigils [chip synergy ids completed at least once (M8; a missing key reads as [], no version bump)] }
//     (chip mastery lives under chips; the sparse top-level `mastery` stays weapon mastery)
//   corruption { unlocked, level, best }   the Neon Corruption dial (0-10), locked until a first full clear
// v3 -> v4 only fills those defaults (no refund, no other change); v1/v2 saves still chain through v3.
// Every read and write goes through Storage, so blocked storage never throws.
import { CONFIG, Storage } from './config.js';
import { clampHeat, HEAT_MAX } from './heat.js';
import { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER } from './characters.js';
import { ABILITIES, DEFAULT_ABILITY_ID } from './data/abilities.js';
import { BIOME_OPTIONS, DEFAULT_BIOME_OPTION_ID } from './data/maps.js';
import { sanitizeAssist, ASSIST_DEFAULTS, heroMasteryRank, addDailyEntry, DAILY_BOARD_SIZE } from './retention.js';
import { CHIPS, CHIP_ORDER, CHIP_SYNERGIES, STARTER_CHIP_IDS, chipUnlockPrice, chipMilestoneWave } from './data/chips.js';
import { settings as legacySettings } from './settings.js';
import { WAVE_COUNT, BOSS_WAVES, W10_WARDEN_WAVE } from './waves.js';
import REMOVED_PERKS from '../data/migrations/removed-perks-for-v3.json' with { type: 'json' };

export const SAVE_SCHEMA_VERSION = 4;
export const CORRUPTION_MAX = 10;

// ----- v3 unlock order (Order B): the ordered stage list is BIOME_OPTIONS -----
export const STAGE_ORDER = BIOME_OPTIONS.map((o) => o.id);
const UNLOCK_LISTS = { stages: STAGE_ORDER, characters: CHARACTER_ORDER, weapons: CONFIG.WEAPON_ORDER };
const STARTERS = { stages: DEFAULT_BIOME_OPTION_ID, characters: DEFAULT_CHARACTER, weapons: CONFIG.DEFAULT_WEAPON };
// What a v2 player could use without unlocking it; kept on migration so nobody loses it.
const V2_FREE = {
    characters: ['SWORDSMAN', 'CYBER_NINJA'],
    weapons: ['NEON_KATANA', 'CHRONO_BLADE', 'GRAVITY_DAGGER'],
};
const LEGACY_WEAPON_KEYS = {
    HEAVY_CLAYMORE: CONFIG.STORAGE_KEYS.WEAPON_HEAVY_CLAYMORE,
    TWIN_DAGGERS: CONFIG.STORAGE_KEYS.WEAPON_TWIN_DAGGERS,
    RAIL_SPEAR: CONFIG.STORAGE_KEYS.WEAPON_RAIL_SPEAR,
};
const BACKUP_PREFIX = 'save_backup_';
const BACKUP_MAX = 3;
const BACKUP_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const KEYS = CONFIG.STORAGE_KEYS;

export const ACHIEVEMENTS = {
    trueEnding:   { id: 'trueEnding',   title: 'TRUE ENDING',   desc: 'Defeat Dr. Vance on wave 30' },
    parryMaster:  { id: 'parryMaster',  title: 'PARRY MASTER',  desc: 'Land 25 parries (all runs)', goal: 25 },
    chronosGod:   { id: 'chronosGod',   title: 'CHRONOS GOD',   desc: 'Defeat Dr. Vance on wave 30 at Heat 3+, or untouched in the fight' },
    shardHoarder: { id: 'shardHoarder', title: 'SHARD HOARDER', desc: 'Reach a peak of 500 Chronos Shards', goal: 500 },
    // Phase L (sparse: stored once first written)
    inferno:      { id: 'inferno',      title: 'INFERNO',       desc: 'Clear wave 30 at Heat 5' },
    bladeMaster:  { id: 'bladeMaster',  title: 'BLADE MASTER',  desc: 'Reach Mastery III with any weapon', goal: CONFIG.MASTERY_RANKS[2] },
    // Phase M. `optional` ones stay out of the menu's "N / 6" count.
    phantomBlade: { id: 'phantomBlade', title: 'PHANTOM BLADE', desc: 'Defeat Dr. Vance on Wave 30 without taking damage during his fight', optional: true },
    neonLegend:   { id: 'neonLegend',   title: 'NEON LEGEND',   desc: 'Unlock all other achievements', optional: true },
};

// Achievements added after Phase J live in the record only once written.
const SPARSE_ACHIEVEMENTS = ['inferno', 'bladeMaster', 'phantomBlade', 'neonLegend'];
// NEON LEGEND needs every achievement except itself (later phases' additions included;
// once unlocked it is never taken back).
// Three totals are intentional: 8 achievements exist; NEON LEGEND counts 7 (all but
// itself, so the optional PHANTOM BLADE IS included here); the menu's RECORDS count
// shows "/ 6" because it drops both optional ones to satisfy the exact '2 / 6' label
// asserted in tests/phase-l.spec.js. Don't align these denominators.
const LEGEND_OTHERS = Object.keys(ACHIEVEMENTS).filter((id) => id !== 'neonLegend');
const RUN_RESULTS = ['victory', 'defeat'];

/** A fresh v3 record: the v2 core plus every key of the Order 0 v3 table at its default. */
export function defaultSave() {
    return {
        schemaVersion: SAVE_SCHEMA_VERSION,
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
        currency: { shards: 0 },
        unlocks: {
            characters: [STARTERS.characters],
            weapons: [STARTERS.weapons],
            stages: [STARTERS.stages],
            trails: ['default'],
        },
        progress: { perStage: {} },
        bestiary: { encountered: [], killsByEnemyId: {} },
        runs: { dailyBest: {}, dailyActive: { dateKey: null, snapshot: null } },
        deaths: { byStage: {} },
        settings: { musicVolume: 80, sfxVolume: 80, screenShake: 100, keybinds: {} },
        chips: { unlocked: [...STARTER_CHIP_IDS], seen: [], mastery: {}, sigils: [] },
        corruption: { unlocked: false, level: 0, best: 0 },
    };
}

const count = (n) => (Number.isFinite(n) && n > 0 ? Math.floor(n) : 0);
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const pct = (v, d) => (Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : d);
const strings = (v) => [...new Set((Array.isArray(v) ? v : []).filter((s) => typeof s === 'string'))];
/** Known ids only, the starter always in, in registry order. */
const unlockIds = (kind, v) => {
    const have = new Set([STARTERS[kind], ...strings(v)]);
    return UNLOCK_LISTS[kind].filter((id) => have.has(id));
};
/** Record<string, T>: each value cleaned by fn (null drops it). */
const recordOf = (v, fn) => Object.fromEntries(Object.entries(isObj(v) ? v : {}).map(([k, x]) => [k, fn(x)]).filter(([, x]) => x !== null));

/** The v4 keys of a parsed record, cleaned (unknown chip ids are dropped). */
function normalizeV4(raw, save) {
    const c = isObj(raw.chips) ? raw.chips : {};
    const known = (v) => strings(v).filter((id) => id in CHIPS);
    save.chips = {
        unlocked: CHIP_ORDER.filter((id) => STARTER_CHIP_IDS.includes(id) || known(c.unlocked).includes(id)), // starters are always open
        seen: known(c.seen),
        mastery: recordOf(c.mastery, (n) => (count(n) > 0 ? count(n) : null)),
        sigils: CHIP_SYNERGIES.map((x) => x.id).filter((id) => strings(c.sigils).includes(id)),
    };
    for (const id of Object.keys(save.chips.mastery)) if (!(id in CHIPS)) delete save.chips.mastery[id];
    const k = isObj(raw.corruption) ? raw.corruption : {};
    const level = Math.min(CORRUPTION_MAX, count(k.level));
    save.corruption = { unlocked: k.unlocked === true, level: k.unlocked === true ? level : 0, best: Math.min(CORRUPTION_MAX, Math.max(count(k.best), level)) };
}

/** The v3 keys of a parsed record, cleaned (missing or bad parts fall back to defaults). */
function normalizeV3(raw, save) {
    save.currency.shards = count(raw.currency?.shards);
    const u = isObj(raw.unlocks) ? raw.unlocks : {};
    for (const kind of Object.keys(UNLOCK_LISTS)) save.unlocks[kind] = unlockIds(kind, u[kind]);
    save.unlocks.trails = strings(['default', ...strings(u.trails)]);
    save.progress.perStage = recordOf(raw.progress?.perStage, (p) => (isObj(p)
        ? { bestWave: count(p.bestWave), bossesDefeated: strings(p.bossesDefeated), wardensDefeated: strings(p.wardensDefeated) }
        : null));
    save.bestiary.encountered = strings(raw.bestiary?.encountered);
    save.bestiary.killsByEnemyId = recordOf(raw.bestiary?.killsByEnemyId, (n) => count(n));
    save.runs.dailyBest = recordOf(raw.runs?.dailyBest, (r) => (isObj(r) ? { score: count(r.score), wave: count(r.wave), timeMs: count(r.timeMs) } : null));
    const da = raw.runs?.dailyActive;
    if (isObj(da)) {
        save.runs.dailyActive = {
            dateKey: typeof da.dateKey === 'string' ? da.dateKey : null,
            snapshot: isObj(da.snapshot) ? da.snapshot : null, // F owns its shape
        };
    }
    save.deaths.byStage = recordOf(raw.deaths?.byStage, (d) => (isObj(d) && Number.isFinite(d.x) && Number.isFinite(d.y)
        ? { x: d.x, y: d.y, wave: count(d.wave) }
        : null));
    const s = isObj(raw.settings) ? raw.settings : {};
    save.settings = {
        musicVolume: pct(s.musicVolume, 80),
        sfxVolume: pct(s.sfxVolume, 80),
        screenShake: pct(s.screenShake, 100),
        keybinds: isObj(s.keybinds) ? { ...s.keybinds } : {},
    };
}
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

/** Fills a parsed record into the v3 shape: bad fields fall back to defaults, good ones stay. */
function normalize(raw) {
    const save = defaultSave();
    if (!raw || typeof raw !== 'object') return save;
    normalizeV3(raw, save);
    normalizeV4(raw, save);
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
    if (isObj(raw.flags)) save.flags = { vanceHitless: raw.flags.vanceHitless === true };
    // The selected hero must be owned (unlocks.characters; KAZE always is).
    if ('selectedCharacter' in raw) {
        save.selectedCharacter = save.unlocks.characters.includes(raw.selectedCharacter) ? raw.selectedCharacter : DEFAULT_CHARACTER;
    }
    if ('selectedAbility' in raw) save.selectedAbility = ABILITIES[raw.selectedAbility] ? raw.selectedAbility : DEFAULT_ABILITY_ID;
    if ('selectedBiome' in raw) {
        save.selectedBiome = BIOME_OPTIONS.some((o) => o.id === raw.selectedBiome) ? raw.selectedBiome : DEFAULT_BIOME_OPTION_ID;
    }
    if ('bestWave' in raw) save.bestWave = Math.min(CONFIG.WAVES.length, count(Number(raw.bestWave)));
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
    if ('assist' in raw) save.assist = sanitizeAssist(raw.assist);
    if (isObj(raw.heroMastery)) {
        save.heroMastery = {};
        for (const id of CHARACTER_ORDER) if (id in raw.heroMastery) save.heroMastery[id] = Math.min(5, count(raw.heroMastery[id]));
    }
    if (isObj(raw.daily)) {
        const d = raw.daily;
        const boards = {};
        const entry = (e) => isObj(e) && { day: count(e.day), wave: count(e.wave), kills: count(e.kills), timeMs: count(e.timeMs) };
        if (isObj(d.boards)) {
            for (const id of CHARACTER_ORDER) {
                if (Array.isArray(d.boards[id])) boards[id] = d.boards[id].map(entry).filter(Boolean).slice(0, DAILY_BOARD_SIZE);
            }
        }
        save.daily = { lastDay: count(d.lastDay), daysPlayed: count(d.daysPlayed), boards };
    }
    return save;
}

/** The parsed record, or null. A record that doesn't parse is backed up and reset first. */
function readRecord() {
    const raw = Storage.getString(KEYS.SAVE_V2);
    if (raw === null) return null;
    let parsed = null;
    try {
        parsed = JSON.parse(raw);
    } catch (_) { /* corrupt: handled below */ }
    if (isObj(parsed)) return parsed;
    backupCorruptSave(raw);
    return null;
}

/**
 * Never overwrites a corrupt save silently: logs it, prunes old backups (older than
 * 7 days, then the oldest until two are left), stores the raw string under
 * save_backup_<ISO date>, then writes a fresh v3 record.
 */
function backupCorruptSave(raw) {
    console.error('[save] the save record is corrupt; backed up and replaced by a fresh v3 save');
    try {
        const ls = window.localStorage;
        const now = Date.now();
        const keys = Object.keys(ls).filter((k) => k.startsWith(BACKUP_PREFIX)).sort(); // ISO dates sort by time
        const stale = (k) => now - Date.parse(k.slice(BACKUP_PREFIX.length)) > BACKUP_MAX_AGE_MS;
        for (const k of keys.filter(stale)) ls.removeItem(k);
        const kept = keys.filter((k) => !stale(k));
        while (kept.length >= BACKUP_MAX) ls.removeItem(kept.shift());
        ls.setItem(BACKUP_PREFIX + new Date(now).toISOString(), raw);
    } catch (e) {
        console.error('[save] the corrupt save could not be backed up', e);
    }
    Storage.setString(KEYS.SAVE_V2, JSON.stringify(defaultSave()));
}

/** The current v3 save (defaults when nothing valid is stored). Writes only to reset a corrupt record. */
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
 * Runs on boot: v1 -> v2 -> v3 -> v4 in one pass, then sets the version to 4. Every v1 key
 * stays untouched. Returns { migrated, from, refund, save }; a second run is a no-op
 * (migrated: false). A record that already says v4 is never migrated again.
 */
export function migrateSave() {
    const existing = readRecord();
    const from = schemaVersion();
    if (existing && existing.schemaVersion >= SAVE_SCHEMA_VERSION) {
        if (from < SAVE_SCHEMA_VERSION) Storage.setNumber(KEYS.SCHEMA_VERSION, SAVE_SCHEMA_VERSION);
        return { migrated: false, from, refund: 0, save: normalize(existing) };
    }
    // v3 -> v4: normalize() adds the chips and corruption defaults; nothing else changes.
    if ((existing && existing.schemaVersion === 3) || from === 3) {
        const save = normalize(existing);
        writeSave(save);
        Storage.setNumber(KEYS.SCHEMA_VERSION, SAVE_SCHEMA_VERSION);
        return { migrated: true, from, refund: 0, save };
    }
    // Already current but no record (a corrupt one was just reset): stay fresh, never re-import
    // the stale v1 keys or pay the refund twice.
    if (from >= SAVE_SCHEMA_VERSION) {
        const save = loadSave();
        writeSave(save);
        return { migrated: false, from, refund: 0, save };
    }
    const { save, refund } = migrateV2toV3(migrateV1toV2(existing), { hadV2Record: !!existing });
    writeSave(save);
    Storage.setNumber(KEYS.SCHEMA_VERSION, SAVE_SCHEMA_VERSION);
    return { migrated: true, from, refund, save };
}

/** v1 -> v2: the raw record (or {}) with the peak-shard stat seeded from the v1 balance. */
function migrateV1toV2(existing) {
    const raw = existing ? { ...existing } : {};
    const shards = count(Storage.getNumber(KEYS.SHARDS));
    const lifetime = isObj(raw.lifetime) ? raw.lifetime : {};
    raw.lifetime = { ...lifetime, peakShards: Math.max(count(lifetime.peakShards), shards) };
    return raw;
}

/** Shards owed for the perks removed in Order S: refundByOwned[owned level] per persisted perk. */
export function removedPerkRefund() {
    let total = 0;
    for (const id of REMOVED_PERKS.perks) {
        const p = REMOVED_PERKS.refundPerPerk[id];
        if (!p || !p.persisted) continue; // run-only items were never saved
        const owned = Math.min(p.maxLevel ?? 1, count(Storage.getNumber(p.storageKey)));
        total += count(p.refundByOwned[String(owned)]);
    }
    return total;
}

/**
 * v2 -> v3: the Shard balance moves into currency.shards (plus the removed-perk refund);
 * everything a v2 player owned or could already use stays unlocked (unlockedCharacters,
 * bought weapons, the picked stage, and the v2 free heroes and blades when a v2 record
 * existed: a brand-new install starts with KAZE and KATANA only); the campaign best
 * wave becomes progress.perStage.CAMPAIGN; the on/off settings become volumes
 * (on -> 80 / 80 / 100, off -> 0; the legacy settings key is left for Order G).
 */
function migrateV2toV3(raw, { hadV2Record }) {
    const save = normalize(raw);
    const refund = removedPerkRefund();
    const free = hadV2Record ? V2_FREE : { characters: [], weapons: [] };
    save.currency.shards = count(Storage.getNumber(KEYS.SHARDS)) + refund;
    const hoard = save.achievements.shardHoarder;
    hoard.progress = Math.max(hoard.progress, Math.min(save.lifetime.peakShards, ACHIEVEMENTS.shardHoarder.goal)); // never lowered
    save.unlocks.characters = unlockIds('characters', [...strings(raw.unlockedCharacters), ...free.characters]);
    const bought = Object.keys(LEGACY_WEAPON_KEYS).filter((id) => Storage.getNumber(LEGACY_WEAPON_KEYS[id]) === 1);
    save.unlocks.weapons = unlockIds('weapons', [...bought, ...free.weapons]);
    save.unlocks.stages = unlockIds('stages', [raw.selectedBiome]);
    if (save.unlocks.characters.includes(raw.selectedCharacter)) save.selectedCharacter = raw.selectedCharacter;
    if (count(raw.bestWave) > 0) {
        save.progress.perStage[STARTERS.stages] = { bestWave: Math.min(WAVE_COUNT, count(raw.bestWave)), bossesDefeated: [], wardensDefeated: [] };
    }
    const s = legacySettings.all();
    save.settings = { musicVolume: s.music ? 80 : 0, sfxVolume: s.sfx ? 80 : 0, screenShake: s.shake ? 100 : 0, keybinds: {} };
    checkUnlocks(save);
    return { save, refund };
}

/**
 * Marks an achievement unlocked. True only the first time (that's when the toast
 * fires); a repeat is a no-op. Every first unlock then checks NEON LEGEND.
 */
export function unlockAchievement(id) {
    if (!ACHIEVEMENTS[id]) return false;
    const save = loadSave();
    if (save.achievements[id]?.unlocked) return false;
    const entry = save.achievements[id] || (save.achievements[id] = achievementEntry(id));
    entry.unlocked = true;
    if (id === 'trueEnding') save.trueEndingUnlocked = true;
    writeSave(save);
    if (id !== 'neonLegend') cascadeLegend();
    return true;
}

/**
 * NEON LEGEND unlocks itself once every other achievement is unlocked: all 7 in
 * LEGEND_OTHERS, optional PHANTOM BLADE included. (Only the menu's RECORDS "/ 6"
 * count excludes optional ones, for the Phase L tests; see LEGEND_OTHERS.)
 */
function cascadeLegend() {
    const save = loadSave();
    if (save.achievements.neonLegend?.unlocked) return false;
    if (!LEGEND_OTHERS.every((id) => save.achievements[id]?.unlocked)) return false;
    return unlockAchievement('neonLegend');
}

/**
 * Unlocks `id` and returns every id that this unlocked, in toast order:
 * [] (already had it), [id], or [id, 'neonLegend'] when it completed the set.
 */
export function unlockChain(id) {
    const legendBefore = isUnlocked('neonLegend');
    if (!unlockAchievement(id)) return [];
    return !legendBefore && id !== 'neonLegend' && isUnlocked('neonLegend') ? [id, 'neonLegend'] : [id];
}

export function isUnlocked(id) {
    return !!(ACHIEVEMENTS[id] && loadSave().achievements[id]?.unlocked);
}

/**
 * Every achievement in display order with { def, unlocked, progress, goal }.
 * progress/goal are null when there is nothing to count. PHANTOM BLADE is 0/1;
 * NEON LEGEND counts the other achievements live.
 */
export function achievementList(save = loadSave()) {
    const has = (id) => !!save.achievements[id]?.unlocked;
    return Object.values(ACHIEVEMENTS).map((def) => {
        const e = save.achievements[def.id] || achievementEntry(def.id);
        if (def.id === 'phantomBlade') return { def, unlocked: e.unlocked, progress: e.unlocked ? 1 : 0, goal: 1 };
        if (def.id === 'neonLegend') {
            return { def, unlocked: e.unlocked, progress: LEGEND_OTHERS.filter(has).length, goal: LEGEND_OTHERS.length };
        }
        return { def, unlocked: e.unlocked, progress: def.goal ? Math.min(e.progress ?? 0, def.goal) : null, goal: def.goal ?? null };
    });
}

// ----- Phase M flags -----

/** { vanceHitless }: false on any save written before Phase M. */
export function getFlags(save = loadSave()) {
    return { vanceHitless: !!(save.flags && save.flags.vanceHitless) };
}

/** Sets the PHANTOM BLADE fight flag (writes only on a change). */
export function setVanceHitless(value) {
    const save = loadSave();
    const v = value === true;
    if (getFlags(save).vanceHitless === v && save.flags) return true;
    save.flags = { ...(save.flags || {}), vanceHitless: v };
    return writeSave(save);
}

/** One successful parry. Returns the ids unlocked by it ([] or ['parryMaster']). */
export function recordParry() {
    const save = loadSave();
    save.lifetime.totalParries += 1;
    const goal = ACHIEVEMENTS.parryMaster.goal;
    save.achievements.parryMaster.progress = Math.min(save.lifetime.totalParries, goal);
    writeSave(save);
    if (save.lifetime.totalParries >= goal) return unlockChain('parryMaster');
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
    if (save.lifetime.peakShards >= goal) return unlockChain('shardHoarder');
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

    // Biome runs (Phase 3, mode 'biome' / 'endless') bank Mastery and career totals,
    // but their waves are not campaign floors: no Run Archive entry, no best wave
    // (which unlocks characters). No mode means the campaign (older callers).
    const campaign = !run.mode || run.mode === 'campaign';
    let entry = null;
    if (RUN_RESULTS.includes(run.result)) {
        if (campaign) {
            entry = normalizeRun({ ...run, at: run.at ?? Date.now(), weapon, heat });
            save.archive = [entry, ...(save.archive || [])].slice(0, CONFIG.ARCHIVE_MAX);
        }
        const c = getCareer(save);
        c.runs += 1;
        if (run.result === 'victory') c.victories += 1;
        if (entry && entry.trueEnding) c.trueEndings += 1;
        c.kills += kills;
        save.career = c;
    }

    // Highest wave completed (a lost wave doesn't count; a victory completes the last).
    if (campaign) {
        const reached = Math.min(CONFIG.WAVES.length, Math.max(1, count(run.wave) || 1));
        const completed = run.result === 'victory' ? reached : reached - 1;
        save.bestWave = Math.max(save.bestWave ?? 0, completed);
    }

    const goal = ACHIEVEMENTS.bladeMaster.goal;
    const bestKills = Math.max(0, ...Object.values(save.mastery).map((x) => x.kills));
    const bm = save.achievements.bladeMaster || achievementEntry('bladeMaster');
    bm.progress = Math.min(bestKills, goal);
    save.achievements.bladeMaster = bm;
    writeSave(save);

    const achievements = [];
    if (bestKills >= goal) achievements.push(...unlockChain('bladeMaster'));
    if (cleared && heat >= HEAT_MAX) achievements.push(...unlockChain('inferno'));
    const characters = syncCharacterUnlocks();
    return { entry, rankUp: rankAfter > rankBefore ? rankAfter : null, achievements, characters };
}

// ----- Characters (Phase S) -----

/** Lifetime kills across every run (the Mastery tallies of all weapons). */
export function lifetimeKills(save = loadSave()) {
    return Object.values(save.mastery || {}).reduce((sum, m) => sum + m.kills, 0);
}

// ----- Shards (v3: currency.shards) -----

export function getShards(save = loadSave()) {
    return save.currency.shards;
}

/** Adds earned Shards (never negative). Returns the new balance. */
export function addShards(amount) {
    const save = loadSave();
    save.currency.shards += count(amount);
    checkUnlocks(save);
    writeSave(save);
    return save.currency.shards;
}

/** Spends `cost` Shards in one write. False (nothing spent) when the balance is short or storage fails. */
export function spendShards(cost) {
    const save = loadSave();
    const c = count(cost);
    if (save.currency.shards < c) return false;
    save.currency.shards -= c;
    checkUnlocks(save);
    return writeSave(save);
}

// ----- Progress and bestiary hooks (Order B, Commit 1b) -----
// The hooks only queue changes (no localStorage write per call). flush() applies the queue
// to a fresh read of the save in ONE synchronous write, so nothing another save call wrote
// in between is lost. The GameScene flushes on a wave clear, before the Game Over card,
// at run end (victory, defeat, quit, restart) and every 30 s of a run.
const pending = { clears: [], encountered: new Set(), kills: {}, chipsSeen: new Set(), chipPicks: {}, sigils: new Set() };
let dirty = false;

/**
 * A cleared wave of a stage: bestWave rises to it; a campaign boss id counts on the boss
 * waves (5/15/20/25/30) only, a Warden id on the W10 milestone only (each listed once).
 * Unlocks follow on flush (checkUnlocks).
 */
export function recordWaveClear(stageId, wave, bossDefeatedId = null, wardenDefeatedId = null) {
    const w = count(wave);
    pending.clears.push({
        stageId, wave: w,
        boss: BOSS_WAVES.includes(w) && typeof bossDefeatedId === 'string' ? bossDefeatedId : null,
        warden: w === W10_WARDEN_WAVE && typeof wardenDefeatedId === 'string' ? wardenDefeatedId : null,
    });
    dirty = true;
}

/** An enemy, Warden or boss seen for the first time is added to the bestiary. */
export function recordEncounter(enemyId) {
    if (typeof enemyId !== 'string') return;
    pending.encountered.add(enemyId);
    dirty = true;
}

/** One kill of `enemyId` (bestiary.killsByEnemyId). */
export function recordKill(enemyId) {
    if (typeof enemyId !== 'string') return;
    pending.kills[enemyId] = (pending.kills[enemyId] || 0) + 1;
    dirty = true;
}

/** Protocol Chips offered in a draft (chips.seen). */
export function recordChipsSeen(ids) {
    for (const id of Array.isArray(ids) ? ids : []) if (id in CHIPS) pending.chipsSeen.add(id);
    dirty = true;
}

/** A chip picked: chips.mastery[id] counts the picks (chips.unlocked is the draft pool and only Shard purchases grow it). */
export function recordChipPick(id) {
    if (!(id in CHIPS)) return;
    pending.chipsSeen.add(id);
    pending.chipPicks[id] = (pending.chipPicks[id] || 0) + 1;
    dirty = true;
}

/** A chip synergy completed in a run: its sigil is kept for good (chips.sigils, M8). */
export function recordSigil(id) {
    if (!CHIP_SYNERGIES.some((s) => s.id === id)) return;
    pending.sigils.add(id);
    dirty = true;
}

/**
 * M4: opens a prototype or legendary chip for every future draft and market with banked
 * Shards, once. 'owned' (a starter or already bought), 'bought', 'poor' or 'unknown'.
 */
export function buyChipUnlock(id) {
    if (!(id in CHIPS)) return 'unknown';
    const save = loadSave();
    if (save.chips.unlocked.includes(id)) return 'owned';
    const price = chipUnlockPrice(id);
    if (!price || save.currency.shards < price) return 'poor';
    save.currency.shards -= price;
    save.chips.unlocked = CHIP_ORDER.filter((c) => c === id || save.chips.unlocked.includes(c));
    return writeSave(save) ? 'bought' : 'poor';
}

/**
 * SYNCHRONOUS: writes the queued progress and bestiary changes and returns only after
 * localStorage.setItem has completed. True when nothing was queued or the write worked
 * (on a failed write the queue is kept for the next flush).
 */
export function flush() {
    if (!dirty) return true;
    const save = loadSave();
    for (const c of pending.clears) {
        if (!STAGE_ORDER.includes(c.stageId)) continue;
        const p = save.progress.perStage[c.stageId] || (save.progress.perStage[c.stageId] = { bestWave: 0, bossesDefeated: [], wardensDefeated: [] });
        p.bestWave = Math.max(p.bestWave, c.wave);
        if (c.boss && !p.bossesDefeated.includes(c.boss)) p.bossesDefeated.push(c.boss);
        if (c.warden && !p.wardensDefeated.includes(c.warden)) p.wardensDefeated.push(c.warden);
    }
    for (const id of pending.encountered) if (!save.bestiary.encountered.includes(id)) save.bestiary.encountered.push(id);
    for (const [id, n] of Object.entries(pending.kills)) save.bestiary.killsByEnemyId[id] = (save.bestiary.killsByEnemyId[id] || 0) + n;
    for (const id of pending.chipsSeen) if (!save.chips.seen.includes(id)) save.chips.seen.push(id);
    for (const [id, n] of Object.entries(pending.chipPicks)) {
        save.chips.mastery[id] = (save.chips.mastery[id] || 0) + n;
    }
    for (const id of pending.sigils) if (!save.chips.sigils.includes(id)) save.chips.sigils.push(id);
    checkUnlocks(save);
    if (!writeSave(save)) return false;
    pending.clears = [];
    pending.encountered.clear();
    pending.kills = {};
    pending.chipsSeen.clear();
    pending.chipPicks = {};
    pending.sigils.clear();
    dirty = false;
    return true;
}

/** The Order 0 save API namespace: save.flush(), save.recordWaveClear(...), ... */
export const save = { recordWaveClear, recordEncounter, recordKill, recordChipsSeen, recordChipPick, recordSigil, checkUnlocks, flush };

// ----- Unlocks (v3): stage order, or a Shard purchase -----

/** The stage whose completion unlocks this item for free (null for a starter). */
export function gatingStage(kind, id) {
    const i = UNLOCK_LISTS[kind] ? UNLOCK_LISTS[kind].indexOf(id) : -1;
    return i >= 1 ? STAGE_ORDER[i - 1] ?? null : null;
}

/** The Shard price of an item (null when it can't be bought). */
export function unlockPrice(kind, id) {
    if (kind === 'stages') return null; // rebalance: a stage is earned by clearing the one before it, never bought
    if (kind === 'characters') return CHARACTERS[id]?.unlock?.shards ?? null;
    if (kind === 'weapons') return CONFIG.WEAPONS[id]?.cost || null;
    return null;
}

/** "Complete CAMPAIGN OR 300 Shards": how a locked item opens. */
export function unlockLabel(kind, id) {
    const stage = gatingStage(kind, id);
    const price = unlockPrice(kind, id);
    const ways = [];
    if (stage) ways.push(`Complete ${BIOME_OPTIONS.find((o) => o.id === stage).name}`);
    if (price) ways.push(`${price} Shards`);
    return ways.length ? ways.join(' OR ') : 'Always available';
}

export function isItemUnlocked(kind, id, save = loadSave()) {
    return !!save.unlocks[kind] && save.unlocks[kind].includes(id);
}

export const isStageUnlocked = (id, save) => isItemUnlocked('stages', id, save);

/** True once the gating stage is completed (the item is free; checkUnlocks adds it). */
function earned(kind, id, save) {
    const stage = gatingStage(kind, id);
    return !!stage && (save.progress.perStage[stage]?.bestWave ?? 0) >= WAVE_COUNT;
}

/**
 * Adds everything the stage progress earns (wave 30 of stage i opens stage, hero and
 * weapon i + 1) to `save`, in place. Never spends Shards. Returns [{ kind, id }] added.
 */
export function checkUnlocks(save) {
    const added = [];
    // M9: a chip opens for free once any stage's best wave reaches its milestone.
    const best = Math.max(0, ...Object.values(save.progress.perStage).map((p) => p.bestWave || 0));
    for (const id of CHIP_ORDER) {
        const w = chipMilestoneWave(id);
        if (!w || best < w || save.chips.unlocked.includes(id)) continue;
        save.chips.unlocked = CHIP_ORDER.filter((c) => c === id || save.chips.unlocked.includes(c));
        added.push({ kind: 'chips', id });
    }
    for (const kind of Object.keys(UNLOCK_LISTS)) {
        for (const id of UNLOCK_LISTS[kind]) {
            if (save.unlocks[kind].includes(id) || !earned(kind, id, save)) continue;
            save.unlocks[kind] = unlockIds(kind, [...save.unlocks[kind], id]);
            added.push({ kind, id });
        }
    }
    return added;
}

/**
 * The explicit unlock action (a menu or Loadout button): 'owned', 'earned' (progress
 * already opened it, free), 'bought' (Shards spent once), 'poor' or 'unknown'.
 */
export function buyUnlock(kind, id) {
    if (!UNLOCK_LISTS[kind] || !UNLOCK_LISTS[kind].includes(id)) return 'unknown';
    const save = loadSave();
    if (save.unlocks[kind].includes(id)) return 'owned';
    if (earned(kind, id, save)) {
        checkUnlocks(save);
        writeSave(save);
        return 'earned';
    }
    const price = unlockPrice(kind, id);
    if (!price || save.currency.shards < price) return 'poor';
    save.currency.shards -= price;
    save.unlocks[kind] = unlockIds(kind, [...save.unlocks[kind], id]);
    return writeSave(save) ? 'bought' : 'poor';
}

// ----- Characters (Phase S, v3 unlocks) -----

/** True when the hero can be picked (unlocks.characters). */
export function ownsCharacter(id, state = getCharacterState()) {
    return state.unlocked.includes(id);
}

/** { selected, unlocked, bestWave, kills, shards } with KAZE as the fallback everywhere. */
export function getCharacterState(save = loadSave()) {
    const unlocked = save.unlocks.characters.slice();
    const sel = save.selectedCharacter;
    return {
        selected: unlocked.includes(sel) ? sel : DEFAULT_CHARACTER,
        unlocked, bestWave: save.bestWave ?? 0, kills: lifetimeKills(save), shards: save.currency.shards,
    };
}

/** True when stage progress already earns this hero (no Shards needed). */
export function characterEarned(id) {
    return earned('characters', id, loadSave());
}

/** Unlocks everything the stage progress earns. Returns the newly unlocked hero ids. */
export function syncCharacterUnlocks() {
    const save = loadSave();
    const added = checkUnlocks(save);
    if (added.length) writeSave(save);
    return added.filter((a) => a.kind === 'characters').map((a) => a.id);
}

/** Gets a hero: 'owned', 'earned', 'bought', 'poor' or 'unknown' (see buyUnlock). */
export function acquireCharacter(id) {
    return CHARACTERS[id] ? buyUnlock('characters', id) : 'unknown';
}

/** Picks the character for the next run. Returns its id, or null when it is locked. */
export function selectCharacter(id) {
    const save = loadSave();
    if (!ownsCharacter(id, getCharacterState(save))) return null;
    save.selectedCharacter = id;
    return writeSave(save) ? id : null;
}

/**
 * The saved ability and biome picks. ability is null until one is chosen (the
 * loadout then uses the character's starting ability); biome defaults to Campaign.
 */
export function getAbilityBiomePicks(save = loadSave()) {
    const biome = save.selectedBiome ?? DEFAULT_BIOME_OPTION_ID;
    return {
        ability: save.selectedAbility ?? null,
        biome: isStageUnlocked(biome, save) ? biome : DEFAULT_BIOME_OPTION_ID,
    };
}

/** Saves the ability and biome picks. Unknown ids and locked stages are refused (false, nothing written). */
export function setAbilityBiomePicks({ ability, biome }) {
    if (!ABILITIES[ability] || !BIOME_OPTIONS.some((o) => o.id === biome)) return false;
    const save = loadSave();
    if (!isStageUnlocked(biome, save)) return false;
    save.selectedAbility = ability;
    save.selectedBiome = biome;
    return writeSave(save);
}

// ----- Retention: Assist, hero Mastery, Daily Run -----

/** The saved Assist settings (defaults on a fresh save). */
export function getAssist(save = loadSave()) {
    return save.assist ? { ...save.assist } : { ...ASSIST_DEFAULTS };
}

/** Saves Assist settings (cleaned first). Returns the stored settings. */
export function setAssist(raw) {
    const save = loadSave();
    save.assist = sanitizeAssist({ ...getAssist(save), ...raw });
    writeSave(save);
    return { ...save.assist };
}

/** { HERO_ID: rank } for every hero (0 until earned). */
export function getHeroMastery(save = loadSave()) {
    return Object.fromEntries(CHARACTER_ORDER.map((id) => [id, save.heroMastery?.[id] ?? 0]));
}

/** { lastDay, daysPlayed, boards } (empty on a fresh save). */
export function getDaily(save = loadSave()) {
    return save.daily ? { ...save.daily, boards: { ...save.daily.boards } } : { lastDay: 0, daysPlayed: 0, boards: {} };
}

/** Counts a new calendar day the first time any run starts on it. Informational only. */
export function markDayPlayed(day) {
    const save = loadSave();
    const d = getDaily(save);
    if (d.lastDay === day) return d.daysPlayed;
    save.daily = { ...d, lastDay: day, daysPlayed: d.daysPlayed + 1 };
    writeSave(save);
    return save.daily.daysPlayed;
}

/**
 * Banks a finished run's retention results in one write: the hero's Mastery rank
 * (best ever; skipped when assist was on) and, for a Daily Run, its board entry
 * (assist runs never enter). Returns { masteryRank, rankUp, board }.
 */
export function recordRetention({ hero, wavesCompleted = 0, noHit = false, assistUsed = false, daily = false, day = 0, kills = 0, timeMs = 0 }) {
    const save = loadSave();
    const id = CHARACTERS[hero] ? hero : DEFAULT_CHARACTER;
    const before = getHeroMastery(save)[id];
    let rank = before;
    if (!assistUsed) {
        rank = Math.max(before, heroMasteryRank(count(wavesCompleted), noHit));
        save.heroMastery = { ...(save.heroMastery || {}), [id]: rank };
    }
    let board = null;
    if (daily) {
        const d = getDaily(save);
        board = addDailyEntry(d.boards[id] || [], { day, wave: count(wavesCompleted), kills: count(kills), timeMs: count(timeMs), assistUsed });
        save.daily = { ...d, boards: { ...d.boards, [id]: board } };
    }
    writeSave(save);
    return { masteryRank: rank, rankUp: rank > before ? rank : null, board };
}

// Storage hooks the Phase I code already calls with optional chaining:
// Storage.setTrueEnding?.(true) and Storage.save?.selectedHeat (undefined until the
// player picks a Heat in the menu; the game itself reads getHeatState()).
Storage.setTrueEnding = setTrueEnding;
if (!Object.getOwnPropertyDescriptor(Storage, 'save')) {
    Object.defineProperty(Storage, 'save', { get: loadSave, configurable: true, enumerable: false });
}
