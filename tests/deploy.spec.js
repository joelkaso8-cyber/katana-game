// Deployment and mobile readiness: relative build paths (subfolders / itch.io
// iframes), the viewport meta, touch handling CSS, canvas resizing at phone sizes,
// and audio unlocking from a touch. A real phone can't be driven from here; these
// check the code paths a phone relies on.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, existsSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import viteConfig from '../vite.config.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('vite base is relative, so the build runs from any folder', () => {
    expect(viteConfig.base).toBe('./');
});

test('a production build references every asset by a relative path and ships the art', () => {
    const out = path.join(ROOT, 'test-results', 'deploy-build');
    rmSync(out, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const html = readFileSync(path.join(out, 'index.html'), 'utf8');
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:'));
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(u, `${u} must be relative`).toMatch(/^\.\//);
    for (const f of ['player.png', 'enemy.png', 'platform.png']) expect(existsSync(path.join(out, f)), f).toBe(true);
    expect(readdirSync(path.join(out, 'sheets')).length).toBeGreaterThan(0);
    rmSync(out, { recursive: true, force: true });
});

test('index.html has a mobile viewport; the game container blocks scroll and zoom gestures', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!document.querySelector('#game canvas'));
    const s = await page.evaluate(() => {
        const css = getComputedStyle(document.getElementById('game'));
        return {
            viewport: document.querySelector('meta[name="viewport"]')?.content ?? '',
            touchAction: css.touchAction,
            userSelect: css.userSelect,
            overscroll: getComputedStyle(document.body).overscrollBehaviorY,
        };
    });
    expect(s.viewport).toContain('width=device-width');
    expect(s.viewport).toContain('initial-scale=1');
    expect(s.touchAction).toBe('none');
    expect(s.userSelect).toBe('none');
    expect(s.overscroll).toBe('none');
});

for (const [name, w, h] of [['phone landscape', 844, 390], ['phone portrait', 390, 844], ['tablet', 1024, 768]]) {
    test(`canvas fits a ${name} screen (${w}x${h}) at 16:9 and follows a rotation`, async ({ page }) => {
        await page.setViewportSize({ width: w, height: h });
        await page.goto('/');
        await page.waitForFunction(() => !!document.querySelector('#game canvas'));
        await page.waitForTimeout(150);
        const fit = () => page.evaluate(() => {
            const r = document.querySelector('#game canvas').getBoundingClientRect();
            return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, vw: innerWidth, vh: innerHeight };
        });
        const check = (r) => {
            expect(r.left).toBeGreaterThanOrEqual(-0.5);
            expect(r.top).toBeGreaterThanOrEqual(-0.5);
            expect(r.right).toBeLessThanOrEqual(r.vw + 0.5);
            expect(r.bottom).toBeLessThanOrEqual(r.vh + 0.5);
            expect(r.w / r.h).toBeCloseTo(1280 / 720, 1);
            // FIT fills one dimension of the screen.
            expect(Math.max(r.w / r.vw, r.h / r.vh)).toBeGreaterThan(0.98);
        };
        check(await fit());
        // Rotate: swap the dimensions; Phaser's FIT scale resizes the canvas.
        await page.setViewportSize({ width: h, height: w });
        await page.waitForTimeout(300);
        check(await fit());
    });
}

test('a touch (touchstart) unlocks the Web Audio context', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const out = await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        const before = !!audio.ctx;
        window.dispatchEvent(new Event('touchstart'));
        return { before, after: !!audio.ctx, unlocked: audio.unlocked };
    });
    expect(out).toEqual({ before: false, after: true, unlocked: true });
});
