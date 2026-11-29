// Dev-only acceptance tests (main.js imports this behind import.meta.env.DEV, so none of it
// ships). Each returns 'PASS' or 'FAIL' and logs the checks.
//   __feeltest()  Phase 1: Dash-Slash through 5 dummies
//   __sov.start(mode) / __sov.game()  helpers for Playwright
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 5000) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
        const v = fn();
        if (v) return v;
        await wait(16);
    }
    return null;
}

function report(name, checks) {
    const ok = Object.values(checks).every(Boolean);
    const verdict = ok ? 'PASS' : 'FAIL';
    console.info(`[${name}] ${verdict}`, checks);
    return verdict;
}

export function installDevTests(game) {
    const sov = {
        game: () => {
            const g = game.scene.getScene('SovGame');
            return g && game.scene.isActive('SovGame') && g.player ? g : null;
        },
        /** Stops whatever runs and starts a fresh SovGame in `mode`. */
        async start(mode = 'run') {
            for (const s of game.scene.getScenes(true)) game.scene.stop(s.scene.key);
            await wait(30);
            game.scene.start('SovBoot', { next: 'SovGame', data: { mode } });
            await until(() => sov.game() && sov.game().mode === mode && sov.game().simNow > 0);
            return !!sov.game();
        },
    };
    window.__sov = sov;

    window.__feeltest = async () => {
        await sov.start('feeltest');
        const g = sov.game();
        const p = g.player;
        p.godMode = true;
        p.sprite.setPosition(1000, 1200);
        p.aim = 0;
        g.input_.mouseAimAt = -Infinity;
        g.splatter.clear();
        const dummies = [1060, 1090, 1120, 1150, 1180].map((x) => g.enemies.spawn('dummy', x, 1200));
        const before = { hitstops: g.juice.hitstopCount, shakes: g.juice.shakeCount };
        g.input_.press('dash');
        await until(() => p.lastDash, 2000);
        await wait(250); // let the splatter queue flush
        const d = p.lastDash || {};
        return report('feeltest', {
            fiveHits: d.hits === 5,
            hitstopFired: g.juice.hitstopCount > before.hitstops,
            shakeFired: g.juice.shakeCount > before.shakes,
            allDead: dummies.every((e) => !e.alive) && g.enemies.count === 0,
            splatter: g.splatter.drawCount >= 5,
            dashRefund100: d.refund === 1 && p.charges === p.stats.dashCharges,
        });
    };
}
