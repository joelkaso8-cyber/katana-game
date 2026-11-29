// Procedural sound effects: Web Audio oscillators and noise buffers only, no files.
// One AudioContext, created lazily on the first user gesture (browser autoplay
// rules). Every play* method is wrapped in try/catch so a missing or blocked
// audio device can never throw into the game loop (headless Chromium included).
import { CONFIG, Storage } from './config.js';

// Public master volume is 0.6. The effects were mixed against a 0.25 master, so
// a fixed trim keeps the old loudness: 0.6 * 0.42 ≈ 0.25.
const MASTER_VOLUME = 0.6;
const MIX_TRIM = 0.42;

export class SoundFX {
    constructor() {
        this.ctx = null;
        this.unlocked = false;
        this.masterGain = null;
        this.bus = null;
        this.slowmoOsc = null;
        this.slowmoGain = null;
        this.slowmoFilter = null;
        this.muted = Storage.getNumber(CONFIG.STORAGE_KEYS.SOUND_MUTED) === 1;

        // Guard every play* method: audio problems must stay silent.
        for (const name of Object.getOwnPropertyNames(SoundFX.prototype)) {
            if (!name.startsWith('play') || typeof this[name] !== 'function') continue;
            const fn = this[name];
            this[name] = (...args) => {
                try { return fn.apply(this, args); } catch (_) { return undefined; }
            };
        }

        // The first click, key or touch anywhere on the page unlocks audio. touchstart /
        // touchend cover older iOS Safari (no pointer events, and it only resumes audio
        // inside a touch gesture). The listeners stay until the context is really
        // running, so a context the phone suspends again is resumed on the next tap.
        if (typeof window !== 'undefined' && window.addEventListener) {
            const events = ['pointerdown', 'touchstart', 'touchend', 'keydown'];
            const onGesture = () => {
                this.unlock();
                if (this.ctx && this.ctx.state === 'running') {
                    for (const ev of events) window.removeEventListener(ev, onGesture, true);
                }
            };
            for (const ev of events) window.addEventListener(ev, onGesture, { capture: true, passive: true });
        }
    }

    unlock() {
        try {
            if (!this.ctx) {
                const Ctx = window.AudioContext || window.webkitAudioContext;
                if (!Ctx) return;
                this.ctx = new Ctx();
                this.masterGain = this.ctx.createGain();
                this.masterGain.gain.value = this.muted ? 0 : MASTER_VOLUME;
                this.masterGain.connect(this.ctx.destination);
                this.bus = this.ctx.createGain();
                this.bus.gain.value = MIX_TRIM;
                this.bus.connect(this.masterGain);
                this.unlocked = true;
            }
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
        } catch (_) {
            // No Web Audio: the game simply stays silent.
        }
    }

    /**
     * True while the browser holds Web Audio until a user gesture (the menu's start
     * gate then asks for one). Asking creates the context now; it stays suspended
     * until the first key, click or tap, which the window listeners above resume.
     * No Web Audio at all counts as not locked: there is nothing to unlock.
     */
    isLocked() {
        this.unlock();
        return !!this.ctx && this.ctx.state !== 'running';
    }

    // ----- Mute (M key), saved in localStorage -----

    setMuted(muted) {
        this.muted = !!muted;
        Storage.setNumber(CONFIG.STORAGE_KEYS.SOUND_MUTED, this.muted ? 1 : 0);
        try {
            if (this.masterGain) {
                const now = this.ctx.currentTime;
                this.masterGain.gain.cancelScheduledValues(now);
                this.masterGain.gain.setValueAtTime(this.muted ? 0 : MASTER_VOLUME, now);
            }
        } catch (_) { /* ignore */ }
        return this.muted;
    }

    toggleMute() {
        return this.setMuted(!this.muted);
    }

    canPlay() {
        return this.unlocked && !this.muted;
    }

    // ----- Building blocks -----

    tone({ freq = 440, dur = 0.1, type = 'square', vol = 0.5, freqEnd = null, attack = 0.005, at = 0 }) {
        if (!this.canPlay()) return;
        const now = this.ctx.currentTime + at;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now);
        if (freqEnd !== null) {
            osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), now + dur);
        }
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(vol, now + attack);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(this.bus);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    }

    noiseSource(dur) {
        const size = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
        const buffer = this.ctx.createBuffer(1, size, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        return source;
    }

    noise({ dur = 0.08, vol = 0.4, highpass = 800 }) {
        if (!this.canPlay()) return;
        const now = this.ctx.currentTime;
        const source = this.noiseSource(dur);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = highpass;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(this.bus);
        source.start(now);
    }

    // Noise through a low-pass filter whose cutoff glides from `from` to `to` Hz.
    sweep({ from, to, dur = 0.35, vol = 0.3 }) {
        if (!this.canPlay()) return;
        const now = this.ctx.currentTime;
        const source = this.noiseSource(dur);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 6;
        filter.frequency.setValueAtTime(from, now);
        filter.frequency.exponentialRampToValueAtTime(to, now + dur);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(vol, now + dur * 0.3);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(this.bus);
        source.start(now);
    }

    // ----- Effects -----

    playSlash() {
        this.noise({ dur: 0.08, vol: 0.35, highpass: 1500 });
        this.tone({ freq: 920, freqEnd: 280, dur: 0.08, type: 'sawtooth', vol: 0.15 });
    }

    playHit() {
        this.tone({ freq: 180, freqEnd: 55, dur: 0.12, type: 'square', vol: 0.4 });
        this.noise({ dur: 0.08, vol: 0.5, highpass: 400 });
    }

    playParry() {
        this.tone({ freq: 1650, freqEnd: 2450, dur: 0.12, type: 'triangle', vol: 0.4 });
        this.tone({ freq: 820, freqEnd: 1650, dur: 0.1, type: 'square', vol: 0.18 });
    }

    // Older name for the bullet deflect sound.
    playDeflect() {
        this.playParry();
    }

    playShard() {
        this.tone({ freq: 880, dur: 0.07, type: 'sine', vol: 0.22 });
        this.tone({ freq: 1320, dur: 0.075, type: 'sine', vol: 0.22, at: 0.075 });
    }

    // A filtered whoosh: the cutoff falls when slow-mo starts and rises when it ends.
    playSlowMo(active) {
        if (active) this.sweep({ from: 3200, to: 260, dur: 0.38, vol: 0.32 });
        else this.sweep({ from: 260, to: 3200, dur: 0.3, vol: 0.26 });
    }

    playDash() {
        this.noise({ dur: 0.14, vol: 0.4, highpass: 600 });
        this.tone({ freq: 420, freqEnd: 110, dur: 0.12, type: 'sawtooth', vol: 0.2 });
    }

    playJump() {
        this.tone({ freq: 310, freqEnd: 520, dur: 0.09, type: 'triangle', vol: 0.22 });
    }

    playHurt() {
        this.tone({ freq: 210, freqEnd: 75, dur: 0.2, type: 'sawtooth', vol: 0.45 });
        this.noise({ dur: 0.12, vol: 0.4, highpass: 300 });
    }

    playDefeat() {
        this.tone({ freq: 580, freqEnd: 110, dur: 0.25, type: 'square', vol: 0.28 });
        this.noise({ dur: 0.2, vol: 0.35, highpass: 500 });
    }

    playSpawn() {
        this.tone({ freq: 220, freqEnd: 620, dur: 0.15, type: 'triangle', vol: 0.2 });
    }

    playTeleport() {
        this.tone({ freq: 1400, freqEnd: 180, dur: 0.18, type: 'sine', vol: 0.25 });
        this.sweep({ from: 400, to: 4000, dur: 0.2, vol: 0.18 });
    }

    playGameOver() {
        this.tone({ freq: 290, freqEnd: 55, dur: 0.6, type: 'sawtooth', vol: 0.4 });
        this.tone({ freq: 145, freqEnd: 30, dur: 0.8, type: 'square', vol: 0.3 });
    }

    playVictory() {
        [523, 659, 784, 1046].forEach((f, i) => {
            this.tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.3, at: i * 0.1 });
        });
    }

    playLevelUp() {
        [392, 523, 659].forEach((f, i) => {
            this.tone({ freq: f, dur: 0.16, type: 'square', vol: 0.18, at: i * 0.07 });
        });
    }

    playPickup() {
        this.tone({ freq: 1180 + Math.random() * 120, freqEnd: 1760, dur: 0.07, type: 'triangle', vol: 0.14 });
    }

    playChest() {
        [660, 880, 1320].forEach((f, i) => {
            this.tone({ freq: f, dur: 0.12, type: 'triangle', vol: 0.2, at: i * 0.06 });
        });
    }

    playExplosion() {
        this.noise({ dur: 0.45, vol: 0.6, highpass: 120 });
        this.tone({ freq: 140, freqEnd: 32, dur: 0.45, type: 'sawtooth', vol: 0.4 });
    }

    playBlip(pitch = 440, waveType = 'square') {
        this.tone({ freq: pitch, dur: 0.025, type: waveType, vol: 0.06, attack: 0.002 });
    }

    playGuardBlip() {
        this.tone({ freq: 180 + Math.random() * 40, dur: 0.03, type: 'sawtooth', vol: 0.05 });
        if (Math.random() < 0.3) this.noise({ dur: 0.02, vol: 0.03, highpass: 2000 });
    }

    // ----- Slow-mo hum (held while slow-mo is on) -----

    startSlowmoHum() {
        try {
            if (!this.canPlay() || this.slowmoOsc) return;
            const now = this.ctx.currentTime;
            this.slowmoOsc = this.ctx.createOscillator();
            this.slowmoOsc.type = 'sawtooth';
            this.slowmoOsc.frequency.value = 88;
            this.slowmoFilter = this.ctx.createBiquadFilter();
            this.slowmoFilter.type = 'lowpass';
            this.slowmoFilter.frequency.value = 480;
            this.slowmoGain = this.ctx.createGain();
            this.slowmoGain.gain.setValueAtTime(0.0001, now);
            this.slowmoGain.gain.linearRampToValueAtTime(0.12, now + 0.1);
            this.slowmoOsc.connect(this.slowmoFilter);
            this.slowmoFilter.connect(this.slowmoGain);
            this.slowmoGain.connect(this.bus);
            this.slowmoOsc.start(now);
        } catch (_) { /* ignore */ }
    }

    stopSlowmoHum() {
        try {
            if (!this.slowmoOsc) return;
            const now = this.ctx.currentTime;
            this.slowmoGain.gain.cancelScheduledValues(now);
            this.slowmoGain.gain.setValueAtTime(this.slowmoGain.gain.value, now);
            this.slowmoGain.gain.linearRampToValueAtTime(0.0001, now + 0.15);
            const { slowmoOsc: osc, slowmoFilter: filter, slowmoGain: gain } = this;
            this.slowmoOsc = this.slowmoFilter = this.slowmoGain = null;
            setTimeout(() => {
                try { osc.stop(); osc.disconnect(); filter.disconnect(); gain.disconnect(); } catch (_) { /* ignore */ }
            }, 200);
        } catch (_) { /* ignore */ }
    }
}

// Older name, kept so existing imports keep working.
export const AudioManager = SoundFX;

export const audio = new SoundFX();
