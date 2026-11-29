// Recovery pickups (Part 2): a named wave 3 mini-boss drops one where it dies. It drifts to the
// player inside SOV.RECOVERY.magnet px and, on touch, heals SOV.RECOVERY.heal of max HP and adds
// SOV.RECOVERY.energy slow-mo energy. Pickups outlive wave transitions (a reward, not a threat).
import { SOV } from '../data/sovereign.js';
import { pickupTexture } from './MapArt.js';

export class PickupSystem {
    constructor(scene) {
        this.scene = scene;
        this.list = [];
        this.collected = 0;
        scene.events.on('enemy:killed', this.onKill, this);
        scene.events.once('shutdown', () => scene.events.off('enemy:killed', this.onKill, this));
    }

    onKill({ enemy, type, x, y }) {
        const def = SOV.ENEMIES[type];
        if (def && def.named && enemy && !enemy.isClone) this.drop(x, y, 'recovery');
    }

    drop(x, y, kind = 'recovery') {
        const s = this.scene;
        const img = s.add.image(x, y, pickupTexture(s)).setScale(2).setDepth(8);
        s.tweens.add({ targets: img, scale: 2.5, yoyo: true, repeat: -1, duration: 420 });
        const p = { kind, x, y, img };
        this.list.push(p);
        return p;
    }

    /** dt: sim seconds. */
    update(dt) {
        const s = this.scene;
        const pl = s.player;
        if (!pl || pl.dead || !this.list.length) return;
        const R = SOV.RECOVERY;
        let k = 0;
        for (const p of this.list) {
            const dx = pl.x - p.x;
            const dy = pl.y - p.y;
            const d = Math.hypot(dx, dy) || 1;
            if (d <= R.collect + pl.r) {
                pl.heal(pl.maxHp * R.heal);
                s.juice.addEnergy(R.energy);
                s.fx.burst(p.x, p.y, 0x5effa0, 14, 260);
                s.audioSys.levelUp();
                s.events.emit('pickup:collected', p.kind);
                p.img.destroy();
                this.collected++;
                continue;
            }
            if (d <= R.magnet) {
                const step = Math.min(d, 420 * dt);
                p.x += (dx / d) * step;
                p.y += (dy / d) * step;
                p.img.setPosition(p.x, p.y);
            }
            this.list[k++] = p;
        }
        this.list.length = k;
    }

    snapshot() {
        return this.list.map((p) => ({ kind: p.kind, x: p.x, y: p.y }));
    }
}
