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
