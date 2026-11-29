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
        stats: { hpMult: 1, speedMult: 1, critDmgMult: 1, dashCharges: 1, knockbackMult: 1, armorBreakMult: 1, parryWindowMs: 40, slowMoGainMult: 1.25 },
        passives: [{ id: 'time_thief', description: '+25% slow-mo energy from kills and parries, +40 ms parry window, +1 dash charge.' }],
        silhouette: 'nyx',
    },
};
export const HERO_ORDER = ['kairo', 'vex', 'titan09', 'nyx'];
export const DEFAULT_HERO = 'kairo';
/** Hero by id (undefined for an unknown id). */
export const getHero = (id) => HEROES[id];

// Character kits (Part 1): what each hero brings to a run on top of the HEROES multipliers.
// Kept beside HEROES, whose exact shape the expansion tests pin; getCharacter() merges both.
//   combat.dashCooldownMult: x the base dash recharge (SOV.DASH_COOLDOWN_MS)
//   combat.armor: fraction of every hit absorbed (SovereignPlayer.takeDamage)
//   startingWeaponId: KATANA_STYLES id this hero always carries (usable without buying it)
//   signatureAbility: ABILITIES id equipped when the hero is picked (F / pad Y / touch ABILITY)
//   passivePerk: id of the HEROES passive
//   palette: drawn into the hero's own sheets (weaponGlow) and dash afterimages (trail); never a sprite tint
//   silhouetteTraits: what PixelArtFactory draws for this hero (HERO_ART), as menu text
export const HERO_KITS = {
    kairo: {
        role: 'Balanced duelist',
        combat: { dashCooldownMult: 1, armor: 0 },
        startingWeaponId: 'neon_katana',
        signatureAbility: 'phase_blink',
        passivePerk: 'ronin_focus',
        palette: { primary: 0x00ffff, weaponGlow: 0x7ffcff, trail: [0x00f0ff, 0xff2a6d] },
        silhouetteTraits: { headwear: 'wide kasa hat', body: 'haori jacket', trim: 'cyan visor band', trailPiece: 'long scarf' },
    },
    vex: {
        role: 'Fast skirmisher',
        combat: { dashCooldownMult: 0.8, armor: 0 },
        startingWeaponId: 'twin_daggers',
        signatureAbility: 'shadow_decoy',
        passivePerk: 'extra_thruster',
        palette: { primary: 0xff00ff, weaponGlow: 0xff5cf4, trail: [0xff00ff, 0x8a2bff] },
        silhouetteTraits: { headwear: 'pointed hood', body: 'sleek runner suit', trim: 'magenta seams', trailPiece: 'hood tail' },
    },
    titan09: {
        role: 'Tanky bruiser',
        combat: { dashCooldownMult: 1.3, armor: 0.25 },
        startingWeaponId: 'heavy_odachi',
        signatureAbility: 'emp_shockwave',
        passivePerk: 'siege_force',
        palette: { primary: 0xffaa00, weaponGlow: 0xffb21e, trail: [0xffaa00, 0xff4f1f] },
        silhouetteTraits: { headwear: 'visored siege helm', body: 'plate armor', trim: 'amber plate edges', trailPiece: 'none' },
    },
    nyx: {
        role: 'Chrono duelist',
        combat: { dashCooldownMult: 0.6, armor: 0.12 },
        startingWeaponId: 'rail_spear',
        signatureAbility: 'gravity_well',
        passivePerk: 'time_thief',
        palette: { primary: 0x2bffb0, weaponGlow: 0x3dffc8, trail: [0x2bffb0, 0x00b3ff] },
        silhouetteTraits: { headwear: 'deep cowl', body: 'flowing cloak', trim: 'emerald hem', trailPiece: 'cloak hem' },
    },
};

/** Full character record (hero + kit), or undefined for an unknown id. */
export function getCharacter(id) {
    const h = HEROES[id];
    if (!h) return undefined;
    const k = HERO_KITS[id];
    return { ...h, ...k, characterId: id, passive: h.passives.find((p) => p.id === k.passivePerk) };
}

/** The 5 run stats characters are compared on (resolved by PlayerStats). */
export const CHARACTER_STAT_KEYS = ['hp', 'moveSpeed', 'dashCooldown', 'dashCharges', 'armor'];
