// Run-wide state that outlives a GameScene restart (R / Hold-R) but not a trip to
// the menu. One plain module object; GameScene and the menus read and write it.
//
//   mode     'campaign' | 'endless' | 'bossRush' | 'daily' | 'dojo' (forward-declared;
//            only 'campaign' exists today, later modes branch off it)
//   runSeed  number: Date.now() >>> 0 when a new run starts (menu Start / New Run),
//            kept by a restart, discarded on quit-to-menu. The Daily Run has its own
//            day seed and never uses this one.
export const RUN_MODES = Object.freeze(['campaign', 'endless', 'bossRush', 'daily', 'dojo']);

export const RunState = {
    mode: 'campaign',
    runSeed: null,
};

/** A new run: a fresh seed from the clock (unsigned 32-bit). */
export function startNewRun(now = Date.now()) {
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
