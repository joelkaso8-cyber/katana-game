// District hazards (Phase T). Rebuilt at the start of every wave from wave 11:
//   ORBITAL SPIRE  jump pads on both flanks: launch the hero and give back every jump
//   DATA VAULT     shifting barriers that block heroes and grounded enemies
//   CHRONOS CORE / CONTROL ROOM  plasma vents: 1.2 s glow, then 0.8 s of plasma
// Boss waves and waves 1-10 have none. Ground hazards go through
// GameScene.hitWithGroundHazard, so airborne heroes are never hit by them.
import { rand } from './systems/Rng.js';
import { CONFIG } from './config.js';
import { audio } from './audio.js';

/** The hazard for a wave (0-based index), or null. Pure: also used by the HUD and tests. */
export function hazardKindFor(waveIndex, isBossWave) {
    if (isBossWave || waveIndex < CONFIG.HAZARDS_FROM_WAVE_INDEX) return null;
    const theme = CONFIG.THEMES[Math.min(CONFIG.THEMES.length - 1, Math.floor(waveIndex / CONFIG.WAVES_PER_THEME))];
    return CONFIG.HAZARD_BY_THEME[theme.name] || null;
}

export class Hazards {
    constructor(scene) {
        this.scene = scene;
        this.kind = null;
        this.pads = [];
        this.vents = [];
        this.barriers = [];
        this.barrierGroup = scene.physics.add.group({ allowGravity: false, immovable: true });
    }

    get label() {
        return this.kind ? CONFIG.HAZARD_LABELS[this.kind] : '';
    }

    /** Clears the last wave's hazards and builds this wave's. avoidX: where the heroes stand. */
    setup(waveIndex, isBossWave, avoidX) {
        this.clear();
        this.kind = hazardKindFor(waveIndex, isBossWave);
        if (this.kind === 'pads') for (const x of CONFIG.PAD_X) this.addPad(x);
        if (this.kind === 'barriers') {
            for (const home of CONFIG.BARRIER_X) {
                const x = Math.abs(home - avoidX) < 160 ? home + 320 : home;
                this.addBarrier(x);
            }
        }
        if (this.kind === 'vents') {
            const taken = [];
            for (let i = 0; i < CONFIG.VENT_COUNT; i++) {
                let x = 0;
                for (let t = 0; t < 40; t++) {
                    x = 200 + rand() * (CONFIG.WORLD_WIDTH - 400);
                    if (Math.abs(x - avoidX) < CONFIG.VENT_SAFE_RADIUS) continue;
                    if (taken.some((o) => Math.abs(o - x) < 250)) continue;
                    break;
                }
                taken.push(x);
                this.addVent(x, (i * 700) % (CONFIG.VENT_IDLE_MS + 1));
            }
        }
    }

    addPad(x) {
        const y = CONFIG.GROUND_TOP - 4;
        const g = this.scene.add.rectangle(x, y, 80, 8, 0xa9a4ff, 0.9).setDepth(7);
        const glow = this.scene.add.ellipse(x, y - 6, 90, 22, 0x8f86ff, 0.25).setDepth(6);
        this.scene.tweens.add({ targets: glow, alpha: 0.05, yoyo: true, repeat: -1, duration: 500 });
        this.pads.push({ x, g, glow, readyAt: new Map() });
    }

    addBarrier(x) {
        const y = CONFIG.GROUND_TOP - CONFIG.BARRIER_H / 2;
        const rect = this.scene.add.rectangle(x, y, CONFIG.BARRIER_W, CONFIG.BARRIER_H, 0x66ffcc, 0.55).setStrokeStyle(2, 0x8fffdc).setDepth(8);
        this.barrierGroup.add(rect);
        rect.body.setAllowGravity(false);
        rect.body.setImmovable(true);
        rect.body.pushable = false;
        rect.body.setVelocityX(CONFIG.BARRIER_SPEED);
        this.barriers.push({ home: x, rect });
    }

    addVent(x, offset) {
        const y = CONFIG.GROUND_TOP - 3;
        const base = this.scene.add.rectangle(x, y, CONFIG.VENT_W, 6, 0x5a2a1a, 1).setDepth(7);
        const glow = this.scene.add.rectangle(x, y - 4, CONFIG.VENT_W, 8, 0xff8a3a, 0).setDepth(7);
        const plasma = this.scene.add.rectangle(x, y - 45, CONFIG.VENT_W - 10, 90, 0xff5ad2, 0.75).setDepth(15).setVisible(false);
        this.vents.push({ x, base, glow, plasma, phase: 'idle', t: CONFIG.VENT_IDLE_MS - offset, hit: new Set() });
    }

    /** Runs on world time with the run (paused in dialogue, cards and end screens). */
    update(delta) {
        if (!this.kind) return;
        const heroes = this.scene.livePlayers ? this.scene.livePlayers() : [];
        if (this.kind === 'pads') this.updatePads(heroes);
        if (this.kind === 'barriers') this.updateBarriers();
        if (this.kind === 'vents') this.updateVents(delta, heroes);
    }

    /** A hero standing on a pad is launched and gets all their jumps back. */
    updatePads(heroes) {
        const now = performance.now();
        for (const pad of this.pads) {
            for (const hero of heroes) {
                if (hero.isAirborne() || (pad.readyAt.get(hero) || 0) > now) continue;
                const feet = hero.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
                if (Math.abs(hero.sprite.x - pad.x) > 40 || Math.abs(feet - CONFIG.GROUND_TOP) > 8) continue;
                pad.readyAt.set(hero, now + 400);
                const boost = this.scene.timeController ? this.scene.timeController.getPlayerVelocityBoost() : 1;
                hero.sprite.body.setVelocityY(CONFIG.PAD_LAUNCH_VELOCITY * boost);
                hero.jumpsLeft = CONFIG.MAX_JUMPS;
                hero.padLaunched = true;
                hero.coyoteTimer = 0;
                if (hero.vfx) hero.vfx.jumpRing(pad.x, CONFIG.GROUND_TOP - 4, 0xa9a4ff);
                audio.playJump();
                this.lastLaunch = { hero: hero.slot, at: now };
            }
        }
    }

    updateBarriers() {
        for (const b of this.barriers) {
            const body = b.rect.body;
            if (b.rect.x > b.home + CONFIG.BARRIER_SWING) body.setVelocityX(-CONFIG.BARRIER_SPEED);
            else if (b.rect.x < b.home - CONFIG.BARRIER_SWING) body.setVelocityX(CONFIG.BARRIER_SPEED);
        }
    }

    /** idle -> telegraph (glow) -> active (plasma, hits grounded heroes once) -> idle. */
    updateVents(delta, heroes) {
        for (const v of this.vents) {
            v.t -= delta;
            if (v.t <= 0) {
                if (v.phase === 'idle') {
                    v.phase = 'telegraph';
                    audio.playTelegraph('geyser');
                    v.t += CONFIG.VENT_TELEGRAPH_MS;
                } else if (v.phase === 'telegraph') {
                    v.phase = 'active';
                    v.t += CONFIG.VENT_ACTIVE_MS;
                    v.hit.clear();
                    audio.playExplosion();
                } else {
                    v.phase = 'idle';
                    v.t += CONFIG.VENT_IDLE_MS;
                }
            }
            v.glow.setFillStyle(0xff8a3a, v.phase === 'telegraph' ? 0.4 + 0.5 * Math.abs(Math.sin(v.t / 90)) : 0);
            v.plasma.setVisible(v.phase === 'active');
            if (v.phase !== 'active') continue;
            for (const hero of heroes) {
                if (v.hit.has(hero)) continue;
                if (Math.abs(hero.sprite.x - v.x) > CONFIG.VENT_W / 2 + CONFIG.PLAYER_WIDTH / 2) continue;
                const feet = hero.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
                if (Math.abs(feet - CONFIG.GROUND_TOP) > 12) continue; // up on a ledge or in the air
                v.hit.add(hero);
                if (this.scene.hitWithGroundHazard) this.scene.hitWithGroundHazard(hero, CONFIG.VENT_DAMAGE, v.x, { attacker: 'Plasma Vent' });
            }
        }
    }

    clear() {
        // On scene shutdown Phaser may already have destroyed these: every step is guarded.
        const gone = (o) => !o || !o.scene;
        for (const p of this.pads) {
            if (!gone(p.glow)) this.scene.tweens.killTweensOf(p.glow);
            for (const o of [p.g, p.glow]) if (!gone(o)) o.destroy();
        }
        for (const v of this.vents) for (const o of [v.base, v.glow, v.plasma]) if (!gone(o)) o.destroy();
        for (const b of this.barriers) if (!gone(b.rect)) b.rect.destroy();
        if (this.barrierGroup && this.barrierGroup.children) this.barrierGroup.clear(false, false);
        this.pads = [];
        this.vents = [];
        this.barriers = [];
        this.kind = null;
    }

    destroy() {
        this.clear();
    }
}

