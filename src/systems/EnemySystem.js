// Enemies from the 'enemies' pool. Archetypes (data/sovereign.js ENEMY_TYPES and ENEMIES):
//   rusher   — fast melee, chases and touches (contact damage)
//   shooter  — keeps ~330 px away, telegraphs (glow) then fires an orb
//   elite    — Shielded Elite: 2.5x HP + 50 shield armor (blocks 50% until broken)
//   dummy    — static target (feel test)
//   stalker  — 500 ms shimmer (immune for its last 150 ms), blinks to the player's flank or rear,
//              200 ms strike, 200 ms recovery, 2.5 s cooldown
//   sniper   — strafes 400-600 px out, 800 ms charge with a visible sightline (aim locks for the
//              last 400 ms), a 22 dmg rail that pierces one target, 1.2 s recovery
//   swarm    — packs of 4-6: 250 ms twitch, 100 px dart lunge, 150 ms recovery
//   brute    — mini-boss (3 slots): 900 ms windup, a 280 px ground ring expanding over 400 ms
//              (18 dmg, 220 knockback, 200 ms shake), 800 ms recovery, 4 s cooldown
//   splitter — mini-boss (3 slots): quick melee with 300 ms recovery; dies into 2 mini-clones
//              (120 HP, 0.75x, half damage, 200 ms immunity) that can never split again
// Named wave 3 mini-bosses (Part 2, own textures, frame f1 while attacking):
//   overclocked_enforcer — 600 ms aim line, a 460 px dash (16 dmg on contact), leaves an electric
//              trail (8 dmg, 2.6 s) to the dash start and, near one, to a steam vent
//   lantern_warden — keeps 320 px, warned amber orbs; channels 1.6 s on the nearest map hazard spot
//              and fires it unless 40 damage interrupts the channel (then staggers 0.9 s)
//   rootbound_tengu — marks the player's spot (750 ms), dives in 300 ms (14 dmg in 80 px) and
//              spawns 3 small root eruptions around the impact, then 1 s of recovery
// Elite modifiers (spawn extra.elite): swift, armored, shielded (30% max-HP shield that comes back
// after 5 s without taking a hit). Bosses use the same entity fields (BossDirector drives them).
// Pool slots: every enemy costs poolCost (mini-bosses 3) and spawn() refuses past POOL_CAPS.enemies.
// All randomness comes from scene.rng (seeded per run, see Rng.js).
import { SOV, enemyDef, enemyBaseSpeed, waveHpMult, waveSpeedMult } from '../data/sovereign.js';
import { animKey } from '../anim/Animations.js';
import { minibossTexture } from './MapArt.js';

// Pixel-art animation per archetype (PixelArtFactory); bosses pass their own via extra.anim.
const ANIM = {
    rusher: 'enemy-rusher-scuttle', shooter: 'enemy-shooter-hover', elite: 'enemy-shielded-walk',
    stalker: 'enemy-stalker-walk', sniper: 'enemy-sniper-walk', swarm: 'enemy-swarm-skitter',
    brute: 'enemy-brute-walk', splitter: 'enemy-splitter-walk',
};
/** Kill sources that never split a splitter (the wave or the boss is already over). */
const NO_SPLIT = new Set(['waveClear', 'bossDeath']);
const MELEE = new Set(['stalker', 'swarm', 'splitter']);

/** Distance from (px, py) to the segment (x0, y0)-(x1, y1). */
function segDist(px, py, x0, y0, x1, y1) {
    const vx = x1 - x0;
    const vy = y1 - y0;
    const l2 = vx * vx + vy * vy || 1;
    const t = Math.max(0, Math.min(1, ((px - x0) * vx + (py - y0) * vy) / l2));
    return Math.hypot(x0 + vx * t - px, y0 + vy * t - py);
}

export class EnemySystem {
    constructor(scene, pools) {
        this.scene = scene;
        this.pools = pools;
        this.list = [];
        this.hazards = [];          // brute slam rings (cleared on every wave transition)
        this.uidSeq = 0;
        this.vx = 0;                // steering scratch (no per-frame allocation)
        this.vy = 0;
        this.g = scene.add.graphics().setDepth(5);
    }

    get count() { return this.list.length; }

    /** Enemy pool slots in use: live enemies x poolCost (mini-bosses 3). */
    get slots() {
        let n = 0;
        for (const e of this.list) if (e.alive) n += e.poolCost;
        return n;
    }

    /** True when `cost` more slots fit under `cap` (default the hard pool cap). */
    canFit(cost, cap = SOV.POOL_CAPS.enemies) { return this.slots + cost <= cap; }

    rand() { return this.scene.rng(); }

    spawn(type, x, y, wave = 1, extra = {}) {
        const def = enemyDef(type);
        const cost = extra.poolCost ?? def.poolCost ?? 1;
        if (this.list.length >= SOV.POOL_CAPS.enemies || !this.canFit(cost)) return null;
        const anim = extra.anim || ANIM[type];
        const tex = def.named ? minibossTexture(this.scene, type) : null; // named mini-bosses: own 2-frame texture
        const e = this.pools.get('enemies', anim || tex || 'sov_dummy', x, y);
        if (!e) return null;
        if (tex) e.setFrame('f0');
        const now = this.scene.simNow;
        const phase2 = !!SOV.ENEMIES[type];
        const mod = extra.elite ? SOV.ELITES[extra.elite] : null;
        const isClone = !!extra.isClone;
        const scale = extra.scale ?? 1;
        let hp = extra.hp ?? (phase2 ? def.hp : SOV.BASE_ENEMY_HP * def.hpMult) * (type === 'dummy' ? 1 : waveHpMult(wave));
        if (mod && mod.hpMult && extra.hp === undefined) hp *= mod.hpMult;
        const dmgMult = extra.dmgMult ?? 1;
        Object.assign(e, {
            uid: ++this.uidSeq, type, wave, alive: true, hp, maxHp: hp,
            shield: extra.shield ?? def.shield ?? 0,
            r: extra.r ?? def.radius * scale,
            speed: enemyBaseSpeed(type) * waveSpeedMult(wave) * (mod ? mod.speedMult || 1 : 1),
            kbx: 0, kby: 0, stunUntil: 0, contactAt: 0,
            nextShot: now + 800 + this.rand() * (def.fireMs || 0),
            telegraphUntil: 0, isBoss: !!extra.isBoss, flashUntil: 0, warnUntil: 0,
            poolCost: cost, isMiniBoss: !!def.miniBoss && !isClone && !extra.isBoss, kbMult: isClone ? 1 : def.kbMult || 1,
            canSplit: !!def.clone && !isClone, isClone, parentUid: extra.parentUid || 0, clones: [],
            immuneFrom: 0, immuneUntil: extra.immuneMs ? now + extra.immuneMs : 0,
            dmgMult, contactDmg: (MELEE.has(type) ? def.damage : SOV.CONTACT_DAMAGE) * dmgMult,
            eliteMod: mod ? extra.elite : null, lastHitAt: -Infinity,
            ai: 'move', aiUntil: 0, readyAt: now + 400 + this.rand() * 900, recoverUntil: 0,
            dirX: 0, dirY: 0, strafeDir: this.rand() < 0.5 ? -1 : 1, strafeFlipAt: now + (def.strafeMs || 0),
        });
        if (mod && mod.shieldFrac) e.shield = Math.max(e.shield, e.maxHp * mod.shieldFrac);
        e.maxShield = e.shield;
        const curse = this.scene.shrines && this.scene.shrines.curse;
        if (curse && curse.onSpawn) curse.onSpawn(e);
        e.setDepth(extra.isBoss ? 12 : e.isMiniBoss ? 11 : 10).setScale(anim || tex ? 2 * scale : 1).setAlpha(1).setFlipX(false);
        if (anim) e.play({ key: animKey(anim), startFrame: Math.floor(this.rand() * 3) });
        if (type === 'elite' || e.eliteMod === 'shielded') this.addShield(e);
        this.list.push(e);
        return e;
    }

    /** A pack of `count` (clamped to the type's packMin..packMax) around (x, y); elites[i] per member. */
    spawnPack(type, x, y, wave = 1, count = 0, elites = []) {
        const def = enemyDef(type);
        const n = def.packMin ? Math.max(def.packMin, Math.min(def.packMax, count || def.packMin)) : Math.max(1, count);
        const out = [];
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2;
            const e = this.spawn(type, x + Math.cos(a) * 20, y + Math.sin(a) * 20, wave, { elite: elites[i] || undefined });
            if (!e) break;
            out.push(e);
        }
        return out;
    }

    /** CombatSystem.kill calls this before the 'enemy:killed' event: a splitter splits here. */
    onKilled(e, source) {
        if (!e.canSplit || NO_SPLIT.has(source)) return [];
        const c = SOV.ENEMIES[e.type].clone;
        e.clones = [];
        for (let i = 0; i < c.count; i++) {
            const a = (i / c.count) * Math.PI * 2 + this.rand() * Math.PI;
            const clone = this.spawn(e.type, e.x + Math.cos(a) * e.r, e.y + Math.sin(a) * e.r, e.wave, {
                hp: c.hp * waveHpMult(e.wave), scale: c.scale, dmgMult: c.dmgMult, immuneMs: c.immuneMs,
                isClone: true, parentUid: e.uid, poolCost: 1,
            });
            if (clone) e.clones.push(clone);
        }
        this.scene.events.emit('enemy:split', { parent: e, clones: e.clones });
        return e.clones;
    }

    /** Live clones a splitter spawned on death ([] for anything else, clones included). */
    getClonesFor(e) {
        return e && e.clones ? e.clones.filter((c) => c.alive && c.parentUid === e.uid) : [];
    }

    /** Immune to damage right now (stalker's shimmer tail, post-split clones). */
    isImmune(e, now = this.scene.simNow) { return now >= e.immuneFrom && now < e.immuneUntil; }

    /** A melee contact landed on the player (CombatSystem): the splitter backs off briefly. */
    onContactHit(e) {
        if (e.type === 'splitter') e.recoverUntil = this.scene.simNow + SOV.ENEMIES.splitter.recoveryMs;
    }

    remove(e) {
        e.alive = false;
        e.anims.stop();
        this.dropShield(e, false);
        const i = this.list.indexOf(e);
        if (i >= 0) this.list.splice(i, 1);
        this.pools.release('enemies', e);
    }

    addShield(e) {
        if (e.shieldImg) return;
        e.shieldImg = this.scene.add.sprite(e.x, e.y, 'enemy-shielded-shield').setScale(Math.max(1.2, e.r / 10)).setDepth(11)
            .play(animKey('enemy-shielded-shield'));
    }

    /** Removes the hex shield overlay; `broken` plays the break flash first. */
    dropShield(e, broken) {
        const img = e.shieldImg;
        if (!img) return;
        e.shieldImg = null;
        if (!broken) { img.destroy(); return; }
        img.play(animKey('enemy-shielded-break'));
        img.once('animationcomplete', () => img.destroy());
    }

    clear() {
        for (const e of [...this.list]) this.remove(e);
        this.clearHazards();
    }

    clearHazards() {
        this.hazards.length = 0;
        this.g.clear();
    }

    nearest(x, y, maxDist = Infinity, skip = null) {
        let best = null;
        let bd = maxDist * maxDist;
        for (const e of this.list) {
            if (e === skip || !e.alive) continue;
            const d = (e.x - x) ** 2 + (e.y - y) ** 2;
            if (d < bd) { bd = d; best = e; }
        }
        return best;
    }

    /** Plays `name` (an ANIM-style texture key) unless it already plays. */
    anim(e, name) {
        const key = animKey(name);
        if (e.anims.currentAnim && e.anims.currentAnim.key !== key) e.play(key);
    }

    /** Back to plain movement (a stun cancels windups, charges and lunges). */
    resetAi(e) {
        e.ai = 'move';
        e.telegraphUntil = 0;
        if (ANIM[e.type]) this.anim(e, ANIM[e.type]);
        if (SOV.ENEMIES[e.type] && SOV.ENEMIES[e.type].named) e.setFrame('f0');
    }

    /** dt: sim seconds; now: sim ms; target: what enemies chase (the player, or the decoy). */
    update(dt, now, target) {
        const list = this.list;
        const p = this.scene.player;
        const map = this.scene.map && this.scene.map.solids.length ? this.scene.map : null;
        for (const e of list) {
            if (!e.alive) continue;
            if (e.type === 'dummy') {
                if (now < e.flashUntil) e.setTintFill(0xffffff); else e.clearTint();
                continue;
            }
            const stunned = now < e.stunUntil;
            this.vx = 0;
            this.vy = 0;
            const dx = target.x - e.x;
            const dy = target.y - e.y;
            const dist = Math.hypot(dx, dy) || 1;
            if (stunned) {
                if (e.ai !== 'move') this.resetAi(e);
            } else if (!e.isBoss && e.speed > 0) {
                this.steer(e, now, dx / dist, dy / dist, dist, target, p);
                if (e.ai === 'move' || e.ai === 'charge') e.setFlipX(dx < 0);
            }
            // Soft separation so hordes spread instead of stacking.
            let vx = this.vx;
            let vy = this.vy;
            for (const o of list) {
                if (o === e) continue;
                const sx = e.x - o.x;
                const sy = e.y - o.y;
                const min = e.r + o.r;
                const d2 = sx * sx + sy * sy;
                if (d2 > 0 && d2 < min * min) {
                    const d = Math.sqrt(d2);
                    const push = ((min - d) / d) * 0.5;
                    vx += sx * push * 12;
                    vy += sy * push * 12;
                }
            }
            e.x += (vx + e.kbx) * dt;
            e.y += (vy + e.kby) * dt;
            const kd = Math.pow(0.002, dt);
            e.kbx *= kd;
            e.kby *= kd;
            e.x = Math.max(e.r, Math.min(SOV.WORLD_W - e.r, e.x));
            e.y = Math.max(e.r, Math.min(SOV.WORLD_H - e.r, e.y));
            if (map) { const q = map.collide(e.x, e.y, e.r); if (q.hit) { e.x = q.x; e.y = q.y; } } // landmarks block
            if (e.eliteMod === 'shielded') this.regenShield(e, now);
            if (e.shieldImg) e.shieldImg.setPosition(e.x, e.y);
            this.tint(e, now, stunned);
        }
        this.updateHazards(dt, p);
        this.draw(now);
    }

    tint(e, now, stunned) {
        if (e.type === 'stalker') e.setAlpha(e.ai === 'shimmer' ? 0.45 + 0.4 * Math.abs(Math.sin(now / 40)) : 1);
        if (now < e.flashUntil || now < e.warnUntil) e.setTintFill(0xffffff);
        else if (stunned) e.setTint(0x7a8496);
        else if ((e.type === 'shooter' || e.type === 'sniper') && now < e.telegraphUntil) {
            // Aim line all telegraph long (ArenaRenderer), white flash for its last 150 ms.
            if (e.telegraphUntil - now < 150) e.setTintFill(0xffffff); else e.setTint(0xff99ff);
        } else if (this.isImmune(e, now)) e.setTint(0x9fffe0);
        else e.clearTint();
    }

    regenShield(e, now) {
        if (e.shield >= e.maxShield || now - e.lastHitAt < SOV.ELITES.shielded.regenMs) return;
        e.shield = e.maxShield;
        this.addShield(e);
    }

    // ----- Per-archetype steering (writes this.vx / this.vy) -----

    steer(e, now, ux, uy, dist, target, p) {
        switch (e.type) {
            case 'shooter': {
                const range = SOV.ENEMY_TYPES.shooter.range;
                const dir = dist > range + 40 ? 1 : dist < range - 60 ? -1 : 0;
                this.vx = ux * e.speed * dir;
                this.vy = uy * e.speed * dir;
                this.shooterFire(e, now, ux, uy, dist);
                return;
            }
            case 'stalker': return this.stalker(e, now, ux, uy, dist, target, p);
            case 'sniper': return this.sniper(e, now, ux, uy, dist);
            case 'swarm': return this.swarm(e, now, ux, uy, dist);
            case 'brute': return this.brute(e, now, ux, uy, dist);
            case 'overclocked_enforcer': return this.enforcer(e, now, ux, uy, dist, p);
            case 'lantern_warden': return this.warden(e, now, ux, uy, dist);
            case 'rootbound_tengu': return this.tengu(e, now, ux, uy, dist, p);
            case 'splitter':
                if (now >= e.recoverUntil) { this.vx = ux * e.speed; this.vy = uy * e.speed; }
                return;
            default:
                this.vx = ux * e.speed;
                this.vy = uy * e.speed;
                if (e.type === 'rusher') {
                    const lunge = dist < 110;
                    const want = animKey(lunge ? 'enemy-rusher-lunge' : 'enemy-rusher-scuttle');
                    if (e.anims.currentAnim && e.anims.currentAnim.key !== want) {
                        e.play(want);
                        if (lunge) e.warnUntil = now + 150; // white telegraph flash as the lunge starts
                    }
                }
        }
    }

    stalker(e, now, ux, uy, dist, target, p) {
        const D = SOV.ENEMIES.stalker;
        if (e.ai === 'move') {
            this.vx = ux * e.speed;
            this.vy = uy * e.speed;
            if (dist <= D.blinkDist && now >= e.readyAt) {
                e.ai = 'shimmer';
                e.aiUntil = now + D.telegraphMs;
                e.immuneFrom = e.aiUntil - D.invulnTailMs;
                e.immuneUntil = e.aiUntil;
                this.anim(e, 'enemy-stalker-shimmer');
                this.scene.audioSys.telegraph();
            }
        } else if (e.ai === 'shimmer') {
            if (now < e.aiUntil) return;
            // Blink to the rear (half the time) or a flank of what it hunts.
            const face = p && target === p ? p.aim : Math.atan2(-uy, -ux);
            const roll = this.rand();
            const a = face + Math.PI + (roll < 0.5 ? 0 : roll < 0.75 ? Math.PI / 2 : -Math.PI / 2);
            const reach = e.r + (target.r || SOV.PLAYER_RADIUS) + 4;
            this.scene.fx.ring(e.x, e.y, D.color, 0.6, 160);
            e.x = Math.max(e.r, Math.min(SOV.WORLD_W - e.r, target.x + Math.cos(a) * reach));
            e.y = Math.max(e.r, Math.min(SOV.WORLD_H - e.r, target.y + Math.sin(a) * reach));
            e.setFlipX(target.x < e.x);
            e.ai = 'attack';
            e.aiUntil = now + D.attackMs;
            this.anim(e, 'enemy-stalker-strike');
        } else if (e.ai === 'attack') {
            if (now < e.aiUntil) return;
            if (p && !p.dead && Math.hypot(p.x - e.x, p.y - e.y) <= e.r + p.r + 16) p.takeDamage(D.damage * e.dmgMult, e.x, e.y);
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.cooldownMs;
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    sniper(e, now, ux, uy, dist) {
        const D = SOV.ENEMIES.sniper;
        if (e.ai === 'move') {
            // Hold the 400-600 px band and strafe across the line of fire.
            const dir = dist > D.rangeMax ? 1 : dist < D.rangeMin ? -1 : 0;
            if (now >= e.strafeFlipAt) { e.strafeDir = -e.strafeDir; e.strafeFlipAt = now + D.strafeMs; }
            this.vx = (ux * dir - uy * e.strafeDir * 0.8) * e.speed;
            this.vy = (uy * dir + ux * e.strafeDir * 0.8) * e.speed;
            if (now >= e.readyAt && dist <= D.rangeMax + 120) {
                e.ai = 'charge';
                e.aiUntil = now + D.chargeMs;
                e.telegraphUntil = e.aiUntil;
                e.dirX = ux;
                e.dirY = uy;
                this.anim(e, 'enemy-sniper-charge');
                this.scene.audioSys.telegraph();
            }
        } else if (e.ai === 'charge') {
            // Tracks the target until the last 400 ms, then the sightline locks (always visible >= 400 ms).
            if (e.aiUntil - now > D.sightlineMinMs) { e.dirX = ux; e.dirY = uy; }
            if (now < e.aiUntil) return;
            this.scene.projectiles.fire(e.x + e.dirX * e.r, e.y + e.dirY * e.r, e.dirX * D.railSpeed, e.dirY * D.railSpeed, {
                damage: D.damage * e.dmgMult, pierce: D.pierce, tint: D.color, r: 6, scale: 1.6, life: 1500,
            });
            this.scene.audioSys.shoot();
            e.telegraphUntil = 0;
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.recoveryMs + D.strafeMs;
            this.anim(e, 'enemy-sniper-walk');
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    swarm(e, now, ux, uy, dist) {
        const D = SOV.ENEMIES.swarm;
        if (e.ai === 'move') {
            this.vx = ux * e.speed;
            this.vy = uy * e.speed;
            if (dist <= D.triggerRange && now >= e.readyAt) {
                e.ai = 'twitch';
                e.aiUntil = now + D.telegraphMs;
                e.warnUntil = e.aiUntil;
                e.dirX = ux;
                e.dirY = uy;
            }
        } else if (e.ai === 'twitch') {
            if (now < e.aiUntil) return;
            e.ai = 'lunge';
            e.aiUntil = now + D.lungeMs;
            this.anim(e, 'enemy-swarm-lunge');
        } else if (e.ai === 'lunge') {
            const v = D.lungeDist / (D.lungeMs / 1000);
            this.vx = e.dirX * v;
            this.vy = e.dirY * v;
            if (now < e.aiUntil) return;
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.recoveryMs + D.cooldownMs;
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    brute(e, now, ux, uy, dist) {
        const D = SOV.ENEMIES.brute;
        if (e.ai === 'move') {
            this.vx = ux * e.speed;
            this.vy = uy * e.speed;
            if (dist <= D.triggerRange && now >= e.readyAt) {
                e.ai = 'windup';
                e.aiUntil = now + D.windupMs;
                e.telegraphUntil = e.aiUntil;
                this.anim(e, 'enemy-brute-slam');
                this.scene.audioSys.telegraph();
            }
        } else if (e.ai === 'windup') {
            if (now < e.aiUntil) return;
            this.hazards.push({
                kind: 'slam', x: e.x, y: e.y, r: 0, prevR: 0, maxR: D.slamRadius, t: 0, ms: D.slamExpandMs,
                damage: D.damage * e.dmgMult, knockback: D.knockback, hit: false, owner: e.uid,
            });
            this.scene.juice.rumble(D.shakeMs, 0.008);
            e.telegraphUntil = 0;
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.cooldownMs;
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    // ----- Named mini-bosses (Part 2) -----

    enforcer(e, now, ux, uy, dist, p) {
        const D = SOV.ENEMIES.overclocked_enforcer;
        if (e.ai === 'move') {
            this.vx = ux * e.speed;
            this.vy = uy * e.speed;
            if (dist <= D.triggerRange && now >= e.readyAt) {
                e.ai = 'aim';
                e.aiUntil = now + D.telegraphMs;
                e.telegraphUntil = e.aiUntil;
                e.dirX = ux;
                e.dirY = uy;
                e.setFrame('f1');
                this.scene.audioSys.telegraph();
            }
        } else if (e.ai === 'aim') {
            if (now < e.aiUntil) return;
            e.ai = 'dash';
            e.aiUntil = now + D.dashMs;
            e.dashX0 = e.x;
            e.dashY0 = e.y;
            e.dashHit = false;
            e.telegraphUntil = 0;
        } else if (e.ai === 'dash') {
            const v = D.dashDist / (D.dashMs / 1000);
            this.vx = e.dirX * v;
            this.vy = e.dirY * v;
            if (!e.dashHit && p && !p.dead && Math.hypot(p.x - e.x, p.y - e.y) <= e.r + p.r + 6) {
                e.dashHit = true;
                p.takeDamage(D.damage * e.dmgMult, e.x, e.y);
            }
            this.scene.fx.afterimage(e.x, e.y, e, D.color);
            if (now < e.aiUntil) return;
            this.addTrail(e.dashX0, e.dashY0, e.x, e.y, D);
            // Electric line on to the nearest steam vent, when one is close (rooftop vents).
            const map = this.scene.map;
            const vent = map ? map.hazards.filter((h) => h.kind === 'steam_vent' && !h.temp)
                .sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0] : null;
            if (vent && Math.hypot(vent.x - e.x, vent.y - e.y) <= D.ventLinkRange) this.addTrail(e.x, e.y, vent.x, vent.y, D);
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.cooldownMs;
            e.setFrame('f0');
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    addTrail(x0, y0, x1, y1, D) {
        this.hazards.push({ kind: 'trail', x0, y0, x1, y1, w: D.trailWidth, t: 0, ms: D.trailMs, damage: D.trailDamage, hit: false });
    }

    warden(e, now, ux, uy, dist) {
        const D = SOV.ENEMIES.lantern_warden;
        const s = this.scene;
        if (e.ai === 'move') {
            const dir = dist > D.keepRange + 40 ? 1 : dist < D.keepRange - 60 ? -1 : 0;
            this.vx = ux * e.speed * dir;
            this.vy = uy * e.speed * dir;
            if (!e.orbAt) e.orbAt = now + D.orbMs;
            if (now >= e.orbAt - D.orbWarnMs) e.warnUntil = e.orbAt;
            if (now >= e.orbAt) {
                e.orbAt = now + D.orbMs;
                s.projectiles.fire(e.x + ux * e.r, e.y + uy * e.r, ux * D.orbSpeed, uy * D.orbSpeed, { tint: D.color });
                s.audioSys.shoot();
            }
            const map = s.map;
            if (now >= e.readyAt && map) {
                const spot = map.hazards.filter((h) => !h.temp && Math.hypot(h.x - e.x, h.y - e.y) <= D.channelRange)
                    .sort((a, b) => Math.hypot(a.x - e.x, a.y - e.y) - Math.hypot(b.x - e.x, b.y - e.y))[0];
                if (spot) {
                    e.ai = 'channel';
                    e.aiUntil = now + D.channelMs;
                    e.telegraphUntil = e.aiUntil;
                    e.channelSpot = spot;
                    e.channelHp = e.hp;
                    e.setFrame('f1');
                    s.audioSys.telegraph();
                }
            }
        } else if (e.ai === 'channel') {
            if (e.channelHp - e.hp >= D.interruptDamage) {
                // Interrupted: the flare fizzles and the Warden reels.
                e.ai = 'recover';
                e.aiUntil = now + D.staggerMs;
                e.stunUntil = now + D.staggerMs;
                e.readyAt = now + D.cooldownMs;
                e.telegraphUntil = 0;
                e.interrupted = (e.interrupted || 0) + 1;
                s.fx.ring(e.x, e.y, D.color, 0.8, 200);
                e.setFrame('f0');
                return;
            }
            if (now < e.aiUntil) return;
            if (s.map) s.map.triggerHazards(now, (h) => h === e.channelSpot);
            e.flaresTriggered = (e.flaresTriggered || 0) + 1;
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.cooldownMs;
            e.telegraphUntil = 0;
            e.setFrame('f0');
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    tengu(e, now, ux, uy, dist, p) {
        const D = SOV.ENEMIES.rootbound_tengu;
        const s = this.scene;
        if (e.ai === 'move') {
            // Circles in while closing.
            this.vx = (ux * 0.8 - uy * 0.6) * e.speed;
            this.vy = (uy * 0.8 + ux * 0.6) * e.speed;
            if (dist <= D.triggerRange && now >= e.readyAt && p) {
                e.ai = 'mark';
                e.aiUntil = now + D.markMs;
                e.telegraphUntil = e.aiUntil;
                e.markX = p.x;
                e.markY = p.y;
                e.setFrame('f1');
                s.audioSys.telegraph();
            }
        } else if (e.ai === 'mark') {
            if (now < e.aiUntil) return;
            e.ai = 'dive';
            e.aiUntil = now + D.diveMs;
            e.diveX0 = e.x;
            e.diveY0 = e.y;
            e.telegraphUntil = 0;
        } else if (e.ai === 'dive') {
            const t = Math.min(1, 1 - (e.aiUntil - now) / D.diveMs);
            e.x = e.diveX0 + (e.markX - e.diveX0) * t;
            e.y = e.diveY0 + (e.markY - e.diveY0) * t;
            if (t < 1) return;
            if (p && !p.dead && Math.hypot(p.x - e.x, p.y - e.y) <= D.impactRadius + p.r) p.takeDamage(D.damage * e.dmgMult, e.x, e.y);
            s.fx.ring(e.x, e.y, D.color, 1, 220);
            s.juice.rumble(150, 0.006);
            if (s.map) {
                const a0 = this.rand() * Math.PI * 2;
                for (let i = 0; i < D.eruptions; i++) {
                    const a = a0 + (i / D.eruptions) * Math.PI * 2;
                    s.map.addTempHazard({
                        kind: 'root_eruption', label: 'Tengu roots', x: e.x + Math.cos(a) * D.eruptionRing, y: e.y + Math.sin(a) * D.eruptionRing,
                        radius: D.eruptionRadius, telegraphMs: D.eruptionTelegraphMs, activeMs: D.eruptionActiveMs, damage: D.eruptionDamage,
                        slow: D.slow, slowMs: D.slowMs,
                    }, now);
                }
            }
            e.dives = (e.dives || 0) + 1;
            e.ai = 'recover';
            e.aiUntil = now + D.recoveryMs;
            e.readyAt = now + D.cooldownMs;
            e.setFrame('f0');
        } else if (now >= e.aiUntil) this.resetAi(e);
    }

    /** Slam rings grow 0 -> maxR over ms and hit the player once as the front crosses them; trails hurt on touch. */
    updateHazards(dt, p) {
        let k = 0;
        for (const h of this.hazards) {
            h.t += dt * 1000;
            if (h.kind === 'trail') {
                if (!h.hit && p && !p.dead && segDist(p.x, p.y, h.x0, h.y0, h.x1, h.y1) <= h.w / 2 + p.r) {
                    h.hit = true;
                    p.takeDamage(h.damage, (h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2);
                }
                if (h.t < h.ms) this.hazards[k++] = h;
                continue;
            }
            h.prevR = h.r;
            h.r = h.maxR * Math.min(1, h.t / h.ms);
            if (!h.hit && p && !p.dead) {
                const d = Math.hypot(p.x - h.x, p.y - h.y);
                if (d - p.r <= h.r && d + p.r >= h.prevR) {
                    h.hit = true;
                    if (p.takeDamage(h.damage, h.x, h.y) && p.knock) p.knock((p.x - h.x) / (d || 1), (p.y - h.y) / (d || 1), h.knockback);
                }
            }
            if (h.t < h.ms + 120) this.hazards[k++] = h;
        }
        this.hazards.length = k;
    }

    /** Slam windups and rings, elite marks, mini-boss HP bars. */
    draw(now) {
        const g = this.g;
        g.clear();
        for (const e of this.list) {
            if (!e.alive) continue;
            if (e.type === 'brute' && e.ai === 'windup') {
                const t = 1 - (e.aiUntil - now) / SOV.ENEMIES.brute.windupMs;
                const R = SOV.ENEMIES.brute.slamRadius;
                g.fillStyle(0xff3355, 0.08 + 0.12 * t).fillCircle(e.x, e.y, R * t);
                g.lineStyle(2, 0xff3355, 0.35 + 0.5 * t).strokeCircle(e.x, e.y, R);
            }
            if (e.eliteMod && e.eliteMod !== 'shielded') {
                g.lineStyle(2, SOV.ELITES[e.eliteMod].color, 0.8).strokeCircle(e.x, e.y, e.r + 4);
            }
            if (e.isMiniBoss) {
                const w = 64;
                const y = e.y - e.r - 22;
                g.fillStyle(0x05070b, 0.8).fillRect(e.x - w / 2 - 1, y - 1, w + 2, 6);
                g.fillStyle(enemyDef(e.type).color, 1).fillRect(e.x - w / 2, y, w * Math.max(0, e.hp / e.maxHp), 4);
            }
        }
        for (const e of this.list) {
            if (!e.alive || !e.telegraphUntil || now >= e.telegraphUntil) continue;
            if (e.type === 'overclocked_enforcer' && e.ai === 'aim') {
                const D = SOV.ENEMIES.overclocked_enforcer;
                g.lineStyle(D.trailWidth, D.color, 0.18 + 0.3 * Math.abs(Math.sin(now / 60))).lineBetween(e.x, e.y, e.x + e.dirX * D.dashDist, e.y + e.dirY * D.dashDist);
            } else if (e.type === 'rootbound_tengu' && e.ai === 'mark') {
                const D = SOV.ENEMIES.rootbound_tengu;
                const t = 1 - (e.aiUntil - now) / D.markMs;
                g.fillStyle(0xff3355, 0.1 + 0.2 * t).fillCircle(e.markX, e.markY, D.impactRadius * t);
                g.lineStyle(2, 0xff3355, 0.8).strokeCircle(e.markX, e.markY, D.impactRadius);
            } else if (e.type === 'lantern_warden' && e.ai === 'channel' && e.channelSpot) {
                const c = e.channelSpot;
                g.lineStyle(3, SOV.ENEMIES.lantern_warden.color, 0.5 + 0.4 * Math.abs(Math.sin(now / 80))).lineBetween(e.x, e.y, c.x, c.y);
                g.lineStyle(2, SOV.ENEMIES.lantern_warden.color, 0.8).strokeCircle(c.x, c.y, 24 + 8 * Math.sin(now / 90));
            }
        }
        for (const h of this.hazards) {
            const f = Math.min(1, h.t / h.ms);
            if (h.kind === 'trail') {
                const flick = 0.55 + 0.45 * Math.abs(Math.sin(h.t / 37));
                g.lineStyle(h.w, 0x5ef2ff, 0.25 * (1 - f) * flick).lineBetween(h.x0, h.y0, h.x1, h.y1);
                g.lineStyle(2, 0xe8fdff, 0.9 * (1 - f) * flick).lineBetween(h.x0, h.y0, h.x1, h.y1);
                continue;
            }
            g.lineStyle(6 * (1 - f) + 2, 0xff3355, 1 - f * 0.6).strokeCircle(h.x, h.y, h.r);
            g.lineStyle(2, 0xffe14a, 0.8 * (1 - f)).strokeCircle(h.x, h.y, Math.max(0, h.r - 8));
        }
    }

    shooterFire(e, now, ux, uy, dist) {
        const def = SOV.ENEMY_TYPES.shooter;
        if (dist > 700) return;
        if (!e.telegraphUntil && now >= e.nextShot - def.telegraphMs) {
            e.telegraphUntil = e.nextShot;
            this.scene.audioSys.telegraph();
        }
        if (now >= e.nextShot) {
            e.telegraphUntil = 0;
            e.nextShot = now + def.fireMs;
            this.scene.projectiles.fire(e.x + ux * e.r, e.y + uy * e.r, ux * def.projSpeed, uy * def.projSpeed);
            e.play(animKey('enemy-shooter-fire')).chain(animKey('enemy-shooter-hover'));
            this.scene.audioSys.shoot();
        }
    }
}
