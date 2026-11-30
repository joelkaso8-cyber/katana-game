// Per-wave loot and hazards: Chronos Shard pickups, treasure chests and
// explosive barrels. They have no physics bodies: each sits on a surface top
// and is tested with plain rectangle/distance checks, drawn with shapes only so
// nothing depends on a texture. Effects (rewards, damage) are the GameScene's:
// this module calls scene.collectShard / scene.openChest / scene.explodeBarrel.
import { rand } from './systems/Rng.js';
import { CONFIG } from './config.js';

const CHEST_W = 34;
const CHEST_H = 26;
const BARREL_W = 24;
const BARREL_H = 34;

const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export class Props {
    constructor(scene) {
        this.scene = scene;
        this.shards = [];
        this.chests = [];
        this.barrels = [];
    }

    destroyParts(item) {
        this.scene.tweens.killTweensOf(item.parts);
        for (const p of item.parts) if (p.active) p.destroy();
        item.parts = [];
    }

    clear() {
        for (const list of [this.shards, this.chests, this.barrels]) {
            for (const item of list) this.destroyParts(item);
            list.length = 0;
        }
    }

    /** Clears last wave's props and lays out a fresh set across the arena. */
    spawnForWave(waveIndex, isBossWave, arena, playerX) {
        this.clear();
        const taken = [];
        const near = { avoidX: playerX, avoidDist: 140, taken };

        const barrels = randInt(CONFIG.BARRELS_MIN, CONFIG.BARRELS_MAX);
        for (let i = 0; i < barrels; i++) this.addBarrel(arena.randomSurfacePoint({ ...near, spacing: 120 }));

        const chestRoll = isBossWave || rand() < CONFIG.CHEST_CHANCE;
        const chests = chestRoll ? randInt(1, 2) : 0;
        for (let i = 0; i < chests; i++) this.addChest(arena.randomSurfacePoint({ ...near, spacing: 90 }));

        const value = waveIndex >= CONFIG.WAVES_PER_THEME
            ? CONFIG.SHARD_PICKUP_VALUE_LATE
            : CONFIG.SHARD_PICKUP_VALUE;
        const shards = randInt(CONFIG.SHARD_PICKUPS_MIN, CONFIG.SHARD_PICKUPS_MAX);
        // Never right on top of the player (it would vanish into the run total before it is seen).
        for (let i = 0; i < shards; i++) {
            this.addShard(arena.randomSurfacePoint({ avoidX: playerX, avoidDist: 120, taken, spacing: 48 }), value);
        }
    }

    addShard({ x, top }, value) {
        const s = this.scene;
        const y = top - 22;
        const glow = s.add.circle(x, y, 13, CONFIG.SHARD_COLOR, 0.22).setDepth(7);
        const gem = s.add
            .rectangle(x, y, 11, 11, CONFIG.SHARD_COLOR)
            .setStrokeStyle(2, 0xe8fbff)
            .setRotation(Math.PI / 4)
            .setDepth(8);
        const shard = { x, y, value, parts: [glow, gem], gem };
        s.tweens.add({
            targets: [glow, gem],
            y: y - 7,
            yoyo: true,
            repeat: -1,
            ease: 'Sine.easeInOut',
            duration: 700 + rand() * 300,
            delay: rand() * 400,
        });
        this.shards.push(shard);
    }

    addChest({ x, top }) {
        const s = this.scene;
        const y = top - CHEST_H / 2;
        const glow = s.add.ellipse(x, y + 4, CHEST_W + 26, CHEST_H + 14, 0xb46aff, 0.25).setDepth(7);
        const box = s.add
            .rectangle(x, y, CHEST_W, CHEST_H, 0xd9a43a)
            .setStrokeStyle(2, 0xb46aff)
            .setDepth(8);
        const lid = s.add.rectangle(x, y - 4, CHEST_W, 3, 0x7a4a12).setDepth(9);
        const lock = s.add.rectangle(x, y + 1, 6, 7, 0xfff1b0).setDepth(9);
        s.tweens.add({ targets: glow, alpha: 0.08, yoyo: true, repeat: -1, duration: 600 });
        this.chests.push({ x, y, w: CHEST_W, h: CHEST_H, parts: [glow, box, lid, lock] });
    }

    addBarrel({ x, top }) {
        const s = this.scene;
        const y = top - BARREL_H / 2;
        const glow = s.add.circle(x, y, 24, 0xff3a1a, 0.22).setDepth(7);
        const body = s.add
            .rectangle(x, y, BARREL_W, BARREL_H, 0xff6a1a)
            .setStrokeStyle(2, 0xff2a2a)
            .setDepth(8);
        const band1 = s.add.rectangle(x, y - 9, BARREL_W, 3, 0x5a1408).setDepth(9);
        const band2 = s.add.rectangle(x, y + 9, BARREL_W, 3, 0x5a1408).setDepth(9);
        const mark = s.add.rectangle(x, y, 8, 8, 0xffe14a).setRotation(Math.PI / 4).setDepth(9);
        s.tweens.add({ targets: glow, alpha: 0.06, scale: 1.2, yoyo: true, repeat: -1, duration: 420 });
        this.barrels.push({ x, y, w: BARREL_W, h: BARREL_H, parts: [glow, body, band1, band2, mark], exploded: false });
    }

    static rectOf(item) {
        return { x: item.x - item.w / 2, y: item.y - item.h / 2, w: item.w, h: item.h };
    }

    /** Collects shards and opens chests the player overlaps. */
    update(playerSprite, pickupRadius) {
        const px = playerSprite.x;
        const py = playerSprite.y;
        for (let i = this.shards.length - 1; i >= 0; i--) {
            const sh = this.shards[i];
            if (Math.hypot(sh.gem.x - px, sh.gem.y - py) <= pickupRadius + CONFIG.PLAYER_HEIGHT / 2) {
                this.shards.splice(i, 1);
                this.scene.collectShard(sh.gem.x, sh.gem.y, sh.value);
                this.destroyParts(sh);
            }
        }
        const pr = {
            x: px - CONFIG.PLAYER_WIDTH / 2,
            y: py - CONFIG.PLAYER_HEIGHT / 2,
            w: CONFIG.PLAYER_WIDTH,
            h: CONFIG.PLAYER_HEIGHT,
        };
        for (const chest of [...this.chests]) {
            if (rectsOverlap(pr, Props.rectOf(chest))) this.openChest(chest);
        }
    }

    openChest(chest) {
        const i = this.chests.indexOf(chest);
        if (i < 0) return;
        this.chests.splice(i, 1);
        this.destroyParts(chest);
        this.scene.openChest(chest.x, chest.y);
    }

    /** A blade (slash or energy wave) cuts through `rect`: open chests, set off barrels. */
    hitRect(rect, alreadyHit = null) {
        let hit = false;
        for (const chest of [...this.chests]) {
            if (rectsOverlap(rect, Props.rectOf(chest))) {
                this.openChest(chest);
                hit = true;
            }
        }
        for (const barrel of [...this.barrels]) {
            if (alreadyHit && alreadyHit.has(barrel)) continue;
            if (rectsOverlap(rect, Props.rectOf(barrel))) {
                if (alreadyHit) alreadyHit.add(barrel);
                this.detonate(barrel);
                hit = true;
            }
        }
        return hit;
    }

    /** A deflected bullet's rect: returns true if it struck a barrel. */
    hitByBullet(rect) {
        for (const barrel of [...this.barrels]) {
            if (rectsOverlap(rect, Props.rectOf(barrel))) {
                this.detonate(barrel);
                return true;
            }
        }
        return false;
    }

    detonate(barrel) {
        if (barrel.exploded) return;
        barrel.exploded = true;
        const i = this.barrels.indexOf(barrel);
        if (i >= 0) this.barrels.splice(i, 1);
        this.destroyParts(barrel);
        this.scene.explodeBarrel(barrel.x, barrel.y);

        // Chain reaction: barrels inside the blast go off a moment later.
        for (const other of [...this.barrels]) {
            if (Math.hypot(other.x - barrel.x, other.y - barrel.y) <= CONFIG.BARREL_RADIUS) {
                this.scene.time.delayedCall(CONFIG.BARREL_CHAIN_MS, () => {
                    if (this.barrels.includes(other)) this.detonate(other);
                });
            }
        }
    }
}
