// M10 (reach): the Chip Lab opens from the main menu (L or its button) and BACK returns there;
// V pastes a share code or link from the clipboard and starts a run on its seed.
import { test, expect } from '@playwright/test';
import { queueSharedCode, startNewRun } from '../src/runState.js';

test('queueSharedCode takes a bare code or a link, refuses junk, and seeds the next run once', () => {
    expect(queueSharedCode('hello')).toBeNull();
    expect(queueSharedCode('')).toBeNull();
    expect(queueSharedCode('https://x.test/?run=NK1-K3J9Q2-A3B1')).toBe(parseInt('K3J9Q2', 36));
    expect(startNewRun(5)).toBe(parseInt('K3J9Q2', 36));
    expect(startNewRun(5)).toBe(5); // used once
    expect(queueSharedCode('see nk1-z-a1 here')).toBe(35);
});

test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

async function menu(page) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/?debug=1');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').chipLabBtn);
    await page.waitForTimeout(250);
    if (await page.evaluate(() => !!window.__NEON.scene.getScene('MenuScene').startGate)) await page.keyboard.press('Shift');
}

test('L opens the Chip Lab from the menu and ESC comes back to the menu', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await menu(page);
    await page.screenshot({ path: 'test-results/m10-menu.png' });
    await page.keyboard.press('l');
    await page.waitForFunction(() => window.__NEON.scene.isActive('ChipLab'));
    await page.waitForTimeout(300);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene'));
    expect(errors).toEqual([]);
});

test('V with a share link on the clipboard starts a run on its seed; junk only shows a message', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await menu(page);
    await page.evaluate(() => navigator.clipboard.writeText('nothing here'));
    await page.keyboard.press('v');
    await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('MenuScene').message.text)).toContain('No build code');
    await page.evaluate(() => navigator.clipboard.writeText('play this: http://localhost/?run=NK1-K3J9Q2-A3B1'));
    await page.keyboard.press('v');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && window.__NEON.scene.getScene('Game').runSeed != null);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').runSeed)).toBe(parseInt('K3J9Q2', 36));
    expect(errors).toEqual([]);
});
