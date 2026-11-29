// Phase 2: cooldowns, charges and effect lifetimes for the dash and the active
// ability, plus the code behind each ability `effectType` (src/data/abilities.js).
//
// AbilitySystem is deterministic: time only moves through tick(deltaMs), never
// through a clock, so tests can drive it step by step. Each Player owns one with
// two slots: 'dash' and 'ability'. Everything that changes a cooldown (Nyx's
// Overclock, Vex's Afterimage refund, perks) goes through reduce() / refund().
//
// Events (on/off): 'activate' { slot, cooldownMs, charges, ...meta }
//                  'ready'    { slot }            a charge came back
//                  'expire'   { slot, data }      an effect started by use() ran out
import { ABILITIES } from '../data/abilities.js';

export class AbilitySystem {
    constructor() {
        this.slots = {};
        this.effects = [];
        this.listeners = {};
    }

    /** Adds or replaces a slot. charges: how many uses can be banked (1 = classic cooldown). */
    define(slot, { cooldownMs, charges = 1, meta = {} }) {
        this.slots[slot] = {
            cooldownMs, maxCharges: charges, charges, remainingMs: 0,
            rechargeMs: cooldownMs, sinceUseMs: Infinity, uses: 0, meta,
        };
        return this;
    }

    has(slot) {
        return !!this.slots[slot];
    }

    slot(slot) {
        const s = this.slots[slot];
        if (!s) throw new Error(`AbilitySystem: unknown slot "${slot}"`);
        return s;
    }

    /** Base cooldown for future uses (stat changes); a running recharge keeps its time. */
    setCooldown(slot, cooldownMs) {
        this.slot(slot).cooldownMs = cooldownMs;
    }

    /** More (or fewer) bankable charges. New charges start empty and recharge in turn. */
    setMaxCharges(slot, n) {
        const s = this.slot(slot);
        s.maxCharges = Math.max(1, n);
        if (s.charges > s.maxCharges) s.charges = s.maxCharges;
        if (s.charges < s.maxCharges && s.remainingMs <= 0) {
            s.remainingMs = s.cooldownMs;
            s.rechargeMs = s.cooldownMs;
        }
    }

    canUse(slot) {
        return this.has(slot) && this.slots[slot].charges > 0;
    }

    /**
     * Spends a charge. cooldownMs overrides the slot's base cooldown for this use
     * (the dash passes its live, perk-adjusted value). durationMs > 0 starts an
     * effect that fires 'expire' when it runs out. Returns false when not ready.
     */
    use(slot, { cooldownMs, durationMs = 0, data = null } = {}) {
        const s = this.slot(slot);
        if (s.charges <= 0) return false;
        const cd = cooldownMs ?? s.cooldownMs;
        s.charges -= 1;
        if (s.remainingMs <= 0) {
            s.remainingMs = cd;
            s.rechargeMs = cd;
        }
        s.sinceUseMs = 0;
        s.uses += 1;
        s.lastCooldownMs = cd;
        if (durationMs > 0) this.effects.push({ slot, remainingMs: durationMs, durationMs, data });
        this.emit('activate', { slot, cooldownMs: cd, charges: s.charges, ...s.meta });
        return true;
    }

    /** Advances every slot and effect by deltaMs. */
    tick(deltaMs) {
        if (!(deltaMs > 0)) return;
        for (const [name, s] of Object.entries(this.slots)) {
            s.sinceUseMs += deltaMs;
            if (s.charges < s.maxCharges) {
                s.remainingMs -= deltaMs;
                this.settle(name, s);
            }
        }
        for (let i = this.effects.length - 1; i >= 0; i--) {
            const fx = this.effects[i];
            fx.remainingMs -= deltaMs;
            if (fx.remainingMs <= 0) {
                this.effects.splice(i, 1);
                this.emit('expire', { slot: fx.slot, data: fx.data });
            }
        }
    }

    /** Turns finished recharge time into charges (overflow carries into the next charge). */
    settle(name, s) {
        while (s.charges < s.maxCharges && s.remainingMs <= 0) {
            s.charges += 1;
            this.emit('ready', { slot: name });
            if (s.charges < s.maxCharges) {
                s.remainingMs += s.cooldownMs;
                s.rechargeMs = s.cooldownMs;
            }
        }
        if (s.charges >= s.maxCharges) s.remainingMs = 0;
    }

    /** Cuts a running recharge by ms (Overclock). No effect while every charge is banked. */
    reduce(slot, ms) {
        const s = this.slot(slot);
        if (s.charges >= s.maxCharges || !(ms > 0)) return 0;
        const before = s.remainingMs;
        s.remainingMs -= ms;
        this.settle(slot, s);
        return Math.min(ms, before);
    }

    /** Gives back a fraction of the last use's cooldown (Afterimage). */
    refund(slot, fraction) {
        const s = this.slot(slot);
        return this.reduce(slot, (s.lastCooldownMs ?? s.cooldownMs) * fraction);
    }

    /** Puts every charge back (new wave, tests). */
    reset(slot) {
        const s = this.slot(slot);
        s.charges = s.maxCharges;
        s.remainingMs = 0;
    }

    remaining(slot) {
        return this.has(slot) ? Math.max(0, this.slots[slot].remainingMs) : 0;
    }

    /** Sets the running recharge directly (legacy Player.dashCooldownTimer setter). */
    setRemaining(slot, ms) {
        const s = this.slot(slot);
        if (ms <= 0) {
            this.reset(slot);
            return;
        }
        if (s.charges >= s.maxCharges) s.charges = s.maxCharges - 1;
        s.remainingMs = ms;
        s.rechargeMs = Math.max(s.rechargeMs || 0, ms);
    }

    /** Recharge progress of the next charge, 0..1 (1 = every charge banked). For the HUD ring. */
    progress(slot) {
        if (!this.has(slot)) return 1;
        const s = this.slots[slot];
        if (s.charges >= s.maxCharges) return 1;
        return Math.max(0, Math.min(1, 1 - s.remainingMs / (s.rechargeMs || s.cooldownMs)));
    }

    charges(slot) {
        return this.has(slot) ? this.slots[slot].charges : 0;
    }

    sinceUse(slot) {
        return this.has(slot) ? this.slots[slot].sinceUseMs : Infinity;
    }

    activeEffects(slot) {
        return this.effects.filter((fx) => fx.slot === slot);
    }

    on(event, fn) {
        (this.listeners[event] ||= []).push(fn);
        return this;
    }

    off(event, fn) {
        const list = this.listeners[event];
        if (list) this.listeners[event] = list.filter((f) => f !== fn);
        return this;
    }

    emit(event, payload) {
        for (const fn of (this.listeners[event] || []).slice()) fn(payload);
    }
}

// ---------------------------------------------------------------- effects
// Each effect gets ctx = { scene, player, params, state } and may define
// start(ctx) -> durationMs, update(ctx, deltaMs) and end(ctx). Damage always goes
// through scene.hitEnemy(), so onHit fires with source 'ability'.

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export const EFFECTS = {
    // A hologram that enemies target instead of the hero (scene.nearestPlayer
    // checks scene.decoys), then bursts. Taking decoyHp hits ends it early.
    decoy: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const ps = player.sprite;
            const color = player.abilityColor;
            state.decoy = {
                sprite: scene.add.rectangle(ps.x, ps.y, ps.width, ps.height, color, 0.45).setDepth(9),
                facing: player.facing,
                hp: params.decoyHp,
                hitCooldownUntil: 0,
                aggroRadius: params.aggroRadius,
                owner: player,
                dead: false,
            };
            const d = state.decoy;
            d.sprite.setStrokeStyle(2, color, 0.9);
            // Enemy AI only reads sprite.x/y, facing and takeDamage().
            d.takeDamage = () => {
                if (d.dead || scene.runTime < d.hitCooldownUntil) return false;
                d.hitCooldownUntil = scene.runTime + params.decoyHitGapMs;
                d.hp -= 1;
                if (d.hp <= 0) ctx.finish();
                return true;
            };
            scene.decoys.push(d);
            return params.durationMs;
        },
        update(ctx) {
            const d = ctx.state.decoy;
            if (d && !d.dead) d.sprite.setAlpha(0.3 + 0.2 * Math.abs(Math.sin(ctx.scene.runTime / 120)));
        },
        end(ctx) {
            const { scene, player, params, state } = ctx;
            const d = state.decoy;
            if (!d || d.dead) return;
            d.dead = true;
            scene.decoys = scene.decoys.filter((x) => x !== d);
            const at = { x: d.sprite.x, y: d.sprite.y };
            scene.vfx.landShock(at.x, at.y, params.burstRadius, player.abilityColor);
            for (const e of scene.enemies.slice()) {
                if (e.dead || dist(e.sprite, at) > params.burstRadius + e.width / 2) continue;
                const dir = Math.sign(e.sprite.x - at.x) || 1;
                e.invincibleUntil = 0;
                const res = scene.hitEnemy(player, e, scene.playerDamage() * params.burstDamage, { source: 'ability', fromX: at.x, dir });
                if (res && !e.dead && !e.hovers && e.sprite.body) e.sprite.body.setVelocityX(dir * params.burstKnockback);
            }
            d.sprite.destroy();
        },
    },

    // An expanding ring: clears enemy bullets, strips shields, stuns and chips.
    shockwave: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            state.center = { x: player.sprite.x, y: player.sprite.y };
            state.elapsed = 0;
            state.hit = new Set();
            state.ring = scene.add.circle(state.center.x, state.center.y, 1).setDepth(14)
                .setStrokeStyle(4, player.abilityColor, 0.9);
            return params.expandMs;
        },
        update(ctx, deltaMs) {
            const { scene, player, params, state } = ctx;
            state.elapsed = Math.min(params.expandMs, state.elapsed + deltaMs);
            const r = params.maxRadius * (state.elapsed / params.expandMs);
            state.ring.setRadius(Math.max(1, r)).setAlpha(1 - 0.6 * (state.elapsed / params.expandMs));
            if (params.clearsBullets) {
                for (const b of scene.bullets) {
                    if (b.deflected || !b.sprite.active || dist(b.sprite, state.center) > r) continue;
                    scene.vfx.hitSpark(b.sprite.x, b.sprite.y, 1);
                    b.destroy();
                }
            }
            for (const e of scene.enemies.slice()) {
                if (e.dead || state.hit.has(e) || dist(e.sprite, state.center) > r + e.width / 2) continue;
                state.hit.add(e);
                if (params.stripsShields && typeof e.shieldHp === 'number') e.shieldHp = 0;
                if (e.type !== 'boss' || params.stunsBosses) e.stunnedUntil = scene.runTime + params.stunMs;
                e.invincibleUntil = 0;
                scene.hitEnemy(player, e, scene.playerDamage() * params.damage, {
                    source: 'ability', fromX: state.center.x, dir: Math.sign(e.sprite.x - state.center.x) || 1,
                });
            }
        },
        end(ctx) {
            ctx.state.ring.destroy();
        },
    },

    // Teleport behind the nearest enemy ahead and backstab it (crit), with i-frames.
    blink: {
        start(ctx) {
            const { scene, player, params } = ctx;
            const ps = player.sprite;
            const f = player.facing;
            let target = null;
            let best = Infinity;
            for (const e of scene.enemies) {
                if (e.dead) continue;
                const dx = (e.sprite.x - ps.x) * f;
                if (dx <= 0 || dx > params.searchRange) continue;
                const d = dist(e.sprite, ps);
                if (d < best) { best = d; target = e; }
            }
            const from = { x: ps.x, y: ps.y };
            let x;
            let y = ps.y;
            if (target) {
                x = target.sprite.x + f * (target.width / 2 + params.behindOffset);
                if (!target.hovers) y = target.sprite.y + target.height / 2 - ps.height / 2;
            } else {
                x = ps.x + f * params.fallbackDistance;
            }
            x = Math.max(scene.worldMargin, Math.min(scene.worldWidth - scene.worldMargin, x));
            ps.body.reset(x, y);
            player.invincibleUntil = performance.now() + params.iframesMs;
            scene.vfx.dustPuff(from.x, from.y);
            scene.vfx.dustPuff(x, y);
            if (target) {
                player.facing = -f; // turn to face the enemy we passed
                target.invincibleUntil = 0;
                scene.hitEnemy(player, target, scene.bladeDamage() * params.critMult, {
                    source: 'ability', fromX: x, dir: -f,
                });
            }
            ctx.state.target = target;
            return 0;
        },
    },

    // A singularity that drags enemies in, then collapses for a little damage.
    gravityWell: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const x = Math.max(scene.worldMargin, Math.min(scene.worldWidth - scene.worldMargin,
                player.sprite.x + player.facing * params.placeAhead));
            state.center = { x, y: player.sprite.y };
            state.core = scene.add.circle(x, state.center.y, params.coreRadius, player.abilityColor, 0.6).setDepth(13);
            state.halo = scene.add.circle(x, state.center.y, params.radius).setDepth(13)
                .setStrokeStyle(2, player.abilityColor, 0.4);
            return params.durationMs;
        },
        update(ctx, deltaMs) {
            const { scene, params, state } = ctx;
            const dt = deltaMs / 1000;
            state.halo.setRotation(state.halo.rotation + dt * 3);
            for (const e of scene.enemies) {
                if (e.dead || !e.sprite.active) continue;
                const dx = state.center.x - e.sprite.x;
                const dy = state.center.y - e.sprite.y;
                const d = Math.hypot(dx, dy);
                if (d > params.radius || d < 1) continue;
                if (!e.hovers && e.sprite.body) {
                    e.sprite.body.setVelocityX(Math.sign(dx) * params.pullSpeed);
                } else {
                    const step = Math.min(d, params.pullSpeed * dt);
                    e.sprite.x += (dx / d) * step;
                    e.sprite.y += (dy / d) * step;
                }
            }
        },
        end(ctx) {
            const { scene, player, params, state } = ctx;
            scene.vfx.landShock(state.center.x, state.center.y, params.radius / 2, player.abilityColor);
            for (const e of scene.enemies.slice()) {
                if (e.dead || dist(e.sprite, state.center) > params.radius) continue;
                e.invincibleUntil = 0;
                scene.hitEnemy(player, e, scene.playerDamage() * params.collapseDamage, {
                    source: 'ability', fromX: state.center.x, dir: Math.sign(e.sprite.x - state.center.x) || 1,
                });
            }
            state.core.destroy();
            state.halo.destroy();
        },
    },
};

/**
 * Binds one player's 'ability' slot to its effect. GameScene creates it after the
 * loadout is known, calls tryActivate() on the ability input and update() each
 * frame (after the Player has ticked its AbilitySystem).
 */
export class AbilityController {
    constructor(scene, player, abilityId) {
        const def = ABILITIES[abilityId];
        if (!def) throw new Error(`Unknown ability "${abilityId}"`);
        this.scene = scene;
        this.player = player;
        this.def = def;
        this.effect = EFFECTS[def.effectType];
        this.active = null;
        player.abilityColor = def.icon.color;
        const sys = player.abilities;
        sys.define('ability', {
            cooldownMs: def.cooldownSec * 1000,
            meta: { abilityId: def.id, effectType: def.effectType },
        });
        this.onExpire = ({ slot }) => {
            if (slot === 'ability') this.finish();
        };
        sys.on('expire', this.onExpire);
    }

    tryActivate() {
        const sys = this.player.abilities;
        if (this.active || !sys.canUse('ability')) return false;
        const ctx = { scene: this.scene, player: this.player, params: this.def.params, state: {}, finish: () => this.finish() };
        // Spend the charge first so 'activate' (and onAbilityActivate) precede the effect's hits.
        if (!sys.use('ability')) return false;
        this.active = ctx;
        const durationMs = this.effect.start ? this.effect.start(ctx) : 0;
        if (durationMs > 0) sys.effects.push({ slot: 'ability', remainingMs: durationMs, durationMs, data: this.def.id });
        else this.finish();
        return true;
    }

    update(deltaMs) {
        if (this.active && this.effect.update) this.effect.update(this.active, deltaMs);
    }

    /** Ends the running effect now (expiry, decoy destroyed, restart). */
    finish() {
        const ctx = this.active;
        if (!ctx) return;
        this.active = null;
        const sys = this.player.abilities;
        sys.effects = sys.effects.filter((fx) => fx.slot !== 'ability');
        if (this.effect.end) this.effect.end(ctx);
    }

    destroy() {
        this.finish();
        this.player.abilities.off('expire', this.onExpire);
    }
}
