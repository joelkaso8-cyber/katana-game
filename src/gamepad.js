// Controllers (Phase O). One hub polls navigator.getGamepads() once per game step
// (main.js hooks it to Phaser's 'prestep'), so every scene sees the same snapshot
// and the same "pressed this step" edges. Standard mapping (Xbox names):
//   fight:   left stick / D-pad move (down = drop), A jump, X slash, B or RB dash,
//            LT / RT / LB hold slow-mo
//   screens: A confirm / advance, Y skip dialogue, D-pad or stick to pick a card or
//            choice, Start = A on menus and end cards
// The left stick is folded into the D-pad directions, so menus and movement read
// one set of booleans. Nothing here throws: no API or no pads just means no input.

export const BTN = {
    A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7,
    BACK: 8, START: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15,
};

const STICK_DEAD = 0.35;   // movement threshold on the left stick
const STICK_DOWN = 0.6;    // stick-down for drop-through / menu down needs a firmer push
// Menus: a held direction moves once, then repeats after NAV_REPEAT_DELAY, then every NAV_REPEAT_RATE.
export const NAV_REPEAT_DELAY = 350;
export const NAV_REPEAT_RATE = 80;
const NAV = ['up', 'down', 'left', 'right'];
const VIRTUAL = ['a', 'b', 'x', 'y', 'lb', 'rb', 'lt', 'rt', 'back', 'start', 'up', 'down', 'left', 'right'];

function emptyVirtual() {
    const v = {};
    for (const k of VIRTUAL) v[k] = false;
    return v;
}

/** Movement/action state a Player reads (all false with no pad). */
export function emptyPadState() {
    return { left: false, right: false, down: false, jump: false, slash: false, dash: false, slowmo: false };
}

/**
 * Connected pads the browser maps to the standard layout. Others (mapping '') put
 * sticks, triggers and hats on arbitrary indices; a cheap USB joystick read that
 * way sent random movement and slashes, so they are ignored (and don't count as
 * connected for menus or the co-op lobby).
 */
function readRaw() {
    try {
        if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
        return Array.from(navigator.getGamepads() || [])
            .filter((gp) => gp && gp.connected !== false && gp.mapping === 'standard');
    } catch (_) {
        return [];
    }
}

function pressedAt(gp, i) {
    const b = gp.buttons && gp.buttons[i];
    if (!b) return false;
    return typeof b === 'object' ? !!(b.pressed || b.value > 0.5) : b > 0.5;
}

/** Raw pad -> virtual buttons (stick folded into the directions). */
function toVirtual(gp) {
    const ax = Number(gp.axes && gp.axes[0]) || 0;
    const ay = Number(gp.axes && gp.axes[1]) || 0;
    return {
        a: pressedAt(gp, BTN.A), b: pressedAt(gp, BTN.B), x: pressedAt(gp, BTN.X), y: pressedAt(gp, BTN.Y),
        lb: pressedAt(gp, BTN.LB), rb: pressedAt(gp, BTN.RB), lt: pressedAt(gp, BTN.LT), rt: pressedAt(gp, BTN.RT),
        back: pressedAt(gp, BTN.BACK), start: pressedAt(gp, BTN.START),
        up: pressedAt(gp, BTN.UP) || ay < -STICK_DOWN,
        down: pressedAt(gp, BTN.DOWN) || ay > STICK_DOWN,
        left: pressedAt(gp, BTN.LEFT) || ax < -STICK_DEAD,
        right: pressedAt(gp, BTN.RIGHT) || ax > STICK_DEAD,
    };
}

class PadHub {
    constructor() {
        this.pads = new Map(); // index -> { id, now, prev }
    }

    /** Takes a new snapshot. A pad seen for the first time starts with nothing "held before". */
    poll(time = performance.now()) {
        const seen = new Set();
        for (const gp of readRaw()) {
            seen.add(gp.index);
            const old = this.pads.get(gp.index);
            const entry = {
                id: gp.id || `pad ${gp.index}`, raw: gp,
                prev: old ? old.now : emptyVirtual(), now: toVirtual(gp),
                navAt: old ? old.navAt : {}, rep: {},
            };
            // Menu repeat for the four directions (stick folded in).
            for (const k of NAV) {
                if (!entry.now[k]) {
                    entry.navAt[k] = 0;
                    entry.rep[k] = false;
                } else if (!entry.prev[k]) {
                    entry.rep[k] = true;
                    entry.navAt[k] = time + NAV_REPEAT_DELAY;
                } else if (time >= entry.navAt[k]) {
                    entry.rep[k] = true;
                    entry.navAt[k] = time + NAV_REPEAT_RATE;
                } else {
                    entry.rep[k] = false;
                }
            }
            this.pads.set(gp.index, entry);
        }
        for (const index of [...this.pads.keys()]) if (!seen.has(index)) this.pads.delete(index);
    }

    /** Connected pad indices, lowest first. */
    indices() {
        return [...this.pads.keys()].sort((a, b) => a - b);
    }

    count() {
        return this.pads.size;
    }

    label(index) {
        return this.pads.has(index) ? `CONTROLLER ${index + 1}` : '';
    }

    held(index, key) {
        const p = this.pads.get(index);
        return !!(p && p.now[key]);
    }

    /** True on the step the virtual button went down. */
    pressed(index, key) {
        const p = this.pads.get(index);
        return !!(p && p.now[key] && !p.prev[key]);
    }

    /** Menu step for a direction on any pad: the press, then the held repeats. */
    navPressed(key) {
        for (const p of this.pads.values()) if (p.rep && p.rep[key]) return true;
        return false;
    }

    /**
     * Rumble on these pads (feature-detected; silently nothing without the API).
     * Callers gate it on the sound setting.
     */
    rumble(indices, duration = 140, strong = 0.7, weak = 0.35) {
        for (const index of indices) {
            const gp = this.pads.get(index)?.raw;
            const act = gp && gp.vibrationActuator;
            if (!act || typeof act.playEffect !== 'function') continue;
            try {
                const r = act.playEffect('dual-rumble', { duration, strongMagnitude: strong, weakMagnitude: weak });
                if (r && typeof r.catch === 'function') r.catch(() => {});
            } catch (_) { /* unsupported pad */ }
        }
    }

    /** Index of the first pad (in `among`, default all) that pressed `key` this step, or -1. */
    anyPressed(key, among = null) {
        for (const index of among || this.indices()) if (this.pressed(index, key)) return index;
        return -1;
    }

    /** Merged fight input over several pads (any of them pressing counts). */
    state(indices) {
        const s = emptyPadState();
        for (const index of indices) {
            const p = this.pads.get(index);
            if (!p) continue;
            const v = p.now;
            s.left = s.left || v.left;
            s.right = s.right || v.right;
            s.down = s.down || v.down;
            s.jump = s.jump || v.a;
            s.slash = s.slash || v.x;
            s.dash = s.dash || v.b || v.rb;
            s.slowmo = s.slowmo || v.lt || v.rt || v.lb;
        }
        return s;
    }
}

export const pads = new PadHub();

/**
 * Which pads drive which player. Solo: Player 1 gets every pad. Co-op: Player 2
 * gets exactly the pad that joined, Player 1 keeps the keyboard, mouse and every
 * other pad.
 */
export function padsForPlayer(slot, p2Pad) {
    const all = pads.indices();
    if (p2Pad === null || p2Pad === undefined) return slot === 1 ? all : [];
    return slot === 2 ? all.filter((i) => i === p2Pad) : all.filter((i) => i !== p2Pad);
}
