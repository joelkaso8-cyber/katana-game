// Permanent upgrades bought with Chronos Shards between runs. Everything is
// saved through Storage (localStorage, with safe fallbacks when it's blocked).
// Effective stats are computed fresh from CONFIG each run; CONFIG never changes.
import { CONFIG, Storage } from './config.js';
import { getShards, addShards, spendShards, isItemUnlocked, buyUnlock } from './save.js';

// The Shard balance lives in the v3 save (currency.shards); re-exported for older callers.
export { getShards, addShards };

export const UPGRADES = [
    {
        id: 'maxHp',
        name: 'MAX HP',
        perLevel: '+10 HP',
        cost: 50,
        storageKey: CONFIG.STORAGE_KEYS.UPG_MAX_HP,
    },
    {
        id: 'damage',
        name: 'BASE DAMAGE',
        perLevel: '+1 damage',
        cost: 100,
        storageKey: CONFIG.STORAGE_KEYS.UPG_DAMAGE,
    },
];

// navigator.webdriver is true under Playwright: tests skip the menu.
export function isAutomatedBrowser() {
    return typeof navigator !== 'undefined' && navigator.webdriver === true;
}

/**
 * Between-wave screens added later (the shard shop) skip themselves under automation
 * exactly like the perk draft (isAutomatedBrowser), unless a test sets
 * window.__NK_FORCE_MODAL__ = true to exercise the screen.
 */
export function shouldAutoSkip() {
    return isAutomatedBrowser() && !(typeof window !== 'undefined' && window.__NK_FORCE_MODAL__ === true);
}

function readCount(key, max = Infinity) {
    const n = Storage.getNumber(key);
    if (n === null || n < 0) return 0;
    return Math.min(Math.floor(n), max);
}

/** { maxHp, damage } purchased levels, each 0..UPGRADE_MAX_LEVEL. */
export function loadUpgrades() {
    const levels = {};
    for (const u of UPGRADES) levels[u.id] = readCount(u.storageKey, CONFIG.UPGRADE_MAX_LEVEL);
    return levels;
}

/** Per-run stats from CONFIG plus purchased levels (CONFIG itself is never touched). */
export function effectiveStats(levels = loadUpgrades()) {
    return {
        maxHp: CONFIG.PLAYER_MAX_HP + levels.maxHp * CONFIG.UPGRADE_HP_PER_LEVEL,
        damage: 1 + levels.damage * CONFIG.UPGRADE_DAMAGE_PER_LEVEL,
    };
}

// ----- Armory: weapons unlocked by stage progress or Shards, one equipped at a time -----
// Ownership is the v3 save's unlocks.weapons (KATANA always). The equipped id is a
// string; bad or locked saved ids fall back to KATANA.

export function isWeaponUnlocked(id) {
    return !!CONFIG.WEAPONS[id] && isItemUnlocked('weapons', id);
}

/** { KATANA: true, HEAVY_CLAYMORE: bool, TWIN_DAGGERS: bool } */
export function loadWeapons() {
    const owned = {};
    for (const id of CONFIG.WEAPON_ORDER) owned[id] = isWeaponUnlocked(id);
    return owned;
}

export function getEquippedWeapon() {
    const id = Storage.getString(CONFIG.STORAGE_KEYS.EQUIPPED_WEAPON);
    return id && CONFIG.WEAPONS[id] && isWeaponUnlocked(id) ? id : CONFIG.DEFAULT_WEAPON;
}

/** Equips an owned weapon. Returns false for unknown or locked ids. */
export function equipWeapon(id) {
    if (!CONFIG.WEAPONS[id] || !isWeaponUnlocked(id)) return false;
    return Storage.setString(CONFIG.STORAGE_KEYS.EQUIPPED_WEAPON, id);
}

/** Unlocks (Shards, or free once earned) and equips a weapon. Returns 'unlocked' | 'owned' | 'poor' | 'unknown'. */
export function unlockWeapon(id) {
    const result = buyUnlock('weapons', id);
    if (result === 'owned' || result === 'poor' || result === 'unknown') return result;
    equipWeapon(id);
    return 'unlocked';
}

/** Spends shards on one level. Returns 'bought' | 'maxed' | 'poor' | 'unknown'. */
export function buyUpgrade(id) {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u) return 'unknown';
    const level = readCount(u.storageKey, CONFIG.UPGRADE_MAX_LEVEL);
    if (level >= CONFIG.UPGRADE_MAX_LEVEL) return 'maxed';
    if (getShards() < u.cost) return 'poor';
    // Storage blocked: don't take shards for a level that can't be saved.
    if (!spendShards(u.cost)) return 'unknown';
    Storage.setNumber(u.storageKey, level + 1);
    return 'bought';
}
