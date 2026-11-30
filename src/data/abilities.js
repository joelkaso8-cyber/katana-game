// Active abilities (Phase 1 registry, pure data: no imports, no functions).
// Executed by src/systems/AbilitySystem.js (Phase 2), which maps each effectType
// to its handler. Keys: Q (keyboard), Y (gamepad), ABILITY (touch).
// params: distances in px, times in ms, damage in blade hits (a rusher has 2 HP).
export const ABILITY_ORDER = ['SHADOW_DECOY', 'EMP_SHOCKWAVE', 'PHASE_BLINK', 'GRAVITY_WELL', 'VOID_STEP', 'THUNDER_STRIKE', 'CLUSTER_CHARGE', 'PHASE_SHOT', 'CHRONO_SHIFT', 'DEFLECT'];
export const DEFAULT_ABILITY_ID = 'PHASE_BLINK';
export const EFFECT_TYPES = ['decoy', 'shockwave', 'blink', 'gravityWell', 'blinkDash', 'lightning', 'clusterCharge', 'phaseShot', 'chronoShift', 'deflect'];

export const ABILITIES = {
    SHADOW_DECOY: {
        id: 'SHADOW_DECOY',
        name: 'SHADOW DECOY',
        description: 'A 3 s hologram draws enemy aggro, then bursts.',
        cooldownSec: 8,
        icon: { shape: 'diamond', color: 0xb46aff },
        effectType: 'decoy',
        // decoyHitGapMs: after a hit the decoy ignores further hits this long (a lunge touches it every frame).
        params: { durationMs: 3000, aggroRadius: 600, decoyHp: 3, decoyHitGapMs: 300, burstRadius: 140, burstDamage: 3, burstKnockback: 320 },
        hudCooldownRing: true,
    },
    EMP_SHOCKWAVE: {
        id: 'EMP_SHOCKWAVE',
        name: 'EMP SHOCKWAVE',
        description: 'An expanding ring clears bullets, strips shields and stuns for 2 s.',
        cooldownSec: 10,
        icon: { shape: 'ring', color: 0x66e0ff },
        effectType: 'shockwave',
        params: { maxRadius: 360, expandMs: 450, stunMs: 2000, damage: 1, clearsBullets: true, stripsShields: true, stunsBosses: false },
        hudCooldownRing: true,
    },
    PHASE_BLINK: {
        id: 'PHASE_BLINK',
        name: 'PHASE BLINK',
        description: 'Teleport behind the nearest enemy ahead and backstab it.',
        cooldownSec: 7,
        icon: { shape: 'chevron', color: 0x66ffcc },
        effectType: 'blink',
        // No target in range: blink fallbackDistance forward instead (no strike).
        params: { searchRange: 520, behindOffset: 46, critMult: 2.5, iframesMs: 350, fallbackDistance: 200 },
        hudCooldownRing: true,
    },
    GRAVITY_WELL: {
        id: 'GRAVITY_WELL',
        name: 'GRAVITY WELL',
        description: 'A singularity pulls enemies in for 2.5 s.',
        cooldownSec: 12,
        icon: { shape: 'spiral', color: 0xff66d2 },
        effectType: 'gravityWell',
        params: { durationMs: 2500, radius: 260, coreRadius: 14, pullSpeed: 220, placeAhead: 180, collapseDamage: 2 },
        hudCooldownRing: true,
    },
    // The four below are the signature abilities of Phantom, Volt, Raze and Wraith
    // (their startingAbilityId); like the others, any hero can equip them.
    VOID_STEP: {
        id: 'VOID_STEP',
        name: 'VOID STEP',
        description: 'A short blink-dash forward with i-frames; cuts every enemy it passes through.',
        cooldownSec: 6,
        icon: { shape: 'dash', color: 0xb26bff },
        effectType: 'blinkDash',
        // distance stops short at a wall; every enemy whose box the path crosses takes damage x blade.
        params: { distance: 240, iframesMs: 450, damage: 1, pathHeight: 44 },
        hudCooldownRing: true,
    },
    THUNDER_STRIKE: {
        id: 'THUNDER_STRIKE',
        name: 'THUNDER STRIKE',
        description: 'Charges 0.4 s, then lightning hits the nearest enemy ahead and chains to 3 more, stunning each for 1 s.',
        cooldownSec: 10,
        icon: { shape: 'bolt', color: 0x3ef0ff },
        effectType: 'lightning',
        // No enemy in range: the bolt strikes the ground ahead (no chain).
        params: { chargeMs: 400, searchRange: 520, chains: 3, chainRange: 220, damage: 2, stunMs: 1000 },
        hudCooldownRing: true,
    },
    CLUSTER_CHARGE: {
        id: 'CLUSTER_CHARGE',
        name: 'CLUSTER CHARGE',
        description: 'Throws 3 sticky charges. Press again to detonate them; they blow on their own after 4 s.',
        cooldownSec: 9,
        icon: { shape: 'burst', color: 0xff5a3c },
        effectType: 'clusterCharge',
        // armMs: a fresh charge can't be detonated yet (no instant point-blank blast).
        params: { count: 3, spread: 0.35, throwSpeed: 520, durationMs: 4000, armMs: 250, radius: 110, damage: 2, knockback: 360 },
        hudCooldownRing: true,
    },
    PHASE_SHOT: {
        id: 'PHASE_SHOT',
        name: 'PHASE SHOT',
        description: 'A spectral bolt that passes through walls and enemies; enemy shots it touches are parried back.',
        cooldownSec: 7,
        icon: { shape: 'arrow', color: 0x6affd4 },
        effectType: 'phaseShot',
        params: { speed: 900, range: 1100, size: 26, damage: 2, reflectsShots: true },
        hudCooldownRing: true,
    },
    // Cyber Arena. CHRONO SHIFT slows enemies only (movement, attack timers and their
    // shots run at slowFactor of normal time); the hero, the UI and the world clock
    // keep full speed. DEFLECT is a short guard: shots that touch the hero fly back
    // and a melee attacker is stunned. Its window is the hero's parryWindowMs when
    // it has one (Swordsman 200, Cyber Ninja 150), else defaultWindowMs.
    CHRONO_SHIFT: {
        id: 'CHRONO_SHIFT',
        name: 'CHRONO SHIFT',
        description: 'Enemies, their attacks and their shots slow to 25% for 2.5 s. You stay at full speed.',
        cooldownSec: 8,
        icon: { shape: 'clock', color: 0x00f0ff },
        effectType: 'chronoShift',
        params: { durationMs: 2500, slowFactor: 0.25 },
        hudCooldownRing: true,
    },
    DEFLECT: {
        id: 'DEFLECT',
        name: 'DEFLECT',
        description: 'A split-second guard: shots that touch you fly back, melee attackers are stunned.',
        cooldownSec: 1.2,
        icon: { shape: 'guard', color: 0xffe600 },
        effectType: 'deflect',
        params: { defaultWindowMs: 180, radius: 64, stunMs: 900, hitStopMs: 50 },
        hudCooldownRing: true,
    },
};
