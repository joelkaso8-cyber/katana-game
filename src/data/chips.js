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
 * @property {{maxHpMult?: number, selfDamagePerArc?: number}} [risk]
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
// Chip damage numbers (afterimageDamage, shockwaveDamage, markDamage) are tenths of the
// player's blade damage: 10 = one plain cut, so chips scale with upgrades, pacts and waves.
export const CHIP_DAMAGE_UNIT = 10;
export const PERFECT_PARRY_MS = 50;    // a parry this early in the blade's (or Deflect's) window is perfect
export const SHARDS_PER_BLOCKED = 0.2; // Ion Siphon: Shards per point of blocked damage (x convertBlockedToFlux)
export const SHEATHE_IDLE_MS = 1000;   // onSheathe: no slash or dash for this long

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
        description: 'A parry releases a shockwave that cuts and shoves nearby enemies. A perfect parry (the first instant of the block) makes it half again wider.',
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
        description: 'Dash through an enemy shot or a live hazard to absorb it. Your next slash within 4s carries its element.',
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
        description: 'Charged slashes (after a parry or an absorbed element) chain lightning to a nearby enemy. Each arc costs you 2 HP.',
        maxStacks: 3, hooks: ['onHit'],
        behavior: { chainTargets: 1, chainRange: 140, chainFallsOff: true },
        risk: { selfDamagePerArc: 2 }, // HP per arc (10% of a 20-damage rusher hit)
        perStack: { chainTargets: 1 },
        juice: {
            hitstopMs: 40, sfxLayer: 'sfx.overvolt',
            trailSpec: { color: '#7df9ff', length: 64, lifetimeMs: 300, particles: 16 },
        },
        tags: ['elemental', 'lightning', 'risk'],
    },
    {
        id: 'glass-ronin', name: 'Glass Ronin', rarity: 'prototype',
        description: 'Max HP halved. Every other chip hits twice as hard, reaches twice as far and lasts twice as long, plus one extra afterimage or chain.',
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
        description: 'Perfect parries turn blocked damage into Shards and charge your next slash with the attacker\'s element.',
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
/** The draft pool of a fresh save: the four commons. Prototypes and legendaries are bought with Shards (chips.unlocked). */
export const STARTER_CHIP_IDS = Object.freeze(['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon']);
export const CHIP_ORDER = Object.freeze(CHIP_LIST.map((c) => c.id));
export const CHIP_SYNERGIES = Object.freeze(SYNERGY_LIST);

/** Draft weights per rarity (about 70/25/5); the draft code shifts them by wave band and Corruption. */
export const CHIP_DRAFT_WEIGHTS = Object.freeze({ common: 70, prototype: 25, legendary: 5 });

/**
 * M4: banked Shards that open a chip for every future draft and market (once, for good).
 * Starters are free. Scale: heroes cost 300-1200; a run to wave 10 banks about 290.
 */
export const CHIP_UNLOCK_PRICE = Object.freeze({ prototype: 250, legendary: 450 });
/** Banked Shards to unlock `id`, or null for a starter or an unknown id. */
export function chipUnlockPrice(id) {
    const c = CHIPS[id];
    if (!c || STARTER_CHIP_IDS.includes(id)) return null;
    return CHIP_UNLOCK_PRICE[c.rarity] ?? null;
}

/** M9: the best wave (any stage) that opens a locked chip for free; Shards stay the other way in. */
export const CHIP_MILESTONE_WAVE = Object.freeze({ 'overvolt-conduit': 10, 'glass-ronin': 15, 'phantom-sheathe': 20, 'ion-siphon': 30 });
/** The milestone wave for `id`, or null (starters and unknown ids). */
export const chipMilestoneWave = (id) => CHIP_MILESTONE_WAVE[id] ?? null;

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

// ----- M7: build share codes, the Daily chip and chip mastery -----

const CODE_PREFIX = 'NK1';
/**
 * A short, typeable code for a build: NK1-<seed base36>-<letter per chip (A = first in
 * CHIP_ORDER) + its stacks>, e.g. NK1-1Z141Z3-A3E1. The seed replays the run's waves and drafts.
 * @param {SerializedBuild} build
 */
export function encodeBuildCode(build) {
    const b = deserializeBuild(build);
    const chips = b.chips.map((c) => String.fromCharCode(65 + CHIP_ORDER.indexOf(c.id)) + c.stacks).join('');
    return `${CODE_PREFIX}-${b.runSeed.toString(36).toUpperCase()}-${chips}`;
}

/** The build a share code names, cleaned like any untrusted build; null when it isn't one. @returns {SerializedBuild|null} */
export function decodeBuildCode(code) {
    const m = /^NK1-([0-9A-Z]{1,7})-((?:[A-Z][1-9])*)$/.exec(String(code || '').trim().toUpperCase());
    if (!m) return null;
    const seed = parseInt(m[1], 36);
    if (!Number.isFinite(seed) || seed > 0xffffffff) return null;
    const chips = (m[2].match(/[A-Z][1-9]/g) || []).map((p) => ({ id: CHIP_ORDER[p.charCodeAt(0) - 65], stacks: Number(p[1]) }));
    return serializeBuild(seed, chips);
}

/** The Daily Run's chip of the day: installed for free at the start, the same for everyone on `day` (YYYYMMDD). */
export function dailyChip(day) {
    let h = (day >>> 0) ^ 0x9e3779b9;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return CHIP_ORDER[((h ^ (h >>> 16)) >>> 0) % CHIP_ORDER.length];
}

/** Lifetime picks of one chip for mastery ranks I / II / III, and the one-time run-Shard bounty each pays. */
export const CHIP_MASTERY_PICKS = Object.freeze([3, 10, 25]);
export const CHIP_MASTERY_BOUNTY = Object.freeze([15, 40, 90]);
/** Mastery rank (0-3) for a lifetime pick count. */
export const chipMasteryRank = (picks) => CHIP_MASTERY_PICKS.filter((n) => (picks || 0) >= n).length;
