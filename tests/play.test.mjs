// End-to-end play test: boots the dev server, drives the game with real
// keyboard/mouse input in Chromium and checks every system plus zero errors.
import { spawn, spawnSync } from 'node:child_process';
import { chromium } from 'playwright';

const PORT = 5199;
const APP_URL = `http://localhost:${PORT}/`;
const SHOTS = new URL('./', import.meta.url).pathname.replace(/^\/(\w:)/, '$1');

const NOSHOT = process.env.NOSHOT === '1';
const shot = (pg, opts) => (NOSHOT ? null : pg.screenshot(opts));
const results = [];
const check = (name, ok, info = '') => {
    results.push({ name, ok, info });
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- dev server ----------
const server = spawn(`npx vite --port ${PORT} --strictPort`, {
    shell: true,
    stdio: ['ignore', 'pipe', 'pipe'],
});
await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('vite did not start')), 30000);
    server.stdout.on('data', (d) => {
        if (String(d).includes(String(PORT))) { clearTimeout(t); resolve(); }
    });
});

// New headless mode (channel 'chromium'): the old headless shell logs 'GPU stall due to
// ReadPixels' for ANY WebGL canvas (checked with a bare WebGL page), and a headed window picks
// up the real mouse/keyboard, which makes runs flaky.
const browser = await chromium.launch({ channel: 'chromium' });
const errors = [];

async function openPage(viewport) {
    const page = await browser.newPage({ viewport });
    page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(`[console.${m.type()}] ${m.text()}`);
    });
    page.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
    page.on('requestfailed', (r) => errors.push(`[requestfailed] ${r.url()}`));
    page.on('response', (r) => { if (r.status() >= 400) errors.push(`[http ${r.status()}] ${r.url()}`); });
    await page.goto(APP_URL);
    await page.waitForFunction(() => window.__GAME__?.scene?.getScene('Game')?.player);
    return page;
}

// Reads a snapshot of game state.
const S = (page) => page.evaluate(() => {
    const g = window.__GAME__;
    const s = g.scene.getScene('Game');
    const p = s.player, e = s.enemy, tc = s.timeController, b = p.sprite.body;
    return {
        gameActive: g.scene.isActive('Game'),
        uiActive: g.scene.isActive('UI'),
        uiCount: g.scene.getScenes(false).filter((x) => x.sys.settings.key === 'UI').length,
        px: p.sprite.x, py: p.sprite.y, vx: b.velocity.x, vy: b.velocity.y,
        gravY: b.gravity.y, allowGravity: b.allowGravity,
        onGround: b.blocked.down || b.touching.down,
        facing: p.facing, dashActive: p.dashActiveTimer > 0, airDashes: p.airDashesLeft,
        invincible: p.isInvincible(), afterimages: p.afterimages.length,
        slashState: p.slashState,
        ex: e.sprite.x, ey: e.sprite.y, ehp: e.hp, edead: e.dead, ereturning: e.returning,
        ealpha: e.sprite.alpha, espawnX: e.spawnX, espawnY: e.spawnY,
        slowmo: tc.slowmoActive, energy: tc.slowmoEnergy, boost: tc.getPlayerVelocityBoost(),
        worldTimeScale: s.physics.world.timeScale, tweenTimeScale: s.tweens.timeScale,
        paused: s.physics.world.isPaused,
        rListeners: s.input.keyboard.listenerCount('keydown-R'),
    };
});

// Per-frame sampler (y, paused, camera shake) running in the page.
const startSampler = (page) => page.evaluate(() => {
    const s = window.__GAME__.scene.getScene('Game');
    window.__samples = []; window.__run = true;
    const tick = () => {
        if (!window.__run) return;
        window.__samples.push({
            y: s.player.sprite.y,
            paused: s.physics.world.isPaused,
            shake: s.cameras.main.shakeEffect.isRunning,
        });
        requestAnimationFrame(tick);
    };
    tick();
});
const stopSampler = (page) => page.evaluate(() => { window.__run = false; return window.__samples; });

const hold = async (page, key, ms) => { await page.keyboard.down(key); await wait(ms); await page.keyboard.up(key); };
// Real key tap: held 50ms so Phaser sees it down for at least one frame.
const tap = async (page, key) => { await page.keyboard.down(key); await wait(50); await page.keyboard.up(key); };
const waitGround = (page) => page.waitForFunction(() => {
    const b = window.__GAME__.scene.getScene('Game').player.sprite.body;
    return (b.blocked.down || b.touching.down) && Math.abs(b.velocity.y) < 1;
}, null, { timeout: 5000 });
const teleport = (page, x, y) => page.evaluate(([x, y]) => {
    const p = window.__GAME__.scene.getScene('Game').player;
    p.sprite.body.reset(x, y);
}, [x, y]);
// Put player just left of the enemy, facing it, and wait for the enemy to be hittable.
async function lineUpOnEnemy(page) {
    await page.waitForFunction(() => {
        const e = window.__GAME__.scene.getScene('Game').enemy;
        const p = window.__GAME__.scene.getScene('Game').player;
        const b = e.sprite.body;
        const atRest = (b.blocked.down || b.touching.down) && Math.abs(b.velocity.x) < 1 && Math.abs(e.sprite.x - e.spawnX) < 2;
        return atRest && !e.dead && !e.returning && e.hitIframes <= 0 && p.slashCooldownTimer <= 0 && p.slashState === 'idle';
    }, null, { timeout: 5000 });
    const s = await S(page);
    await teleport(page, s.ex - 60, s.ey);
    await page.keyboard.down('KeyD'); await wait(30); await page.keyboard.up('KeyD'); // face right
    await page.evaluate(() => window.__GAME__.scene.getScene('Game').player.sprite.body.setVelocityX(0));
}

try {
    const page = await openPage({ width: 1280, height: 720 });
    await page.mouse.move(1270, 10); // park the mouse so it doesn't fight keyboard facing

    // ---------- Boot ----------
    let s = await S(page);
    check('Game and UI scenes running', s.gameActive && s.uiActive && s.uiCount === 1);
    await waitGround(page);
    s = await S(page);
    check('Player lands on ground', s.onGround && Math.abs(s.py - 656) < 2, `y=${s.py.toFixed(1)}`);
    const enemyLanded = await page.waitForFunction(() => {
        const b = window.__GAME__.scene.getScene('Game').enemy.sprite.body;
        return b.blocked.down || b.touching.down;
    }, null, { timeout: 3000 }).then(() => true, () => false);
    check('Enemy stands on middle platform', enemyLanded);
    await shot(page, { path: `${SHOTS}shot-boot.png` });

    // ---------- Movement ----------
    const x0 = s.px;
    await hold(page, 'KeyD', 400);
    s = await S(page);
    check('D moves right', s.px - x0 > 60 && s.facing === 1, `dx=${(s.px - x0).toFixed(0)}`);
    await wait(300);
    s = await S(page);
    const x1 = s.px;
    await hold(page, 'ArrowLeft', 400);
    s = await S(page);
    check('Left arrow moves left', x1 - s.px > 60 && s.facing === -1, `dx=${(x1 - s.px).toFixed(0)}`);
    await wait(300);
    s = await S(page);
    check('Player decelerates to stop', Math.abs(s.vx) < 1, `vx=${s.vx.toFixed(1)}`);

    // ---------- Jump (normal) ----------
    await teleport(page, 120, 650); // open sky, no platform overhead
    await waitGround(page);
    let ground = (await S(page)).py;
    await startSampler(page);
    await hold(page, 'Space', 700);
    await wait(400);
    let samp = await stopSampler(page);
    const normalJump = ground - Math.min(...samp.map((q) => q.y));
    check('Full jump height ~160px', Math.abs(normalJump - 160) < 15, `${normalJump.toFixed(0)}px`);

    await waitGround(page);
    await startSampler(page);
    await hold(page, 'KeyW', 60);
    await wait(700);
    samp = await stopSampler(page);
    const shortHop = ground - Math.min(...samp.map((q) => q.y));
    check('Tap W = short hop (variable jump)', shortHop < normalJump * 0.6, `${shortHop.toFixed(0)}px`);

    // ---------- Slow-mo ----------
    await waitGround(page);
    await page.keyboard.down('KeyE');
    await wait(250);
    s = await S(page);
    check('Hold E activates slow-mo', s.slowmo);
    check('World physics slowed (timeScale 1/0.35)', Math.abs(s.worldTimeScale - 1 / 0.35) < 1e-6, s.worldTimeScale.toFixed(3));
    check('Tweens slowed to 0.35', Math.abs(s.tweenTimeScale - 0.35) < 1e-6);
    check('Player boost 0.85/0.35', Math.abs(s.boost - 0.85 / 0.35) < 1e-6, s.boost.toFixed(3));
    check('Energy drains', s.energy < 100, s.energy.toFixed(1));

    // Measure a slow-mo jump to compare against normal.
    ground = s.py;
    await startSampler(page);
    await hold(page, 'Space', 1200);
    await wait(500);
    samp = await stopSampler(page);
    const slowJump = ground - Math.min(...samp.map((q) => q.y));
    check('Slow-mo jump keeps normal height', Math.abs(slowJump - normalJump) < 25,
        `slow-mo ${slowJump.toFixed(0)}px vs normal ${normalJump.toFixed(0)}px`);

    // Drain to empty while still holding.
    await page.waitForFunction(() => window.__GAME__.scene.getScene('Game').timeController.slowmoEnergy === 0, null, { timeout: 5000 });
    await wait(100);
    s = await S(page);
    check('Slow-mo ends when energy hits 0', !s.slowmo && s.energy === 0 && Math.abs(s.worldTimeScale - 1) < 1e-6);
    await wait(300);
    s = await S(page);
    check('Holding E at 0 energy does not reactivate', !s.slowmo);
    await page.keyboard.up('KeyE');
    await wait(1200);
    s = await S(page);
    check('Energy recharges after release', s.energy > 15, s.energy.toFixed(1));
    check('Player gravity/boost restored', s.boost === 1 && Math.abs(s.gravY) < 1e-9 && s.tweenTimeScale === 1);

    // ---------- Dash ----------
    await waitGround(page);
    await page.waitForFunction(() => window.__GAME__.scene.getScene('Game').timeController.slowmoEnergy > 0);
    await tap(page, 'Shift');
    await wait(50);
    s = await S(page);
    check('Shift dashes', s.dashActive && Math.abs(s.vx) === 900 && s.invincible, `vx=${s.vx}`);
    check('Dash spawns afterimages', s.afterimages > 0, `${s.afterimages}`);
    await wait(500);
    s = await S(page);
    check('Dash ends, gravity back, afterimages cleaned', !s.dashActive && s.allowGravity && s.afterimages === 0 && !s.invincible);

    // Air dash limit
    await teleport(page, 1200, 100); // high in open air
    await wait(50);
    await tap(page, 'Shift'); await wait(20);
    s = await S(page);
    const firstAir = !s.onGround && s.dashActive && s.airDashes === 0;
    await wait(500); // past the 450ms cooldown, still falling
    await tap(page, 'Shift'); await wait(20);
    const s2 = await S(page);
    check('Air dash works once', firstAir);
    check('No second air dash before landing', !s2.onGround && !s2.dashActive && s2.airDashes === 0, );
    await waitGround(page);

    // Right-click dash
    await page.mouse.move(1270, 10);
    await wait(500);
    await page.mouse.down({ button: 'right' }); await wait(40);
    s = await S(page);
    await page.mouse.up({ button: 'right' });
    check('Right click dashes', s.dashActive);
    await wait(500);

    // ---------- Slash + hit-stop + shake ----------
    await lineUpOnEnemy(page);
    await startSampler(page);
    await tap(page, 'KeyJ');
    await wait(400);
    samp = await stopSampler(page);
    s = await S(page);
    check('J slash hits enemy', s.ehp === 2, `hp=${s.ehp}`);
    check('Hit-stop pauses physics', samp.some((q) => q.paused));
    check('Hit-stop ends on its own', !s.paused);
    check('Camera shakes on hit', samp.some((q) => q.shake));
    await shot(page, { path: `${SHOTS}shot-hit.png` });

    // Left click slash (mouse to the right of the player keeps facing right)
    await lineUpOnEnemy(page);
    s = await S(page);
    await page.mouse.move(1270, 300);
    await page.mouse.down(); await wait(40); await page.mouse.up();
    await wait(300);
    s = await S(page);
    check('Left click slash hits enemy', s.ehp === 1, `hp=${s.ehp}`);

    // Kill + respawn
    await lineUpOnEnemy(page);
    await tap(page, 'KeyJ');
    await wait(250);
    s = await S(page);
    check('Third hit kills enemy', s.edead && s.ealpha < 0.5);
    await page.waitForFunction(() => {
        const e = window.__GAME__.scene.getScene('Game').enemy;
        return !e.dead && !e.returning;
    }, null, { timeout: 5000 });
    s = await S(page);
    check('Enemy respawns at spawn with full HP', s.ehp === 3 && Math.abs(s.ex - s.espawnX) < 2 && Math.abs(s.ey - s.espawnY) < 2,
        `(${s.ex.toFixed(0)},${s.ey.toFixed(0)})`);

    // Knock away, it walks back to spawn
    await lineUpOnEnemy(page);
    await tap(page, 'KeyJ');
    await page.waitForFunction(() => {
        const e = window.__GAME__.scene.getScene('Game').enemy;
        return Math.abs(e.sprite.x - e.spawnX) > 10;
    }, null, { timeout: 3000 }).catch(() => {});
    const knocked = await S(page);
    await page.waitForFunction(() => {
        const e = window.__GAME__.scene.getScene('Game').enemy;
        return !e.returning && Math.abs(e.sprite.x - e.spawnX) < 2 && Math.abs(e.sprite.y - e.spawnY) < 6;
    }, null, { timeout: 6000 }).catch(() => {});
    s = await S(page);
    check('Knocked enemy returns to spawn', Math.abs(knocked.ex - s.espawnX) > 10 && Math.abs(s.ex - s.espawnX) < 2,
        `knocked to ${knocked.ex.toFixed(0)}, now ${s.ex.toFixed(0)}`);

    // Slash during slow-mo: hit-stop then world stays slowed
    await waitGround(page);
    await page.waitForFunction(() => window.__GAME__.scene.getScene('Game').timeController.slowmoEnergy > 60, null, { timeout: 8000 });
    await lineUpOnEnemy(page);
    await page.keyboard.down('KeyE'); await wait(100);
    await tap(page, 'KeyJ'); await wait(400);
    s = await S(page);
    await page.keyboard.up('KeyE');
    check('Slash in slow-mo hits, world resumes slowed', s.slowmo && !s.paused && Math.abs(s.worldTimeScale - 1 / 0.35) < 1e-6 && s.ehp < 3,
        `hp=${s.ehp}`);
    await shot(page, { path: `${SHOTS}shot-slowmo.png` });

    // ---------- Restart ----------
    await tap(page, 'KeyR');
    await wait(600);
    s = await S(page);
    check('R restarts (player back at spawn)', Math.abs(s.px - 200) < 2 && s.ehp === 3 && s.energy === 100);
    check('UI relaunched once, R listener not stacked', s.uiActive && s.uiCount === 1 && s.rListeners === 1, `listeners=${s.rListeners}`);
    for (let i = 0; i < 3; i++) { await tap(page, 'KeyR'); await wait(300); }
    s = await S(page);
    check('Repeated restarts stay clean', s.gameActive && s.uiActive && s.rListeners === 1);

    // Restart in the middle of a hit-stop
    await page.evaluate(() => window.__GAME__.scene.getScene('Game').timeController.triggerHitstop(2000));
    await wait(80);
    const midStop = (await S(page)).paused;
    await tap(page, 'KeyR');
    await wait(400);
    s = await S(page);
    check('Restart during hit-stop resumes physics', midStop && !s.paused);
    await waitGround(page);
    await hold(page, 'KeyD', 300);
    s = await S(page);
    check('Player can move after that restart', s.px > 230, `x=${s.px.toFixed(0)}`);
    await page.close();

    // ---------- Viewports ----------
    for (const vp of [{ width: 375, height: 667 }, { width: 768, height: 1024 }, { width: 1440, height: 900 }]) {
        const p = await openPage(vp);
        await wait(500);
        const fit = await p.evaluate(() => {
            const r = document.querySelector('canvas').getBoundingClientRect();
            return {
                inside: r.left >= -0.5 && r.top >= -0.5 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5,
                noScroll: document.documentElement.scrollWidth <= innerWidth,
            };
        });
        check(`Canvas fits ${vp.width}x${vp.height}`, fit.inside && fit.noScroll);
        await shot(p, { path: `${SHOTS}shot-${vp.width}.png` });
        await p.close();
    }
} catch (err) {
    check('Test run finished without crashing', false, err.message);
} finally {
    check('Zero console errors/warnings, page errors, failed requests', errors.length === 0, errors.join(' | '));
    await browser.close();
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(server.pid), '/T', '/F'], { stdio: 'ignore' });
    else server.kill();
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed}/${results.length} passed`);
    process.exit(failed ? 1 : 0);
}
