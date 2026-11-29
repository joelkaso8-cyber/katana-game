// The run's active ability (data/sovereignAbilities.js): cast, cooldown and effect dispatch.
// Cast with the 'ability' action (F, pad Y, touch ABILITY). The cooldown runs on the player's
// clock (pNow), so hitstop and overlays pause it and slow-mo slows it like every other player timer.
// Effects run in order through EFFECTS[type]; timed ones (decoy, well) live on and tick in update().
import { SOV } from '../data/sovereign.js';
import { ABILITIES, DEFAULT_ABILITY } from '../data/sovereignAbilities.js';

const near = (list, x, y, r) => list.filter((e) => e.alive && (e.x - x) ** 2 + (e.y - y) ** 2 <= r * r);
const clampX = (v) => Math.max(SOV.PLAYER_RADIUS, Math.min(SOV.WORLD_W - SOV.PLAYER_RADIUS, v));
const clampY = (v) => Math.max(SOV.PLAYER_RADIUS, Math.min(SOV.WORLD_H - SOV.PLAYER_RADIUS, v));

const EFFECTS = {
    /** Teleport behind the nearest enemy in range, else `range` px along the aim. */
    blink(sys, fx, ctx) {
        const p = sys.scene.player;
        const t = sys.scene.enemies.nearest(p.x, p.y, fx.range);
        let x;
        let y;
        if (t) {
            const d = Math.hypot(t.x - p.x, t.y - p.y) || 1;
            const k = t.r + p.r + 6;
            x = t.x + ((t.x - p.x) / d) * k;
            y = t.y + ((t.y - p.y) / d) * k;
            p.aim = Math.atan2(p.y - t.y, p.x - t.x); // face back at the target
            ctx.target = t;
        } else {
            x = p.x + Math.cos(p.aim) * fx.range;
            y = p.y + Math.sin(p.aim) * fx.range;
        }
        sys.scene.fx.afterimage(p.x, p.y, p.sprite, sys.def.color);
        p.sprite.setPosition(clampX(x), clampY(y));
        p.vx = 0;
        p.vy = 0;
        sys.scene.fx.ring(p.x, p.y, sys.def.color, 1.2, 240);
    },
    /** Backstab the blink target for dmgMult x slash damage. */
    backstab(sys, fx, ctx) {
        const t = ctx.target;
        if (!t || !t.alive) return;
        const p = sys.scene.player;
        sys.scene.combat.damageEnemy(t, p.stats.slashDamage * fx.dmgMult, 'ability', t.x - p.x, t.y - p.y);
        ctx.backstab = true;
    },
    iframes(sys, fx) {
        const p = sys.scene.player;
        p.invulnUntil = Math.max(p.invulnUntil, p.pNow + fx.ms);
    },
    decoy(sys, fx) {
        const p = sys.scene.player;
        sys.endDecoy(false);
        const img = sys.scene.add.sprite(p.x, p.y, p.sprite.texture.key, p.sprite.frame.name)
            .setFlipX(p.sprite.flipX).setTint(sys.def.color).setAlpha(0.7).setBlendMode(1).setDepth(19);
        sys.decoy = { x: p.x, y: p.y, until: sys.scene.simNow + fx.ms, radius: fx.radius, damage: p.stats.slashDamage * fx.dmgMult, img };
    },
    emp(sys, fx) {
        const s = sys.scene;
        const p = s.player;
        for (const b of s.projectiles.list) {
            if (b.owner === 'enemy' && (b.x - p.x) ** 2 + (b.y - p.y) ** 2 <= fx.radius * fx.radius) s.projectiles.kill(b);
        }
        for (const e of near(s.enemies.list, p.x, p.y, fx.radius)) {
            if (e.shield > 0) {
                e.shield = 0;
                s.enemies.dropShield(e, true);
                s.events.emit('enemy:shieldBroken', e);
            }
            if (!e.isBoss) e.stunUntil = Math.max(e.stunUntil, s.simNow + fx.stunMs);
        }
        sys.pulses.push({ x: p.x, y: p.y, r: fx.radius, t: 0, ms: 320, color: sys.def.color });
        s.juice.rumble(150, 0.004);
    },
    /** Singularity at the aim point (mouse, else `range` px along the aim). */
    well(sys, fx) {
        const s = sys.scene;
        const p = s.player;
        let x = p.x + Math.cos(p.aim) * fx.range;
        let y = p.y + Math.sin(p.aim) * fx.range;
        if (s.input_ && s.input_.mouseAiming()) {
            const m = s.input_.mouseWorld();
            const d = Math.hypot(m.x - p.x, m.y - p.y);
            const k = d > fx.range ? fx.range / d : 1;
            x = p.x + (m.x - p.x) * k;
            y = p.y + (m.y - p.y) * k;
        }
        sys.well = {
            x: clampX(x), y: clampY(y), until: s.simNow + fx.ms, pullRadius: fx.pullRadius, pullSpeed: fx.pullSpeed,
            radius: fx.radius, damage: p.stats.slashDamage * fx.dmgMult,
        };
    },
};

export class SovereignAbilitySystem {
    constructor(scene, id) {
        this.scene = scene;
        this.def = ABILITIES[id] || ABILITIES[DEFAULT_ABILITY];
        this.id = this.def.id;
        this.readyAt = 0;           // player clock (pNow) ms
        this.casts = 0;
        this.decoy = null;
        this.well = null;
        this.pulses = [];
        this.g = scene.add.graphics().setDepth(15).setBlendMode(1);
        scene.events.once('shutdown', () => this.endDecoy(false));
    }

    get cooldownMs() { return this.def.cooldownMs; }
    /** ms left on the cooldown (0 = ready). */
    remaining() { return Math.max(0, this.readyAt - this.scene.player.pNow); }
    ready() { return this.remaining() <= 0; }

    /** Casts if ready. Returns true when it happened (false keeps the press buffered). */
    cast() {
        const p = this.scene.player;
        if (!p || p.dead || !this.ready()) return false;
        const ctx = {};
        for (const fx of this.def.effects) EFFECTS[fx.type](this, fx, ctx);
        this.readyAt = p.pNow + this.def.cooldownMs;
        this.casts++;
        this.lastCast = ctx;
        this.scene.audioSys.shrine();
        this.scene.events.emit('ability:cast', this.id, ctx);
        return true;
    }

    /** The point enemies chase: the decoy while it stands, else the player. */
    target(player) { return this.decoy || player; }

    endDecoy(explode) {
        const d = this.decoy;
        if (!d) return;
        this.decoy = null;
        if (d.img && d.img.scene) d.img.destroy();
        if (!explode) return;
        this.blast(d.x, d.y, d.radius, d.damage);
    }

    blast(x, y, r, damage) {
        const s = this.scene;
        for (const e of near(s.enemies.list, x, y, r)) s.combat.damageEnemy(e, damage, 'ability', e.x - x, e.y - y);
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
            for (const e of near(s.enemies.list, w.x, w.y, w.pullRadius)) {
                if (e.isBoss) continue;
                const d = Math.hypot(w.x - e.x, w.y - e.y);
                if (d < 2) continue;
                const step = Math.min(d, w.pullSpeed * dt);
                e.x += ((w.x - e.x) / d) * step;
                e.y += ((w.y - e.y) / d) * step;
            }
            if (now >= w.until) {
                this.well = null;
                this.blast(w.x, w.y, w.radius, w.damage);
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
