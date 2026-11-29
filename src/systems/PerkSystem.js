// Run perks: rolls drafts, applies picks and keeps the stack counts the HUD shows.
// Stat perks add (or multiply) a PlayerStats field once per stack.
import { PERKS, ARCHETYPES } from '../data/perks.js';

export class PerkSystem {
    constructor(scene) {
        this.scene = scene;
        this.stacks = {};          // perk id -> count
        this.taken = [];           // pick order
    }

    has(id) { return (this.stacks[id] || 0) > 0; }
    count(id) { return this.stacks[id] || 0; }

    /** n distinct perks; highTier offers only Tier 3. */
    roll(n, highTier = false) {
        const pool = PERKS.filter((p) => (highTier ? p.tier === 3 : p.tier <= 2 || Math.random() < 0.25));
        const out = [];
        const bag = [...pool];
        while (out.length < n && bag.length) {
            // Tier 1-2 weighting: tier 1 twice as likely as tier 2 in normal drafts.
            const weights = bag.map((p) => (highTier ? 1 : p.tier === 1 ? 2 : 1));
            let r = Math.random() * weights.reduce((a, b) => a + b, 0);
            let i = 0;
            while ((r -= weights[i]) > 0) i++;
            out.push({ kind: 'perk', perk: bag.splice(i, 1)[0] });
        }
        return out;
    }

    card(o) {
        const p = o.perk;
        const arch = ARCHETYPES[p.arch];
        const next = this.count(p.id) + 1;
        return { title: p.name, desc: p.desc, tag: `${arch.label} · TIER ${p.tier}${next > 1 ? ` · STACK ${next}` : ''}`, color: arch.color };
    }

    take(o) {
        const p = o.perk;
        this.stacks[p.id] = this.count(p.id) + 1;
        this.taken.push(p.id);
        const st = this.scene.playerStats;
        if (p.stat) {
            if (p.stat.add !== undefined) st[p.stat.key] += p.stat.add;
            if (p.stat.mult !== undefined) st[p.stat.key] *= p.stat.mult;
            if (p.stat.key === 'maxHp') this.scene.player.heal(p.stat.add);
            if (p.stat.key === 'dashCharges') this.scene.player.charges++;
            if (p.stat.key === 'slowDrainMult') this.scene.juice.drainMult = st.slowDrainMult;
        }
        this.scene.events.emit('perk:taken', p.id, this.stacks[p.id]);
    }

    /** HUD lines: "VOLT  Overload x2". */
    stackLines() {
        return Object.entries(this.stacks).map(([id, n]) => {
            const p = PERKS.find((x) => x.id === id);
            return `${p.name}${n > 1 ? ` x${n}` : ''}`;
        });
    }
}
