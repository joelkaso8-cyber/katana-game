// The top-down player: 8-way movement (accel/decel from the campaign inventory), slash,
// Dash-Slash with charges and kill refunds, Parry Riposte, damage with a 0.6 s grace.
// All timers run on the player's own clock (pNow), which stops during hitstop and
// overlays and runs at 0.85x in slow-mo, the same blend the campaign uses.
import { SOV } from '../data/sovereign.js';
import { STYLE_ART, playerKey, PixelArtFactory } from './PixelArtFactory.js';
import { animKey, registerAnimations } from '../anim/Animations.js';
import { HERO_KITS } from '../data/sovereignHeroes.js';

export class SovereignPlayer {
    constructor(scene, x, y, stats) {
        this.scene = scene;
        this.stats = stats;
        this.art = STYLE_ART[stats.style] || 'katana';
        this.hero = stats.hero || 'kairo';
        this.trail = (HERO_KITS[this.hero] || HERO_KITS.kairo).palette.trail; // dash afterimage colours
        // This hero / weapon sheet set is drawn on first use (no-op when it exists).
        PixelArtFactory.use(scene.textures).generatePlayer(this.art, this.hero);
        registerAnimations(scene.anims);
        // 64 px pixel-art frames at scale 1 (the same 64 px as the old 32 px at 2x); the hit circle (r 14) is unchanged.
        this.sprite = scene.add.sprite(x, y, playerKey('idle', this.art, this.hero)).setScale(1).setDepth(20);
        this.slashAnimUntil = 0;
        this.hitAnimUntil = 0;
        this.w = SOV.PLAYER_W;
        this.r = SOV.PLAYER_RADIUS;
        this.vx = 0;
        this.vy = 0;
        this.kbx = 0;                // knockback velocity (brute slam), decays like the enemies'
        this.kby = 0;
        this.hp = stats.maxHp;
        this.aim = 0;
        this.pNow = 0;
        this.charges = stats.dashCharges;
        this.rechargeLeft = 0;       // ms until the next charge comes back
        this.dash = null;
        this.slashReadyAt = 0;
        this.parryUntil = 0;
        this.parryReadyAt = 0;
        this.parryLanded = false;
        this.critReadyUntil = 0;
        this.invulnUntil = 0;
        this.godMode = false;        // dev tests only
        this.burnUntil = 0;          // hazard statuses on the player clock: burn (damage over time)
        this.burnDps = 0;
        this.slowUntil = 0;          // and slow (move speed x slowMult)
        this.slowMult = 1;
        this.dead = false;
        this.lastDash = null;        // { hits, kills, refund } of the last finished dash
    }

    get x() { return this.sprite.x; }
    /** Hit circle radius (unchanged by the 64 px art). */
    get hitboxRadius() { return this.r; }
    /** Sprite scale (1: the 64 px frames are drawn 1:1). */
    get spriteScale() { return this.sprite.scaleX; }
    /** Run max HP (base x Armory x hero, see PlayerStats). */
    get maxHp() { return this.stats.maxHp; }
    /** ms of invulnerability left on the player clock (grace, Phase Blink i-frames). */
    get invulnerableMs() { return Math.max(0, this.invulnUntil - this.pNow); }
    /** On-screen sprite size in world px (frame size x scale). */
    get renderSize() { return this.sprite.frame.width * this.sprite.scaleX; }
    get y() { return this.sprite.y; }
    get dashing() { return !!this.dash; }
    get parrying() { return this.pNow < this.parryUntil; }
    get invulnerable() { return this.godMode || this.pNow < this.invulnUntil || this.dashing; }
    /** Dash-Slash capsule width: player.w * 0.8 (style and upgrades change the multiplier). */
    get dashWidth() { return this.w * this.stats.dashWidthMult; }

    /** Dash readiness 0..1 for the HUD (1 = a charge is ready). */
    dashReadyFraction() {
        if (this.charges > 0) return 1;
        return 1 - this.rechargeLeft / this.stats.dashCooldown;
    }

    // ----- Actions (return true when they happened; false keeps them buffered) -----

    tryAttack() {
        if (this.dead || this.dashing || this.pNow < this.slashReadyAt) return false;
        this.slashReadyAt = this.pNow + this.stats.slashCooldown;
        this.slashAnimUntil = this.pNow + 180;
        this.scene.combat.slash(this, this.aim);
        return true;
    }

    tryDash(dirX, dirY) {
        if (this.dead || this.dashing || this.charges <= 0) return false;
        let dx = dirX;
        let dy = dirY;
        if (!dx && !dy) { dx = Math.cos(this.aim); dy = Math.sin(this.aim); }
        const len = Math.hypot(dx, dy) || 1;
        this.charges--;
        if (this.rechargeLeft <= 0) this.rechargeLeft = this.stats.dashCooldown;
        this.dash = {
            start: this.pNow, dx: dx / len, dy: dy / len, hit: new Set(), kills: 0,
            px: this.x, py: this.y, sx: this.x, sy: this.y, images: 0,
        };
        this.aim = Math.atan2(dy, dx);
        this.scene.audioSys.dash();
        this.scene.events.emit('player:dash');
        return true;
    }

    tryParry() {
        if (this.dead || this.pNow < this.parryReadyAt) return false;
        this.parryUntil = this.pNow + this.stats.parryWindow;
        this.parryReadyAt = this.parryUntil + SOV.PARRY_COOLDOWN_MS;
        this.parryLanded = false;
        this.scene.fx.ring(this.x, this.y, SOV.COLORS.player, 0.6, this.stats.parryWindow);
        return true;
    }

    /** Called by CombatSystem when a parry catches something. */
    onParry() {
        if (this.parryLanded) return;
        this.parryLanded = true;
        this.critReadyUntil = this.pNow + SOV.PARRY_CRIT_WINDOW_MS;
        this.scene.juice.addEnergy(SOV.PARRY_ENERGY * this.stats.slowMoGainMult);
        this.scene.juice.hitstop(SOV.HITSTOP_PARRY, 'parry');
        this.scene.audioSys.parry();
        this.scene.stats.parries++;
        this.scene.events.emit('player:parry');
    }

    /** True once: consumes the guaranteed riposte crit. */
    takeRiposteCrit() {
        if (this.pNow < this.critReadyUntil) {
            this.critReadyUntil = 0;
            return true;
        }
        return false;
    }

    /** opts.armorPen: share of the kit armor this hit ignores (steam vents: 0.5). */
    takeDamage(amount, fromX, fromY, opts = {}) {
        if (this.dead || this.invulnerable) return false;
        const armor = (this.stats.armor || 0) * (1 - (opts.armorPen || 0));
        if (armor > 0) amount = Math.max(1, Math.round(amount * (1 - armor))); // character kit plating
        this.hp = Math.max(0, this.hp - amount);
        this.invulnUntil = this.pNow + SOV.HURT_GRACE_MS;
        this.hitAnimUntil = this.pNow + 220;
        this.scene.juice.shake(this.x - fromX, this.y - fromY, 12);
        this.scene.audioSys.hurt();
        this.scene.events.emit('player:hurt', amount);
        if (this.hp <= 0) {
            this.dead = true;
            this.scene.onPlayerDeath();
        }
        return true;
    }

    /** Knockback along (ux, uy) (unit vector) with `force` px/s (brute slam: 220). */
    knock(ux, uy, force) {
        this.kbx += ux * force;
        this.kby += uy * force;
    }

    heal(amount) {
        this.hp = Math.min(this.stats.maxHp, this.hp + amount);
    }

    /** Hazard burn: dps for ms (refreshes, never stacks). Ticks through i-frames; armor still applies. */
    burn(dps, ms) {
        this.burnDps = Math.max(this.burnUntil > this.pNow ? this.burnDps : 0, dps);
        this.burnUntil = Math.max(this.burnUntil, this.pNow + ms);
    }

    /** Hazard slow: move speed x (1 - frac) for ms (the strongest active slow wins). */
    slow(frac, ms) {
        this.slowMult = Math.min(this.slowUntil > this.pNow ? this.slowMult : 1, 1 - frac);
        this.slowUntil = Math.max(this.slowUntil, this.pNow + ms);
    }

    /** ms left of each hazard status (debug hook). */
    get statuses() {
        return { burnMs: Math.max(0, this.burnUntil - this.pNow), burnDps: this.burnDps, slowMs: Math.max(0, this.slowUntil - this.pNow), slowMult: this.slowUntil > this.pNow ? this.slowMult : 1 };
    }

    // ----- Frame -----

    /** realDt: real seconds; scale: player time scale (1, or 0.85 in slow-mo). */
    update(realDt, scale, input) {
        const dt = realDt * scale;
        const ms = dt * 1000;
        this.pNow += ms;
        if (this.charges < this.stats.dashCharges) {
            this.rechargeLeft -= ms;
            if (this.rechargeLeft <= 0) {
                this.charges++;
                this.rechargeLeft = this.charges < this.stats.dashCharges ? this.stats.dashCooldown : 0;
            }
        } else this.rechargeLeft = 0;
        if (this.dead) {
            this.animate();
            return;
        }
        if (this.pNow < this.burnUntil && !this.godMode) {
            this.hp = Math.max(0, this.hp - this.burnDps * dt * (1 - (this.stats.armor || 0)));
            if (this.hp <= 0) {
                this.dead = true;
                this.scene.onPlayerDeath();
                return;
            }
        }

        const move = input.moveVector();
        if (input.mouseAiming()) {
            const m = input.mouseWorld();
            this.aim = Math.atan2(m.y - this.y, m.x - this.x);
        } else if (input.touch && input.touch.active) {
            const t = this.scene.enemies.nearest(this.x, this.y, 320);
            if (t) this.aim = Math.atan2(t.y - this.y, t.x - this.x);
            else if (move.x || move.y) this.aim = Math.atan2(move.y, move.x);
        } else if (move.x || move.y) this.aim = Math.atan2(move.y, move.x);

        const s = this.sprite;
        if (this.dash) {
            const d = this.dash;
            d.px = s.x;
            d.py = s.y;
            s.x += d.dx * SOV.DASH_SPEED * dt;
            s.y += d.dy * SOV.DASH_SPEED * dt;
            this.clamp();
            const age = this.pNow - d.start;
            if (age <= SOV.DASH_ACTIVE_MS + ms) this.scene.combat.dashSweep(this, d, d.px, d.py, s.x, s.y);
            const every = SOV.DASH_DURATION_MS / SOV.AFTERIMAGES;
            while (d.images < SOV.AFTERIMAGES && age >= d.images * every) {
                this.scene.fx.afterimage(s.x, s.y, s, this.trail[d.images % 2]);
                d.images++;
            }
            if (age >= SOV.DASH_DURATION_MS) this.endDash();
        } else {
            const target = this.stats.moveSpeed * (this.pNow < this.slowUntil ? this.slowMult : 1);
            const ax = move.x * target - this.vx;
            const ay = move.y * target - this.vy;
            const rate = (move.x || move.y ? SOV.ACCEL : SOV.DECEL) * dt;
            const len = Math.hypot(ax, ay);
            if (len <= rate) { this.vx += ax; this.vy += ay; } else { this.vx += (ax / len) * rate; this.vy += (ay / len) * rate; }
            s.x += (this.vx + this.kbx) * dt;
            s.y += (this.vy + this.kby) * dt;
            this.clamp();
        }
        const kd = Math.pow(0.002, dt);
        this.kbx *= kd;
        this.kby *= kd;
        s.setFlipX(Math.cos(this.aim) < 0);
        this.animate();
        const blink = this.pNow < this.invulnUntil && !this.dash && Math.floor(this.pNow / 60) % 2;
        s.setAlpha(blink ? 0.4 : 1);
    }

    /** Picks the animation for the current action (death > hit > dash > parry > slash > run > idle). */
    animate() {
        const a = this.dead ? 'death'
            : this.pNow < this.hitAnimUntil ? 'hit'
                : this.dash ? 'dash-slash'
                    : this.parrying ? 'parry'
                        : this.pNow < this.slashAnimUntil ? 'slash'
                            : Math.hypot(this.vx, this.vy) > 40 ? 'run' : 'idle';
        const key = animKey(playerKey(a, this.art, this.hero));
        const anims = this.sprite.anims;
        if (anims.currentAnim && anims.currentAnim.key === key) return;
        if (this.scene.anims.exists(key)) this.sprite.play(key);
    }

    endDash() {
        const d = this.dash;
        this.dash = null;
        this.invulnUntil = Math.max(this.invulnUntil, this.pNow + SOV.DASH_IFRAME_TAIL_MS);
        // Cooldown refund: >= 3 kills gives the charge back, >= 1 kill halves the wait.
        let refund = 0;
        if (d.kills >= 3) refund = SOV.DASH_REFUND_THREE;
        else if (d.kills >= 1) refund = SOV.DASH_REFUND_ONE;
        if (refund >= 1) {
            this.charges = Math.min(this.stats.dashCharges, this.charges + 1);
            this.rechargeLeft = this.charges < this.stats.dashCharges ? this.stats.dashCooldown : 0;
        } else if (refund > 0) {
            this.rechargeLeft -= this.stats.dashCooldown * refund;
            if (this.rechargeLeft <= 0) {
                this.charges = Math.min(this.stats.dashCharges, this.charges + 1);
                this.rechargeLeft = this.charges < this.stats.dashCharges ? this.stats.dashCooldown : 0;
            }
        }
        this.lastDash = { hits: d.hit.size, kills: d.kills, refund, x0: d.sx, y0: d.sy, x1: this.x, y1: this.y, dx: d.dx, dy: d.dy };
        this.scene.events.emit('player:dashEnd', this.lastDash);
    }

    clamp() {
        const s = this.sprite;
        s.x = Math.max(this.r, Math.min(SOV.WORLD_W - this.r, s.x));
        s.y = Math.max(this.r, Math.min(SOV.WORLD_H - this.r, s.y));
        const map = this.scene.map;
        if (map && map.solids.length) { // landmarks block the player (dashes included)
            const q = map.collide(s.x, s.y, this.r);
            if (q.hit) { s.x = q.x; s.y = q.y; }
        }
    }
}
