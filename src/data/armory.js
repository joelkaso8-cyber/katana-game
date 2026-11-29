// Armory upgrades (Phase 4): 8 permanent upgrades, 5 levels each, costs SOV.UPGRADE_COSTS.
// `per` is the effect of one level; PlayerStats.applyMeta reads it.
export const ARMORY_UPGRADES = [
    { id: 'maxHp',           name: 'REINFORCED CHASSIS', per: 10,   fmt: (l) => `+${l * 10} max HP` },
    { id: 'magnetRadius',    name: 'SHARD MAGNET',       per: 30,   fmt: (l) => `+${l * 30} px XP magnet` },
    { id: 'critChance',      name: 'TARGETING CHIP',     per: 0.03, fmt: (l) => `+${l * 3}% crit chance` },
    { id: 'extraDash',       name: 'TWIN THRUSTERS',     per: 1,    fmt: (l) => `+${Math.ceil(l / 2)} dash charge${Math.ceil(l / 2) === 1 ? '' : 's'}` },
    { id: 'dashSlashWidth',  name: 'WIDE ARC',           per: 0.15, fmt: (l) => `+${l * 15}% Dash-Slash width` },
    { id: 'startingRerolls', name: 'PROBABILITY ENGINE', per: 1,    fmt: (l) => `+${l} draft reroll${l === 1 ? '' : 's'}` },
    { id: 'slowMoMax',       name: 'CHRONO CAPACITOR',   per: 0.12, fmt: (l) => `slow-mo lasts +${Math.round((1 / (1 - l * 0.12) - 1) * 100)}%` },
    { id: 'splatterDensity', name: 'NEON PAINT',         per: 0.25, fmt: (l) => `+${l * 25}% splatter` },
];
export const ARMORY_MAX_LEVEL = 5;
