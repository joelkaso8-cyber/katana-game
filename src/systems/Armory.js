// Armory rules over a MetaSave: 8 upgrades x 5 levels at [15, 30, 60, 110, 180] Cyber Cores,
// and the Katana styles (Twin Cyber-Daggers 75, Heavy Odachi 120). Every purchase saves.
import { SOV } from '../data/sovereign.js';
import { ARMORY_UPGRADES, ARMORY_MAX_LEVEL } from '../data/armory.js';
import { KATANA_STYLES, STYLE_ORDER } from '../data/katanaStyles.js';

/** Armory weapon slot keys, in STYLE_ORDER (Z neon_katana ... V rail_spear). */
export const STYLE_KEYS = ['Z', 'X', 'C', 'V'];
/** Style id bound to an Armory slot key ('Z'..'V', any case), or null. */
export const styleForKey = (key) => {
    const i = STYLE_KEYS.indexOf(String(key).toUpperCase());
    return i >= 0 ? STYLE_ORDER[i] : null;
};

export class Armory {
    constructor(meta) {
        this.meta = meta;
    }

    level(id) { return this.meta.data.upgrades[id] || 0; }

    /** Cost of the next level, or null when maxed. */
    cost(id) {
        const l = this.level(id);
        return l >= ARMORY_MAX_LEVEL ? null : SOV.UPGRADE_COSTS[l];
    }

    buyUpgrade(id) {
        if (!ARMORY_UPGRADES.some((u) => u.id === id)) return false;
        const c = this.cost(id);
        if (c === null || !this.meta.spend(c)) return false;
        this.meta.data.upgrades[id] = this.level(id) + 1;
        this.meta.save();
        return true;
    }

    owns(style) { return this.meta.data.unlockedStyles.includes(style); }

    /** Buys (if needed) and selects a style. */
    chooseStyle(style) {
        const s = KATANA_STYLES[style];
        if (!s) return false;
        if (!this.owns(style)) {
            if (!this.meta.spend(s.cost)) return false;
            this.meta.data.unlockedStyles.push(style);
        }
        this.meta.data.selectedStyle = style;
        this.meta.save();
        return true;
    }
}

// ----- Game Over retention line -----

export const ALL_UNLOCKED_TEXT = 'ALL ARMORY UPGRADES UNLOCKED — PURSUE HIGH SCORES';

/**
 * The cheapest thing left to buy: an unowned weapon or the next level of an Armory upgrade.
 * A tie goes to the weapon. Tolerates a missing or broken save (treated as empty).
 * Returns { kind, id, name, cost, cores } or null when everything is owned and maxed.
 */
export function nextUnlock(data) {
    const d = data && typeof data === 'object' ? data : {};
    const owned = Array.isArray(d.unlockedStyles) ? d.unlockedStyles : [];
    const ups = d.upgrades && typeof d.upgrades === 'object' ? d.upgrades : {};
    const cores = Number.isFinite(d.cores) ? d.cores : 0;
    let weapon = null;
    for (const id of STYLE_ORDER) {
        const s = KATANA_STYLES[id];
        if (s.cost <= 0 || owned.includes(id)) continue;
        if (!weapon || s.cost < weapon.cost) weapon = { kind: 'weapon', id, name: s.name, cost: s.cost, cores };
    }
    let upgrade = null;
    for (const u of ARMORY_UPGRADES) {
        const lvl = Number.isInteger(ups[u.id]) ? ups[u.id] : 0;
        if (lvl >= ARMORY_MAX_LEVEL) continue;
        const cost = SOV.UPGRADE_COSTS[lvl];
        if (!upgrade || cost < upgrade.cost) upgrade = { kind: 'upgrade', id: u.id, name: u.name, cost, cores };
    }
    if (weapon && upgrade) return upgrade.cost < weapon.cost ? upgrade : weapon;
    return weapon || upgrade;
}

/** The retention line text for a save. */
export function nextUnlockText(data) {
    const n = nextUnlock(data);
    return n ? `NEXT UNLOCK: ${n.name} — ${n.cores}/${n.cost} CYBER CORES` : ALL_UNLOCKED_TEXT;
}
