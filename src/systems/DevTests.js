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
    window.__lastReport = { name, verdict, checks };
    console.info(`[${name}] ${verdict}`, JSON.stringify(checks));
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

    window.__bosstest = async () => {
        await sov.start('bosstest');
        const g = sov.game();
        g.player.godMode = true;
        const sawIntro = await until(() => g.state === 'BOSS_INTRO', 4000);
        const hud = game.scene.getScene('SovHud');
        const banner = !!hud.banner;
        const bar = !!(await until(() => g.bosses.boss && g.bosses.boss.alive && hud.cache.boss, 1000));
        // Wait (real time, at most 15 s) for 3 distinct telegraphed attacks.
        await until(() => g.bosses.telegraphed.size >= 3, 15000);
        const attacks = [...g.bosses.telegraphed];
        let killedEvent = null;
        g.events.once('boss:killed', (e) => { killedEvent = e; });
        const coresBefore = g.stats.cores;
        const boss = g.bosses.boss;
        boss.shield = 0;
        g.combat.damageEnemy(boss, boss.hp + 1, 'test');
        const hitstop = g.juice.hitstops.some((h) => h.reason === 'bossKill' && h.ms === 80);
        const draft = await until(() => g.state === 'PERK_DRAFT' && g.xp.currentDraft && g.xp.currentDraft.highTier, 3000);
        return report('bosstest', {
            warningBanner: !!sawIntro && banner,
            bossHpBar: bar,
            threeTelegraphs: attacks.length >= 3,
            bossKilledEvent: !!killedEvent,
            cores25: g.stats.cores - coresBefore >= 25,
            hitstop80: hitstop,
            highTierDraft: !!draft,
        });
    };
}
