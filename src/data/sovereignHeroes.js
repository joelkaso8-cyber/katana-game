// Playable heroes (Phase 1 expansion). Pure data: PlayerStats.applyMeta folds `stats` into the
// run, CombatSystem reads the rank-gated passive, PixelArtFactory draws `silhouette`.
//   stats: multipliers on the base numbers, plus flat dashCharges / parryWindowMs
//   passives[].rankGate: combo rank (SOV.COMBO_RANKS) at or above which the passive is on
export const HEROES = {
    kairo: {
        id: 'kairo', name: 'KAIRO', archetype: 'Cyber-Ronin', accent: 0x00ffff,
        stats: { hpMult: 1, speedMult: 1, critDmgMult: 1, dashCharges: 0, knockbackMult: 1, armorBreakMult: 1, parryWindowMs: 0, slowMoGainMult: 1 },
        passives: [{ id: 'ronin_focus', description: '+15% crit damage at A-rank or higher.', rankGate: 'A', critDmgMult: 1.15 }],
        silhouette: 'kairo',
    },
    vex: {
        id: 'vex', name: 'VEX', archetype: 'Phantom Runner', accent: 0xff00ff,
        stats: { hpMult: 0.8, speedMult: 1.2, critDmgMult: 1, dashCharges: 1, knockbackMult: 1, armorBreakMult: 1, parryWindowMs: 0, slowMoGainMult: 1 },
        passives: [{ id: 'extra_thruster', description: '+1 dash charge. 80% HP, 120% speed.' }],
        silhouette: 'vex',
    },
    titan09: {
        id: 'titan09', name: 'TITAN-09', archetype: 'Siege Frame', accent: 0xffaa00,
        stats: { hpMult: 1.4, speedMult: 0.9, critDmgMult: 1, dashCharges: 0, knockbackMult: 1.3, armorBreakMult: 1.3, parryWindowMs: 0, slowMoGainMult: 1 },
        passives: [{ id: 'siege_force', description: '+30% knockback and armor break. 140% HP, 90% speed.' }],
        silhouette: 'titan09',
    },
    nyx: {
        id: 'nyx', name: 'NYX', archetype: 'Chrono Shade', accent: 0x2bffb0,
        stats: { hpMult: 1, speedMult: 1, critDmgMult: 1, dashCharges: 0, knockbackMult: 1, armorBreakMult: 1, parryWindowMs: 40, slowMoGainMult: 1.25 },
        passives: [{ id: 'time_thief', description: '+25% slow-mo energy from kills and parries, +40 ms parry window.' }],
        silhouette: 'nyx',
    },
};
export const HERO_ORDER = ['kairo', 'vex', 'titan09', 'nyx'];
export const DEFAULT_HERO = 'kairo';
/** Hero by id (undefined for an unknown id). */
export const getHero = (id) => HEROES[id];
