// Object pools with hard caps (enemies 150, projectiles 300, particles 500, shards 400).
// Each pool is a Phaser Group with maxSize: get() reuses an inactive Image or creates one
// until the cap, then returns null (the caller just skips that spawn).
import { SOV } from '../data/sovereign.js';

export class PoolManager {
    constructor(scene) {
        this.scene = scene;
        this.pools = {};
        for (const [name, cap] of Object.entries(SOV.POOL_CAPS)) {
            this.pools[name] = scene.add.group({ maxSize: cap, runChildUpdate: false });
        }
        this.refused = 0;
    }

    /** An active, visible Image from `name`'s pool, or null at the cap. */
    get(name, texture, x, y) {
        const img = this.pools[name].get(x, y, texture);
        if (!img) {
            this.refused++;
            return null;
        }
        img.setActive(true).setVisible(true).setTexture(texture).setPosition(x, y)
            .setAlpha(1).setScale(1).setRotation(0).clearTint().setDepth(0);
        return img;
    }

    release(name, img) {
        this.pools[name].killAndHide(img);
    }

    active(name) { return this.pools[name].getMatching('active', true); }
    count(name) { return this.pools[name].countActive(true); }
    size(name) { return this.pools[name].getLength(); }
}
