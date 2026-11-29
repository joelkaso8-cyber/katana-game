// Hotfix: closing the Armory with a click outside the panel must never turn into
// a sword slash (pointer propagation stopped + a short attack-input lockout).
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

// Real menu: report navigator.webdriver = false so the MenuScene stays up.
async function openMenu(page) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').armoryBtn);
}

// Game coordinates (1280x720) -> page pixels (the canvas is FIT-scaled).
async function toPage(page, x, y) {
    const box = await page.locator('#game canvas').boundingBox();
    return { x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height };
}

async function countSlashes(page) {
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__slashes = 0;
        const original = audio.playSlash.bind(audio);
        audio.playSlash = () => { window.__slashes++; original(); };
    });
}

test('outside-click closes the Armory without starting the mission, and arms the lockout', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page);
    await page.keyboard.press('a');
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('MenuScene').armory);

    // (40, 40) is on the dim, outside the panel.
    const p = await toPage(page, 40, 40);
    await page.mouse.click(p.x, p.y);
    const s = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return {
            armory: m.armory,
            menuActive: window.__NEON.scene.isActive('MenuScene'),
            gameActive: window.__NEON.scene.isActive('Game'),
            lockAhead: window.__NEON.registry.get('attackLockUntil') - performance.now(),
            locked: m.pointerLocked(),
        };
    });
    expect(s.armory).toBeNull();
    expect(s.menuActive).toBe(true);
    expect(s.gameActive).toBe(false);
    expect(s.lockAhead).toBeGreaterThan(0);
    expect(s.lockAhead).toBeLessThanOrEqual(150);
    expect(s.locked).toBe(true);
    expect(errors).toEqual([]);
});

test('a click held from the menu into the run never slashes until it is released', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page);
    await page.keyboard.press('a');
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('MenuScene').armory);

    // Close by clicking outside the panel, right over the ARMORY button: the click
    // must stop on the dim (the Armory closes and does not reopen).
    const ys = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { start: m.startBtn.y, armory: m.armoryBtn.y };
    });
    const armoryBtn = await toPage(page, 640, ys.armory);
    await page.mouse.click(armoryBtn.x, armoryBtn.y);
    expect(await page.evaluate(() => ({
        armory: window.__NEON.scene.getScene('MenuScene').armory,
        game: window.__NEON.scene.isActive('Game'),
    }))).toEqual({ armory: null, game: false });
    await page.waitForTimeout(200); // past the 150 ms menu lockout
    const start = await toPage(page, 640, ys.start);

    // Press on START MISSION and keep the button held through the Loadout screen
    // (Phase 2: ENTER deploys) and the intro skip.
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the Loadout arm delay
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await countSlashes(page);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 300;
    });
    const held = await page.evaluate(() => ({
        slashes: window.__slashes,
        state: window.__NEON.scene.getScene('Game').player.slashState,
    }));
    expect(held).toEqual({ slashes: 0, state: 'idle' });

    // Released and pressed again: a deliberate click slashes normally.
    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForFunction(() => window.__slashes >= 1, null, { timeout: 2_000 });
    expect(errors).toEqual([]);
});

test('Player.lockAttack ignores slash input until the deadline passes', async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').runTime > 0);
    await countSlashes(page);

    await page.evaluate(() => window.__NEON.scene.getScene('Game').player.lockAttack(performance.now() + 400));
    await page.keyboard.down('j');
    await page.waitForTimeout(80);
    await page.keyboard.up('j');
    expect(await page.evaluate(() => window.__slashes)).toBe(0);

    await page.waitForTimeout(400);
    await page.keyboard.down('j');
    await page.waitForTimeout(80);
    await page.keyboard.up('j');
    await page.waitForFunction(() => window.__slashes >= 1, null, { timeout: 2_000 });
});
