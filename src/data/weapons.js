// Weapons (Phase 1 registry, pure data: no imports, no functions).
// IDs are the Armory save IDs (KATANA, HEAVY_CLAYMORE, TWIN_DAGGERS) plus the new
// RAIL_SPEAR, so owned weapons and Mastery tallies carry over.
//
// Flat fields (cost, blurb, damage, reach, cooldown, knockback, tint, comboGain,
// moveSpeed) are the multipliers player.js / game.js already read from
// CONFIG.WEAPONS; Phase 2 points CONFIG.WEAPONS here.
// comboChain: one entry per swing in the chain. hitbox is in px relative to the
// hero's centre, in the facing direction (offsetX > 0 = in front; the base slash
// is 48 x 56 at offsetX 38). knockback is px/s. parryWindowMs is how long the swing
// can deflect (the base slash is live for 80 ms).
// swingSpeed multiplies swing timing speed (2 = twice as fast). special.hook names
// an entry in data/hooks.js.
// Step 0 of the three original weapons is their pre-Phase-2 single swing exactly:
// width = 48 x reach, height 56, offsetX = 14 + width / 2 (tests/data-registries).
export const WEAPON_ORDER = ['KATANA', 'HEAVY_CLAYMORE', 'TWIN_DAGGERS', 'RAIL_SPEAR', 'NEON_KATANA', 'CHRONO_BLADE', 'GRAVITY_DAGGER'];
// Cyber Arena weapons (NEON_KATANA, CHRONO_BLADE, GRAVITY_DAGGER): bought with Shards
// or unlocked by stage progress like the rest (save v3; only KATANA is owned from the start). Their numbers come from the brief's reach 64 / 80 / 44 px,
// damage 10 / 14 / 6 and cooldown 220 / 320 / 120 ms, scaled to this game (the base
// slash is 48 px, 1 blade damage, 220 ms). hitStopMs replaces CONFIG.HITSTOP on
// their landed cuts; accent is the spark colour next to the trail colour.
export const DEFAULT_WEAPON_ID = 'KATANA';
// A chain resets when the next swing starts later than this after the last one.
export const COMBO_CHAIN_RESET_MS = 450;

export const WEAPONS = {
    KATANA: {
        id: 'KATANA',
        name: 'CYBER-KATANA',
        cost: 0,
        blurb: 'Fast three-hit chain, balanced reach, generous parry.',
        damage: 1, reach: 1, cooldown: 1, knockback: 1, tint: null, comboGain: 1, moveSpeed: 1,
        comboChain: [
            { anim: 'slash-low', hitbox: { w: 48, h: 56, offsetX: 38, offsetY: 0 }, dmgMult: 1, knockback: 280, parryWindowMs: 110 },
            { anim: 'slash-high', hitbox: { w: 50, h: 60, offsetX: 39, offsetY: -4 }, dmgMult: 1, knockback: 280, parryWindowMs: 110 },
            { anim: 'slash-finisher', hitbox: { w: 60, h: 64, offsetX: 44, offsetY: 0 }, dmgMult: 1.4, knockback: 380, parryWindowMs: 110 },
        ],
        swingSpeed: 1,
        trail: { color: 0x66e0ff, style: 'arc' },
        special: {
            trait: 'dashStrike',
            hook: 'onHit',
            description: 'Cuts within 200 ms of a dash deal +50% damage.',
            params: { windowMs: 200, damageMult: 1.5 },
        },
    },
    HEAVY_CLAYMORE: {
        id: 'HEAVY_CLAYMORE',
        name: 'HEAVY NODACHI',
        cost: 150,
        blurb: 'Slow, wide cleave. Breaks shields, returns bullets doubled.',
        damage: 1.5, reach: 1.4, cooldown: 1.3, knockback: 1.4, tint: 0xff8a5a, comboGain: 1, moveSpeed: 1,
        comboChain: [
            { anim: 'cleave-wide', hitbox: { w: 67.2, h: 56, offsetX: 47.6, offsetY: 0 }, dmgMult: 1, knockback: 400, parryWindowMs: 90 },
            { anim: 'cleave-overhead', hitbox: { w: 80, h: 84, offsetX: 54, offsetY: -8 }, dmgMult: 1.3, knockback: 460, parryWindowMs: 90 },
        ],
        swingSpeed: 0.75,
        trail: { color: 0xff8a5a, style: 'wide-arc' },
        special: {
            trait: 'shieldBreaker',
            hook: 'onParry',
            description: 'Breaks any shield in one hit. Parried bullets fly back at 2x speed and size.',
            params: { shieldHits: 1, reflectSpeedMult: 2, reflectSizeMult: 2 },
        },
    },
    TWIN_DAGGERS: {
        id: 'TWIN_DAGGERS',
        name: 'TWIN KUNAI',
        cost: 150,
        blurb: 'Rapid flurry. Every third hit throws a piercing kunai.',
        damage: 0.65, reach: 0.85, cooldown: 0.5, knockback: 1, tint: 0x66e0ff, comboGain: 2, moveSpeed: 1.15,
        comboChain: [
            { anim: 'stab-left', hitbox: { w: 40.8, h: 56, offsetX: 34.4, offsetY: 0 }, dmgMult: 1, knockback: 220, parryWindowMs: 60 },
            { anim: 'stab-right', hitbox: { w: 40, h: 48, offsetX: 34, offsetY: 0 }, dmgMult: 1, knockback: 220, parryWindowMs: 60 },
            { anim: 'cross-cut', hitbox: { w: 46, h: 52, offsetX: 37, offsetY: 0 }, dmgMult: 1.2, knockback: 260, parryWindowMs: 60 },
        ],
        swingSpeed: 1.8,
        trail: { color: 0x9fe8ff, style: 'twin-streak' },
        special: {
            trait: 'thrownKunai',
            hook: 'onHit',
            description: 'Every 3rd hit fires a piercing kunai forward.',
            params: { every: 3, speed: 760, range: 520, damageMult: 0.8, pierce: true, size: 10 },
        },
    },
    RAIL_SPEAR: {
        id: 'RAIL_SPEAR',
        name: 'PLASMA RAIL-SPEAR',
        cost: 150,
        blurb: 'Long thrust that pierces armour and sends enemies flying.',
        damage: 1.1, reach: 1.9, cooldown: 1.25, knockback: 1.6, tint: 0x9f8cff, comboGain: 1, moveSpeed: 0.95,
        comboChain: [
            { anim: 'thrust', hitbox: { w: 96, h: 22, offsetX: 62, offsetY: -2 }, dmgMult: 1, knockback: 460, parryWindowMs: 70 },
            { anim: 'thrust-charged', hitbox: { w: 112, h: 26, offsetX: 70, offsetY: -2 }, dmgMult: 1.35, knockback: 560, parryWindowMs: 70 },
        ],
        swingSpeed: 0.9,
        trail: { color: 0x9f8cff, style: 'line' },
        special: {
            trait: 'armorPierce',
            hook: 'onHit',
            description: 'Ignores armour and shields; knockback +60% on armoured foes.',
            params: { ignoresArmor: true, armoredKnockbackMult: 1.6, armoredTypes: ['turret', 'aegis', 'brute'] },
        },
    },
    NEON_KATANA: {
        id: 'NEON_KATANA',
        name: 'NEON KATANA',
        cost: 200,
        blurb: 'Cyan edge, pink sparks. Every cut recharges your dash.',
        damage: 1, reach: 1.33, cooldown: 1, knockback: 1, tint: 0x00f0ff, comboGain: 1, moveSpeed: 1,
        hitStopMs: 40, accent: 0xff007f,
        comboChain: [
            { anim: 'slash-low', hitbox: { w: 64, h: 56, offsetX: 46, offsetY: 0 }, dmgMult: 1, knockback: 280, parryWindowMs: 110 },
            { anim: 'slash-high', hitbox: { w: 64, h: 60, offsetX: 46, offsetY: -4 }, dmgMult: 1, knockback: 280, parryWindowMs: 110 },
            { anim: 'slash-finisher', hitbox: { w: 72, h: 64, offsetX: 50, offsetY: 0 }, dmgMult: 1.4, knockback: 380, parryWindowMs: 110 },
        ],
        swingSpeed: 1,
        trail: { color: 0x00f0ff, style: 'arc' },
        special: {
            trait: 'neonCharge',
            hook: 'onHit',
            description: 'Every landed cut takes 150 ms off the dash cooldown.',
            params: { dashRefundMs: 150 },
        },
    },
    CHRONO_BLADE: {
        id: 'CHRONO_BLADE',
        name: 'CHRONO BLADE',
        cost: 250,
        blurb: 'Long, heavy thrusts. Hits wind your ability clock back.',
        damage: 1.4, reach: 1.67, cooldown: 1.45, knockback: 1.2, tint: 0x00ffcc, comboGain: 1, moveSpeed: 0.95,
        hitStopMs: 55, accent: 0x9ffff0,
        comboChain: [
            { anim: 'thrust', hitbox: { w: 80, h: 40, offsetX: 54, offsetY: -2 }, dmgMult: 1, knockback: 340, parryWindowMs: 90 },
            { anim: 'thrust-charged', hitbox: { w: 88, h: 48, offsetX: 58, offsetY: -2 }, dmgMult: 1.25, knockback: 420, parryWindowMs: 90 },
        ],
        swingSpeed: 0.8,
        trail: { color: 0x00ffcc, style: 'line' },
        special: {
            trait: 'chronoRefund',
            hook: 'onHit',
            description: 'Every landed cut takes 0.4 s off the ability cooldown.',
            params: { chronoRefundMs: 400 },
        },
    },
    GRAVITY_DAGGER: {
        id: 'GRAVITY_DAGGER',
        name: 'GRAVITY DAGGER',
        cost: 300,
        blurb: 'Short violet stabs, very fast. Cuts drag nearby enemies in.',
        damage: 0.6, reach: 0.92, cooldown: 0.55, knockback: 0.6, tint: 0x8000ff, comboGain: 2, moveSpeed: 1.1,
        hitStopMs: 25, accent: 0xc080ff,
        comboChain: [
            { anim: 'stab-left', hitbox: { w: 44, h: 52, offsetX: 36, offsetY: 0 }, dmgMult: 1, knockback: 160, parryWindowMs: 70 },
            { anim: 'stab-right', hitbox: { w: 44, h: 48, offsetX: 36, offsetY: 0 }, dmgMult: 1, knockback: 160, parryWindowMs: 70 },
            { anim: 'cross-cut', hitbox: { w: 50, h: 56, offsetX: 39, offsetY: 0 }, dmgMult: 1.25, knockback: 200, parryWindowMs: 70 },
        ],
        swingSpeed: 1.8,
        trail: { color: 0x8000ff, style: 'twin-streak' },
        special: {
            trait: 'gravityPull',
            hook: 'onHit',
            description: 'Each cut pulls other grounded enemies within 180 px toward the target.',
            params: { pullForce: 120, radius: 180 },
        },
    },
};
