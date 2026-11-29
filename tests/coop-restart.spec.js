// Co-op R bug: after a finished local co-op run, R (or A on the end card) went back
// to the menu in solo mode. The menu must come back with the CO-OP lobby open and
// Player 2 still joined on the same controller, so SPACE / Start begins co-op again.
// Real menu flow: webdriver reported false so the menu is not skipped; controllers
// are scripted the same way as tests/phase-o.spec.js.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const B = { A: 0 };

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** Scripted controllers: window.__pads[i], read through navigator.getGamepads. */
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

const menuState = (page) => page.evaluate(() => {
    const m = window.__NEON.scene.getScene('MenuScene');
    return {
        menu: window.__NEON.scene.isActive('MenuScene'),
        game: window.__NEON.scene.isActive('Game'),
        modal: m.activeModal,
        p2: m.coopP2,
        line: m.coopPanel ? m.coopPanel.p2.line.text : null,
        registry: window.__NEON.registry.get('coop') ?? null,
    };
});

async function startCoopRun(page) {
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && !!window.__NEON.scene.getScene('Game').player2, null, { timeout: 10_000 });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0;
    }, null, { timeout: 10_000 });
}

test('R after a finished co-op run returns to the menu with the co-op lobby and Player 2 kept', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await fakePads(page, 2);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn);

    // Lobby: C opens it, A on controller 2 joins as Player 2, SPACE starts co-op.
    await page.keyboard.press('c');
    await page.waitForTimeout(200);
    await press(page, 1, B.A);
    expect(await menuState(page)).toMatchObject({ modal: 'coop', p2: 1 });
    await page.keyboard.press('Space');
    await startCoopRun(page);
    expect(await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { coop: g.coop, p2Pad: g.p2Pad, n: g.players.length };
    })).toEqual({ coop: true, p2Pad: 1, n: 2 });

    // Both heroes go down: the co-op run is over and the end card shows.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) {
            p.invincibleUntil = 0;
            p.takeDamage(9999, p.sprite.x + 20);
        }
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').gameOver === true);
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true);

    // R: back to the menu, still in co-op (lobby open, Player 2 joined on controller 2).
    await page.keyboard.press('r');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn, null, { timeout: 10_000 });
    await page.waitForTimeout(100);
    expect(await menuState(page)).toEqual({
        menu: true, game: false, modal: 'coop', p2: 1, line: 'CONTROLLER 2  ✓', registry: { p2Pad: 1 },
    });

    // SPACE begins the next run in co-op again, with the same Player 2 controller.
    await page.keyboard.press('Space');
    await startCoopRun(page);
    expect(await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { coop: g.coop, p2Pad: g.p2Pad, n: g.players.length };
    })).toEqual({ coop: true, p2Pad: 1, n: 2 });
    expect(errors).toEqual([]);
});

test('R after a finished solo run still returns to the plain solo menu', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn);

    // SPACE opens the Loadout screen; ENTER there starts the solo run.
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game'), null, { timeout: 10_000 });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').runTime > 0);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').coop)).toBe(false);

    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(9999, g.player.sprite.x + 20);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true);
    await page.keyboard.press('r');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn, null, { timeout: 10_000 });
    await page.waitForTimeout(100);
    expect(await menuState(page)).toEqual({
        menu: true, game: false, modal: null, p2: null, line: null, registry: null,
    });
    expect(errors).toEqual([]);
});
