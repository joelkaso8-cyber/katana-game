export class AudioManager {
    constructor() {
        this.ctx = null;
        this.unlocked = false;
        this.masterGain = null;
        this.slowmoOsc = null;
        this.slowmoGain = null;
        this.slowmoFilter = null;
    }

    unlock() {
        if (this.unlocked) return;
        try {
            this.ctx = new (window.AudioContext || window.webkitAudioContext)();
            if (this.ctx.state === 'suspended') this.ctx.resume();
            this.masterGain = this.ctx.createGain();
            this.masterGain.gain.value = 0.25;
            this.masterGain.connect(this.ctx.destination);
            this.unlocked = true;
        } catch (e) {
            console.warn('Web Audio unavailable:', e);
        }
    }

    tone({ freq = 440, dur = 0.1, type = 'square', vol = 0.5, freqEnd = null, attack = 0.005 }) {
        if (!this.unlocked) return;
        const now = this.ctx.currentTime;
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
        gain.connect(this.masterGain);
        osc.start(now);
        osc.stop(now + dur + 0.02);
    }

    noise({ dur = 0.08, vol = 0.4, highpass = 800 }) {
        if (!this.unlocked) return;
        const now = this.ctx.currentTime;
        const bufferSize = Math.floor(this.ctx.sampleRate * dur);
        const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i++) data[i] = Math.random() * 2 - 1;

        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.value = highpass;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(vol, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        source.connect(filter);
        filter.connect(gain);
        gain.connect(this.masterGain);
        source.start(now);
    }

    playSlash() {
        this.noise({ dur: 0.09, vol: 0.35, highpass: 1500 });
        this.tone({ freq: 920, freqEnd: 280, dur: 0.09, type: 'sawtooth', vol: 0.15 });
    }

    playHit() {
        this.tone({ freq: 180, freqEnd: 55, dur: 0.12, type: 'square', vol: 0.4 });
        this.noise({ dur: 0.08, vol: 0.5, highpass: 400 });
    }

    playDeflect() {
        this.tone({ freq: 1650, freqEnd: 2450, dur: 0.13, type: 'triangle', vol: 0.4 });
        this.tone({ freq: 820, freqEnd: 1650, dur: 0.1, type: 'square', vol: 0.18 });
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

    playGameOver() {
        this.tone({ freq: 290, freqEnd: 55, dur: 0.6, type: 'sawtooth', vol: 0.4 });
        this.tone({ freq: 145, freqEnd: 30, dur: 0.8, type: 'square', vol: 0.3 });
    }

    playVictory() {
        [523, 659, 784, 1046].forEach((f, i) => {
            setTimeout(() => this.tone({ freq: f, dur: 0.22, type: 'triangle', vol: 0.3 }), i * 100);
        });
    }

    playLevelUp() {
        [392, 523, 659].forEach((f, i) => {
            setTimeout(() => this.tone({ freq: f, dur: 0.16, type: 'square', vol: 0.18 }), i * 70);
        });
    }

    playPickup() {
        this.tone({ freq: 1180 + Math.random() * 120, freqEnd: 1760, dur: 0.07, type: 'triangle', vol: 0.14 });
    }

    playChest() {
        [660, 880, 1320].forEach((f, i) => {
            setTimeout(() => this.tone({ freq: f, dur: 0.12, type: 'triangle', vol: 0.2 }), i * 60);
        });
    }

    playExplosion() {
        this.noise({ dur: 0.45, vol: 0.6, highpass: 120 });
        this.tone({ freq: 140, freqEnd: 32, dur: 0.45, type: 'sawtooth', vol: 0.4 });
    }

    startSlowmoHum() {
        if (!this.unlocked || this.slowmoOsc) return;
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
        this.slowmoGain.connect(this.masterGain);
        this.slowmoOsc.start(now);
    }

    stopSlowmoHum() {
        if (!this.slowmoOsc) return;
        const now = this.ctx.currentTime;
        this.slowmoGain.gain.cancelScheduledValues(now);
        this.slowmoGain.gain.setValueAtTime(this.slowmoGain.gain.value, now);
        this.slowmoGain.gain.linearRampToValueAtTime(0.0001, now + 0.15);
        const { slowmoOsc: osc, slowmoFilter: filter, slowmoGain: gain } = this;
        this.slowmoOsc = this.slowmoFilter = this.slowmoGain = null;
        setTimeout(() => {
            try { osc.stop(); osc.disconnect(); filter.disconnect(); gain.disconnect(); } catch (_) {}
        }, 200);
    }

    playBlip(pitch = 440, waveType = 'square') {
        this.tone({
            freq: pitch, dur: 0.025, type: waveType,
            vol: 0.06, attack: 0.002,
        });
    }

    playGuardBlip() {
        this.tone({
            freq: 180 + Math.random() * 40, dur: 0.03,
            type: 'sawtooth', vol: 0.05,
        });
        if (Math.random() < 0.3) {
            this.noise({ dur: 0.02, vol: 0.03, highpass: 2000 });
        }
    }
}

export const audio = new AudioManager();