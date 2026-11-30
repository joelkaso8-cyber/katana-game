// The run's active ability (data/sovereignAbilities.js): cast, cooldown and effect dispatch.
// Cast with the 'ability' action (F, pad Y, touch ABILITY). The cooldown runs on the player's
// clock (pNow), so hitstop and overlays pause it and slow-mo slows it like every other player timer.
//
// cast(id = equipped, opts) works in two steps:
//   1. validate: cooldown, then the ability's own check (VALIDATE[type]) picks targets and points
//      without touching any state;
//   2. execute: EFFECTS[type] run in order with that plan, the cooldown starts.
// Graceful failure contract: an invalid cast (cooldown active, no valid target, out of range)
// mutates nothing (cooldown, player, enemies untouched), sets lastFailReason to
// 'cooldown' | 'no_target' | 'out_of_range', flashes the HUD icon red for DENY_MS and plays a soft
// deny sound, and returns false. opts (tests and the API): aim {x, y} (explicit point, must be in
// range), target (explicit enemy), enemies (explicit list instead of the scene's).
// Returns true on success; the effect object (live for the timed decoy and well, which tick in
// update()) is then `lastCast`.
import { SOV } from '../data/sovereign.js';
import { ABILITIES, DEFAULT_ABILITY } from '../data/sovereignAbilities.js';

export const FAIL_REASONS = ['cooldown', 'no_target', 'out_of_range'];
export const DENY_MS = 200;

const near = (list, x, y, r) => list.filter((e) => e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= r * r);
const clampX = (v) => Math.max(SOV.PLAYER_RADIUS, Math.min(SOV.WORLD_W - SOV.PLAYER_RADIUS, v));
const clampY = (v) => Math.max(SOV.PLAYER_RADIUS, Math.min(SOV.WORLD_H - SOV.PLAYER_RADIUS, v));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** Nearest live enemy of `list` within r of (x, y). */
function nearestIn(list, x, y, r) {
    let best = null;
    let bd = r * r;
    for (const e of list) {
        if (!e.alive) continue;
        const d = (e.x - x) ** 2 + (e.y - y) ** 2;
        if (d < bd) { bd = d; best = e; }
    }
    return best;
}

// ----- Validation: returns a plan, or { fail: reason }. Never mutates. -----

const VALIDATE = {
    /** Behind the explicit target, else the nearest enemy in range, else `range` px toward the aim. */
    blink(sys, fx, opts, plan) {
        const p = sys.scene.player;
        let t = opts.target;
        if (t !== undefined && t !== null) {
            if (!t.alive) return { fail: 'no_target' };
            if (dist(t, p) > fx.range) return { fail: 'out_of_range' };
        } else {
            t = nearestIn(sys.list(opts), p.x, p.y, fx.range);
        }
        if (t) {
            const d = dist(t, p) || 1;
            const k = t.r + p.r + 6;
            plan.target = t;
            plan.to = { x: clampX(t.x + ((t.x - p.x) / d) * k), y: clampY(t.y + ((t.y - p.y) / d) * k) };
            plan.face = Math.atan2(p.y - t.y, p.x - t.x); // face back at the target
        } else {
            let a = p.aim;
            if (opts.aim) {
                if (dist(opts.aim, p) > fx.range) return { fail: 'out_of_range' };
                a = Math.atan2(opts.aim.y - p.y, opts.aim.x - p.x);
            }
            plan.to = { x: clampX(p.x + Math.cos(a) * fx.range), y: clampY(p.y + Math.sin(a) * fx.range) };
        }
        return plan;
    },
    backstab: (sys, fx, opts, plan) => plan,
    iframes: (sys, fx, opts, plan) => plan,
    /** At the player, or at an explicit aim point within `range`. */
    decoy(sys, fx, opts, plan) {
        const p = sys.scene.player;
        if (opts.aim && dist(opts.aim, p) > fx.range) return { fail: 'out_of_range' };
        plan.at = opts.aim ? { x: clampX(opts.aim.x), y: clampY(opts.aim.y) } : { x: p.x, y: p.y };
        return plan;
    },
    emp: (sys, fx, opts, plan) => plan,
    /** At an explicit aim point within `range`, else the mouse (clamped to range), else along the aim. */
    well(sys, fx, opts, plan) {
        const s = sys.scene;
        const p = s.player;
        let x = p.x + Math.cos(p.aim) * fx.range;
        let y = p.y + Math.sin(p.aim) * fx.range;
        if (opts.aim) {
            if (dist(opts.aim, p) > fx.range) return { fail: 'out_of_range' };
            ({ x, y } = opts.aim);
        } else if (s.input_ && s.input_.mouseAiming && s.input_.mouseAiming()) {
            const m = s.input_.mouseWorld();
            const d = Math.hypot(m.x - p.x, m.y - p.y);
            const k = d > fx.range ? fx.range / d : 1;
            x = p.x + (m.x - p.x) * k;
            y = p.y + (m.y - p.y) * k;
        }
        plan.at = { x: clampX(x), y: clampY(y) };
        return plan;
    },
};

// ----- Effects: run only after every check passed. -----

const EFFECTS = {
    blink(sys, fx, plan, out) {
        const p = sys.scene.player;
        if (plan.face !== undefined) p.aim = plan.face;
        sys.scene.fx.afterimage(p.x, p.y, p.sprite, sys.color(plan));
        p.sprite.setPosition(plan.to.x, plan.to.y);
        p.vx = 0;
        p.vy = 0;
        sys.scene.fx.ring(p.x, p.y, sys.color(plan), 1.2, 240);
        out.type = 'blink';
        out.target = plan.target || null;
        out.x = p.x;
        out.y = p.y;
    },
    /** Backstab the blink target for dmgMult x slash damage. */
    backstab(sys, fx, plan, out) {
        const t = plan.target;
        if (!t || !t.alive) return;
        const p = sys.scene.player;
        sys.scene.combat.damageEnemy(t, p.stats.slashDamage * fx.dmgMult, 'ability', t.x - p.x, t.y - p.y);
        out.backstab = true;
    },
    iframes(sys, fx) {
        const p = sys.scene.player;
        p.invulnUntil = Math.max(p.invulnUntil, p.pNow + fx.ms);
    },
    decoy(sys, fx, plan, out) {
        const s = sys.scene;
        const p = s.player;
        sys.endDecoy(false);
        const { x, y } = plan.at;
        const img = s.add.sprite(x, y, p.sprite.texture.key, p.sprite.frame.name)
            .setFlipX(p.sprite.flipX).setTint(sys.color(plan)).setAlpha(0.7).setBlendMode(1).setDepth(19);
        sys.decoy = Object.assign(out, {
            type: 'decoy', x, y, until: s.simNow + fx.ms, aoeRadius: fx.radius, damage: p.stats.slashDamage * fx.dmgMult,
            img, exploded: false, list: plan.list,
        });
    },
    emp(sys, fx, plan, out) {
        const s = sys.scene;
        const p = s.player;
        let cleared = 0;
        for (const b of s.projectiles.list) {
            if (b.owner === 'enemy' && b.life > 0 && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= fx.radius * fx.radius) { s.projectiles.kill(b); cleared++; }
        }
        let stunned = 0;
        for (const e of near(plan.list || s.enemies.list, p.x, p.y, fx.radius)) {
            if (e.shield > 0) {
                e.shield = 0;
                s.enemies.dropShield(e, true);
                s.events.emit('enemy:shieldBroken', e);
            }
            // Full bosses are immune; mini-bosses get the short stun.
            if (e.isBoss) continue;
            const ms = e.isMiniBoss ? fx.miniBossStunMs : fx.stunMs;
            e.stunUntil = Math.max(e.stunUntil || 0, s.simNow + ms);
            stunned++;
        }
        sys.pulses.push({ x: p.x, y: p.y, r: fx.radius, t: 0, ms: 320, color: sys.color(plan) });
        s.juice.rumble(150, 0.004);
        Object.assign(out, { type: 'emp', x: p.x, y: p.y, radius: fx.radius, cleared, stunned });
    },
    well(sys, fx, plan, out) {
        const s = sys.scene;
        const p = s.player;
        sys.well = Object.assign(out, {
            type: 'well', x: plan.at.x, y: plan.at.y, until: s.simNow + fx.ms, pullRadius: fx.pullRadius, pullSpeed: fx.pullSpeed,
            radius: fx.radius, damage: p.stats.slashDamage * fx.dmgMult, collapsed: false, list: plan.list,
        });
    },
};

export class SovereignAbilitySystem {
    constructor(scene, id) {
        this.scene = scene;
        this.def = ABILITIES[id] || ABILITIES[DEFAULT_ABILITY];
        this.id = this.def.id;
        this.readyAt = 0;           // player clock (pNow) ms, equipped ability
        this.readyAtById = {};      // other abilities cast through the API (tests)
        this.casts = 0;
        this.decoy = null;
        this.well = null;
        this.pulses = [];
        this.lastFailReason = null; // 'cooldown' | 'no_target' | 'out_of_range' after a denied cast
        this.deniedAt = -Infinity;  // real ms of the last deny (HUD red flash)
        this.deniedCount = 0;       // denied casts this run (debug hook: deterministic deny signal)
        this.g = scene.add.graphics().setDepth(15).setBlendMode(1);
        scene.events.once('shutdown', () => this.endDecoy(false));
    }

    get cooldownMs() { return this.def.cooldownMs; }
    /** ms left on the equipped ability's cooldown (0 = ready). */
    remaining() { return this.getCooldownRemaining(this.id); }
    ready() { return this.remaining() <= 0; }
    /** ms left on an ability's cooldown (player clock). */
    getCooldownRemaining(id = this.id) {
        const at = id === this.id ? this.readyAt : (this.readyAtById[id] || 0);
        return Math.max(0, at - this.scene.player.pNow);
    }
    /** True while the HUD icon should flash red after a denied cast. */
    denying(now = performance.now()) { return now - this.deniedAt < DENY_MS; }
    color(plan) { return (plan && plan.def ? plan.def : this.def).color; }
    list(opts) { return (opts && opts.enemies) || this.scene.enemies.list; }

    /**
     * Casts `id` (default: the equipped ability). Returns true on success (effect object in
     * lastCast), false on a denied cast (see the contract above). A dead player returns false silently.
     */
    cast(id = this.id, opts = {}) {
        const p = this.scene.player;
        if (!p || p.dead) return false;
        const def = ABILITIES[id];
        if (!def) return this.deny('no_target');
        if (this.getCooldownRemaining(id) > 0) return this.deny('cooldown');
        let plan = { def, list: opts.enemies || null };
        for (const fx of def.effects) {
            plan = VALIDATE[fx.type](this, fx, opts, plan);
            if (plan.fail) return this.deny(plan.fail);
        }
        const out = {};
        for (const fx of def.effects) EFFECTS[fx.type](this, fx, plan, out);
        if (id === this.id) this.readyAt = p.pNow + def.cooldownMs;
        else this.readyAtById[id] = p.pNow + def.cooldownMs;
        this.casts++;
        this.lastCast = out;
        this.lastFailReason = null;
        this.scene.audioSys.shrine();
        this.scene.events.emit('ability:cast', id, out);
        return true;
    }

    /** Denied cast: feedback only (reason, red flash, one soft sound per flash), no state change. */
    deny(reason) {
        const now = performance.now();
        if (!this.denying(now) && this.scene.audioSys.deny) this.scene.audioSys.deny();
        this.lastFailReason = reason;
        this.deniedAt = now;
        this.deniedCount++;
        this.scene.events.emit('ability:denied', reason);
        return false;
    }

    /** The point enemies chase: the decoy while it stands, else the player. */
    target(player) { return this.decoy || player; }

    endDecoy(explode) {
        const d = this.decoy;
        if (!d) return;
        this.decoy = null;
        if (d.img && d.img.scene) d.img.destroy();
        if (!explode) return;
        d.exploded = true;
        this.blast(d.x, d.y, d.aoeRadius, d.damage, d.list);
    }

    blast(x, y, r, damage, list = null) {
        const s = this.scene;
        for (const e of near(list || s.enemies.list, x, y, r)) s.combat.damageEnemy(e, damage, 'ability', e.x - x, e.y - y);
        s.fx.burst(x, y, this.def.color, 24, 420, 420);
        this.pulses.push({ x, y, r, t: 0, ms: 260, color: this.def.color });
        s.juice.rumble(140, 0.004);
    }

    /** dt: sim seconds. */
    update(dt) {
        const s = this.scene;
        const now = s.simNow;
        if (this.decoy && now >= this.decoy.until) this.endDecoy(true);
        const w = this.well;
        if (w) {
            for (const e of near(w.list || s.enemies.list, w.x, w.y, w.pullRadius)) {
                if (e.isBoss) continue;
                const d = Math.hypot(w.x - e.x, w.y - e.y);
                if (d < 2) continue;
                const step = Math.min(d, w.pullSpeed * dt);
                e.x += ((w.x - e.x) / d) * step;
                e.y += ((w.y - e.y) / d) * step;
            }
            if (now >= w.until) {
                this.well = null;
                w.collapsed = true;
                this.blast(w.x, w.y, w.radius, w.damage, w.list);
            }
        }
        this.draw(dt);
    }

    draw(dt) {
        const g = this.g;
        g.clear();
        const c = this.def.color;
        const now = this.scene.simNow;
        if (this.decoy) {
            const d = this.decoy;
            g.lineStyle(1, c, 0.5).strokeCircle(d.x, d.y, 18 + Math.sin(now / 90) * 3);
        }
        if (this.well) {
            const w = this.well;
            for (let i = 0; i < 3; i++) {
                const r = (w.pullRadius * ((i / 3 + now / 900) % 1));
                g.lineStyle(1, c, 0.15 + 0.5 * (1 - r / w.pullRadius)).strokeCircle(w.x, w.y, w.pullRadius - r);
            }
            g.fillStyle(0x000000, 0.9).fillCircle(w.x, w.y, 10);
            g.lineStyle(2, c, 1).strokeCircle(w.x, w.y, 12);
        }
        let k = 0;
        for (const p of this.pulses) {
            p.t += dt * 1000;
            if (p.t >= p.ms) continue;
            const f = p.t / p.ms;
            g.lineStyle(3 * (1 - f) + 1, p.color, 1 - f).strokeCircle(p.x, p.y, p.r * f);
            this.pulses[k++] = p;
        }
        this.pulses.length = k;
    }
}
