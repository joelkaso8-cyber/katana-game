// Neon Sovereign audio. Everything is synthesised on the campaign's shared SoundFX context
// (src/audio.js), so the existing unlock gate and the M mute apply unchanged: nothing here
// creates an AudioContext, and nothing plays until the first gesture has unlocked it.
import { audio } from '../audio.js';

export class AudioSystem {
    constructor(scene) {
        this.scene = scene;
        this.chimeStep = 0;
        this.chimeAt = -Infinity;
    }

    get ready() { return audio.canPlay() && audio.ctx && audio.ctx.state === 'running'; }

    slash(crit) {
        audio.playSlash();
        if (crit) audio.tone({ freq: 1760, freqEnd: 2600, dur: 0.07, type: 'triangle', vol: 0.18 });
    }

    dash() { audio.playDash(); }
    hit() { audio.playHit(); }
    hurt() { audio.playHurt(); }
    parry() { audio.playParry(); }
    reflect() { audio.tone({ freq: 2200, freqEnd: 900, dur: 0.09, type: 'square', vol: 0.12 }); }

    kill(multi = 1) {
        audio.tone({ freq: 140 + Math.min(multi, 6) * 30, freqEnd: 40, dur: 0.14, type: 'square', vol: 0.3 });
        audio.noise({ dur: 0.07, vol: 0.35, highpass: 900 });
    }

    shieldBreak() {
        audio.tone({ freq: 900, freqEnd: 120, dur: 0.25, type: 'sawtooth', vol: 0.25 });
        audio.noise({ dur: 0.2, vol: 0.4, highpass: 2500 });
    }

    slowmo(on) {
        audio.playSlowMo(on);
        if (on) audio.startSlowmoHum(); else audio.stopSlowmoHum();
    }

    /** XP shard chime: +1 semitone per pickup within 400 ms, capped at +12. */
    chime(nowMs, windowMs = 400, cap = 12) {
        this.chimeStep = nowMs - this.chimeAt <= windowMs ? Math.min(cap, this.chimeStep + 1) : 0;
        this.chimeAt = nowMs;
        const freq = 880 * Math.pow(2, this.chimeStep / 12);
        audio.tone({ freq, dur: 0.06, type: 'sine', vol: 0.14 });
        return this.chimeStep;
    }

    levelUp() { audio.playLevelUp(); }
    core() { audio.playChest(); }
    bossWarning() {
        [0, 0.35, 0.7].forEach((at) => audio.tone({ freq: 220, freqEnd: 110, dur: 0.3, type: 'sawtooth', vol: 0.3, at }));
    }
    bossKill() { audio.playExplosion(); audio.playVictory(); }
    telegraph() { audio.tone({ freq: 520, freqEnd: 760, dur: 0.12, type: 'triangle', vol: 0.12 }); }
    shoot() { audio.tone({ freq: 660, freqEnd: 330, dur: 0.08, type: 'square', vol: 0.08 }); }
    restart() { audio.sweep({ from: 4000, to: 200, dur: 0.2, vol: 0.25 }); }
    death() { audio.playGameOver(); }
    shrine() { audio.playTeleport(); }
    ui() { audio.playBlip(660, 'triangle'); }
    toggleMute() { return audio.toggleMute(); }

    /** Stops anything held (slow-mo hum, music) when the scene shuts down. */
    stopAll() {
        audio.stopSlowmoHum();
    }
}
