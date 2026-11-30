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
//
// art: the hero's own sprite sheet (the four originals have none: they share the
// kit's player-* strips, tinted with silhouette.tint). One sheet per hero, frameSize
// px frames, `columns` wide, one row per animation in `rows` order:
// [name, frames, frameRate, repeat]. Animation keys are `${anim}-${name}`
// (e.g. phantom-idle); the texture key is `sheet`. Made by scripts/gen-nk-assets.mjs.
//
// Cyber Arena heroes (SWORDSMAN, CYBER_NINJA) add three optional fields:
//   parryWindowMs     how long their DEFLECT ability holds (others use its default)
//   stats.damageTaken multiplier on damage they take (1 = unchanged)
//   trailColor        dash speed lines, sparks and Chrono Shift echoes
// parryWindowBonusMs (optional, NYX): extra ms on every slash's parry window.
// and unlock { starter: true }: always playable, never written to the saved unlock
// list (a fresh save still owns only KAZE, see save.js isStarterCharacter).
export const HERO_SHEET_ROWS = [
    ['idle', 4, 6, -1], ['run', 8, 12, -1], ['jump', 3, 10, 0], ['fall', 2, 8, -1],
    ['slash', 4, 24, 0], ['dash', 4, 16, -1], ['hit', 2, 12, 0], ['death', 6, 10, 0],
];
export const CHARACTER_ORDER = ['KAZE', 'VEX', 'TITAN_X', 'NYX', 'PHANTOM', 'VOLT', 'RAZE', 'WRAITH', 'SWORDSMAN', 'CYBER_NINJA'];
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
        parryWindowBonusMs: 40, // every slash parries 40 ms longer (stacks with Assist)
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
    PHANTOM: {
        id: 'PHANTOM',
        name: 'PHANTOM',
        subtitle: 'BLINK ASSASSIN',
        blurb: 'Twin violet daggers. Steps through the dark and out behind you.',
        stats: { hp: 0.85, speed: 1.15, dashCooldown: 0.7, jumpPower: 1.05, gravity: 1, airControl: 1.2, reach: 0.9, airDashBonus: 1 },
        silhouette: { colors: [0xb26bff, 0x2c2250], accentHex: '#b26bff', tint: null, shapeHint: 'slim hooded assassin, trailing scarf, twin daggers' },
        art: { sheet: 'nk-hero-phantom', file: 'assets/characters/phantom.png', anim: 'phantom', frameSize: 32, columns: 8 },
        startingWeaponId: 'TWIN_DAGGERS',
        startingAbilityId: 'VOID_STEP',
        passive: {
            id: 'NIGHTFALL',
            name: 'NIGHTFALL',
            description: 'A kill within 1.5 s of Void Step refunds half its cooldown.',
            hooks: ['onHit'],
            // Once per Void Step.
            params: { windowMs: 1500, refund: 0.5 },
        },
        unlock: { kills: 400, shards: 600 },
    },
    VOLT: {
        id: 'VOLT',
        name: 'VOLT',
        subtitle: 'STORM LANCER',
        blurb: 'Heavy polearm, long reach. Every few cuts the charge jumps.',
        stats: { hp: 1.25, speed: 0.92, dashCooldown: 1.05, jumpPower: 1, gravity: 1.1, airControl: 0.9, reach: 1.25, airDashBonus: 0 },
        silhouette: { colors: [0x3ef0ff, 0xffd166], accentHex: '#3ef0ff', tint: null, shapeHint: 'armoured lancer, crest helm, cyan and gold aura' },
        art: { sheet: 'nk-hero-volt', file: 'assets/characters/volt.png', anim: 'volt', frameSize: 32, columns: 8 },
        startingWeaponId: 'RAIL_SPEAR',
        startingAbilityId: 'THUNDER_STRIKE',
        passive: {
            id: 'STATIC_CHARGE',
            name: 'STATIC CHARGE',
            description: 'Every 4th landed slash arcs to the nearest other enemy within 180 px.',
            hooks: ['onHit'],
            params: { every: 4, range: 180, damage: 1 },
        },
        unlock: { wave: 20, shards: 700 },
    },
    RAZE: {
        id: 'RAZE',
        name: 'RAZE',
        subtitle: 'GRENADIER',
        blurb: 'Incendiary gauntlets. Every dash leaves a fire behind.',
        stats: { hp: 1.3, speed: 0.95, dashCooldown: 1, jumpPower: 1.05, gravity: 1.15, airControl: 0.85, reach: 1.1, airDashBonus: 0 },
        silhouette: { colors: [0xff5a3c, 0xffb347], accentHex: '#ff5a3c', tint: null, shapeHint: 'stocky brawler, ember gauntlets, grenade belt' },
        art: { sheet: 'nk-hero-raze', file: 'assets/characters/raze.png', anim: 'raze', frameSize: 32, columns: 8 },
        startingWeaponId: 'HEAVY_CLAYMORE',
        startingAbilityId: 'CLUSTER_CHARGE',
        passive: {
            id: 'BLAST_STEP',
            name: 'BLAST STEP',
            description: 'Every dash drops an ember mine that bursts 0.6 s later.',
            hooks: ['onDash'],
            params: { fuseMs: 600, radius: 80, damage: 1, knockback: 260 },
        },
        unlock: { kills: 800, shards: 900 },
    },
    WRAITH: {
        id: 'WRAITH',
        name: 'WRAITH',
        subtitle: 'REVENANT',
        blurb: 'Ranged and hard to pin down. Turns enemy fire into its own.',
        stats: { hp: 0.9, speed: 1.05, dashCooldown: 0.85, jumpPower: 1, gravity: 0.85, airControl: 1.3, reach: 1, airDashBonus: 0 },
        silhouette: { colors: [0x6affd4, 0x214440], accentHex: '#6affd4', tint: null, shapeHint: 'tall cowled revenant, tattered cloak, spectral orb' },
        art: { sheet: 'nk-hero-wraith', file: 'assets/characters/wraith.png', anim: 'wraith', frameSize: 32, columns: 8 },
        startingWeaponId: 'KATANA',
        startingAbilityId: 'PHASE_SHOT',
        passive: {
            id: 'SPECTRAL_ECHO',
            name: 'SPECTRAL ECHO',
            description: 'Shots it parries hit for double damage.',
            hooks: ['onParry'],
            params: { deflectDamageMult: 2 },
        },
        unlock: { wave: 25, shards: 1000 },
    },
    SWORDSMAN: {
        id: 'SWORDSMAN',
        name: 'SWORDSMAN',
        subtitle: 'NEON RONIN',
        blurb: 'Plated ronin with a gold scarf. Slow to dash, hard to break.',
        stats: { hp: 1.15, speed: 0.95, dashCooldown: 1.2, jumpPower: 1, gravity: 1.05, airControl: 0.95, reach: 1.1, airDashBonus: 0, damageTaken: 0.9 },
        silhouette: { colors: [0xffe600, 0x2a3a3a], accentHex: '#ffe600', tint: null, shapeHint: 'armoured ronin, topknot, cyan visor, gold scarf' },
        art: { sheet: 'nk-hero-swordsman', file: 'assets/characters/swordsman.png', anim: 'swordsman', frameSize: 32, columns: 8 },
        parryWindowMs: 200,
        trailColor: 0xffe600,
        startingWeaponId: 'NEON_KATANA',
        startingAbilityId: 'DEFLECT',
        passive: {
            id: 'STEADFAST',
            name: 'STEADFAST',
            description: 'Takes 10% less damage. Deflect holds for 200 ms.',
            hooks: ['onDamaged'],
            params: { damageTakenMult: 0.9, parryWindowMs: 200 },
        },
        unlock: { starter: true },
    },
    CYBER_NINJA: {
        id: 'CYBER_NINJA',
        name: 'CYBER NINJA',
        subtitle: 'CIRCUIT SHADOW',
        blurb: 'Black circuit suit, pink trace lines. Fast and fragile.',
        stats: { hp: 0.9, speed: 1.2, dashCooldown: 0.8, jumpPower: 1.05, gravity: 1, airControl: 1.15, reach: 0.95, airDashBonus: 0, damageTaken: 1.1 },
        silhouette: { colors: [0xff007f, 0x15121c], accentHex: '#ff007f', tint: null, shapeHint: 'masked ninja, black suit, pink circuit lines' },
        art: { sheet: 'nk-hero-cyberninja', file: 'assets/characters/cyberninja.png', anim: 'cyberninja', frameSize: 32, columns: 8 },
        parryWindowMs: 150,
        trailColor: 0xff007f,
        startingWeaponId: 'GRAVITY_DAGGER',
        startingAbilityId: 'CHRONO_SHIFT',
        passive: {
            id: 'SHADOW_RUSH',
            name: 'SHADOW RUSH',
            description: 'Takes 10% more damage. Dashes leave pink speed lines and sparks.',
            hooks: ['onDash'],
            params: { damageTakenMult: 1.1, parryWindowMs: 150 },
        },
        unlock: { starter: true },
    },
};
