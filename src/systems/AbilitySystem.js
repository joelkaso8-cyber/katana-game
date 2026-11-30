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
import { CONFIG } from '../config.js';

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
                    source: 'ability', fromX: x, dir: -f, crit: true,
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

    // ---- Signature abilities of the four art heroes (any hero may equip them) ----

    // VOID STEP (Phantom): a short blink-dash forward with i-frames that cuts every
    // enemy whose box its path crosses. The violet streak left behind fades on a tween
    // that end() kills before destroying it.
    blinkDash: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const ps = player.sprite;
            const f = player.facing < 0 ? -1 : 1;
            const from = { x: ps.x, y: ps.y };
            const x = Math.max(scene.worldMargin, Math.min(scene.worldWidth - scene.worldMargin, from.x + f * params.distance));
            const x0 = Math.min(from.x, x);
            const x1 = Math.max(from.x, x);
            ps.body.reset(x, from.y);
            player.invincibleUntil = performance.now() + params.iframesMs;
            player.voidStepAt = scene.runTime;       // NIGHTFALL reads these
            player.voidStepRefunded = false;
            scene.vfx.dustPuff(from.x, from.y);
            scene.vfx.dustPuff(x, from.y);
            state.trail = scene.add.rectangle((x0 + x1) / 2, from.y, Math.max(2, x1 - x0), 6, player.abilityColor, 0.75).setDepth(13);
            scene.tweens.add({ targets: state.trail, alpha: 0, scaleY: 0.2, duration: 220 });
            state.hits = 0;
            const top = from.y - params.pathHeight / 2;
            const bottom = from.y + params.pathHeight / 2;
            for (const e of scene.enemies.slice()) {
                if (e.dead || !e.sprite.active) continue;
                const ex = e.sprite.x;
                const ey = e.sprite.y;
                if (ex + e.width / 2 < x0 || ex - e.width / 2 > x1 || ey + e.height / 2 < top || ey - e.height / 2 > bottom) continue;
                e.invincibleUntil = 0;
                const res = scene.hitEnemy(player, e, scene.bladeDamage() * params.damage, { source: 'ability', fromX: from.x, dir: f });
                if (res) state.hits++;
            }
            return 220;
        },
        end(ctx) {
            const t = ctx.state.trail;
            if (!t) return;
            ctx.scene.tweens.killTweensOf(t);
            if (t.active) t.destroy();
        },
    },

    // THUNDER STRIKE (Volt): a short charge on the hero, then a bolt from the sky onto
    // the nearest enemy ahead that chains on to the nearest unstruck ones, stunning
    // each (bosses are never stunned, as with EMP Shockwave).
    lightning: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            state.elapsed = 0;
            state.struck = false;
            state.targets = [];
            state.charge = scene.add.circle(player.sprite.x, player.sprite.y, 22).setDepth(14)
                .setStrokeStyle(3, player.abilityColor, 0.9);
            state.bolt = scene.add.graphics().setDepth(15);
            return params.chargeMs + 260;
        },
        update(ctx, deltaMs) {
            const { scene, player, params, state } = ctx;
            state.elapsed += deltaMs;
            if (!state.struck) {
                const k = Math.min(1, state.elapsed / params.chargeMs);
                state.charge.setPosition(player.sprite.x, player.sprite.y).setRadius(22 - 12 * k)
                    .setStrokeStyle(3, k > 0.5 ? 0xffd166 : player.abilityColor, 0.9);
                if (state.elapsed >= params.chargeMs) lightningStrike(ctx);
            } else {
                state.bolt.setAlpha(Math.max(0, 1 - (state.elapsed - params.chargeMs) / 260));
            }
        },
        end(ctx) {
            const { state } = ctx;
            if (state.charge && state.charge.active) state.charge.destroy();
            if (state.bolt && state.bolt.active) state.bolt.destroy();
        },
    },

    // CLUSTER CHARGE (Raze): count charges thrown in a fan; they fall, stick to the
    // first enemy or surface they touch, and blow when the ability is pressed again
    // (recast, once one is armed) or when the effect runs out. Each charge pulses on a
    // tween; detonation kills that tween before the charge is destroyed.
    clusterCharge: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const f = player.facing < 0 ? -1 : 1;
            state.charges = [];
            state.age = 0;
            state.detonated = false;
            for (let i = 0; i < params.count; i++) {
                const a = -0.55 + (i - (params.count - 1) / 2) * params.spread; // up and forward, fanned
                const g = scene.add.circle(player.sprite.x, player.sprite.y - 10, 5, player.abilityColor, 1).setDepth(14)
                    .setStrokeStyle(2, 0xffb347, 1);
                scene.tweens.add({ targets: g, scale: 1.5, duration: 160, yoyo: true, repeat: -1 });
                state.charges.push({
                    x: g.x, y: g.y, vx: f * Math.cos(a) * params.throwSpeed, vy: Math.sin(a) * params.throwSpeed,
                    stuck: null, g,
                });
            }
            return params.durationMs;
        },
        update(ctx, deltaMs) {
            const { scene, state } = ctx;
            const world = scene.physics.world;
            const dt = world.isPaused ? 0 : deltaMs / world.timeScale / 1000; // world time: slow-mo slows the throw
            state.age += dt * 1000;
            for (const c of state.charges) {
                if (c.stuck && c.stuck.enemy) {
                    const e = c.stuck.enemy;
                    if (e.dead || !e.sprite.active) c.stuck = { ground: true };
                    else { c.x = e.sprite.x + c.stuck.dx; c.y = e.sprite.y + c.stuck.dy; }
                } else if (!c.stuck) {
                    c.vy += 1100 * dt;
                    c.x = Math.max(scene.worldMargin, Math.min(scene.worldWidth - scene.worldMargin, c.x + c.vx * dt));
                    c.y += c.vy * dt;
                    for (const e of scene.enemies) {
                        if (e.dead || !e.sprite.active) continue;
                        if (Math.abs(e.sprite.x - c.x) <= e.width / 2 + 4 && Math.abs(e.sprite.y - c.y) <= e.height / 2 + 4) {
                            c.stuck = { enemy: e, dx: c.x - e.sprite.x, dy: c.y - e.sprite.y };
                            break;
                        }
                    }
                    const top = scene.arena.surfaceTopAt(c.x, c.y - 12);
                    if (!c.stuck && c.vy > 0 && c.y >= top - 4) {
                        c.y = top - 4;
                        c.stuck = { ground: true };
                    }
                }
                c.g.setPosition(c.x, c.y);
            }
        },
        // Second press: blow every charge, once the first is armed. Returns true when it fired.
        recast(ctx) {
            if (ctx.state.age < ctx.params.armMs) return false;
            ctx.finish();
            return true;
        },
        end(ctx) {
            const { scene, player, params, state } = ctx;
            for (const c of state.charges) {
                // Tween first, then the object: nothing keeps pointing at a destroyed charge.
                scene.tweens.killTweensOf(c.g);
                if (!ctx.teardown) {
                    scene.vfx.landShock(c.x, c.y, params.radius, player.abilityColor);
                    for (const e of scene.enemies.slice()) {
                        if (e.dead || Math.hypot(e.sprite.x - c.x, e.sprite.y - c.y) > params.radius + e.width / 2) continue;
                        const dir = Math.sign(e.sprite.x - c.x) || 1;
                        e.invincibleUntil = 0;
                        const res = scene.hitEnemy(player, e, scene.playerDamage() * params.damage, { source: 'ability', fromX: c.x, dir });
                        if (res && !e.dead && !e.hovers && e.sprite.body) e.sprite.body.setVelocityX(dir * params.knockback);
                    }
                }
                if (c.g.active) c.g.destroy();
            }
            state.charges = [];
            state.detonated = true;
        },
    },

    // PHASE SHOT (Wraith): a spectral bolt that ignores walls and ledges and passes
    // through every enemy (each takes one hit). Enemy shots it touches are parried
    // back exactly as a slash parries them (onParry fires).
    phaseShot: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const f = player.facing < 0 ? -1 : 1;
            state.bolt = { x: player.sprite.x + f * 22, y: player.sprite.y - 4, dir: f, travelled: 0, hits: new Set(), reflected: 0 };
            state.glow = scene.add.ellipse(state.bolt.x, state.bolt.y, params.size * 1.8, params.size * 0.7, player.abilityColor, 0.8).setDepth(14);
            state.core = scene.add.ellipse(state.bolt.x, state.bolt.y, params.size * 0.9, params.size * 0.3, 0xffffff, 0.95).setDepth(14);
            // Safety timeout only: update() finishes the shot as soon as it is spent or off the
            // arena. / 0.35 leaves room for the slowest physics timeScale.
            return Math.ceil((params.range / params.speed) * 1000 / 0.35) + 200;
        },
        update(ctx, deltaMs) {
            const { scene, player, params, state } = ctx;
            const b = state.bolt;
            const gone = () => b.travelled >= params.range || b.x < -40 || b.x > scene.worldWidth + 40;
            if (gone()) {
                ctx.finish();
                return;
            }
            const world = scene.physics.world;
            const dt = world.isPaused ? 0 : deltaMs / world.timeScale / 1000;
            const step = params.speed * dt;
            b.x += b.dir * step;
            b.travelled += step;
            state.glow.setPosition(b.x, b.y);
            state.core.setPosition(b.x, b.y);
            if (gone()) {
                ctx.finish();
                return;
            }
            const half = params.size / 2;
            for (const e of scene.enemies.slice()) {
                if (e.dead || b.hits.has(e) || !e.sprite.active) continue;
                if (Math.abs(e.sprite.x - b.x) > e.width / 2 + half || Math.abs(e.sprite.y - b.y) > e.height / 2 + half) continue;
                b.hits.add(e);
                e.invincibleUntil = 0;
                scene.hitEnemy(player, e, scene.playerDamage() * params.damage, { source: 'ability', fromX: b.x - b.dir * 10, dir: b.dir });
            }
            if (!params.reflectsShots) return;
            for (const sh of scene.bullets) {
                if (!sh.sprite.active || sh.deflected) continue;
                if (Math.abs(sh.sprite.x - b.x) > half + sh.size || Math.abs(sh.sprite.y - b.y) > half + sh.size) continue;
                if (!sh.deflect(sh.sprite.x, b.dir, scene.findNearestEnemyX(player))) continue;
                sh.deflectedBy = player;
                b.reflected++;
                scene.vfx.parryImpact(sh.sprite.x, sh.sprite.y, b.dir);
                scene.onProjectileParried(player);
                scene.onParry();
                scene.reportParry(player, { kind: 'bullet', bullet: sh, amount: sh.damage });
            }
        },
        end(ctx) {
            const { state } = ctx;
            if (state.glow && state.glow.active) state.glow.destroy();
            if (state.core && state.core.active) state.core.destroy();
        },
    },

    // CHRONO SHIFT: enemies, their attacks and their shots run at slowFactor of
    // normal time (scene.chrono, src/systems/ChronoField.js); the hero does not slow.
    chronoShift: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            if (scene.chrono) scene.chrono.start(params.durationMs, params.slowFactor);
            const visible = player.skin && player.skin.sprite ? player.skin.sprite : player.sprite;
            state.fx = scene.vfx && scene.vfx.chronoShift ? scene.vfx.chronoShift(visible, params.durationMs, player.abilityColor) : null;
            return params.durationMs;
        },
        end(ctx) {
            const { scene, state } = ctx;
            if (state.fx) state.fx.stop();
            if (scene.chrono) scene.chrono.stop();
        },
    },

    // DEFLECT: a parry window on the hero (Player.isParrying, run time). Enemy shots
    // within `radius` turn back every frame of it; hits that still reach the hero go
    // through scene.combat (CombatResolver): shots fly back, melee attackers are stunned.
    deflect: {
        start(ctx) {
            const { scene, player, params, state } = ctx;
            const windowMs = player.parryWindowMs || params.defaultWindowMs;
            player.parryUntil = (scene.runTime || 0) + windowMs;
            state.windowMs = windowMs;
            const ps = player.sprite;
            state.guard = scene.add.circle(ps.x, ps.y, params.radius * 0.7).setDepth(15)
                .setStrokeStyle(3, player.abilityColor, 0.9);
            scene.tweens.add({ targets: state.guard, scale: 1.3, alpha: 0.25, duration: windowMs });
            return windowMs;
        },
        update(ctx) {
            const { scene, player, params, state } = ctx;
            if (state.guard && state.guard.active) state.guard.setPosition(player.sprite.x, player.sprite.y);
            if (!scene.combat || !player.isParrying()) return;
            for (const b of scene.bullets) {
                if (b.deflected || !b.sprite.active) continue;
                if (dist(b.sprite, player.sprite) > params.radius + b.size / 2) continue;
                scene.combat.deflectBullet(player, b);
            }
        },
        end(ctx) {
            const { scene, player, state } = ctx;
            player.parryUntil = 0;
            if (state.guard && state.guard.active) {
                scene.tweens.killTweensOf(state.guard);
                state.guard.destroy();
            }
        },
    },
};

/** THUNDER STRIKE's bolt: target, chain, damage, stun and the drawn path. */
function lightningStrike(ctx) {
    const { scene, player, params, state } = ctx;
    state.struck = true;
    state.charge.setVisible(false);
    const f = player.facing < 0 ? -1 : 1;
    const ps = player.sprite;
    let target = null;
    let best = Infinity;
    for (const e of scene.enemies) {
        if (e.dead || !e.sprite.active) continue;
        const dx = (e.sprite.x - ps.x) * f;
        if (dx < -40 || dx > params.searchRange) continue;
        const d = dist(e.sprite, ps);
        if (d < best) { best = d; target = e; }
    }
    const g = state.bolt;
    const path = [];
    if (!target) {
        const x = ps.x + f * 200;
        path.push({ x, y: ps.y - 420 }, { x, y: CONFIG.GROUND_TOP });
        scene.vfx.landShock(x, CONFIG.GROUND_TOP, 60, player.abilityColor);
    } else {
        let cur = target;
        path.push({ x: cur.sprite.x, y: cur.sprite.y - 420 });
        const struck = new Set();
        while (cur && struck.size <= params.chains) {
            struck.add(cur);
            path.push({ x: cur.sprite.x, y: cur.sprite.y });
            cur.invincibleUntil = 0;
            const res = scene.hitEnemy(player, cur, scene.playerDamage() * params.damage, { source: 'ability', fromX: path[path.length - 2].x, dir: f });
            if (!cur.dead && cur.type !== 'boss') cur.stunnedUntil = scene.runTime + params.stunMs;
            state.targets.push({ enemy: cur, res });
            let next = null;
            let nd = params.chainRange;
            for (const e of scene.enemies) {
                if (e.dead || struck.has(e) || !e.sprite.active) continue;
                const d = dist(e.sprite, path[path.length - 1]);
                if (d <= nd) { nd = d; next = e; }
            }
            cur = next;
        }
    }
    // A jagged bolt: cyan core, gold edge.
    for (const [w, color, a] of [[6, 0xffd166, 0.7], [3, player.abilityColor, 1]]) {
        g.lineStyle(w, color, a);
        g.beginPath();
        g.moveTo(path[0].x, path[0].y);
        for (let i = 1; i < path.length; i++) {
            const p0 = path[i - 1];
            const p1 = path[i];
            for (let k = 1; k <= 4; k++) {
                const t = k / 4;
                const jitter = k < 4 ? ((i * 7 + k * 13) % 9) - 4 : 0;
                g.lineTo(p0.x + (p1.x - p0.x) * t + jitter * 3, p0.y + (p1.y - p0.y) * t);
            }
        }
        g.strokePath();
    }
    scene.cameras.main.shake(120, 0.004);
}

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

    /** Data Spire's EMP pulse jams every hero's ability while it lasts. */
    jammed() {
        const bh = this.scene.biomeHazards;
        return !!(bh && bh.abilitiesJammed && bh.abilitiesJammed());
    }

    tryActivate() {
        const sys = this.player.abilities;
        if (this.jammed()) {
            this.player.abilityJammedAt = this.scene.runTime; // the HUD flashes JAMMED
            return false;
        }
        // A running effect with a second stage (Cluster Charge's detonation) takes the press.
        if (this.active) return !!(this.effect.recast && this.effect.recast(this.active));
        if (!sys.canUse('ability')) return false;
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
        // Scene teardown: effects clean up their objects but deal no more damage.
        if (this.active) this.active.teardown = true;
        this.finish();
        this.player.abilities.off('expire', this.onExpire);
    }
}
