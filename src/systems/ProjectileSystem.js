// Neon bolts (energy streaks with a tail opposite their velocity) from the 'projectiles' pool. Enemy orbs hurt the player (12 dmg); a parry reflects
// them at 2x speed and they then hurt enemies instead (owner 'player').
import { SOV } from '../data/sovereign.js';

export class ProjectileSystem {
    constructor(scene, pools) {
        this.scene = scene;
        this.pools = pools;
        this.list = [];
    }

    fire(x, y, vx, vy, o = {}) {
        const p = this.pools.get('projectiles', 'sov_bolt', x, y);
        if (!p) return null;
        Object.assign(p, {
            vx, vy, owner: o.owner || 'enemy', r: o.r || 7, life: o.life || 4000,
            damage: o.damage ?? SOV.PROJECTILE_DAMAGE, hitSet: null, pierce: o.pierce ?? false,
        });
        p.setTint(p.owner === 'enemy' ? (o.tint || SOV.COLORS.enemyShot) : SOV.COLORS.reflected)
            .setDepth(14).setScale(o.scale || 1).setBlendMode(1).setOrigin(0.9, 0.5).setRotation(Math.atan2(vy, vx));
        this.list.push(p);
        return p;
    }

    reflect(p) {
        p.owner = 'player';
        p.vx *= -SOV.PARRY_REFLECT_MULT;
        p.vy *= -SOV.PARRY_REFLECT_MULT;
        p.life = 2500;
        p.setTint(SOV.COLORS.reflected);
    }

    kill(p) {
        p.life = 0;
    }

    clear() {
        for (const p of this.list) this.pools.release('projectiles', p);
        this.list.length = 0;
    }

    /** dt: sim seconds. Collision with the player / enemies is resolved by CombatSystem. */
    update(dt) {
        let w = 0;
        const bosses = this.scene.bosses;
        const zones = bosses && bosses.slowZones && bosses.slowZones.length ? bosses : null; // temporal bubbles
        for (const p of this.list) {
            p.life -= dt * 1000;
            const k = zones ? zones.projectileTimeScale(p.x, p.y) : 1;
            p.x += p.vx * dt * k;
            p.y += p.vy * dt * k;
            p.rotation = Math.atan2(p.vy, p.vx);
            if (p.life <= 0 || p.x < -20 || p.y < -20 || p.x > SOV.WORLD_W + 20 || p.y > SOV.WORLD_H + 20) {
                p.setBlendMode(0);
                this.pools.release('projectiles', p);
                continue;
            }
            this.list[w++] = p;
        }
        this.list.length = w;
    }
}
