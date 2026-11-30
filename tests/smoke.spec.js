import { test, expect } from '@playwright/test';

const KEYS = ['neon_katana_best_time', 'neon_katana_max_combo'];

// Collects console errors and uncaught page errors for the whole test.
function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function boot(page) {
    await page.goto('/');
    await expect(page.locator('#game canvas')).toBeVisible();
    await page.waitForTimeout(1500); // let the first wave spawn and a few hundred frames run
}

test('boots with zero console or page errors', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page);
    expect(errors).toEqual([]);
});

test('#game canvas has a non-zero size', async ({ page }) => {
    await boot(page);
    const box = await page.locator('#game canvas').boundingBox();
    expect(box).not.toBeNull();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
});

test('fresh localStorage has no records', async ({ page }) => {
    await boot(page);
    const values = await page.evaluate(
        (keys) => keys.map((k) => window.localStorage.getItem(k)),
        KEYS
    );
    expect(values).toEqual([null, null]);
});
