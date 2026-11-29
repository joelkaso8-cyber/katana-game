// Playable characters (Phase 1 registry, pure data: no imports, no functions).
// IDs are the Phase S save IDs (KAZE, VEX, TITAN_X, NYX), so unlocks, the
// selected hero and tests keep working; only display names and passives change.
//
// stats are multipliers over the base hero in CONFIG (1 = unchanged):
//   hp -> PLAYER_MAX_HP        speed -> MOVE_SPEED         dashCooldown -> DASH_COOLDOWN
//   jumpPower -> JUMP_VELOCITY / DOUBLE_JUMP_VELOCITY      gravity -> body gravity scale
//   airControl -> ACCEL / DECEL_AIR while airborne         reach -> slash width
//   airDashBonus -> extra air dashes on top of AIR_DASH_MAX
// passive.hooks name entries in data/hooks.js; passive.params hold its numbers.
export const CHARACTER_ORDER = ['KAZE', 'VEX', 'TITAN_X', 'NYX'];
export const DEFAULT_CHARACTER_ID = 'KAZE';

export const CHARACTERS = {
    KAZE: {
        id: 'KAZE',
        name: 'KAIRO',
        subtitle: 'RONIN',
        blurb: 'Balanced in every way. Rewards a long, clean combo.',
        stats: { hp: 1, speed: 1, dashCooldown: 1, jumpPower: 1, gravity: 1, airControl: 1, reach: 1, airDashBonus: 0 },
        silhouette: { colors: [0x66e0ff, 0x1d3b4a], accentHex: '#66e0ff', tint: null, shapeHint: 'straight-backed ronin, long coat tail' },
        startingWeaponId: 'KATANA',
        startingAbilityId: 'PHASE_BLINK',
        passive: {
            id: 'FLOW_STATE',
            name: 'FLOW STATE',
            description: 'Combo decays 40% slower. +20% damage at S-Rank.',
            hooks: ['onComboDecay', 'onHit'],
            // The combo window becomes COMBO_DECAY_MS / comboDecayRate (4 s -> 6.7 s).
            params: { comboDecayRate: 0.6, damageBonus: 0.2, minRank: 'S' },
        },
        unlock: null,
    },
    VEX: {
        id: 'VEX',
        name: 'VEX',
        subtitle: 'PHANTOM',
        blurb: 'Fastest feet, shortest dash, thinnest armour.',
        stats: { hp: 0.8, speed: 1.25, dashCooldown: 0.6, jumpPower: 1, gravity: 1, airControl: 1.1, reach: 1, airDashBonus: 1 },
        silhouette: { colors: [0xb46aff, 0x2a1640], accentHex: '#c9a0ff', tint: 0xc9a0ff, shapeHint: 'slim hooded runner, trailing scarf' },
        startingWeaponId: 'TWIN_DAGGERS',
        startingAbilityId: 'SHADOW_DECOY',
        passive: {
            id: 'AFTERIMAGE',
            name: 'AFTERIMAGE',
            description: 'Dashing through an enemy leaves a slash trail and refunds 50% dash cooldown.',
            hooks: ['onDash', 'onHit'],
            // The refund triggers at most once per dash, on the first enemy crossed.
            params: { trailDamageMult: 0.5, trailLifeMs: 600, trailRadius: 28, dashCooldownRefund: 0.5 },
        },
        unlock: { kills: 150, shards: 300 },
    },
    TITAN_X: {
        id: 'TITAN_X',
        name: 'TITAN-09',
        subtitle: 'ENFORCER',
        blurb: 'Heavy frame, wide cuts. Pain charges the armour.',
        // jumpPower 1.08 with gravity 1.2 keeps jump height at ~97% while falling faster.
        stats: { hp: 1.45, speed: 0.88, dashCooldown: 1.1, jumpPower: 1.08, gravity: 1.2, airControl: 0.85, reach: 1.3, airDashBonus: 0 },
        silhouette: { colors: [0xff8a5a, 0x3a1e12], accentHex: '#ffb488', tint: 0xffb488, shapeHint: 'broad armoured frame, heavy shoulders' },
        startingWeaponId: 'HEAVY_CLAYMORE',
        startingAbilityId: 'EMP_SHOCKWAVE',
        passive: {
            id: 'KINETIC_ARMOR',
            name: 'KINETIC ARMOR',
            description: 'Every 3rd hit taken or parried fires an automatic shockwave slam.',
            // onDamaged fires for hits taken AND blocked (parries), so it alone counts both.
            hooks: ['onDamaged'],
            params: { every: 3, radius: 140, knockback: 420, lift: -200, damage: 1 },
        },
        unlock: { wave: 15, shards: 500 },
    },
    NYX: {
        id: 'NYX',
        name: 'NYX',
        subtitle: 'TECHNOMANCER',
        blurb: 'Steers in mid-air. Parries feed the machine.',
        stats: { hp: 1, speed: 1, dashCooldown: 0.75, jumpPower: 1, gravity: 0.9, airControl: 1.5, reach: 1, airDashBonus: 0 },
        silhouette: { colors: [0x66ffcc, 0x123a30], accentHex: '#9fffe0', tint: 0x9fffe0, shapeHint: 'cloaked caster, glowing gauntlet' },
        startingWeaponId: 'RAIL_SPEAR',
        startingAbilityId: 'GRAVITY_WELL',
        passive: {
            id: 'OVERCLOCK',
            name: 'OVERCLOCK',
            description: 'Any parry cuts ability cooldown by 1.5 s and refunds slow-mo energy.',
            hooks: ['onParry'],
            // focusRefund is a fraction of max slow-mo energy.
            params: { abilityCooldownCutSec: 1.5, focusRefund: 0.15 },
        },
        unlock: { wave: 30, shards: 800 },
    },
};
