// Enemies from the 'enemies' pool. Archetypes (data/sovereign.js ENEMY_TYPES):
//   rusher  — fast melee, chases and touches (contact damage)
//   shooter — keeps ~330 px away, telegraphs (glow) then fires an orb
//   elite   — Shielded Elite: 2.5x HP + 50 shield armor (blocks 50% until broken)
//   dummy   — static target (feel test)
// Bosses use the same entity fields (BossDirector drives their attacks).
import { SOV, waveHpMult, waveSpeedMult } from '../data/sovereign.js';
import { animKey } from '../anim/Animations.js';

// Pixel-art animation per archetype (PixelArtFactory); bosses pass their own via extra.anim.
const ANIM = { rusher: 'enemy-rusher-scuttle', shooter: 'enemy-shooter-hover', elite: 'enemy-shielded-walk' };

export class EnemySystem {
    constructor(scene, pools) {
        this.scene = scene;
        this.pools = pools;
        this.list = [];
    }

    get count() { return this.list.length; }

    spawn(type, x, y, wave = 1, extra = {}) {
        if (this.list.length >= SOV.POOL_CAPS.enemies) return null;
        const def = SOV.ENEMY_TYPES[type] || SOV.ENEMY_TYPES.rusher;
        const anim = extra.anim || ANIM[type];
        const e = this.pools.get('enemies', anim || 'sov_dummy', x, y);
        if (!e) return null;
        const hp = extra.hp ?? SOV.BASE_ENEMY_HP * def.hpMult * (type === 'dummy' ? 1 : waveHpMult(wave));
        Object.assign(e, {
            type, alive: true, hp, maxHp: hp,
            shield: extra.shield ?? def.shield ?? 0,
            r: extra.r ?? def.radius,
            speed: (def.speed || 0) * waveSpeedMult(wave),
            kbx: 0, kby: 0, stunUntil: 0, contactAt: 0,
            nextShot: this.scene.simNow + 800 + Math.random() * (def.fireMs || 0),
            telegraphUntil: 0, isBoss: !!extra.isBoss, flashUntil: 0, warnUntil: 0,
        });
        e.maxShield = e.shield;
        const curse = this.scene.shrines && this.scene.shrines.curse;
        if (curse && curse.onSpawn) curse.onSpawn(e);
        e.setDepth(extra.isBoss ? 12 : 10).setScale(anim ? 2 : 1).setAlpha(1).setFlipX(false);
        if (anim) e.play({ key: animKey(anim), startFrame: Math.floor(Math.random() * 3) });
        if (type === 'elite') e.shieldImg = this.scene.add.sprite(x, y, 'enemy-shielded-shield').setScale(2.2).setDepth(11).play(animKey('enemy-shielded-shield'));
        this.list.push(e);
        return e;
    }

    remove(e) {
        e.alive = false;
        e.anims.stop();
        this.dropShield(e, false);
        const i = this.list.indexOf(e);
        if (i >= 0) this.list.splice(i, 1);
        this.pools.release('enemies', e);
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

    /** dt: sim seconds; now: sim ms. */
    update(dt, now, player) {
        const list = this.list;
        for (const e of list) {
            if (!e.alive) continue;
            if (e.type === 'dummy') {
                if (now < e.flashUntil) e.setTintFill(0xffffff); else e.clearTint();
                continue;
            }
            const stunned = now < e.stunUntil;
            let vx = 0;
            let vy = 0;
            const dx = player.x - e.x;
            const dy = player.y - e.y;
            const dist = Math.hypot(dx, dy) || 1;
            if (!stunned && !e.isBoss && e.speed > 0) {
                if (e.type === 'shooter') {
                    const range = SOV.ENEMY_TYPES.shooter.range;
                    const dir = dist > range + 40 ? 1 : dist < range - 60 ? -1 : 0;
                    vx = (dx / dist) * e.speed * dir;
                    vy = (dy / dist) * e.speed * dir;
                    this.shooterFire(e, now, dx / dist, dy / dist, dist);
                } else {
                    vx = (dx / dist) * e.speed;
                    vy = (dy / dist) * e.speed;
                }
                e.setFlipX(dx < 0);
                if (e.type === 'rusher') {
                    const lunge = dist < 110;
                    const want = animKey(lunge ? 'enemy-rusher-lunge' : 'enemy-rusher-scuttle');
                    if (e.anims.currentAnim && e.anims.currentAnim.key !== want) {
                        e.play(want);
                        if (lunge) e.warnUntil = now + 150; // white telegraph flash as the lunge starts
                    }
                }
            }
            // Soft separation so hordes spread instead of stacking.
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
            if (e.shieldImg) e.shieldImg.setPosition(e.x, e.y);
            if (now < e.flashUntil || now < e.warnUntil) e.setTintFill(0xffffff);
            else if (stunned) e.setTint(0x7a8496);
            else if (e.type === 'shooter' && now < e.telegraphUntil) {
                // Aim line all telegraph long (ArenaRenderer), white flash for its last 150 ms.
                if (e.telegraphUntil - now < 150) e.setTintFill(0xffffff); else e.setTint(0xff99ff);
            }
            else e.clearTint();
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
