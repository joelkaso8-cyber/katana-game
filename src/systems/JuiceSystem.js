// Game feel: hitstop (with a burst cap), directional camera kicks and the slow-mo energy bar.
//
// Hitstop: every frame spent frozen is logged; once 30 frames fall inside the rolling 1 s
// window, new hitstops are refused (and a running one is cut to the budget left), so a
// chain of crits never turns into a slideshow.
// Shake: a kick of the camera's follow offset against the hit direction that springs back,
// scaled by the Screen Shake setting (Off / Low / Med / High).
// Slow-mo energy 0..1: drains 1.0 per real second while active (slower with the slowMoMax
// upgrade), +0.25 per kill and per parry, 0.08/s idle regen, 0.15 needed to start.
import { SOV } from '../data/sovereign.js';

const SHAKE_SCALE = { Off: 0, Low: 0.5, Med: 1, High: 1.6 };

export class JuiceSystem {
    constructor(scene) {
        this.scene = scene;
        this.frameLog = [];        // real timestamps of frames spent in hitstop
        this.hitstops = [];        // recent { ms, reason, t } (tests read it)
        this.hitstopCount = 0;
        this.cappedCount = 0;
        this.shakeCount = 0;
        this.kick = { x: 0, y: 0 };
        this.look = { x: 0, y: 0 };  // smoothed aim look-ahead
        this.energy = 1;
        this.drainMult = 1;        // < 1 with the slowMoMax upgrade
        this.slowmoScale = SOV.SLOWMO_SCALE;
    }

    settings() { return this.scene.settings; }

    // ----- Hitstop -----

    pruneLog(now) {
        const from = now - SOV.HITSTOP_BURST_WINDOW_MS;
        while (this.frameLog.length && this.frameLog[0] < from) this.frameLog.shift();
    }

    /** Frames of hitstop still allowed in the current 1 s window. */
    budgetFrames(now = performance.now()) {
        this.pruneLog(now);
        return Math.max(0, SOV.HITSTOP_BURST_FRAMES - this.frameLog.length);
    }

    hitstop(ms, reason = 'hit') {
        const now = performance.now();
        const s = this.settings();
        if (s && s.get('hitstop') === 'Off') return false;
        const budget = this.budgetFrames(now);
        if (budget <= 0) {
            this.cappedCount++;
            return false;
        }
        const capped = Math.min(ms, budget * (1000 / 60));
        if (!this.scene.fsm.startHitstop(capped, now)) return false;
        this.hitstopCount++;
        this.hitstops.push({ ms, reason, t: now });
        if (this.hitstops.length > 20) this.hitstops.shift();
        this.scene.events.emit('juice:hitstop', ms, reason);
        return true;
    }

    /** Called each frame the scene is in HITSTOP. */
    logHitstopFrame(now) {
        this.frameLog.push(now);
        if (this.budgetFrames(now) <= 0) this.scene.fsm.hitstopUntil = Math.min(this.scene.fsm.hitstopUntil, now);
    }

    // ----- Shake -----

    shakeScale() {
        const s = this.settings();
        return SHAKE_SCALE[s ? s.get('shake') : 'Med'] ?? 1;
    }

    /** Kicks the camera against (dx, dy) by `mag` px. */
    shake(dx, dy, mag = 8) {
        this.shakeCount++;
        const k = this.shakeScale();
        if (!k) return;
        const len = Math.hypot(dx, dy) || 1;
        this.kick.x += (-dx / len) * mag * k;
        this.kick.y += (-dy / len) * mag * k;
        const lim = 28;
        this.kick.x = Math.max(-lim, Math.min(lim, this.kick.x));
        this.kick.y = Math.max(-lim, Math.min(lim, this.kick.y));
        this.scene.events.emit('juice:shake', mag);
    }

    /** Big omnidirectional shake (boss slams, death). */
    rumble(ms = 200, intensity = 0.006) {
        this.shakeCount++;
        const k = this.shakeScale();
        if (k) this.scene.cameras.main.shake(ms, intensity * k);
    }

    /** Springs the kick back, eases the look-ahead toward the aim, applies both to the follow offset. */
    updateCamera(realDt) {
        const decay = Math.pow(0.0005, realDt); // ~90% gone after 0.3 s
        this.kick.x *= decay;
        this.kick.y *= decay;
        const p = this.scene.player;
        const L = p && !p.dead ? SOV.CAMERA_LOOKAHEAD : 0;
        const k = 1 - Math.pow(0.03, realDt);
        this.look.x += ((p ? Math.cos(p.aim) * L : 0) - this.look.x) * k;
        this.look.y += ((p ? Math.sin(p.aim) * L : 0) - this.look.y) * k;
        // Phaser centres on target - offset, so the look-ahead goes in negated.
        this.scene.cameras.main.setFollowOffset(this.kick.x - this.look.x, this.kick.y - this.look.y);
    }

    // ----- Slow-mo energy -----

    canStartSlowmo() { return this.energy >= SOV.SLOWMO_MIN; }

    addEnergy(amount) {
        this.energy = Math.min(1, this.energy + amount);
    }

    /** realDt in seconds. Returns false when active slow-mo ran dry. */
    updateEnergy(realDt, active) {
        if (active) {
            this.energy = Math.max(0, this.energy - SOV.SLOWMO_DRAIN * this.drainMult * realDt);
            return this.energy > 0;
        }
        this.energy = Math.min(1, this.energy + SOV.SLOWMO_REGEN * realDt);
        return true;
    }
}
