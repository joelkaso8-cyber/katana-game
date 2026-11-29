// SovereignGameScene.state: PLAY · HITSTOP · SLOWMO · PERK_DRAFT · BOSS_INTRO · SHRINE ·
// PAUSED · DEAD · RESTARTING.
//
// - HITSTOP freezes the world for a few real milliseconds, then returns to the state it
//   interrupted (PLAY or SLOWMO).
// - Overlays (PERK_DRAFT, SHRINE, BOSS_INTRO, PAUSED) call physics.world.pause(), remember
//   the exact timeScale in force and restore it when they close (never a blind 1.0).
//   Requests that arrive while an overlay is open wait in a FIFO queue.
import { SOV } from '../data/sovereign.js';

export const STATE = Object.freeze(Object.fromEntries(SOV.STATES.map((s) => [s, s])));
const OVERLAYS = new Set([STATE.PERK_DRAFT, STATE.SHRINE, STATE.BOSS_INTRO, STATE.PAUSED]);
const LIVE = new Set([STATE.PLAY, STATE.SLOWMO]);

export class GameStateMachine {
    constructor(scene) {
        this.scene = scene;
        this.state = STATE.PLAY;
        this.timeScale = 1;       // world simulation scale (slow-mo lowers it)
        this.overlay = null;      // { state, prevState, prevTimeScale, onClose }
        this.queue = [];
        this.hitstopUntil = 0;
        this.hitstopPrev = null;
        this.history = [];        // last transitions (tests / debugging)
    }

    is(s) { return this.state === s; }
    /** World entities move (PLAY / SLOWMO, plus DEAD's slow fade-out). */
    get simulating() { return LIVE.has(this.state) || this.state === STATE.DEAD; }
    /** Player input may act now. */
    get acceptsInput() { return LIVE.has(this.state); }
    get inOverlay() { return !!this.overlay; }

    set(next) {
        if (next === this.state) return;
        this.history.push(`${this.state}>${next}`);
        if (this.history.length > 40) this.history.shift();
        const prev = this.state;
        this.state = next;
        this.scene.events.emit('state:change', next, prev);
    }

    // ----- Slow-mo -----

    enterSlowmo(scale) {
        if (!LIVE.has(this.state)) return false;
        this.timeScale = scale;
        this.set(STATE.SLOWMO);
        return true;
    }

    exitSlowmo() {
        if (this.state === STATE.SLOWMO) {
            this.timeScale = 1;
            this.set(STATE.PLAY);
        } else if (this.hitstopPrev === STATE.SLOWMO) {
            this.hitstopPrev = STATE.PLAY; // hitstop ends into PLAY
            this.timeScale = 1;
        } else if (this.overlay && this.overlay.prevState === STATE.SLOWMO) {
            this.overlay.prevState = STATE.PLAY;
            this.overlay.prevTimeScale = 1;
        }
    }

    // ----- Hitstop -----

    startHitstop(ms, now) {
        if (!LIVE.has(this.state) && this.state !== STATE.HITSTOP) return false;
        if (this.state === STATE.HITSTOP) {
            this.hitstopUntil = Math.max(this.hitstopUntil, now + ms);
            return true;
        }
        this.hitstopPrev = this.state;
        this.hitstopUntil = now + ms;
        this.scene.physics.world.pause();
        this.set(STATE.HITSTOP);
        return true;
    }

    /** Called every frame; ends the hitstop when its real time is up. True when it ended. */
    updateHitstop(now) {
        if (this.state !== STATE.HITSTOP || now < this.hitstopUntil) return false;
        this.scene.physics.world.resume();
        const back = this.hitstopPrev || STATE.PLAY;
        this.hitstopPrev = null;
        this.set(back);
        this.flushQueue(); // an overlay requested mid-hitstop (boss kill -> draft) opens now
        return true;
    }

    // ----- Overlays -----

    /** Opens an overlay now, or queues it behind the open one. */
    requestOverlay(state, open, onClose) {
        if (!OVERLAYS.has(state)) throw new Error(`not an overlay state: ${state}`);
        if (this.state === STATE.DEAD || this.state === STATE.RESTARTING) return false;
        if (this.overlay || this.state === STATE.HITSTOP) {
            this.queue.push({ state, open, onClose });
            return true;
        }
        this.openOverlay({ state, open, onClose });
        return true;
    }

    openOverlay(req) {
        this.overlay = {
            state: req.state,
            prevState: LIVE.has(this.state) ? this.state : STATE.PLAY,
            prevTimeScale: this.timeScale,
            onClose: req.onClose,
        };
        this.scene.physics.world.pause();
        this.set(req.state);
        if (req.open) req.open();
    }

    closeOverlay(result) {
        const o = this.overlay;
        if (!o) return;
        this.overlay = null;
        this.timeScale = o.prevTimeScale; // exact prior scale
        this.scene.physics.world.resume();
        this.set(o.prevState);
        if (o.onClose) o.onClose(result);
        this.flushQueue();
    }

    flushQueue() {
        if (this.overlay || !LIVE.has(this.state) || !this.queue.length) return;
        this.openOverlay(this.queue.shift());
    }

    hasQueued(state) {
        return this.queue.some((q) => q.state === state) || (this.overlay && this.overlay.state === state);
    }

    // ----- Terminal states -----

    die() {
        this.queue.length = 0;
        if (this.overlay) {
            this.overlay = null;
            this.scene.physics.world.resume();
        }
        if (this.state === STATE.HITSTOP) this.scene.physics.world.resume();
        this.timeScale = 0.25;
        this.set(STATE.DEAD);
    }

    restarting() {
        this.queue.length = 0;
        this.overlay = null;
        this.set(STATE.RESTARTING);
    }
}
