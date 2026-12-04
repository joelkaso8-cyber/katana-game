/**
 * chips.js: Neon Katana Protocol Chip data module (v1.1, plain JS + JSDoc).
 * ------------------------------------------------------------------
 * Pure DATA and helpers. No engine imports, no globals, no randomness: the host and
 * any remote peer build identical behavior from a serialized build ({ runSeed, chips }).
 * Chip logic listens to the existing HookBus (src/systems/HookBus.js); the hook names
 * below must be keys of src/data/hooks.js (tests/m1-foundations.spec.js checks it).
 *
 * PILLAR 1 (synergy over stats): `behavior` changes HOW combat plays (counts, refunds,
 * chains, marks, elements). No chip is a flat "+X% stat" buff.
 * PILLAR 3 (juice = power): every chip carries a `juice` profile.
 *
 * Time: the game has no slow-motion (tests/slowmo-removed.spec.js). Anything that was a
 * time-scale pulse is a real-time hit-stop (`hitstopMs` / `hitstopPulseMs`), run through
 * TimeController.triggerHitstop. Never touch physics or tween timeScale from chip code.
 *
 * Legacy flat-stat pairs live in src/synergies.js (SYNERGIES); chip pairs here are
 * CHIP_SYNERGIES so the names never collide.
 */

/** @typedef {'common'|'prototype'|'legendary'} Rarity */
/** @typedef {'onDash'|'onParry'|'onKill'|'onHit'|'onWaveStart'|'onSheathe'|'onDamaged'} ChipHook */
/**
 * @typedef {Object} TrailSpec
 * @property {string} color      hex string, or 'player' to inherit the owner's co-op tint
 * @property {number} length     px
 * @property {number} lifetimeMs
 * @property {number} particles  counted against the VFX budget (CHIP_VFX_BUDGET per player)
 */
/**
 * @typedef {Object} JuiceProfile
 * @property {number} [hitstopMs]       real-time freeze on the effect
 * @property {number} [hitstopPulseMs]  extra real-time freeze for a signature moment
 * @property {number} [shakeAmp]
 * @property {number} [shakeMs]
 * @property {TrailSpec} [trailSpec]
 * @property {string} [sfxLayer]        synth recipe key (audio is generated, there are no files)
 * @property {string} [sting]           played the first time a synergy activates in a run
 */
/**
 * @typedef {Object} ChipDefinition
 * @property {string} id
 * @property {string} name
 * @property {Rarity} rarity
 * @property {string} description
 * @property {number} maxStacks
 * @property {ChipHook[]} hooks
 * @property {Object<string, *>} behavior
 * @property {Object<string, number>} [perStack]  adds per extra stack; intensifies behavior
 * @property {JuiceProfile} juice
 * @property {{maxHpMult?: number, selfDamagePct?: number}} [risk]
 * @property {string[]} tags
 */
/**
 * @typedef {Object} ChipSynergyDefinition
 * @property {string} id
 * @property {string} name
 * @property {string[]} requires  every id must be owned by one player
 * @property {string} effect
 * @property {JuiceProfile} juice
 */
/** @typedef {{ id: string, stacks: number }} SerializedChip */
/** @typedef {{ v: 1, runSeed: number, chips: SerializedChip[] }} SerializedBuild */

export const CHIP_RARITY_ORDER = Object.freeze(['common', 'prototype', 'legendary']);
export const CHIP_CAP = 6;            // active chips per player
export const CHIP_MAX_STACKS = 3;
export const CHIP_VFX_BUDGET = 400;   // concurrent chip particles per player
export const SYNERGY_HITSTOP_MS = 66; // 4 frames at 60 fps
export const MAX_HITSTOP_MS = 400;    // JuiceBus clamps one frame's total freeze to this

/** @type {ChipDefinition[]} */
const CHIP_LIST = [
    {
        id: 'afterimage-dash', name: 'Afterimage Dash', rarity: 'common',
        description: 'Dash leaves a damaging neon afterimage that lingers for 0.6s.',
        maxStacks: 3, hooks: ['onDash'],
        behavior: { afterimageCount: 1, afterimageDamage: 8, lifetimeMs: 600, lingerTrail: true },
        perStack: { afterimageCount: 1 },
        juice: { hitstopMs: 30, trailSpec: { color: 'player', length: 48, lifetimeMs: 600, particles: 12 } },
        tags: ['dash', 'zone'],
    },
    {
        id: 'riposte-cascade', name: 'Riposte Cascade', rarity: 'common',
        description: 'A parry emits a shockwave. A PERFECT parry also refunds your dash charge.',
        maxStacks: 3, hooks: ['onParry'],
        behavior: { shockwaveRadius: 90, shockwaveDamage: 12, perfectParryDashRefund: true },
        perStack: { shockwaveRadius: 30, perfectParryHitstopBonusMs: 40 },
        juice: {
            shakeAmp: 2, shakeMs: 120, sfxLayer: 'sfx.parry.shock',
            trailSpec: { color: 'player', length: 64, lifetimeMs: 250, particles: 10 },
        },
        tags: ['parry', 'counter', 'defense'],
    },
    {
        id: 'skykiller-protocol', name: 'Skykiller Protocol', rarity: 'common',
        description: 'Airborne kills refund your dash and trigger a freeze-frame pulse.',
        maxStacks: 3, hooks: ['onKill'],
        behavior: { requiresAirborne: true, refundDash: true, hitstopPulseMs: 250 },
        perStack: { hitstopPulseMs: 25 }, // 250 / 275 / 300 ms (+80 hit = 380 worst case, under MAX_HITSTOP_MS)
        juice: { hitstopMs: 80, sfxLayer: 'sfx.skykiller' },
        tags: ['air', 'mobility', 'kill'],
    },
    {
        id: 'hazard-siphon', name: 'Hazard Siphon', rarity: 'common',
        description: 'Dashing through an elemental hazard absorbs it. Your next slash within 4s carries that element.',
        maxStacks: 3, hooks: ['onDash', 'onHit'],
        behavior: { absorbHazardsDuringIFrame: true, empowerNextSlash: true, empowermentDurationMs: 4000 },
        perStack: { empowermentDurationMs: 2000 },
        juice: {
            sfxLayer: 'sfx.siphon', // trail is tinted by the absorbed element at runtime
            trailSpec: { color: '#7df9ff', length: 56, lifetimeMs: 400, particles: 14 },
        },
        tags: ['dash', 'elemental', 'hazard'],
    },
    {
        id: 'overvolt-conduit', name: 'Overvolt Conduit', rarity: 'prototype',
        description: 'Elemental hits chain lightning to a nearby enemy, but you take 10% of the chained damage.',
        maxStacks: 3, hooks: ['onHit'],
        behavior: { chainTargets: 1, chainRange: 140, chainFallsOff: true },
        risk: { selfDamagePct: 0.10 },
        perStack: { chainTargets: 1 },
        juice: {
            hitstopMs: 40, sfxLayer: 'sfx.overvolt',
            trailSpec: { color: '#7df9ff', length: 64, lifetimeMs: 300, particles: 16 },
        },
        tags: ['elemental', 'lightning', 'risk'],
    },
    {
        id: 'glass-ronin', name: 'Glass Ronin', rarity: 'prototype',
        description: 'Max HP halved. Every other chip\'s effect is doubled.',
        maxStacks: 3, hooks: ['onWaveStart'],
        behavior: { chipEffectMult: 2.0 }, // ChipManager applies it to the player's other chips
        risk: { maxHpMult: 0.5 },
        perStack: { chipEffectMult: 0.25 },
        juice: { hitstopMs: 40, sfxLayer: 'sfx.glass' },
        tags: ['risk', 'amplifier'],
    },
    {
        id: 'phantom-sheathe', name: 'Phantom Sheathe', rarity: 'legendary',
        description: 'Dashing through enemies marks them. Sheathing your katana (idle 1s) detonates every mark in a screenwide slash.',
        maxStacks: 3, hooks: ['onDash', 'onSheathe'],
        behavior: { markOnDashThrough: true, detonateAllMarksOnSheathe: true, markDamage: 20, sheatheIdleMs: 1000 },
        perStack: { markDamage: 10 },
        juice: {
            hitstopMs: 120, hitstopPulseMs: 120, sfxLayer: 'sfx.phantom',
            trailSpec: { color: '#b967ff', length: 96, lifetimeMs: 500, particles: 24 },
        },
        tags: ['sheathe', 'burst'],
    },
    {
        id: 'ion-siphon', name: 'Ion Siphon', rarity: 'legendary',
        description: 'Perfect parries convert blocked damage into Flux and charge your next slash with the attacker\'s element.',
        maxStacks: 3, hooks: ['onParry'],
        behavior: { perfectParryOnly: true, convertBlockedToFlux: 1.0, empowerNextSlashWithAttackerElement: true },
        perStack: { convertBlockedToFlux: 0.5 },
        juice: { hitstopMs: 100, sfxLayer: 'sfx.ion' },
        tags: ['parry', 'elemental', 'economy'],
    },
];

/** @type {ChipSynergyDefinition[]} */
const SYNERGY_LIST = [
    {
        id: 'storm-echo', name: 'Storm Echo',
        requires: ['afterimage-dash', 'overvolt-conduit'],
        effect: 'Your afterimages also chain lightning to 1 nearby enemy each.',
        juice: {
            hitstopMs: SYNERGY_HITSTOP_MS, sting: 'sting.synergy.storm-echo',
            trailSpec: { color: '#7df9ff', length: 72, lifetimeMs: 600, particles: 20 },
        },
    },
    {
        id: 'aegis-drain', name: 'Aegis Drain',
        requires: ['riposte-cascade', 'ion-siphon'],
        effect: 'Parry shockwaves drain caught enemies, restoring 5 HP (10 on a perfect parry).',
        juice: { hitstopMs: SYNERGY_HITSTOP_MS, sting: 'sting.synergy.aegis-drain', sfxLayer: 'sfx.aegis' },
    },
    {
        id: 'skyfall-verdict', name: 'Skyfall Verdict',
        requires: ['skykiller-protocol', 'phantom-sheathe'],
        effect: 'Airborne kills instantly detonate all active marks, refunding your dash per mark destroyed.',
        juice: { hitstopMs: SYNERGY_HITSTOP_MS, hitstopPulseMs: 150, sting: 'sting.synergy.skyfall-verdict' },
    },
    {
        id: 'prism-wake', name: 'Prism Wake',
        requires: ['hazard-siphon', 'afterimage-dash'],
        effect: 'Afterimages inherit the element you absorbed and apply it to every enemy they touch.',
        juice: {
            hitstopMs: SYNERGY_HITSTOP_MS, sting: 'sting.synergy.prism-wake',
            trailSpec: { color: '#7df9ff', length: 80, lifetimeMs: 600, particles: 20 },
        },
    },
];

export const CHIPS = Object.freeze(Object.fromEntries(CHIP_LIST.map((c) => [c.id, c])));
export const CHIP_ORDER = Object.freeze(CHIP_LIST.map((c) => c.id));
export const CHIP_SYNERGIES = Object.freeze(SYNERGY_LIST);

/** Draft weights per rarity (about 70/25/5); the draft code shifts them by wave band and Corruption. */
export const CHIP_DRAFT_WEIGHTS = Object.freeze({ common: 70, prototype: 25, legendary: 5 });

/** @param {string} id @returns {ChipDefinition} */
export function getChip(id) {
    const chip = CHIPS[id];
    if (!chip) throw new Error(`[chips] unknown chip id: ${id}`);
    return chip;
}

/** Chip synergies whose `requires` are all in `chipIds`. @param {string[]} chipIds */
export function activeChipSynergies(chipIds) {
    const owned = new Set(chipIds);
    return CHIP_SYNERGIES.filter((s) => s.requires.every((r) => owned.has(r)));
}

/**
 * A chip's behavior at a stack count (perStack added once per stack beyond the first).
 * Amplifiers such as Glass Ronin are applied afterwards by ChipManager.
 * @param {ChipDefinition} chip @param {number} stacks
 */
export function resolveBehavior(chip, stacks) {
    const out = { ...chip.behavior };
    const extra = Math.min(Math.max(1, Math.floor(stacks) || 1), chip.maxStacks) - 1;
    if (!chip.perStack || extra <= 0) return out;
    for (const [k, v] of Object.entries(chip.perStack)) out[k] = (typeof out[k] === 'number' ? out[k] : 0) + v * extra;
    return out;
}

/**
 * The wire/save/share form of a build: JSON-safe, validated on the way in.
 * Unknown ids and repeats are dropped, stacks clamp to 1..maxStacks, at most CHIP_CAP chips.
 * Host snapshots, the Guest HUD, save files and share codes all use this one shape.
 * @param {number} runSeed @param {Array<{id: string, stacks?: number}>} chips @returns {SerializedBuild}
 */
export function serializeBuild(runSeed, chips) {
    const seen = new Set();
    const clean = [];
    for (const c of Array.isArray(chips) ? chips : []) {
        const def = c && CHIPS[c.id];
        if (!def || seen.has(c.id) || clean.length >= CHIP_CAP) continue;
        seen.add(c.id);
        const stacks = Math.min(def.maxStacks, Math.max(1, Math.floor(c.stacks) || 1));
        clean.push({ id: c.id, stacks });
    }
    return { v: 1, runSeed: Number.isFinite(runSeed) ? runSeed >>> 0 : 0, chips: clean };
}

/** Parses untrusted input (network, storage, share code) into a clean build. @param {*} raw @returns {SerializedBuild} */
export function deserializeBuild(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    return serializeBuild(o.runSeed, o.chips);
}
