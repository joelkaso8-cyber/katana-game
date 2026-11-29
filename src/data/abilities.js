// Active abilities (Phase 1 registry, pure data: no imports, no functions).
// Executed by src/systems/AbilitySystem.js (Phase 2), which maps each effectType
// to its handler. Keys: Q (keyboard), Y (gamepad), ABILITY (touch).
// params: distances in px, times in ms, damage in blade hits (a rusher has 2 HP).
export const ABILITY_ORDER = ['SHADOW_DECOY', 'EMP_SHOCKWAVE', 'PHASE_BLINK', 'GRAVITY_WELL'];
export const DEFAULT_ABILITY_ID = 'PHASE_BLINK';
export const EFFECT_TYPES = ['decoy', 'shockwave', 'blink', 'gravityWell'];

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
};
