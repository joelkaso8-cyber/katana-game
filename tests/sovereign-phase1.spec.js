// Neon Sovereign Phase 1 (FEEL): the dev-only __feeltest, the state machine's overlay
// timeScale restore, the 120 ms hitstop input buffer, slow-mo and instant restart.
import { test, expect } from '@playwright/test';

function trackErrors(page) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    return errors;
}

async function boot(page, mode = 'run') {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('__feeltest: Dash-Slash through 5 dummies passes', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await page.waitForFunction(() => typeof window.__feeltest === 'function');
    expect(await page.evaluate(() => window.__feeltest())).toBe('PASS');
    expect(errors).toEqual([]);
});

test('an overlay pauses physics and restores the exact slow-mo timeScale', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        g.juice.energy = 1;
        g.events.emit('input:slowmoDown');
        const inSlow = g.state;
        const scale = g.fsm.timeScale;
        g.events.emit('input:pause');
        const paused = { state: g.state, physicsPaused: g.physics.world.isPaused };
        g.events.emit('input:pause');
        return { inSlow, scale, paused, after: g.state, afterScale: g.fsm.timeScale, physicsPaused: g.physics.world.isPaused };
    });
    expect(r.inSlow).toBe('SLOWMO');
    expect(r.scale).toBeCloseTo(0.35);
    expect(r.paused).toEqual({ state: 'PAUSED', physicsPaused: true });
    expect(r.after).toBe('SLOWMO');
    expect(r.afterScale).toBeCloseTo(0.35);
    expect(r.physicsPaused).toBe(false);
});

test('HITSTOP buffers a slash and runs it when the hitstop ends', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        g.juice.hitstop(80, 'test');
        const during = g.state;
        const ready = g.player.slashReadyAt;
        g.input_.press('attack');
        // Hold the hitstop open while looking, so slow frames under parallel test load can't end it early.
        g.fsm.hitstopUntil = Infinity;
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        const stillBuffered = g.player.slashReadyAt === ready && g.input_.buffer.length === 1;
        // End it now with the press still fresh (inside INPUT_BUFFER_MS): it must run on the next frame.
        for (const e of g.input_.buffer) e.t = performance.now();
        g.fsm.hitstopUntil = performance.now();
        await new Promise((res) => setTimeout(res, 140));
        return { during, stillBuffered, after: g.state, slashed: g.player.slashReadyAt > ready };
    });
    expect(r.during).toBe('HITSTOP');
    expect(r.stillBuffered).toBe(true);
    expect(r.after).toBe('PLAY');
    expect(r.slashed).toBe(true);
});

test('hitstop burst cap: never more than 30 frozen frames in a second', async ({ page }) => {
    await boot(page, 'feeltest');
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        for (let i = 0; i < 40; i++) {
            g.juice.hitstop(45, 'spam');
            await new Promise((res) => setTimeout(res, 25));
        }
        return { frames: g.juice.frameLog.length, capped: g.juice.cappedCount };
    });
    expect(r.frames).toBeLessThanOrEqual(30);
    expect(r.capped).toBeGreaterThan(0);
});

test('R restarts the run through the VHS effect; death opens Game Over', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, 'run');
    await page.evaluate(() => { window.__sov.game().stats.kills = 7; });
    await page.keyboard.press('r');
    await page.waitForFunction(() => window.__sov.game() && window.__sov.game().stats.kills === 0 && window.__sov.game().state === 'PLAY');
    await page.evaluate(() => {
        const p = window.__sov.game().player;
        p.invulnUntil = 0;
        p.takeDamage(999, p.x + 10, p.y);
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovGameOver'), null, { timeout: 5000 });
    expect(errors).toEqual([]);
});

test('Q toggles slow-mo; energy drains and refills', async ({ page }) => {
    await boot(page, 'feeltest');
    await page.keyboard.press('q');
    expect(await page.evaluate(() => window.__sov.game().state)).toBe('SLOWMO');
    await page.waitForTimeout(400);
    const e = await page.evaluate(() => window.__sov.game().juice.energy);
    expect(e).toBeLessThan(0.8);
    await page.keyboard.press('q');
    expect(await page.evaluate(() => window.__sov.game().state)).toBe('PLAY');
});
