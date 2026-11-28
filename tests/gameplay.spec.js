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

// Seeds intro_seen, loads the game, skips the intro with TAB and waits for live gameplay.
async function startGameplay(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(
        () => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true,
        null,
        { timeout: 10_000 }
    );
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0;
    });
}

// The game's own CONFIG (same module instance Vite serves to the game).
function getConfig(page) {
    return page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        return { SLOWMO_DRAIN: CONFIG.SLOWMO_DRAIN, WAVES: CONFIG.WAVES };
    });
}

const nextFrame = (page) =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));

test('slow-mo drains at CONFIG.SLOWMO_DRAIN', async ({ page }) => {
    await startGameplay(page);
    const { SLOWMO_DRAIN } = await getConfig(page);

    const before = await page.evaluate(
        () => window.__NEON.scene.getScene('Game').timeController.slowmoEnergy
    );
    await page.keyboard.down('KeyE');
    await page.waitForTimeout(500);
    await page.keyboard.up('KeyE');
    const after = await page.evaluate(
        () => window.__NEON.scene.getScene('Game').timeController.slowmoEnergy
    );

    const expected = SLOWMO_DRAIN * 0.5;
    const drained = before - after;
    expect(drained).toBeGreaterThan(expected * 0.85);
    expect(drained).toBeLessThan(expected * 1.15);
});

test('game over keeps the physics freeze (timeScale stays off 1)', async ({ page }) => {
    await startGameplay(page);

    // Real game-over path: update() sees hp <= 0 and calls triggerGameOver(),
    // which sets the freeze. Setting game.gameOver directly would skip it.
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.hp = 0; });
    await nextFrame(page);
    await nextFrame(page);

    let s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { gameOver: g.gameOver, timeScale: g.physics.world.timeScale };
    });
    expect(s.gameOver).toBe(true);
    expect(s.timeScale).not.toBe(1);

    await page.waitForTimeout(500);
    s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { gameOver: g.gameOver, timeScale: g.physics.world.timeScale };
    });
    expect(s.timeScale).not.toBe(1);
});

test('wave 0 spawns the configured enemy count', async ({ page }) => {
    await startGameplay(page);
    const { WAVES } = await getConfig(page);
    const expected = WAVES[0].rushers + WAVES[0].gunners;

    await page.waitForFunction(
        () => window.__NEON.scene.getScene('Game').waveState === 'active',
        null,
        { timeout: 5_000 }
    );
    const count = await page.evaluate(
        () => window.__NEON.scene.getScene('Game').enemies.length
    );
    expect(count).toBe(expected);
});

test('victory chime fires exactly once, after the outro', async ({ page }) => {
    await startGameplay(page);

    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__victoryCallCount = 0;
        const original = audio.playVictory.bind(audio);
        audio.playVictory = () => {
            window.__victoryCallCount++;
            original();
        };
        window.__NEON.scene.getScene('Game').triggerVictory();
    });

    // The outro can't be skipped: advance it with SPACE until the box closes.
    for (let i = 0; i < 40; i++) {
        const visible = await page.evaluate(
            () => window.__NEON.scene.getScene('UI').dialogueVisible
        );
        if (!visible) break;
        expect(await page.evaluate(() => window.__victoryCallCount)).toBe(0);
        await page.keyboard.press('Space');
        await page.waitForTimeout(120);
    }
    await page.waitForTimeout(200);

    const result = await page.evaluate(() => ({
        dialogueVisible: window.__NEON.scene.getScene('UI').dialogueVisible,
        calls: window.__victoryCallCount,
    }));
    expect(result.dialogueVisible).toBe(false);
    expect(result.calls).toBe(1);
});

test('runTime is frozen during the outro', async ({ page }) => {
    await startGameplay(page);

    // Read and trigger in one evaluate so no frame can run in between.
    const before = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const t = g.runTime;
        g.triggerVictory();
        return t;
    });

    await page.waitForTimeout(1000);
    const s = await page.evaluate(() => ({
        runTime: window.__NEON.scene.getScene('Game').runTime,
        outroOnScreen: window.__NEON.scene.getScene('UI').dialogueVisible,
    }));
    expect(s.outroOnScreen).toBe(true);
    expect(s.runTime).toBe(before);
});

test('no page errors during a short playthrough', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await page.waitForTimeout(3000);
    expect(errors).toEqual([]);
});
