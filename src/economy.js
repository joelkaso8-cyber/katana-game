// Shard award pipeline (Order C). Every in-run Shard grant goes through awardShards():
// kill drops, pickups, chests, cache reveals, bounties, Endless tactical picks and
// the mini-events. The GameScene binds a sink (its run total) at create and unbinds it
// at shutdown; banking the run total at the end (save.addShards) is a transfer, not a grant.
//
//   awardShards(amount, { flat = false } = {})
//       Non-flat awards are multiplied by getShardMultiplier(); the fraction carries over
//       to the next non-flat award, so x1.2 on single-shard drops still pays out.
//       Flat awards (execution +10, Risk Crate +50, bounty) always bypass the multiplier.
//       Returns the whole number of shards credited.
//
//   getShardMultiplier()
//       Product of the active bonus sources (setShardBonus). Order E implements the
//       combo/surge/pact rules (cap 3x) inside it without changing either signature.

let sink = null;
let carry = 0;
const bonuses = new Map(); // source id -> multiplier (1.2 = +20%)

/** A new run: shards land in fn(n); the carry and every bonus source start fresh. */
export function bindShardSink(fn) {
    sink = fn;
    carry = 0;
    bonuses.clear();
}

/** Scene shutdown: only the sink that is still bound is cleared. */
export function unbindShardSink(fn) {
    if (sink === fn) sink = null;
}

/** Sets (mult > 0, != 1) or clears (mult 1 / null) one named bonus source. */
export function setShardBonus(id, mult) {
    if (mult == null || mult === 1 || !(mult > 0)) bonuses.delete(id);
    else bonuses.set(id, mult);
}

export function getShardMultiplier() {
    let m = 1;
    for (const v of bonuses.values()) m *= v;
    return m;
}

export function awardShards(amount, { flat = false } = {}) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return 0;
    let whole;
    if (flat) {
        whole = Math.round(n);
    } else {
        const v = n * getShardMultiplier() + carry;
        whole = Math.floor(v + 1e-9);
        carry = Math.max(0, v - whole);
    }
    if (whole > 0 && sink) sink(whole);
    return whole;
}
