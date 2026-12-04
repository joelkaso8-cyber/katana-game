// Procedural sound effects: Web Audio oscillators and noise buffers only, no files.
// One AudioContext, created lazily on the first user gesture (browser autoplay
// rules). Every play* method is wrapped in try/catch so a missing or blocked
// audio device can never throw into the game loop (headless Chromium included).
import { CONFIG, Storage } from './config.js';
import { settings } from './settings.js';

// Public master volume is 0.6. The effects were mixed against a 0.25 master, so
// a fixed trim keeps the old loudness: 0.6 * 0.42 ≈ 0.25.
const MASTER_VOLUME = 0.6;
const MIX_TRIM = 0.42;
// Music (pause menu toggle): a quiet loop under the effects.
const MUSIC_VOLUME = 0.22;
const MUSIC_BPM = 112;
// Boss Phase 2 (Order C): the loop is synthesized live, so there is no playbackRate;
// the step scheduler runs this much faster instead (112 -> ~121 BPM).
export const MUSIC_PHASE2_RATE = 1.08;
// Chord roots (Hz) and the arpeggio's ratios: minor or major triad plus the octave.
const MINOR = [1, 1.189, 1.498, 2];
const MAJOR = [1, 1.26, 1.498, 2];
const MUSIC_CHORDS = [
    { root: 110.0, tones: MINOR },   // A
    { root: 87.31, tones: MAJOR },   // F
    { root: 130.81, tones: MAJOR },  // C
    { root: 98.0, tones: MAJOR },    // G
];

/** One short synth recipe per chip sfxLayer key (src/data/chips.js juice profiles). */
export const CHIP_SFX = {
    'sfx.parry.shock': (a) => { a.tone({ freq: 220, freqEnd: 70, dur: 0.22, type: 'sawtooth', vol: 0.3 }); a.noise({ dur: 0.12, vol: 0.25, highpass: 400 }); },
    'sfx.skykiller': (a) => a.tone({ freq: 660, freqEnd: 1320, dur: 0.18, type: 'square', vol: 0.18 }),
    'sfx.siphon': (a) => a.sweep({ from: 1600, to: 300, dur: 0.22, vol: 0.22 }),
    'sfx.overvolt': (a) => { a.noise({ dur: 0.08, vol: 0.3, highpass: 2500 }); a.tone({ freq: 1800, freqEnd: 900, dur: 0.08, type: 'square', vol: 0.12 }); },
    'sfx.glass': (a) => [1760, 2349].forEach((f, i) => a.tone({ freq: f, dur: 0.25, type: 'triangle', vol: 0.16, at: i * 0.04 })),
    'sfx.phantom': (a) => { a.tone({ freq: 90, freqEnd: 40, dur: 0.4, type: 'sawtooth', vol: 0.35 }); a.sweep({ from: 3000, to: 200, dur: 0.3, vol: 0.25 }); },
    'sfx.ion': (a) => [880, 1175, 1760].forEach((f, i) => a.tone({ freq: f, dur: 0.1, type: 'triangle', vol: 0.15, at: i * 0.035 })),
    'sfx.aegis': (a) => a.tone({ freq: 392, freqEnd: 784, dur: 0.25, type: 'sine', vol: 0.22 }),
};

export class SoundFX {
    constructor() {
        this.ctx = null;
        this.unlocked = false;
        this.masterGain = null;
        this.bus = null;
        this.muted = Storage.getNumber(CONFIG.STORAGE_KEYS.SOUND_MUTED) === 1;
        this.musicBus = null;
        this.musicTimer = null;
        this.musicWanted = false;
        this.musicDucked = false;
        this.musicRate = 1;       // tempo multiplier (setMusicRate)
        settings.onChange((key) => { if (key === 'sfx' || key === 'music') this.applySettings(); });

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
                this.bus.gain.value = settings.get('sfx') ? MIX_TRIM : 0;
                this.bus.connect(this.masterGain);
                this.musicBus = this.ctx.createGain();
                this.musicBus.gain.value = 0.0001;
                this.musicBus.connect(this.masterGain);
                this.unlocked = true;
                if (this.musicWanted) this.startMusic();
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

    /**
     * A subtle cue as an attack or hazard starts its warning: 'sniper' / 'laser' rising
     * sweep, 'brute' / 'geyser' low rumble, 'stalker' / 'teleport' reversed shimmer,
     * 'emp' pulsing rise, anything else a short blip. Every cue ends in one gain node
     * (peak <= 0.12) on this.bus, so mute and the SFX setting apply as for any effect.
     */
    playTelegraph(kind) {
        const c = this.ctx;
        if (!this.canPlay() || !c || !this.bus || c.state !== 'running' || !settings.get('sfx')) return;
        const now = c.currentTime;
        const out = c.createGain();
        out.connect(this.bus);
        const envelope = (peak, attack, dur) => {
            out.gain.setValueAtTime(0.0001, now);
            out.gain.linearRampToValueAtTime(Math.min(0.12, peak), now + attack);
            out.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        };
        const osc = (type, from, to, dur) => {
            const o = c.createOscillator();
            o.type = type;
            o.frequency.setValueAtTime(from, now);
            if (to) o.frequency.exponentialRampToValueAtTime(to, now + dur);
            o.start(now);
            o.stop(now + dur + 0.02);
            return o;
        };
        switch (kind) {
            case 'sniper':
            case 'laser':
                osc('sine', 1200, 2400, 0.18).connect(out);
                envelope(0.08, 0.02, 0.18);
                break;
            case 'brute':
            case 'geyser':
                osc('triangle', 70, 55, 0.35).connect(out);
                envelope(0.12, 0.15, 0.35);
                break;
            case 'stalker':
            case 'teleport': {
                // Reversed feel: band-passed noise that swells in and cuts off sharply.
                const src = this.noiseSource(0.25);
                const bp = c.createBiquadFilter();
                bp.type = 'bandpass';
                bp.Q.value = 4;
                bp.frequency.setValueAtTime(3000, now);
                bp.frequency.exponentialRampToValueAtTime(6000, now + 0.25);
                src.connect(bp).connect(out);
                out.gain.setValueAtTime(0.0001, now);
                out.gain.exponentialRampToValueAtTime(0.1, now + 0.22);
                out.gain.linearRampToValueAtTime(0.0001, now + 0.25);
                src.start(now);
                break;
            }
            case 'emp': {
                // A rising square, amplitude-modulated by an 18 Hz LFO (gain 0..1).
                const am = c.createGain();
                am.gain.value = 0.5;
                const depth = c.createGain();
                depth.gain.value = 0.5;
                osc('sine', 18, null, 0.3).connect(depth).connect(am.gain);
                osc('square', 220, 440, 0.3).connect(am).connect(out);
                envelope(0.07, 0.25, 0.3);
                break;
            }
            default: {
                const src = this.noiseSource(0.04);
                const hp = c.createBiquadFilter();
                hp.type = 'highpass';
                hp.frequency.value = 2500;
                src.connect(hp).connect(out);
                envelope(0.08, 0.005, 0.04);
                src.start(now);
            }
        }
    }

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

    playBossEnrage() {
        this.tone({ freq: 150, freqEnd: 55, dur: 0.45, type: 'sawtooth', vol: 0.3 });
        this.noise({ dur: 0.3, vol: 0.3, highpass: 300 });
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

    /** Protocol Chip sounds (M5): a sfxLayer or sting key from src/data/chips.js. Unknown keys are silent. */
    playChipSfx(key) {
        if (!this.canPlay()) return;
        if (key && key.startsWith('sting.')) {
            // Synergy sting: a rising fifth-and-octave arpeggio over a low hit.
            this.tone({ freq: 110, freqEnd: 55, dur: 0.3, type: 'sawtooth', vol: 0.22 });
            [523, 784, 1047, 1568].forEach((f, i) => this.tone({ freq: f, dur: 0.18, type: 'square', vol: 0.12, at: i * 0.055 }));
            return;
        }
        const r = CHIP_SFX[key];
        if (r) r(this);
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

    /** A short blip for menu choices (pause menu). */
    playUiClick() {
        this.tone({ freq: 880, dur: 0.04, type: 'square', vol: 0.12 });
    }

    // ----- Settings (pause menu): SFX on the effects bus, music on its own bus -----

    applySettings() {
        if (!this.ctx) return;
        const now = this.ctx.currentTime;
        this.bus.gain.setTargetAtTime(settings.get('sfx') ? MIX_TRIM : 0, now, 0.02);
        if (!settings.get('music')) this.stopMusic();
        else if (this.musicWanted) this.startMusic();
    }

    // ----- Synthwave loop (procedural, 112 BPM, Am - F - C - G, two bars each) -----
    // A look-ahead scheduler queues 16th-note steps ~0.25 s ahead on the audio clock,
    // so the beat stays steady whatever the frame rate. Kick, snare, hats, a saw bass
    // and a filtered square arpeggio; every voice goes through musicBus.

    startMusic() {
        this.musicWanted = true;
        try {
            if (!this.unlocked || !this.ctx || !settings.get('music') || this.musicTimer) return;
            const now = this.ctx.currentTime;
            this.musicBus.gain.cancelScheduledValues(now);
            this.musicBus.gain.setValueAtTime(0.0001, now);
            this.musicBus.gain.linearRampToValueAtTime(this.musicLevel(), now + 0.4);
            this.musicStep = 0;
            this.musicNext = now + 0.05;
            this.musicTimer = setInterval(() => this.scheduleMusic(), 50);
            this.scheduleMusic();
        } catch (_) { /* no music */ }
    }

    /** Fades the loop out over 0.4 s and stops scheduling. keepWanted: resume later. */
    stopMusic(keepWanted = true) {
        if (!keepWanted) this.musicWanted = false;
        try {
            if (this.musicTimer) clearInterval(this.musicTimer);
            this.musicTimer = null;
            if (!this.ctx || !this.musicBus) return;
            const now = this.ctx.currentTime;
            this.musicBus.gain.cancelScheduledValues(now);
            this.musicBus.gain.setValueAtTime(Math.max(0.0001, this.musicBus.gain.value), now);
            this.musicBus.gain.linearRampToValueAtTime(0.0001, now + 0.4);
        } catch (_) { /* ignore */ }
    }

    /** Pause menu: the loop drops to a third under the menu, back up after. */
    duckMusic(on) {
        this.musicDucked = !!on;
        try {
            if (!this.ctx || !this.musicTimer) return;
            this.musicBus.gain.setTargetAtTime(this.musicLevel(), this.ctx.currentTime, 0.08);
        } catch (_) { /* ignore */ }
    }

    /** Tempo multiplier for the loop's step scheduler: 1, or MUSIC_PHASE2_RATE in a boss's Phase 2. */
    setMusicRate(rate = 1) {
        this.musicRate = rate > 0 ? rate : 1;
    }

    musicLevel() {
        return MUSIC_VOLUME * (this.musicDucked ? 0.35 : 1);
    }

    get musicPlaying() {
        return !!this.musicTimer;
    }

    scheduleMusic() {
        if (!this.ctx) return;
        const stepDur = 60 / (MUSIC_BPM * this.musicRate) / 4;
        while (this.musicNext < this.ctx.currentTime + 0.25) {
            this.musicVoices(this.musicStep, this.musicNext, stepDur);
            this.musicNext += stepDur;
            this.musicStep = (this.musicStep + 1) % (16 * 8);
        }
    }

    musicVoices(step, t, stepDur) {
        const chord = MUSIC_CHORDS[Math.floor(step / 32) % MUSIC_CHORDS.length];
        const beat = step % 16;
        if (beat % 4 === 0) this.musicTone('sine', 150, t, 0.2, 0.55, null, 45);              // kick
        if (beat === 4 || beat === 12) this.musicNoise(t, 0.12, 0.16, 1800);                   // snare
        if (beat % 4 === 2) this.musicNoise(t, 0.03, 0.05, 7000);                             // hat
        if (beat % 2 === 0) {
            const oct = beat % 8 === 4 ? 2 : 1;
            this.musicTone('sawtooth', chord.root * oct, t, stepDur * 1.8, 0.13, 650);         // bass
        }
        const arp = chord.tones[step % chord.tones.length] * chord.root * 4;
        this.musicTone('square', arp, t, stepDur * 0.9, 0.035, 2200);                          // arpeggio
    }

    musicTone(type, freq, t, dur, vol, cutoff = null, freqEnd = null) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, t);
        if (freqEnd !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t + dur);
        gain.gain.setValueAtTime(0.0001, t);
        gain.gain.linearRampToValueAtTime(vol, t + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        let head = osc;
        if (cutoff) {
            const f = this.ctx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = cutoff;
            osc.connect(f);
            head = f;
        }
        head.connect(gain);
        gain.connect(this.musicBus);
        osc.start(t);
        osc.stop(t + dur + 0.02);
    }

    musicNoise(t, dur, vol, highpass) {
        const src = this.noiseSource(dur);
        const f = this.ctx.createBiquadFilter();
        f.type = 'highpass';
        f.frequency.value = highpass;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        src.connect(f);
        f.connect(gain);
        gain.connect(this.musicBus);
        src.start(t);
        src.stop(t + dur + 0.02);
    }
}

// Older name, kept so existing imports keep working.
export const AudioManager = SoundFX;

export const audio = new SoundFX();
