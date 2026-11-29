// Emits the hooks in src/data/hooks.js on a Phaser-style event emitter (anything
// with emit/on/off). One payload object per hook. Unknown hook names throw, so a
// typo can never silently emit an event nobody listens to.
// `log` keeps the last LOG_SIZE emissions (name + primitive payload fields) for
// tests and debugging; it never holds game objects.
import { HOOKS, ON_HIT_SOURCES } from '../data/hooks.js';

const LOG_SIZE = 64;

function primitives(payload) {
    const out = {};
    for (const [k, v] of Object.entries(payload || {})) {
        if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) out[k] = v;
    }
    return out;
}

export class HookBus {
    constructor(emitter) {
        this.emitter = emitter;
        this.log = [];
        this.seq = 0;
    }

    static eventOf(name) {
        const h = HOOKS[name];
        if (!h) throw new Error(`Unknown hook "${name}" (see src/data/hooks.js)`);
        return h.event;
    }

    emit(name, payload = {}) {
        const event = HookBus.eventOf(name);
        if (name === 'onHit' && !ON_HIT_SOURCES.includes(payload.source)) {
            // Loud but non-fatal: the hit still lands, and tests (zero console errors) catch it.
            console.error(`HookBus: onHit source "${payload.source}" is not in ON_HIT_SOURCES`);
        }
        this.seq += 1;
        this.log.push({ seq: this.seq, name, ...primitives(payload) });
        if (this.log.length > LOG_SIZE) this.log.shift();
        this.emitter.emit(event, payload);
    }

    on(name, fn, context) {
        this.emitter.on(HookBus.eventOf(name), fn, context);
        return this;
    }

    off(name, fn, context) {
        this.emitter.off(HookBus.eventOf(name), fn, context);
        return this;
    }
}
