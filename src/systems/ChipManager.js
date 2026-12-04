// ChipManager (Protocol Chips, M2): one per player. Pure logic, no Phaser imports.
// It owns the build (chip id -> stacks), resolves each chip's behavior at its stack
// count (plus Glass Ronin's amplifier), reports active chip synergies and rolls the
// level-up draft from its own seeded stream. What a chip DOES in combat lives in
// src/chipEffects.js, which reads behavior() from here.
import {
    CHIPS, CHIP_ORDER, CHIP_CAP, CHIP_DRAFT_WEIGHTS,
    resolveBehavior, activeChipSynergies, serializeBuild, deserializeBuild,
} from '../data/chips.js';
import { createRng } from './Rng.js';

/**
 * Glass Ronin doubles "every other chip's effect". Only these magnitudes scale: damage,
 * reach and duration. Booleans (refunds, marks) can't double, and counts would jump too
 * far, so COUNT_FIELDS get +1 instead.
 */
export const AMPLIFIED_FIELDS = Object.freeze([
    'afterimageDamage', 'lifetimeMs', 'shockwaveRadius', 'shockwaveDamage',
    'empowermentDurationMs', 'chainRange', 'markDamage', 'convertBlockedToFlux',
]);
export const COUNT_FIELDS = Object.freeze(['afterimageCount', 'chainTargets']);

const DRAFT_SALT = 0x43484950; // 'CHIP': the draft stream never touches the gameplay stream

/** The draft stream for one player of a run: same seed + slot, same offers (Daily, share codes). */
export function chipDraftRng(runSeed, slot = 1) {
    return createRng(((runSeed >>> 0) ^ DRAFT_SALT ^ Math.imul(slot, 0x9e3779b1)) >>> 0);
}

/** Rarity weights for a 0-based wave index: rarer chips get likelier by tier (1-10 / 11-20 / 21-30). */
export function draftWeights(waveIndex = 0) {
    const tier = Math.max(0, Math.min(2, Math.floor((waveIndex || 0) / 10)));
    return {
        common: CHIP_DRAFT_WEIGHTS.common - 10 * tier,
        prototype: CHIP_DRAFT_WEIGHTS.prototype + 5 * tier,
        legendary: CHIP_DRAFT_WEIGHTS.legendary + 5 * tier,
    };
}

export class ChipManager {
    constructor() {
        /** @type {Map<string, number>} insertion order = pick order */
        this.stacksById = new Map();
    }

    get size() { return this.stacksById.size; }
    has(id) { return this.stacksById.has(id); }
    stacks(id) { return this.stacksById.get(id) || 0; }
    ids() { return [...this.stacksById.keys()]; }

    /** True when `id` can be added: a new chip under the cap, or an owned one below max stacks. */
    canTake(id) {
        const def = CHIPS[id];
        if (!def) return false;
        if (this.has(id)) return this.stacks(id) < def.maxStacks;
        return this.size < CHIP_CAP;
    }

    /** Adds a chip or a stack. Returns { added, stacks, first, synergies } (synergies newly active). */
    add(id) {
        if (!this.canTake(id)) return { added: false, stacks: this.stacks(id), first: false, synergies: [] };
        const before = new Set(this.synergies().map((s) => s.id));
        const first = !this.has(id);
        this.stacksById.set(id, this.stacks(id) + 1);
        const synergies = this.synergies().filter((s) => !before.has(s.id));
        return { added: true, stacks: this.stacks(id), first, synergies };
    }

    /** Removes one stack (the chip leaves at 0). Returns true when something was removed. */
    remove(id) {
        const n = this.stacks(id);
        if (!n) return false;
        if (n === 1) this.stacksById.delete(id);
        else this.stacksById.set(id, n - 1);
        return true;
    }

    /** Active chip synergies (all `requires` owned by this player). */
    synergies() { return activeChipSynergies(this.ids()); }
    hasSynergy(id) { return this.synergies().some((s) => s.id === id); }

    /** The chip ids an offer would newly complete a synergy with. */
    synergiesCompletedBy(id) {
        if (this.has(id)) return [];
        const now = new Set(this.synergies().map((s) => s.id));
        return activeChipSynergies([...this.ids(), id]).filter((s) => !now.has(s.id));
    }

    /**
     * A chip's behavior at its current stacks, amplified by Glass Ronin when owned
     * (never Glass Ronin itself). Null when the chip isn't owned.
     */
    behavior(id) {
        if (!this.has(id)) return null;
        const out = resolveBehavior(CHIPS[id], this.stacks(id));
        if (id === 'glass-ronin' || !this.has('glass-ronin')) return out;
        const mult = resolveBehavior(CHIPS['glass-ronin'], this.stacks('glass-ronin')).chipEffectMult;
        for (const k of AMPLIFIED_FIELDS) if (typeof out[k] === 'number') out[k] *= mult;
        for (const k of COUNT_FIELDS) if (typeof out[k] === 'number') out[k] += 1;
        return out;
    }

    /**
     * Up to `count` distinct chip ids this player can still take, weighted by rarity for
     * the wave band. Draws only from `rng` (the player's draft stream).
     */
    rollOffers(rng, count, waveIndex = 0, unlocked = null) {
        const weights = draftWeights(waveIndex);
        const pool = CHIP_ORDER.filter((id) => this.canTake(id) && (!unlocked || unlocked.includes(id)));
        const out = [];
        while (out.length < count && pool.length) {
            const total = pool.reduce((t, id) => t + weights[CHIPS[id].rarity], 0);
            let r = rng() * total;
            let i = 0;
            for (; i < pool.length - 1; i++) {
                r -= weights[CHIPS[pool[i]].rarity];
                if (r < 0) break;
            }
            out.push(pool.splice(i, 1)[0]);
        }
        return out;
    }

    serialize(runSeed = 0) {
        return serializeBuild(runSeed, this.ids().map((id) => ({ id, stacks: this.stacks(id) })));
    }

    /** Rebuilds from a serialized build (untrusted input is cleaned by deserializeBuild). */
    static from(raw) {
        const m = new ChipManager();
        for (const c of deserializeBuild(raw).chips) m.stacksById.set(c.id, c.stacks);
        return m;
    }
}
