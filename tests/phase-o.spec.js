// Phase O: controllers (src/gamepad.js) and local co-op. navigator.getGamepads is
// replaced with scripted pads, so presses go through the real polling path.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const B = { A: 0, B: 1, X: 2, Y: 3, RT: 7, START: 9, RIGHT: 15 };

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** Scripted controllers: window.__addPad(i), buttons/axes set through the helpers below. */
async function fakePads(page, count) {
    await page.addInitScript((n) => {
        const mk = (index) => ({
            index, id: `Test Pad ${index}`, connected: true, mapping: 'standard', timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
            axes: [0, 0, 0, 0],
        });
        window.__pads = [];
        for (let i = 0; i < n; i++) window.__pads[i] = mk(i);
        Object.defineProperty(Navigator.prototype, 'getGamepads', {
            value() { return window.__pads.slice(); }, configurable: true,
        });
    }, count);
}

const setButton = (page, pad, btn, on) => page.evaluate(({ pad, btn, on }) => {
    const b = window.__pads[pad].buttons[btn];
    b.pressed = on;
    b.value = on ? 1 : 0;
}, { pad, btn, on });

async function press(page, pad, btn, ms = 120) {
    await setButton(page, pad, btn, true);
    await page.waitForTimeout(ms);
    await setButton(page, pad, btn, false);
    await page.waitForTimeout(60);
}

const setStick = (page, pad, x) => page.evaluate(({ pad, x }) => { window.__pads[pad].axes[0] = x; }, { pad, x });

async function skipIntroByKey(page) {
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

const xs = (page) => page.evaluate(() => window.__NEON.scene.getScene('Game').players.map((p) => p.sprite.x));

test('one controller plays solo: dialogue, move, jump, slash, dash, slow-mo, cards and the end card', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = trackErrors(page);
    await fakePads(page, 1);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });

    // A finishes the typewriter, A again moves to the next line; Y skips the rest.
    const first = await page.evaluate(() => window.__NEON.scene.getScene('UI').currentText);
    await press(page, 0, B.A);
    await page.waitForTimeout(150);
    await press(page, 0, B.A);
    await page.waitForFunction((t) => window.__NEON.scene.getScene('UI').currentText !== t, first, { timeout: 3_000 });
    await press(page, 0, B.Y);
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.waveState === 'active';
    }, null, { timeout: 10_000 });

    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        window.__slashes = 0;
        window.__dashes = 0;
        const slash = audio.playSlash.bind(audio);
        const dash = audio.playDash.bind(audio);
        audio.playSlash = () => { window.__slashes++; slash(); };
        audio.playDash = () => { window.__dashes++; dash(); };
    });
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').players.length)).toBe(1);

    // Left stick right + A: runs and jumps.
    const start = await page.evaluate(() => {
        const p = window.__NEON.scene.getScene('Game').player.sprite;
        window.__minY = p.y;
        const track = () => { window.__minY = Math.min(window.__minY, p.y); window.__trackId = requestAnimationFrame(track); };
        track();
        return { x: p.x, y: p.y };
    });
    await setStick(page, 0, 1);
    await setButton(page, 0, B.A, true);
    await page.waitForTimeout(350);
    await setStick(page, 0, 0);
    await setButton(page, 0, B.A, false);
    const moved = await page.evaluate(() => {
        cancelAnimationFrame(window.__trackId);
        return { x: window.__NEON.scene.getScene('Game').player.sprite.x, minY: window.__minY };
    });
    expect(moved.x).toBeGreaterThan(start.x + 40);
    expect(moved.minY).toBeLessThan(start.y - 30);

    // X slashes, B dashes, RT held = slow-mo.
    await press(page, 0, B.X);
    await page.waitForFunction(() => window.__slashes === 1, null, { timeout: 2_000 });
    await page.waitForTimeout(500);
    await press(page, 0, B.B);
    await page.waitForFunction(() => window.__dashes === 1, null, { timeout: 2_000 });
    await setButton(page, 0, B.RT, true);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').timeController.slowmoActive)).toBe(true);
    await setButton(page, 0, B.RT, false);
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').timeController.slowmoActive)).toBe(false);

    // Level-up cards: D-pad right moves the focus, A picks the second card.
    const offers = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.gainXp(g.xpForNextLevel());
        return g.skillOffers.map((o) => o.id);
    });
    await page.waitForTimeout(450); // cards ignore input while they arm
    await press(page, 0, B.RIGHT);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').cardFocus)).toBe(1);
    await press(page, 0, B.A);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').skillSelectActive === false);
    expect(await page.evaluate((id) => window.__NEON.scene.getScene('Game').player.skills[id], offers[1])).toBe(true);

    // End card: A continues (a new run starts).
    const runId = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.hp = 0;
        return g.runId;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true);
    await page.waitForTimeout(600);
    await press(page, 0, B.A);
    await page.waitForFunction((id) => window.__NEON.scene.getScene('Game').runId > id, runId, { timeout: 5_000 });
    expect(errors).toEqual([]);
});

test('co-op: each hero has its own inputs, one camera with a leash, downed until next wave, both down ends it', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = trackErrors(page);
    await fakePads(page, 2);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    await page.evaluate(() => {
        window.__NEON.registry.set('coop', { p2Pad: 1 });
        window.__NEON.scene.getScene('Game').handleRestart();
    });
    await skipIntroByKey(page);
    const setup = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) p.invincibleUntil = Infinity;
        const ui = window.__NEON.scene.getScene('UI');
        return {
            coop: g.coop, n: g.players.length, slots: g.players.map((p) => p.slot),
            p2Keyboard: g.player2.useKeyboard, tags: g.playerTags.map((t) => t.text), hud: !!ui.p2HpFill,
        };
    });
    expect(setup).toEqual({ coop: true, n: 2, slots: [1, 2], p2Keyboard: false, tags: ['P1', 'P2'], hud: true });

    // Keyboard moves Player 1 only. (Each check waits 250 ms after release so the
    // hero that moved has slid to a stop before the next one is measured.)
    await page.waitForTimeout(250);
    let before = await xs(page);
    await page.keyboard.down('d');
    await page.waitForTimeout(300);
    await page.keyboard.up('d');
    await page.waitForTimeout(250);
    let after = await xs(page);
    expect(after[0]).toBeGreaterThan(before[0] + 30);
    expect(Math.abs(after[1] - before[1])).toBeLessThan(6);

    // Controller 2 (the one that joined) moves Player 2 only.
    before = after;
    await setStick(page, 1, 1);
    await page.waitForTimeout(300);
    await setStick(page, 1, 0);
    await page.waitForTimeout(250);
    after = await xs(page);
    expect(after[1]).toBeGreaterThan(before[1] + 30);
    expect(Math.abs(after[0] - before[0])).toBeLessThan(6);

    // Controller 1 belongs to Player 1.
    before = after;
    await setStick(page, 0, -1);
    await page.waitForTimeout(300);
    await setStick(page, 0, 0);
    await page.waitForTimeout(250);
    after = await xs(page);
    expect(after[0]).toBeLessThan(before[0] - 30);
    expect(Math.abs(after[1] - before[1])).toBeLessThan(6);

    // Enemies chase the nearest hero; the camera keeps both on screen.
    const near = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p2 = g.player2.sprite;
        return g.nearestPlayer(p2.x + 10, p2.y) === g.player2;
    });
    expect(near).toBe(true);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player2.sprite.body.reset(Math.min(2300, g.player.sprite.x + 1250), g.player2.sprite.y);
    });
    await page.waitForTimeout(100);
    const gap = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { gap: Math.abs(g.player.sprite.x - g.player2.sprite.x) };
    });
    expect(gap.gap).toBeLessThanOrEqual(1081);

    // Player 2 goes down: the run continues; the next wave brings them back at half HP.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player2.invincibleUntil = 0;
        g.player2.takeDamage(9999, g.player2.sprite.x + 20);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player2.downed === true);
    const down = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { over: g.gameOver, status: window.__NEON.scene.getScene('UI').p2Status.text, live: g.livePlayers().length };
    });
    expect(down).toEqual({ over: false, status: 'DOWN · back next wave', live: 1 });
    const revived = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.spawnWave(1);
        return { downed: g.player2.downed, hp: g.player2.hp, max: g.player2.maxHp, body: g.player2.sprite.body.enable };
    });
    expect(revived).toEqual({ downed: false, hp: Math.ceil(revived.max / 2), max: revived.max, body: true });

    // Both down: game over.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) {
            p.invincibleUntil = 0;
            p.takeDamage(9999, p.sprite.x + 20);
        }
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').gameOver === true);
    expect(errors).toEqual([]);
});

test('menu lobby: Y opens CO-OP, A joins as Player 2, B leaves, Start begins a two-player run', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await fakePads(page, 1);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn);
    const menu = () => page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return {
            modal: m.activeModal, p2: m.coopP2, hint: m.padHint.visible,
            line: m.coopPanel ? m.coopPanel.p2.line.text : null,
            game: window.__NEON.scene.isActive('Game'),
        };
    });
    expect((await menu()).hint).toBe(true);

    // Keyboard C opens it; B on the pad closes it while nobody has joined.
    await page.keyboard.press('c');
    expect((await menu()).modal).toBe('coop');
    await page.waitForTimeout(200);
    await press(page, 0, B.B);
    expect((await menu()).modal).toBeNull();

    // Y opens it, A joins, B leaves, A joins again.
    await page.waitForTimeout(200);
    await press(page, 0, B.Y);
    expect(await menu()).toMatchObject({ modal: 'coop', p2: null, line: 'Press A on a controller to join' });
    await press(page, 0, B.A);
    expect(await menu()).toMatchObject({ modal: 'coop', p2: 0, line: 'CONTROLLER 1  ✓', game: false });
    await press(page, 0, B.B);
    expect(await menu()).toMatchObject({ modal: 'coop', p2: null });
    await press(page, 0, B.A);
    expect((await menu()).p2).toBe(0);

    // Start begins the co-op run: Player 2 on controller 1, Player 1 on keyboard + mouse.
    await press(page, 0, B.START);
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && !!window.__NEON.scene.getScene('Game').player2, null, { timeout: 10_000 });
    const run = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { coop: g.coop, p2Pad: g.p2Pad, n: g.players.length, registry: window.__NEON.registry.get('coop') };
    });
    expect(run).toEqual({ coop: true, p2Pad: 0, n: 2, registry: { p2Pad: 0 } });
    expect(errors).toEqual([]);
});
