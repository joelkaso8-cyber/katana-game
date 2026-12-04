// JuiceBus (Protocol Chips, M5): one call turns a chip's or synergy's `juice` profile
// (src/data/chips.js) into feel, through the services the game already has:
//   hitstopMs (+ hitstopPulseMs on a pulse) -> TimeController.triggerHitstop, clamped to MAX_HITSTOP_MS
//   shakeAmp / shakeMs                       -> the main camera (already gated by the shake setting)
//   sfxLayer / sting                         -> vfx.chipCue -> audio.playChipSfx (mirrored to a co-op Guest)
//   trailSpec                                -> one vfx.sparkBurst, counted against CHIP_VFX_BUDGET per player
// No slow-mo, ever: time only stops (real-time hit-stop), it never scales.
import { CONFIG } from '../config.js';
import { CHIP_VFX_BUDGET, MAX_HITSTOP_MS } from '../data/chips.js';

const SHAKE_PER_AMP = 0.003;
const hexColor = (c) => (typeof c === 'string' && c.startsWith('#') ? parseInt(c.slice(1), 16) : null);

export class JuiceBus {
    constructor(scene) {
        this.scene = scene;
        this.live = new Map();      // owner slot -> chip particles alive now
        this.stung = new Set();     // synergy ids whose sting played this run
        this.stats = { plays: 0, hitstops: 0, shakes: 0, sfx: 0, particles: 0, dropped: 0, stings: 0 };
        this.lastSfx = null;
    }

    /**
     * Plays `profile` for `owner` at (x, y). `pulse` adds hitstopPulseMs; `color` overrides a
     * 'player' or missing trail colour (an element tint, the owner's tint).
     */
    play(profile, { owner = null, x = 0, y = 0, pulse = false, color = null, hitstop = true } = {}) {
        if (!profile) return;
        const s = this.scene;
        this.stats.plays++;
        const ms = (hitstop ? profile.hitstopMs || 0 : 0) + (pulse ? profile.hitstopPulseMs || 0 : 0);
        if (ms > 0 && s.timeController) {
            s.timeController.triggerHitstop(Math.min(ms, MAX_HITSTOP_MS));
            this.stats.hitstops++;
        }
        if (profile.shakeAmp && profile.shakeMs) {
            s.vfx.chipCue(null, profile.shakeMs, SHAKE_PER_AMP * profile.shakeAmp, 0);
            this.stats.shakes++;
        }
        if (profile.sfxLayer) this.sfx(profile.sfxLayer);
        const t = profile.trailSpec;
        if (t && t.particles > 0) this.trail(t, owner, x, y, color ?? hexColor(t.color) ?? (owner ? this.tint(owner) : 0x7df9ff));
    }

    /** A synergy completing: its sting (sound, hit-stop, flash) once per run per synergy. */
    sting(syn, owner) {
        if (!syn || this.stung.has(syn.id)) return false;
        this.stung.add(syn.id);
        this.stats.stings++;
        const pl = owner && owner.sprite;
        this.play(syn.juice, { owner, x: pl ? pl.x : 0, y: pl ? pl.y : 0, pulse: true });
        this.sfx(syn.juice.sting || 'sting.synergy');
        this.scene.vfx.chipCue(null, 0, 0, 120);
        return true;
    }

    sfx(key) {
        this.lastSfx = key;
        this.stats.sfx++;
        this.scene.vfx.chipCue(key, 0, 0, 0); // through vfx so a co-op Guest hears it too
    }

    /** A spark trail within the owner's particle budget; past it the burst is dropped, never queued. */
    trail(t, owner, x, y, color) {
        const slot = owner ? owner.slot || 1 : 0;
        const live = this.live.get(slot) || 0;
        const n = Math.min(t.particles, CHIP_VFX_BUDGET - live);
        if (n <= 0) { this.stats.dropped++; return; }
        this.live.set(slot, live + n);
        this.stats.particles += n;
        const life = t.lifetimeMs || 300;
        const speed = Math.max(40, (t.length || 48) * 2);
        this.scene.vfx.sparkBurst(x, y, color, n, { speed: { min: speed / 3, max: speed }, lifespan: life, life: life + 30 });
        // Real-time release: hit-stop freezes the scene clock, and the budget must still drain.
        setTimeout(() => this.live.set(slot, Math.max(0, (this.live.get(slot) || 0) - n)), life + 30);
    }

    tint(pl) { return pl.slot === 2 ? CONFIG.COOP_P2_TINT : (pl.trailColor ?? CONFIG.PLAYER_COLOR); }

    /** Particles alive now for player `slot`. */
    particles(slot = 1) { return this.live.get(slot) || 0; }
}
