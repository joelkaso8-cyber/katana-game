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

// ----- Neon Sovereign pixel art (PIXEL_ART_PROMPT.md §5) -----

async function bootSovereign(page, mode = 'run') {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('pixel art: player, enemy, boss and all 4 background textures exist', async ({ page }) => {
    await bootSovereign(page, 'feeltest');
    const missing = await page.evaluate(() => [
        'player-idle', 'player-run', 'player-slash', 'player-dash-slash', 'player-parry', 'player-hit', 'player-death',
        'enemy-rusher-scuttle', 'enemy-shooter-hover', 'enemy-shielded-walk',
        'boss-chrono_enforcer', 'boss-volt_behemoth', 'boss-crimson_samurai',
        'bg-skyline', 'bg-bridges', 'bg-near', 'bg-floor',
    ].filter((k) => !window.__NEON.textures.exists(k)));
    expect(missing).toEqual([]);
});

test('pixel art: every animation key in Animations.js is registered once its sheet exists', async ({ page }) => {
    await bootSovereign(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const { ANIMATION_KEYS, registerAnimations } = await import('/src/anim/Animations.js');
        const { PixelArtFactory, PLAYER_STYLES, HERO_IDS } = await import('/src/systems/PixelArtFactory.js');
        // Boot draws KAIRO; other heroes are drawn when a run picks them. Draw them all here.
        PixelArtFactory.use(window.__NEON.textures);
        for (const h of HERO_IDS) for (const s of PLAYER_STYLES) PixelArtFactory.generatePlayer(s, h);
        registerAnimations(window.__NEON.anims);
        return { n: ANIMATION_KEYS.length, missing: ANIMATION_KEYS.filter((k) => !window.__NEON.anims.exists(k)) };
    });
    expect(r.n).toBe(134); // 4 heroes x 4 weapons x 7 player anims + 22 enemy / boss anims (10 from Phase 2)
    expect(r.missing).toEqual([]);
});

test('pixel art: all four player weapon styles generate without error', async ({ page }) => {
    await bootSovereign(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const { PixelArtFactory, PLAYER_STYLES } = await import('/src/systems/PixelArtFactory.js');
        const out = {};
        for (const s of PLAYER_STYLES) {
            try {
                const keys = PixelArtFactory.use(window.__NEON.textures).generatePlayer(s);
                out[s] = keys.every((k) => window.__NEON.textures.exists(k)) ? keys.length : 'missing';
            } catch (e) { out[s] = e.message; }
        }
        return out;
    });
    expect(r).toEqual({ katana: 7, twin: 7, odachi: 7, spear: 7 });
});

test('pixel art: ~2 s of gameplay holds actualFps >= 50', async ({ page }) => {
    await bootSovereign(page, 'run');
    await page.waitForFunction(() => window.__sov.game().enemies.count >= 10, null, { timeout: 8000 });
    const fps = await page.evaluate(async () => {
        window.__sov.game().player.godMode = true;
        const samples = [];
        for (let i = 0; i < 10; i++) {
            await new Promise((res) => setTimeout(res, 200));
            samples.push(window.__NEON.loop.actualFps);
        }
        return samples.reduce((a, b) => a + b, 0) / samples.length;
    });
    expect(fps).toBeGreaterThanOrEqual(50);
});
