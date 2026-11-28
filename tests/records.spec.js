import { test, expect } from '@playwright/test';

const BEST_TIME = 'neon_katana_best_time';
const MAX_COMBO = 'neon_katana_max_combo';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function expectRunning(page) {
    const canvas = page.locator('#game canvas');
    await expect(canvas).toBeVisible();
    await page.waitForTimeout(1500);
    const box = await canvas.boundingBox();
    expect(box.width).toBeGreaterThan(0);
    expect(box.height).toBeGreaterThan(0);
}

test('seeded records survive a reload without crashing', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await expect(page.locator('#game canvas')).toBeVisible();

    await page.evaluate(([bt, mc]) => {
        localStorage.setItem(bt, '42500');
        localStorage.setItem(mc, '7');
    }, [BEST_TIME, MAX_COMBO]);

    await page.reload();
    await expectRunning(page);

    const values = await page.evaluate(
        ([bt, mc]) => [localStorage.getItem(bt), localStorage.getItem(mc)],
        [BEST_TIME, MAX_COMBO]
    );
    expect(values).toEqual(['42500', '7']);
    expect(errors).toEqual([]);
});

test('corrupted records do not crash boot', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await expect(page.locator('#game canvas')).toBeVisible();

    await page.evaluate(([bt, mc]) => {
        localStorage.setItem(bt, 'not-a-number');
        localStorage.setItem(mc, '{bad json}');
    }, [BEST_TIME, MAX_COMBO]);

    await page.reload();
    await expectRunning(page);
    expect(errors).toEqual([]);
});

test('disabled localStorage does not crash boot', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
            get() {
                throw new Error('disabled');
            },
        });
    });

    await page.goto('/');
    await expectRunning(page);
    expect(errors).toEqual([]);
});
