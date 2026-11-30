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
// migrateSave() runs on boot. It never touches a v1 key and is idempotent: once
// the version is 2 and the record parses, it does nothing. Every read and write
// goes through Storage, so blocked or corrupted storage never throws.
import { CONFIG, Storage } from './config.js';
import { clampHeat, HEAT_MAX } from './heat.js';
import { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER } from './characters.js';
import { ABILITIES, DEFAULT_ABILITY_ID } from './data/abilities.js';
import { BIOME_OPTIONS, DEFAULT_BIOME_OPTION_ID } from './data/maps.js';
import { sanitizeAssist, ASSIST_DEFAULTS, heroMasteryRank, addDailyEntry, DAILY_BOARD_SIZE } from './retention.js';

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
    if (isObj(raw.flags)) save.flags = { vanceHitless: raw.flags.vanceHitless === true };
    // Characters: unknown ids dropped, KAZE always owned, the selection must be owned.
    if (Array.isArray(raw.unlockedCharacters)) {
        const owned = new Set([DEFAULT_CHARACTER, ...raw.unlockedCharacters.filter((id) => CHARACTERS[id])]);
        save.unlockedCharacters = CHARACTER_ORDER.filter((id) => owned.has(id));
    }
    if ('selectedCharacter' in raw) {
        const owned = save.unlockedCharacters || [DEFAULT_CHARACTER];
        const ok = owned.includes(raw.selectedCharacter) || isStarterCharacter(raw.selectedCharacter);
        save.selectedCharacter = ok ? raw.selectedCharacter : DEFAULT_CHARACTER;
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

/**
 * Starter heroes (characters.js unlock { starter: true }, the Cyber Arena pair) are
 * always playable. They are never written to unlockedCharacters, so a fresh save
 * still lists only KAZE there; use ownsCharacter() to ask "can this hero be picked".
 */
export function isStarterCharacter(id) {
    return !!(CHARACTERS[id] && CHARACTERS[id].unlock && CHARACTERS[id].unlock.starter);
}

/** True when the hero can be picked: unlocked in the save, or a starter hero. */
export function ownsCharacter(id, state = getCharacterState()) {
    return state.unlocked.includes(id) || isStarterCharacter(id);
}

/** { selected, unlocked, bestWave, kills, shards } with KAZE as the fallback everywhere. */
export function getCharacterState(save = loadSave()) {
    const unlocked = save.unlockedCharacters ? save.unlockedCharacters.slice() : [DEFAULT_CHARACTER];
    const sel = save.selectedCharacter;
    const selected = unlocked.includes(sel) || isStarterCharacter(sel) ? sel : DEFAULT_CHARACTER;
    return {
        selected, unlocked, bestWave: save.bestWave ?? 0, kills: lifetimeKills(save),
        shards: count(Storage.getNumber(KEYS.SHARDS)),
    };
}

/** True when kills / best wave already earn this character (no shards needed). */
export function characterEarned(id, state = getCharacterState()) {
    const u = CHARACTERS[id] && CHARACTERS[id].unlock;
    if (!CHARACTERS[id]) return false;
    if (!u) return true;
    if (u.starter) return false; // owned from the start, never "earned" into the save
    return (u.kills !== undefined && state.kills >= u.kills) || (u.wave !== undefined && state.bestWave >= u.wave);
}

function addUnlocked(save, id) {
    const owned = new Set(save.unlockedCharacters || [DEFAULT_CHARACTER]);
    owned.add(DEFAULT_CHARACTER);
    owned.add(id);
    save.unlockedCharacters = CHARACTER_ORDER.filter((c) => owned.has(c));
}

/** Unlocks every character the progress already earns. Returns the newly unlocked ids. */
export function syncCharacterUnlocks() {
    const save = loadSave();
    const state = getCharacterState(save);
    const fresh = CHARACTER_ORDER.filter((id) => !state.unlocked.includes(id) && characterEarned(id, state));
    if (!fresh.length) return [];
    for (const id of fresh) addUnlocked(save, id);
    writeSave(save);
    return fresh;
}

/**
 * Gets a character: 'owned' (already had it, nothing changes), 'earned' (progress
 * unlocked it, free), 'bought' (shards spent exactly once), 'poor', or 'unknown'.
 */
export function acquireCharacter(id) {
    if (!CHARACTERS[id]) return 'unknown';
    const save = loadSave();
    const state = getCharacterState(save);
    if (ownsCharacter(id, state)) return 'owned';
    if (characterEarned(id, state)) {
        addUnlocked(save, id);
        writeSave(save);
        return 'earned';
    }
    const cost = CHARACTERS[id].unlock.shards;
    if (state.shards < cost) return 'poor';
    if (!Storage.setNumber(KEYS.SHARDS, state.shards - cost)) return 'poor';
    addUnlocked(save, id);
    writeSave(save);
    return 'bought';
}

/** Picks the character for the next run. Returns its id, or null when it is locked. */
export function selectCharacter(id) {
    const save = loadSave();
    if (!ownsCharacter(id, getCharacterState(save))) return null;
    save.selectedCharacter = id;
    if (!save.unlockedCharacters) save.unlockedCharacters = [DEFAULT_CHARACTER];
    return writeSave(save) ? id : null;
}

/**
 * The saved ability and biome picks. ability is null until one is chosen (the
 * loadout then uses the character's starting ability); biome defaults to Campaign.
 */
export function getAbilityBiomePicks(save = loadSave()) {
    return {
        ability: save.selectedAbility ?? null,
        biome: save.selectedBiome ?? DEFAULT_BIOME_OPTION_ID,
    };
}

/** Saves the ability and biome picks. Unknown ids are refused (returns false, nothing written). */
export function setAbilityBiomePicks({ ability, biome }) {
    if (!ABILITIES[ability] || !BIOME_OPTIONS.some((o) => o.id === biome)) return false;
    const save = loadSave();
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
