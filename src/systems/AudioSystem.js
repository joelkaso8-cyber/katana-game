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
    /** Soft deny blip (ability not castable). */
    deny() { audio.tone({ freq: 240, freqEnd: 170, dur: 0.08, type: 'triangle', vol: 0.1 }); }
    /** Map hazard telegraph: vent hiss, flare hum, cracking soil. */
    hazardWarn(kind) {
        if (kind === 'steam_vent') audio.noise({ dur: 0.5, vol: 0.12, highpass: 3200 });
        else if (kind === 'lantern_flare') audio.tone({ freq: 110, freqEnd: 150, dur: 0.6, type: 'triangle', vol: 0.14 });
        else audio.noise({ dur: 0.22, vol: 0.2, highpass: 400 });
    }

    /** Boss phase change: a low roar under the shockwave. */
    roar() { audio.tone({ freq: 90, freqEnd: 45, dur: 0.9, type: 'sawtooth', vol: 0.3 }); audio.noise({ dur: 0.4, vol: 0.3, highpass: 200 }); }

    toggleMute() { return audio.toggleMute(); }

    // ----- Procedural synthwave (Phase 5) -----
    // A look-ahead scheduler: every 25 ms it queues the 16th-note steps falling in the next
    // 120 ms on the AudioContext clock, so timing never depends on frame rate.
    // Layers by intensity (combo rank C..SSS = 0..5, -1 below C): kick + off-beat bass always,
    // pad chords, hats from C, arpeggio from A, double-time hats from SS, boss overdrive lead.

    startMusic() {
        if (this.music || !audio.ctx) return false;
        const ctx = audio.ctx;
        const out = ctx.createGain();
        out.gain.value = 0;
        out.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 1.5);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 18000;
        out.connect(lp);
        lp.connect(audio.bus);
        this.music = { out, lp, step: 0, next: ctx.currentTime + 0.1, bpm: 108, intensity: -1, boss: false, slow: false, beatAt: 0 };
        this.timer = setInterval(() => this.schedule(), 25);
        return true;
    }

    stopMusic() {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
        const m = this.music;
        this.music = null;
        if (!m || !audio.ctx) return;
        const t = audio.ctx.currentTime;
        try {
            m.out.gain.cancelScheduledValues(t);
            m.out.gain.setValueAtTime(m.out.gain.value, t);
            m.out.gain.linearRampToValueAtTime(0, t + 0.25);
            setTimeout(() => { try { m.out.disconnect(); m.lp.disconnect(); } catch (_) { /* gone */ } }, 400);
        } catch (_) { /* context closed */ }
    }

    /** Slow-mo: muffles the music and adds a 0.6 s heartbeat. */
    setLowPass(on) {
        const m = this.music;
        if (!m) return;
        m.slow = on;
        const t = audio.ctx.currentTime;
        m.lp.frequency.cancelScheduledValues(t);
        m.lp.frequency.setTargetAtTime(on ? 520 : 18000, t, 0.08);
    }

    setIntensity(rank) { if (this.music) this.music.intensity = rank; }
    setBoss(on) { if (this.music) this.music.boss = on; }

    schedule() {
        const m = this.music;
        if (!m || !audio.ctx) return;
        const ctx = audio.ctx;
        if (ctx.state !== 'running') { m.next = ctx.currentTime + 0.1; return; }
        const sixteenth = 60 / m.bpm / 4;
        while (m.next < ctx.currentTime + 0.12) {
            this.playStep(m.step, m.next, sixteenth);
            m.step = (m.step + 1) % 64;
            m.next += sixteenth;
        }
        if (m.slow && ctx.currentTime >= m.beatAt) {
            m.beatAt = Math.max(ctx.currentTime, m.beatAt) + 0.6;
            this.heartbeat(ctx.currentTime + 0.02);
        }
    }

    voice(type, freq, t, dur, vol, freqEnd = null, dest = this.music.out) {
        const ctx = audio.ctx;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type;
        o.frequency.setValueAtTime(freq, t);
        if (freqEnd) o.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(vol, t + 0.006);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g);
        g.connect(dest);
        o.start(t);
        o.stop(t + dur + 0.05);
    }

    noiseHit(t, dur, vol, hp) {
        const ctx = audio.ctx;
        const src = audio.noiseSource(dur);
        const f = ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = hp;
        const g = ctx.createGain();
        g.gain.setValueAtTime(vol, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f);
        f.connect(g);
        g.connect(this.music.out);
        src.start(t);
    }

    heartbeat(t) {
        if (!this.music) return;
        this.voice('sine', 70, t, 0.16, 0.6, 38);
        this.voice('sine', 64, t + 0.18, 0.14, 0.4, 36);
    }

    playStep(step, t, len) {
        const m = this.music;
        const lvl = m.intensity;
        // A minor progression: Am F C G, one chord per bar (16 steps).
        const roots = [55, 43.65, 65.41, 49];
        const chords = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
        const bar = Math.floor(step / 16) % 4;
        const s = step % 16;
        if (s % 4 === 0) this.voice('sine', 150, t, 0.22, m.boss ? 0.95 : 0.8, 45);                 // kick
        if (s % 4 === 2) this.voice('sawtooth', roots[bar] * 2, t, len * 1.8, 0.16);                  // off-beat bass
        if (s === 0) for (const f of chords[bar]) this.voice('sawtooth', f * (1 + (Math.random() - 0.5) * 0.004), t, len * 15, 0.035); // pad
        if (lvl >= 0 && s % 2 === 1) this.noiseHit(t, 0.03, 0.12, 7000);                              // hats
        if (lvl >= 4 && s % 2 === 0 && s % 4 !== 0) this.noiseHit(t, 0.025, 0.09, 8000);             // double-time hats
        if (lvl >= 2) {                                                                                 // arpeggio
            const notes = chords[bar];
            this.voice('square', notes[s % 3] * 2, t, len * 0.8, 0.045);
        }
        if (m.boss && s % 8 === 0) this.voice('sawtooth', roots[bar] * 4, t, len * 6, 0.08, roots[bar] * 4.2); // overdrive lead
        if (s === 8) this.noiseHit(t, 0.12, lvl >= 1 ? 0.22 : 0.14, 1500);                           // snare
    }

    /** Stops anything held (slow-mo hum, music) when the scene shuts down. */
    stopAll() {
        audio.stopSlowmoHum();
        this.stopMusic();
    }
}
