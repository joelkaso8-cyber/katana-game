// Combo rank: kills in a rolling 15 s window, extrapolated to kills per minute, mapped to
// C (10) / B (25) / A (50) / S (80) / SS (120) / SSS (160). After 2 s without a kill the
// rating decays 20% per second. Also tracks the longest kill chain (kills < 2 s apart),
// which feeds the run score as maxComboKills.
import { SOV } from '../data/sovereign.js';

export class ComboSystem {
    constructor() {
        this.kills = [];        // sim-time stamps (ms)
        this.rating = 0;        // kills per minute
        this.lastKillAt = -Infinity;
        this.chain = 0;
        this.maxChain = 0;
        this.peakRank = null;
    }

    addKill(now) {
        this.kills.push(now);
        this.chain = now - this.lastKillAt <= SOV.COMBO_DECAY_DELAY_MS ? this.chain + 1 : 1;
        this.maxChain = Math.max(this.maxChain, this.chain);
        this.lastKillAt = now;
        this.rating = Math.max(this.rating, this.windowRate(now));
    }

    windowRate(now) {
        const from = now - SOV.COMBO_WINDOW_MS;
        while (this.kills.length && this.kills[0] < from) this.kills.shift();
        return this.kills.length * (60000 / SOV.COMBO_WINDOW_MS);
    }

    /** now: sim ms; dt: sim seconds. */
    update(now, dt) {
        const live = this.windowRate(now);
        if (now - this.lastKillAt > SOV.COMBO_DECAY_DELAY_MS) {
            this.rating = Math.max(0, this.rating - this.rating * SOV.COMBO_DECAY_PER_S * dt);
            if (this.rating < 1) this.rating = 0;
        } else {
            this.rating = Math.max(live, this.rating);
        }
        const r = this.rank();
        if (r && (!this.peakRank || rankIndex(r.rank) > rankIndex(this.peakRank))) this.peakRank = r.rank;
    }

    /** Current rank entry ({ rank, min, color }) or null below C. */
    rank() {
        let best = null;
        for (const r of SOV.COMBO_RANKS) if (this.rating >= r.min) best = r;
        return best;
    }

    /** 0..5 index of the current rank, -1 below C (music intensity). */
    rankLevel() {
        const r = this.rank();
        return r ? rankIndex(r.rank) : -1;
    }
}

export function rankIndex(rank) {
    return SOV.COMBO_RANKS.findIndex((r) => r.rank === rank);
}
