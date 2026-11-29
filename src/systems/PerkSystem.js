// Run perks: rolls drafts, applies picks and keeps the stack counts the HUD shows.
// Stat perks add (or multiply) a PlayerStats field once per stack. Hook perks listen to the
// combat events (slash, Dash-Slash, parry, kill, reflected orb) and scale with their stacks.
// Owning both halves of a Mythic's `evolveWith` pair queues a MYTHIC PERK draft (once each).
import { PERKS, ARCHETYPES, MYTHICS } from '../data/perks.js';
import { STATE } from './GameStateMachine.js';

const PROCS = new Set(['chain', 'static', 'nova', 'singularity', 'phantom', 'storm']); // never re-trigger hooks

export class PerkSystem {
    constructor(scene) {
        this.scene = scene;
        this.stacks = {};          // perk id -> count
        this.taken = [];           // pick order
        this.mythics = new Set();
        this.offeredMythics = new Set();
        this.killCount = 0;
        this.phantoms = [];        // pending Crimson Phantom sweeps { at, dash }
        const ev = scene.events;
        this.handlers = {
            'combat:hit': this.onHit,
            'enemy:killed': this.onKill,
            'player:parry': this.onParry,
            'player:dashEnd': this.onDashEnd,
            'player:slash': this.onSlash,
            'projectile:reflected': this.onReflect,
        };
        for (const [k, fn] of Object.entries(this.handlers)) ev.on(k, fn, this);
        ev.once('shutdown', () => { for (const [k, fn] of Object.entries(this.handlers)) ev.off(k, fn, this); });
    }

    has(id) { return (this.stacks[id] || 0) > 0 || this.mythics.has(id); }
    count(id) { return this.stacks[id] || 0; }

    /** Mythics whose pair is owned and that were never offered. */
    availableMythics() {
        return MYTHICS.filter((m) => !this.mythics.has(m.id) && m.evolveWith.every((id) => this.count(id) > 0));
    }

    /** n distinct offers; highTier: available Mythics first, then Tier 3 only. */
    roll(n, highTier = false) {
        const out = [];
        if (highTier) for (const m of this.availableMythics()) if (out.length < n) out.push({ kind: 'mythic', mythic: m });
        const bag = PERKS.filter((p) => (highTier ? p.tier === 3 : p.tier <= 2 || this.scene.rng() < 0.25));
        while (out.length < n && bag.length) {
            // Tier 1-2 weighting: tier 1 twice as likely as tier 2 in normal drafts.
            const weights = bag.map((p) => (highTier ? 1 : p.tier === 1 ? 2 : 1));
            let r = this.scene.rng() * weights.reduce((a, b) => a + b, 0);
            let i = 0;
            while ((r -= weights[i]) > 0) i++;
            out.push({ kind: 'perk', perk: bag.splice(i, 1)[0] });
        }
        return out;
    }

    card(o) {
        if (o.kind === 'mythic') {
            const m = o.mythic;
            const pair = m.evolveWith.map((id) => PERKS.find((p) => p.id === id).name).join(' + ');
            return { title: m.name, desc: `${m.desc}\n\n${pair}`, tag: '★ MYTHIC EVOLUTION', color: m.color, mythic: true };
        }
        const p = o.perk;
        const arch = ARCHETYPES[p.arch];
        const next = this.count(p.id) + 1;
        return { title: p.name, desc: p.desc, tag: `${arch.label} · TIER ${p.tier}${next > 1 ? ` · STACK ${next}` : ''}`, color: arch.color };
    }

    take(o) {
        if (o.kind === 'mythic') {
            this.mythics.add(o.mythic.id);
            this.scene.events.emit('perk:mythic', o.mythic.id);
            return;
        }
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
        this.queueMythicDraft();
    }

    /** A pair just completed: modal MYTHIC PERK draft after the current overlay. */
    queueMythicDraft() {
        const fresh = this.availableMythics().filter((m) => !this.offeredMythics.has(m.id));
        if (!fresh.length) return;
        for (const m of fresh) this.offeredMythics.add(m.id);
        const scene = this.scene;
        scene.fsm.requestOverlay(STATE.PERK_DRAFT, () => {
            const offer = fresh.slice(0, 3).map((m) => ({ kind: 'mythic', mythic: m }));
            scene.scene.get('SovHud').showCards({
                kind: 'mythic', title: 'MYTHIC PERK', subtitle: 'Two perks resonate. Evolve?', accent: 0xffb84d,
                cards: offer.map((x) => this.card(x)),
                onPick: (i) => { this.take(offer[i]); scene.fsm.closeOverlay(offer[i]); },
            });
        }, null);
    }

    /** HUD lines: "Overload x2", mythics with a star. */
    stackLines() {
        const lines = Object.entries(this.stacks).map(([id, n]) => {
            const p = PERKS.find((x) => x.id === id);
            return `${ARCHETYPES[p.arch].label.padEnd(8)}${p.name}${n > 1 ? ` x${n}` : ''}`;
        });
        for (const id of this.mythics) lines.push(`★ ${MYTHICS.find((m) => m.id === id).name}`);
        return lines;
    }

    // ----- Hooks -----

    enemiesNear(x, y, r, skip = null) {
        const r2 = r * r;
        return this.scene.enemies.list.filter((e) => e !== skip && e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= r2);
    }

    /** Lightning from `from` to up to n more enemies within 160 px of each other. */
    chain(from, n, damage, source = 'chain', heal = 0) {
        const s = this.scene;
        let cur = from;
        const hit = new Set([from]);
        for (let i = 0; i < n; i++) {
            const next = this.enemiesNear(cur.x, cur.y, 160).find((e) => !hit.has(e));
            if (!next) break;
            hit.add(next);
            s.fx.spawn('sov_spark', (cur.x + next.x) / 2, (cur.y + next.y) / 2, {
                rot: Math.atan2(next.y - cur.y, next.x - cur.x), scale: Math.hypot(next.x - cur.x, next.y - cur.y) / 12,
                tint: 0xfff04d, life: 140, add: true,
            });
            s.combat.damageEnemy(next, damage, source);
            if (heal) s.player.heal(heal);
            cur = next;
        }
    }

    blast(x, y, r, damage, tint, source) {
        this.scene.fx.ring(x, y, tint, r / 24);
        for (const e of this.enemiesNear(x, y, r)) this.scene.combat.damageEnemy(e, damage, source, e.x - x, e.y - y);
    }

    onHit(ctx) {
        if (PROCS.has(ctx.source)) return;
        const n = this.count('volt_arc');
        if (n && ctx.source === 'slash') this.chain(ctx.enemy, n, ctx.base * 0.4);
        if (this.mythics.has('storm_god') && ctx.source === 'dash') this.chain(ctx.enemy, 3, ctx.base * 0.6, 'storm');
        if (ctx.crit) {
            const h = this.count('crimson_hemorrhage');
            if (h) this.scene.player.heal(2 * h);
            if (this.mythics.has('blood_lightning') && (ctx.source === 'slash' || ctx.source === 'dash')) this.chain(ctx.enemy, 2, ctx.base * 0.5, 'chain', 1);
        }
    }

    onKill({ x, y, type, isBoss, source }) {
        const s = this.scene;
        this.killCount++;
        const leech = this.count('crimson_leech');
        if (leech) s.player.heal(leech);
        const reserve = this.count('chrono_reserve');
        if (reserve) s.juice.addEnergy(0.05 * reserve);
        const stat = this.count('volt_static');
        if (stat && source !== 'static' && this.scene.rng() < 0.2 * stat) this.blast(x, y, 130, 25, 0xfff04d, 'static');
        const nova = this.count('crimson_nova');
        if (nova && (type === 'elite' || isBoss)) {
            s.player.heal(10 * nova);
            this.blast(x, y, 160, 60 * nova, 0xff3355, 'nova');
        }
        const sing = this.count('void_singularity');
        const horizon = this.mythics.has('event_horizon');
        if (sing && this.killCount % (horizon ? 5 : 10) === 0) {
            this.blast(x, y, horizon ? 300 : 200, 80 * sing, 0xb46aff, 'singularity');
            if (horizon) s.xp.pullAll = true;
        }
    }

    onParry() {
        if (!this.mythics.has('overclock_riposte')) return;
        const p = this.scene.player;
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            this.scene.projectiles.fire(p.x, p.y, Math.cos(a) * 520, Math.sin(a) * 520, { owner: 'player', damage: 15 });
        }
    }

    onDashEnd(d) {
        const s = this.scene;
        const bolts = this.count('void_bolts');
        for (let i = 0; i < bolts * 2; i++) {
            const t = this.enemiesNear(d.x1, d.y1, 500).sort((a, b) => ((a.x - d.x1) ** 2 + (a.y - d.y1) ** 2) - ((b.x - d.x1) ** 2 + (b.y - d.y1) ** 2))[i];
            const ang = t ? Math.atan2(t.y - d.y1, t.x - d.x1) : this.scene.rng() * Math.PI * 2;
            s.projectiles.fire(d.x1, d.y1, Math.cos(ang) * 600, Math.sin(ang) * 600, { owner: 'player', damage: 15 });
        }
        if (this.mythics.has('phantom_army')) this.phantoms.push({ at: s.simNow + 300, d });
    }

    onSlash({ angle }) {
        if (!this.mythics.has('crimson_tide')) return;
        const p = this.scene.player;
        const o = this.scene.projectiles.fire(p.x, p.y, Math.cos(angle) * 700, Math.sin(angle) * 700, {
            owner: 'player', damage: p.stats.slashDamage * 0.25, scale: 2.2, life: 700,
        });
        if (o) { o.pierce = true; o.setTint(0xff3355); }
    }

    onReflect(o) {
        const n = this.count('void_rift');
        if (!n) return;
        o.pierce = true;
        o.damage *= 1 + 0.5 * n;
    }

    /** Sim frame: Crimson Phantom sweeps and the Void Chronomancer's auto-reflect. */
    update() {
        const s = this.scene;
        if (this.phantoms.length) {
            const due = this.phantoms.filter((ph) => s.simNow >= ph.at);
            this.phantoms = this.phantoms.filter((ph) => s.simNow < ph.at);
            for (const { d } of due) {
                const half = s.player.dashWidth / 2;
                for (let k = 0; k <= 3; k++) s.fx.afterimage(d.x0 + (d.x1 - d.x0) * (k / 3), d.y0 + (d.y1 - d.y0) * (k / 3), s.player.sprite, 0xff3355);
                for (const e of [...s.enemies.list]) {
                    const vx = d.x1 - d.x0;
                    const vy = d.y1 - d.y0;
                    const t = Math.max(0, Math.min(1, ((e.x - d.x0) * vx + (e.y - d.y0) * vy) / ((vx * vx + vy * vy) || 1)));
                    if (Math.hypot(d.x0 + vx * t - e.x, d.y0 + vy * t - e.y) <= half + e.r) {
                        s.combat.damageEnemy(e, s.playerStats.dashDamage * 0.6, 'phantom', d.dx, d.dy);
                    }
                }
            }
        }
        if (this.mythics.has('void_chronomancer') && s.fsm.is(STATE.SLOWMO)) {
            const p = s.player;
            for (const o of s.projectiles.list) {
                if (o.owner === 'enemy' && (o.x - p.x) ** 2 + (o.y - p.y) ** 2 <= 180 * 180) {
                    s.projectiles.reflect(o);
                    s.events.emit('projectile:reflected', o);
                }
            }
        }
    }
}
