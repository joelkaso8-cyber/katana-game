// Katana styles (Phase 4). Pure data. Multipliers apply on top of the base stats.
export const KATANA_STYLES = {
    neon_katana: {
        name: 'NEON KATANA', cost: 0, color: 0x66e0ff,
        desc: 'Balanced blade. Parry window +100 ms.',
        parryMs: 100, widthMult: 0.8, knockback: 180, damageMult: 1, cooldownMult: 1, armorBreak: 1,
    },
    twin_daggers: {
        name: 'TWIN CYBER-DAGGERS', cost: 75, color: 0xff5ad2,
        desc: 'Slash twice as often for 60% damage. Narrow dash (x0.5), parry -20 ms.',
        parryMs: -20, widthMult: 0.5, knockback: 180, damageMult: 0.6, cooldownMult: 0.5, armorBreak: 1,
    },
    heavy_odachi: {
        name: 'HEAVY ODACHI', cost: 120, color: 0xffb84d,
        desc: 'Wide dash (x1.8), 360 knockback, 2x armor break, +30% damage. Slower, parry -40 ms.',
        parryMs: -40, widthMult: 1.8, knockback: 360, damageMult: 1.3, cooldownMult: 1.5, armorBreak: 2,
    },
    rail_spear: {
        name: 'PLASMA RAIL-SPEAR', cost: 150, color: 0x9900ff,
        colors: { primary: 0x9900ff, secondary: 0x00ffff },
        desc: 'Long thrust reach (x1.45 range), 2x armor break, +40% knockback. Slashes 25% slower.',
        modifiers: { slashRangeMult: 1.45, armorBreakMult: 2.0, knockbackMult: 1.4, cooldownMult: 1.25 },
        // Same fields as the other styles, derived from `modifiers` on the base numbers (knockback 180).
        parryMs: 0, widthMult: 0.8, knockback: 180 * 1.4, damageMult: 1, cooldownMult: 1.25, armorBreak: 2.0, rangeMult: 1.45,
    },
};
export const STYLE_ORDER = ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear'];
