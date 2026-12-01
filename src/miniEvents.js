// Mid-run mini-events (Order C, Commit 2). One deterministic event on each of
// MINI_EVENT_WAVES (never a boss wave or the W10 Warden wave), rolled from
// createRng(`${runSeed}:events:${wave}`), so the same run seed always gets the same
// events, crate spots included:
//   riskCrate  a crate on a PERMANENT platform (Arena#getSpawnPlatforms), preferably
//              one far from the arena centre; it stays RISK_CRATE_MS and pays
//              awardShards(RISK_CRATE_SHARDS, { flat: true }) when touched or cut.
//   neonSurge  for that one wave a magenta lighting shift and +20% on every
//              multiplied Shard grant (economy bonus source 'surge').
import Phaser from 'phaser';
import { createRng } from './systems/Rng.js';
import { CONFIG } from './config.js';
import { BOSS_WAVES, W10_WARDEN_WAVE } from './waves.js';
import { setShardBonus } from './economy.js';
import { audio } from './audio.js';

export const MINI_EVENT_WAVES = Object.freeze(
    [6, 11, 16, 21, 26].filter((w) => !BOSS_WAVES.includes(w) && w !== W10_WARDEN_WAVE),
);
export const MINI_EVENT_KINDS = Object.freeze(['riskCrate', 'neonSurge']);
export const RISK_CRATE_MS = 8000;
export const RISK_CRATE_SHARDS = 50;
export const NEON_SURGE_BONUS = 0.20;
/** A platform is "far" when its centre is more than this x ARENA_WIDTH from the arena centre. */
export const RISK_CRATE_FAR = 0.6;

const CRATE_W = 30;
const CRATE_H = 28;

/** The event rng for one wave (1-based) of a run. */
export const miniEventRng = (seed, wave) => createRng(`${seed}:events:${wave}`);

/**
 * The event for a 1-based wave: { kind, rng } (rng continues the same stream, for the
 * crate spot), or null on any other wave.
 */
export function rollMiniEvent(seed, wave) {
    if (!MINI_EVENT_WAVES.includes(wave)) return null;
    const rng = miniEventRng(seed, wave);
    const kind = MINI_EVENT_KINDS[Math.floor(rng() * MINI_EVENT_KINDS.length)];
    return { kind, rng };
}

/**
 * A crate spot { x, top, far } on one of `platforms` ({ top, left, right }): a random
 * platform whose centre is more than RISK_CRATE_FAR x arenaWidth from centerX, else any.
 */
export function pickCrateSpot(platforms, rng, centerX = CONFIG.WORLD_WIDTH / 2, arenaWidth = CONFIG.ARENA_WIDTH) {
    const farOnes = platforms.filter((p) => Math.abs((p.left + p.right) / 2 - centerX) > RISK_CRATE_FAR * arenaWidth);
    const pool = farOnes.length ? farOnes : platforms;
    const p = pool[Math.floor(rng() * pool.length)];
    const margin = Math.min(20, (p.right - p.left) / 2);
    const x = p.left + margin + rng() * Math.max(0, p.right - p.left - 2 * margin);
    return { x, top: p.top, far: farOnes.length > 0 };
}

export class MiniEvents {
    constructor(scene) {
        this.scene = scene;
        this.active = null;   // { kind, wave } for the current event wave
        this.crate = null;    // { x, y, w, h, endsAt, parts }
        this.overlay = null;
        this.log = [];        // { wave, kind, x?, top? } per event started (tests, run summary)
    }

    /** Wave start (0-based index): rolls and starts this wave's event, if any. */
    start(waveIndex, isBossWave = false) {
        this.end();
        const wave = waveIndex + 1;
        if (isBossWave) return null;
        const ev = rollMiniEvent(this.scene.runSeed, wave);
        if (!ev) return null;
        this.active = { kind: ev.kind, wave };
        const s = this.scene;
        if (ev.kind === 'riskCrate') {
            const spot = pickCrateSpot(s.getSpawnPlatforms(), ev.rng);
            this.spawnCrate(spot);
            this.log.push({ wave, kind: ev.kind, x: spot.x, top: spot.top });
            s.events.emit('mini-event-start', { id: ev.kind, title: 'RISK CRATE', detail: `+${RISK_CRATE_SHARDS} SHARDS  ${Math.ceil(RISK_CRATE_MS / 1000)}s`, color: '#ffd966' });
        } else {
            setShardBonus('surge', 1 + NEON_SURGE_BONUS);
            this.showSurge();
            this.log.push({ wave, kind: ev.kind });
            s.events.emit('mini-event-start', { id: ev.kind, title: 'NEON SURGE', detail: `+${Math.round(NEON_SURGE_BONUS * 100)}% SHARDS THIS WAVE`, color: '#ff5ad2' });
        }
        return this.active;
    }

    spawnCrate({ x, top }) {
        const s = this.scene;
        const y = top - CRATE_H / 2;
        const glow = s.add.ellipse(x, y + 4, CRATE_W + 30, CRATE_H + 18, 0xffd966, 0.28).setDepth(7);
        const box = s.add.rectangle(x, y, CRATE_W, CRATE_H, 0x3a1020).setStrokeStyle(2, 0xffd966).setDepth(8);
        const band = s.add.rectangle(x, y, CRATE_W, 4, 0xff2a6a).setDepth(9);
        const label = s.add.text(x, y - CRATE_H / 2 - 14, `+${RISK_CRATE_SHARDS}`, {
            fontFamily: 'monospace', fontSize: '12px', fontStyle: 'bold', color: '#ffd966',
        }).setOrigin(0.5).setDepth(9);
        s.tweens.add({ targets: glow, alpha: 0.08, yoyo: true, repeat: -1, duration: 500 });
        this.crate = { x, y, w: CRATE_W, h: CRATE_H, endsAt: s.runTime + RISK_CRATE_MS, parts: [glow, box, band, label], label };
        audio.playSpawn();
    }

    showSurge() {
        const s = this.scene;
        const cam = s.cameras.main;
        this.overlay = s.add.rectangle(0, 0, cam.width, cam.height, 0xff2a9a, 0.07)
            .setOrigin(0).setScrollFactor(0).setDepth(900).setBlendMode(Phaser.BlendModes.ADD);
        s.tweens.add({ targets: this.overlay, alpha: 0.02, yoyo: true, repeat: -1, duration: 900, ease: 'Sine.easeInOut' });
        cam.flash(160, 255, 60, 170, false);
    }

    /** Per frame: crate pickup (any live hero touching it), countdown and expiry. */
    update() {
        const c = this.crate;
        if (!c) return;
        const s = this.scene;
        const left = c.endsAt - s.runTime;
        if (left <= 0) {
            this.removeCrate();
            s.events.emit('mini-event-update', { id: 'riskCrate', detail: 'CRATE LOST', done: true });
            return;
        }
        for (const pl of s.livePlayers()) {
            const pr = { x: pl.sprite.x - CONFIG.PLAYER_WIDTH / 2, y: pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2, w: CONFIG.PLAYER_WIDTH, h: CONFIG.PLAYER_HEIGHT };
            if (this.overlaps(pr)) { this.collectCrate(); return; }
        }
        // The last 2 s blink.
        const on = left > 2000 || Math.floor(left / 150) % 2 === 0;
        for (const p of c.parts) p.setVisible(on);
        s.events.emit('mini-event-update', { id: 'riskCrate', detail: `+${RISK_CRATE_SHARDS} SHARDS  ${Math.ceil(left / 1000)}s` });
    }

    overlaps(r) {
        const c = this.crate;
        if (!c) return false;
        return r.x < c.x + c.w / 2 && r.x + r.w > c.x - c.w / 2 && r.y < c.y + c.h / 2 && r.y + r.h > c.y - c.h / 2;
    }

    /** A blade rect (slash) cuts the crate open too. */
    hitRect(r) {
        if (this.overlaps(r)) this.collectCrate();
    }

    collectCrate() {
        const c = this.crate;
        if (!c) return 0;
        const s = this.scene;
        this.removeCrate();
        const got = s.addRunShards(RISK_CRATE_SHARDS, { flat: true });
        s.vfx.shardBurst(c.x, c.y, 0xffd966, 22);
        s.vfx.floatText(c.x, c.y - 30, `RISK CRATE +${got}`, '#ffd966', 18);
        audio.playChest();
        s.events.emit('mini-event-update', { id: 'riskCrate', detail: `+${got} SHARDS`, done: true });
        return got;
    }

    removeCrate() {
        const c = this.crate;
        if (!c) return;
        this.scene.tweens.killTweensOf(c.parts);
        for (const p of c.parts) if (p.active) p.destroy();
        this.crate = null;
    }

    /** Wave over: the surge ends (a crate keeps its own timer). */
    end() {
        if (this.active && this.active.kind === 'neonSurge') {
            setShardBonus('surge', null);
            this.scene.events.emit('mini-event-end', { id: 'neonSurge' });
        }
        this.active = null;
        if (this.overlay) {
            this.scene.tweens.killTweensOf(this.overlay);
            if (this.overlay.active) this.overlay.destroy();
            this.overlay = null;
        }
    }

    destroy() {
        this.end();
        this.removeCrate();
    }
}
