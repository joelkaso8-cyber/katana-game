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
        /** Stops whatever runs and starts a fresh SovGame in `mode` (opts.seed pins the run seed). */
        async start(mode = 'run', opts = {}) {
            // Under Playwright the menu auto-starts the campaign 'Game' (menu.js). Let every queued or
            // half-started scene settle first, then stop all of them, not only the running ones: a
            // 'Game' still booting would otherwise come up beside SovGame and its M handler toggles mute.
            const sm = game.scene;
            const settled = () => sm.isBooted && !sm.isProcessing && !sm._pending.length && !sm._start.length && !sm._queue.length
                && sm.getScenes(false).every((s) => s.sys.settings.status === 0 || s.sys.settings.status >= 5); // none in INIT..CREATING (1-4)
            for (let calm = 0, t0 = performance.now(); calm < 2 && performance.now() - t0 < 3000; await wait(16)) {
                calm = settled() ? calm + 1 : 0; // settled on two polls in a row
            }
            for (const s of sm.getScenes(false)) {
                const st = s.sys.settings.status;
                if (st >= 1 && st <= 7) sm.stop(s.scene.key); // INIT..SLEEPING; PENDING (never started) and SHUTDOWN/DESTROYED skipped
            }
            await wait(30);
            game.scene.start('SovBoot', { next: 'SovGame', data: { mode, ...opts } });
            await until(() => sov.game() && sov.game().mode === mode && sov.game().simNow > 0);
            return !!sov.game();
        },
        /** Character + map state of the running SovGame (null when none runs). */
        snapshot() {
            const g = sov.game();
            if (!g) return null;
            const ab = g.abilities;
            return {
                characterId: g.characterId,
                stats: g.playerStats.resolved(),
                loadout: { ...g.loadout },
                textureKey: g.player.sprite.texture.key,
                trail: [...g.player.trail],
                ability: { id: ab.id, remainingMs: ab.remaining(), lastFailReason: ab.lastFailReason },
                mapId: g.mapId || null,
                map: g.map && g.map.snapshot ? g.map.snapshot() : null,
                player: { x: g.player.x, y: g.player.y, hp: g.player.hp, maxHp: g.player.maxHp, ...g.player.statuses },
                wave: g.waves && g.waves.snapshot ? g.waves.snapshot() : null,
                boss: g.bosses && g.bosses.snapshot ? g.bosses.snapshot() : null,
                pickups: g.pickups ? g.pickups.snapshot() : [],
                mapCleared: g.meta && g.meta.isMapCleared ? g.meta.isMapCleared(g.mapId) : false,
                // Part 2 contracts: per-spot hazard lifecycle and the denied-cast signal.
                hazards: g.map && g.map.hazardStates ? g.map.hazardStates(g.simNow) : [],
                abilityDenied: { count: ab.deniedCount, reason: ab.lastFailReason, flashing: ab.denying() },
            };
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

    // Phase 5: 10 restarts through the real R path must leave no extra display objects, tweens,
    // timers or listeners; then a 100-enemy burst is timed. The game logic (scene update) must
    // fit well inside the 60 FPS budget; whole-frame time is reported too, but headless
    // Chromium renders WebGL in software, so it is informative there, not a pass condition.
    window.__perftest = async () => {
        await sov.start('bench');
        const count = (em) => em.eventNames().reduce((n, e) => n + em.listenerCount(e), 0);
        const snap = () => {
            const g = sov.game();
            const hud = game.scene.getScene('SovHud');
            return {
                children: g.children.length,
                hudChildren: hud.children.length,
                tweens: g.tweens.getTweens().length + hud.tweens.getTweens().length,
                timers: g.time._active.length + g.time._pendingInsertion.length, // Clock has no public count
                sceneListeners: count(g.events),
                hudListeners: count(hud.events),
                inputListeners: count(g.input) + count(g.input.keyboard) + count(hud.input),
                music: !!g.audioSys.timer,
            };
        };
        await wait(400);
        const base = snap();
        for (let i = 0; i < 10; i++) {
            const g = sov.game();
            g.restartSys.restart({ mode: 'bench' });
            await until(() => { const n = sov.game(); return n && n.state === 'PLAY' && n.simNow > 50 && n.simNow < 400; }, 3000);
        }
        await wait(400);
        const after = snap();
        const g = sov.game();
        g.player.godMode = true;
        for (let i = 0; i < 100; i++) {
            const a = (i / 100) * Math.PI * 2;
            g.enemies.spawn(i % 3 ? 'rusher' : 'shooter', g.player.x + Math.cos(a) * (200 + (i % 5) * 60), g.player.y + Math.sin(a) * (200 + (i % 5) * 60), 5);
        }
        const orig = g.sys.sceneUpdate; // Phaser calls this bound copy of scene.update
        const upd = [];
        g.sys.sceneUpdate = function (t, d) { const t0 = performance.now(); orig.call(this, t, d); upd.push(performance.now() - t0); };
        const frames = [];
        let last = performance.now();
        await new Promise((res) => {
            const step = () => {
                const now = performance.now();
                frames.push(now - last);
                last = now;
                if (frames.length < 150) requestAnimationFrame(step); else res();
            };
            requestAnimationFrame(step);
        });
        g.sys.sceneUpdate = orig;
        const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
        const sorted = [...frames].sort((a, b) => a - b);
        const perf = { enemies: g.enemies.count, avgUpdateMs: +avg(upd).toFixed(2), avgFrameMs: +avg(frames).toFixed(2), p95FrameMs: +sorted[Math.floor(sorted.length * 0.95)].toFixed(2) };
        window.__perf = { base, after, perf };
        const leakFree = Object.keys(base).every((k) => base[k] === after[k]);
        return report('perftest', {
            leakFree,
            burst100: perf.enemies >= 100,
            logicFitsBudget: perf.avgUpdateMs < 16.7 / 2,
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
        // Two phases (Part 2): a burst stops at half HP; finish the boss once phase 2 is live.
        boss.shield = 0;
        g.combat.damageEnemy(boss, boss.hp + 1, 'test');
        const phase2 = !!(await until(() => g.bosses.bossPhase === 2 && !g.bosses.transitioning, 4000));
        boss.shield = 0;
        g.combat.damageEnemy(boss, boss.hp + 1, 'test');
        const hitstop = g.juice.hitstops.some((h) => h.reason === 'bossKill' && h.ms === 80);
        const draft = await until(() => g.state === 'PERK_DRAFT' && g.xp.currentDraft && g.xp.currentDraft.highTier, 3000);
        return report('bosstest', {
            warningBanner: !!sawIntro && banner,
            bossHpBar: bar,
            threeTelegraphs: attacks.length >= 3,
            phase2BeforeKill: phase2,
            bossKilledEvent: !!killedEvent,
            cores25: g.stats.cores - coresBefore >= 25,
            hitstop80: hitstop,
            highTierDraft: !!draft,
        });
    };
}
