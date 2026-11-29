// Active abilities (Phase 1 expansion): one per run, chosen in the loadout, cast with
// F / pad Y / touch ABILITY. Pure data; SovereignAbilitySystem runs `effects` in order.
// All four are unlocked from the start (no gating), so the loadout always offers every one.
export const ABILITIES = {
    phase_blink: {
        id: 'phase_blink', name: 'PHASE BLINK', cooldownMs: 7000, targeting: 'nearest-enemy',
        description: 'Blink behind the nearest enemy (or along your aim) and backstab for 2.2x slash damage. 400 ms invulnerable.',
        effects: [{ type: 'blink', range: 280 }, { type: 'backstab', dmgMult: 2.2 }, { type: 'iframes', ms: 400 }],
        icon: 'sov:ability/phase_blink', color: 0x00f0ff,
    },
    shadow_decoy: {
        id: 'shadow_decoy', name: 'SHADOW DECOY', cooldownMs: 8000, targeting: 'self',
        description: 'Drop a neon hologram for 3 s that pulls every enemy, then explodes (150 px).',
        effects: [{ type: 'decoy', ms: 3000, radius: 150, range: 240, dmgMult: 2 }],
        icon: 'sov:ability/shadow_decoy', color: 0xb14dff,
    },
    emp_shockwave: {
        id: 'emp_shockwave', name: 'EMP SHOCKWAVE', cooldownMs: 10000, targeting: 'self',
        description: '340 px pulse: clears enemy shots, strips shields, stuns enemies 2 s (mini-bosses 1 s, bosses immune).',
        effects: [{ type: 'emp', radius: 340, stunMs: 2000, miniBossStunMs: 1000 }],
        icon: 'sov:ability/emp_shockwave', color: 0xffe14a,
    },
    gravity_well: {
        id: 'gravity_well', name: 'GRAVITY WELL', cooldownMs: 12000, targeting: 'aim-point',
        description: 'A 2.5 s singularity at your aim point pulls enemies in, then collapses for area damage.',
        effects: [{ type: 'well', ms: 2500, range: 220, pullRadius: 260, pullSpeed: 260, radius: 130, dmgMult: 2.5 }],
        icon: 'sov:ability/gravity_well', color: 0xff2a6d,
    },
};
export const ABILITY_ORDER = ['phase_blink', 'shadow_decoy', 'emp_shockwave', 'gravity_well'];
export const DEFAULT_ABILITY = 'phase_blink';
/** Ability by id (undefined for an unknown id). */
export const getAbility = (id) => ABILITIES[id];
/** Every ability is unlocked from the start (documented decision, spec section 5). */
export const unlockedAbilities = () => [...ABILITY_ORDER];
