// Run-wide state that outlives a GameScene restart (R / Hold-R) but not a trip to
// the menu. One plain module object; GameScene and the menus read and write it.
//
//   mode     'campaign' | 'endless' | 'bossRush' | 'daily' | 'dojo' (forward-declared;
//            only 'campaign' exists today, later modes branch off it)
//   runSeed  number: Date.now() >>> 0 when a new run starts (menu Start / New Run),
//            kept by a restart, discarded on quit-to-menu. The Daily Run has its own
//            day seed and never uses this one.
import { decodeBuildCode } from './data/chips.js';

// M7: a shared build code in the page URL (?run=NK1-...) seeds the page's first new run, once.
let sharedSeed = (() => {
    try {
        const b = decodeBuildCode(new URLSearchParams(window.location.search).get('run'));
        return b ? b.runSeed : null;
    } catch (_) {
        return null; // no window (node) or a bad URL
    }
})();

/** M10: a pasted share code (or link) seeds the next new run, like ?run=. Returns the seed or null. */
export function queueSharedCode(text) {
    const m = String(text ?? '').match(/NK1-[0-9A-Z]+-[0-9A-Z]*/i);
    const b = m && decodeBuildCode(m[0]);
    if (!b) return null;
    sharedSeed = b.runSeed;
    return sharedSeed;
}

export const RUN_MODES = Object.freeze(['campaign', 'endless', 'bossRush', 'daily', 'dojo']);

export const RunState = {
    mode: 'campaign',
    runSeed: null,
};

/** A new run: a fresh seed from the clock (unsigned 32-bit). */
export function startNewRun(now = Date.now()) {
    if (sharedSeed !== null) {
        RunState.runSeed = sharedSeed;
        sharedSeed = null;
        return RunState.runSeed;
    }
    RunState.runSeed = now >>> 0;
    return RunState.runSeed;
}

/** Back at the menu: the run and its seed are gone. */
export function discardRun() {
    RunState.runSeed = null;
}

/** The current run's seed, starting a new run when there is none (direct scene starts). */
export function ensureRunSeed() {
    return RunState.runSeed ?? startNewRun();
}
