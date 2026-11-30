// Damage model and every collision of the mode.
//   slash 35 · Dash-Slash 50 · crit 15% x2 · knockback 180 (Odachi 360)
//   shield / boss armor blocks 50% until broken (armor takes damage x armorBreak)
//   contact 10 · enemy orb 12 · Parry Riposte: reflect orbs 2x, stun melee 0.8 s
// Hooks for perks: 'combat:prehit' (mutable ctx before damage), 'combat:hit' (after),
// 'enemy:killed' ({ enemy, source, x, y, type, isBoss, isMiniBoss, score, cores, loud }).
// Phase 2: immune enemies (stalker shimmer tail, fresh splitter clones) take no damage; melee
// archetypes hit for their own contact damage; a numeric `pierce` lets a reflected rail pass
// through that many extra enemies; kills pay per-type score / cores (x1.5 for elites).
import { SOV, enemyDef } from '../data/sovereign.js';

const ARC_HALF = (SOV.SLASH_ARC_DEG / 2) * (Math.PI / 180);

/** Squared distance from point (px, py) to segment (x0, y0)-(x1, y1). */
export function segDist2(px, py, x0, y0, x1, y1) {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const l2 = dx * dx + dy * dy;
    let t = l2 ? ((px - x0) * dx + (py - y0) * dy) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    const cx = x0 + dx * t - px;
    const cy = y0 + dy * t - py;
    return cx * cx + cy * cy;
}

export class CombatSystem {
    constructor(scene) {
        this.scene = scene;
        this.killTimes = [];      // real ms, for the multi-kill hitstop
        this.lastMultiAt = -Infinity;
    }

    get player() { return this.scene.player; }

    /** Hero passive (KAIRO): crit damage x critDmgMult while the combo rank is at or above rankGate. */
    rankCritMult() {
        const rc = this.player.stats.rankCrit;
        if (!rc) return 1;
        const r = this.scene.combo.rank();
        const ranks = SOV.COMBO_RANKS.map((x) => x.rank);
        return r && ranks.indexOf(r.rank) >= ranks.indexOf(rc.rankGate) ? rc.critDmgMult : 1;
    }

    /** Applies one hit. Returns { damage, crit, killed } (damage 0 while the enemy is immune). */
    damageEnemy(e, base, source, dirX = 0, dirY = 0) {
        if (!e.alive) return { damage: 0, crit: false, killed: false };
        const now = this.scene.simNow;
        if (now >= (e.immuneFrom || 0) && now < (e.immuneUntil || 0)) return { damage: 0, crit: false, killed: false, immune: true };
        e.lastHitAt = now;
        const p = this.player;
        const st = p.stats;
        const ctx = {
            enemy: e, source, base, damage: base * st.damageMult,
            critChance: st.critChance, critMult: st.critMult * this.rankCritMult(), crit: false,
            armorBreak: st.armorBreak, knockback: st.knockback, dirX, dirY,
        };
        if (source === 'slash' || source === 'dash') ctx.crit = p.takeRiposteCrit();
        this.scene.events.emit('combat:prehit', ctx);
        if (!ctx.crit) ctx.crit = this.scene.rng() < ctx.critChance;
        let dmg = ctx.damage * (ctx.crit ? ctx.critMult : 1);
        if (e.shield > 0) {
            e.shield = Math.max(0, e.shield - dmg * ctx.armorBreak);
            dmg *= 1 - SOV.SHIELD_BLOCK;
            if (e.shield <= 0) {
                this.scene.audioSys.shieldBreak();
                this.scene.enemies.dropShield(e, true);
                this.scene.fx.burst(e.x, e.y, 0xffc94d, 16, 360);
                this.scene.events.emit('enemy:shieldBroken', e);
            }
        }
        if (e.isBoss && this.scene.bosses && this.scene.bosses.capDamage) dmg = this.scene.bosses.capDamage(e, dmg); // phase 2 can't be skipped
        e.hp -= dmg;
        e.flashUntil = this.scene.simNow + 60;
        const len = Math.hypot(dirX, dirY);
        if (len && !e.isBoss && e.type !== 'dummy') {
            const kb = ctx.knockback * (e.kbMult || 1);
            e.kbx += (dirX / len) * kb;
            e.kby += (dirY / len) * kb;
        }
        this.scene.fx.burst(e.x, e.y, ctx.crit ? SOV.COLORS.crit : SOV.COLORS.slash, ctx.crit ? 10 : 5, 300, 240);
        this.scene.juice.shake(dirX || 1, dirY, ctx.crit ? 9 : 5);
        this.scene.stats.hits++;
        if (ctx.crit) {
            this.scene.stats.crits++;
            this.scene.juice.hitstop(SOV.HITSTOP_CRIT, 'crit');
        }
        const killed = e.hp <= 0;
        this.scene.events.emit('combat:hit', ctx, dmg);
        if (killed) this.kill(e, source, dirX, dirY);
        return { damage: dmg, crit: ctx.crit, killed };
    }

    /**
     * Environment damage (map hazards): flat `amount` (no player stats, no crit), shield blocks as
     * usual, knockback away from (fromX, fromY) and a stagger. Immune targets take nothing.
     * Returns the damage dealt.
     */
    environmentDamage(e, amount, fromX, fromY, knock = 0, staggerMs = 0, source = 'hazard') {
        if (!e.alive) return 0;
        const now = this.scene.simNow;
        if (now >= (e.immuneFrom || 0) && now < (e.immuneUntil || 0)) return 0;
        let dmg = amount;
        if (e.shield > 0) {
            e.shield = Math.max(0, e.shield - dmg);
            dmg *= 1 - SOV.SHIELD_BLOCK;
            if (e.shield <= 0) this.scene.enemies.dropShield(e, true);
        }
        e.hp -= dmg;
        e.lastHitAt = now;
        e.flashUntil = now + 60;
        let dx = e.x - fromX;
        let dy = e.y - fromY;
        if (Math.hypot(dx, dy) < 1) { dx = 0; dy = 1; } // dead centre: shoved south
        const len = Math.hypot(dx, dy);
        if (knock && !e.isBoss) { e.kbx += (dx / len) * knock * (e.kbMult || 1); e.kby += (dy / len) * knock * (e.kbMult || 1); }
        if (staggerMs && !e.isBoss) e.stunUntil = Math.max(e.stunUntil, now + staggerMs);
        if (e.hp <= 0) this.kill(e, source, dx, dy);
        return dmg;
    }

    /**
     * Score above the flat kill score, and Cyber Cores, for a kill. Phase 2 archetypes pay their own
     * score / cores, the Shielded Elite its 3 cores; elite modifiers x1.5. Clones pay a plain kill.
     */
    rewards(e) {
        if (e.isBoss || e.type === 'dummy') return { score: 0, cores: 0 };
        const def = SOV.ENEMIES[e.type];
        const mult = e.eliteMod ? SOV.ELITE_REWARD_MULT : 1;
        const score = e.isClone || !def ? SOV.SCORE.kill : def.score;
        const cores = e.isClone ? 0 : def ? def.cores : e.type === 'elite' ? SOV.CORES.elite : 0;
        return { score: Math.round(score * mult) - SOV.SCORE.kill, cores: Math.round(cores * mult) };
    }

    kill(e, source, dirX = 0, dirY = 0) {
        if (!e.alive) return;
        e.alive = false;
        const s = this.scene;
        const now = performance.now();
        const color = e.isBoss ? 0xffffff : enemyDef(e.type).color;
        s.splatter.splat(e.x, e.y, color, e.isBoss ? 4 : e.isMiniBoss ? 3 : e.type === 'elite' ? 2 : 1, Math.hypot(dirX, dirY) ? Math.atan2(dirY, dirX) : null);
        s.fx.burst(e.x, e.y, color, e.isBoss ? 40 : 14, e.isBoss ? 520 : 340, 460);
        s.juice.addEnergy(SOV.SLOWMO_KILL * this.player.stats.slowMoGainMult);
        s.combo.addKill(s.simNow);
        s.stats.kills++;
        if (e.type === 'elite') s.stats.elitesKilled++;
        if (e.isMiniBoss) s.stats.miniBossesKilled = (s.stats.miniBossesKilled || 0) + 1;
        const pay = this.rewards(e);
        s.stats.bonusScore = (s.stats.bonusScore || 0) + pay.score;
        if (this.player.dash) this.player.dash.kills++;
        s.audioSys.kill(this.killTimes.length + 1);
        // Multi-kill: 3+ kills inside 250 ms -> 50 ms hitstop (once per burst).
        this.killTimes.push(now);
        while (this.killTimes.length && this.killTimes[0] < now - SOV.MULTIKILL_WINDOW_MS) this.killTimes.shift();
        if (this.killTimes.length >= SOV.MULTIKILL_COUNT && now - this.lastMultiAt > SOV.MULTIKILL_WINDOW_MS) {
            this.lastMultiAt = now;
            s.juice.hitstop(SOV.HITSTOP_MULTIKILL, 'multikill');
        }
        s.enemies.onKilled(e, source); // a splitter splits before anyone hears of the kill
        s.events.emit('enemy:killed', {
            enemy: e, source, x: e.x, y: e.y, type: e.type, isBoss: e.isBoss, isMiniBoss: e.isMiniBoss,
            score: pay.score, cores: pay.cores, loud: e.isMiniBoss || e.type === 'elite',
        });
        s.enemies.remove(e);
    }

    slash(p, angle) {
        const s = this.scene;
        const range = p.stats.slashRange;
        s.fx.arc(p.x, p.y, angle, p.critReadyUntil > p.pNow ? SOV.COLORS.crit : SOV.COLORS.slash, range / SOV.SLASH_RANGE);
        s.audioSys.slash(p.critReadyUntil > p.pNow);
        const cx = Math.cos(angle);
        const cy = Math.sin(angle);
        let hits = 0;
        for (const e of [...s.enemies.list]) {
            const dx = e.x - p.x;
            const dy = e.y - p.y;
            const d = Math.hypot(dx, dy);
            if (d > range + e.r) continue;
            let diff = Math.atan2(dy, dx) - angle;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            if (Math.abs(diff) > ARC_HALF && d > e.r + p.r) continue;
            this.damageEnemy(e, p.stats.slashDamage, 'slash', dx || cx, dy || cy);
            hits++;
        }
        s.events.emit('player:slash', { hits, angle });
        return hits;
    }

    /** One frame of the Dash-Slash swept capsule (segment x0,y0 -> x1,y1). */
    dashSweep(p, d, x0, y0, x1, y1) {
        const half = p.dashWidth / 2;
        for (const e of [...this.scene.enemies.list]) {
            if (d.hit.has(e) || !e.alive) continue;
            const rr = half + e.r;
            if (segDist2(e.x, e.y, x0, y0, x1, y1) <= rr * rr) {
                d.hit.add(e);
                this.scene.stats.dashHits++;
                this.damageEnemy(e, p.stats.dashDamage, 'dash', d.dx, d.dy);
            }
        }
    }

    /** Contacts and orbs (sim frame). */
    update() {
        const s = this.scene;
        const p = this.player;
        if (p.dead) return;
        const parrying = p.parrying;
        for (const e of s.enemies.list) {
            if (!e.alive || e.type === 'dummy') continue;
            const rr = e.r + p.r;
            const dx = p.x - e.x;
            const dy = p.y - e.y;
            if (dx * dx + dy * dy > rr * rr) continue;
            if (parrying && !e.isBoss) {
                e.stunUntil = s.simNow + SOV.PARRY_STUN_MS;
                e.kbx -= dx * 4;
                e.kby -= dy * 4;
                p.onParry();
            } else if (s.simNow >= e.stunUntil && s.simNow >= (e.recoverUntil || 0)) {
                const dmg = e.isBoss ? SOV.CONTACT_DAMAGE * 2 : e.contactDmg ?? SOV.CONTACT_DAMAGE;
                if (p.takeDamage(dmg, e.x, e.y)) s.enemies.onContactHit(e);
            }
        }
        for (const o of s.projectiles.list) {
            if (o.life <= 0) continue;
            if (o.owner === 'enemy') {
                const dx = p.x - o.x;
                const dy = p.y - o.y;
                const d2 = dx * dx + dy * dy;
                if (parrying && d2 <= (SOV.PARRY_RADIUS + o.r) ** 2) {
                    s.projectiles.reflect(o);
                    s.audioSys.reflect();
                    s.events.emit('projectile:reflected', o);
                    p.onParry();
                } else if (d2 <= (p.r + o.r - 3) ** 2 && p.takeDamage(o.damage, o.x, o.y)) {
                    s.projectiles.kill(o);
                }
            } else {
                for (const e of [...s.enemies.list]) {
                    if (!e.alive || (o.hitSet && o.hitSet.has(e))) continue;
                    if ((e.x - o.x) ** 2 + (e.y - o.y) ** 2 > (e.r + o.r) ** 2) continue;
                    (o.hitSet ||= new Set()).add(e);
                    this.damageEnemy(e, o.damage * 2, 'projectile', o.vx, o.vy);
                    if (typeof o.pierce === 'number') {
                        if (o.pierce > 0) o.pierce--;
                        else { s.projectiles.kill(o); break; }
                    } else if (!o.pierce) { s.projectiles.kill(o); break; }
                }
            }
        }
    }
}
