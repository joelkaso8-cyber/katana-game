// Controllers without the standard layout are ignored (gamepad.js readRaw). A generic
// USB joystick (mapping '') puts sticks, triggers and hats on arbitrary indices; read
// as a standard pad it sent random movement and slashes into runs and menus.
import { test, expect } from '@playwright/test';

test('a non-standard pad sending stick noise and a held button is ignored; a standard pad still counts', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.addInitScript(() => {
        const mk = (index, mapping) => ({
            index, id: `Test Pad ${index}`, connected: true, mapping, timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
            axes: [0, 0, 0, 0],
        });
        window.__pads = [mk(0, ''), mk(1, 'standard')];
        // The generic joystick: X (index 2) held, A (index 0) held, stick swinging every frame.
        window.__pads[0].buttons[0] = { pressed: true, touched: true, value: 1 };
        window.__pads[0].buttons[2] = { pressed: true, touched: true, value: 1 };
        let flip = 1;
        const swing = () => { flip = -flip; window.__pads[0].axes[0] = flip; window.__pads[0].axes[1] = -flip; requestAnimationFrame(swing); };
        requestAnimationFrame(swing);
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
        localStorage.setItem('neon_katana_intro_seen', '1');
    });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });

    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        window.__slashes = 0;
        const slash = audio.playSlash.bind(audio);
        audio.playSlash = () => { window.__slashes++; slash(); };
        window.__x0 = g.player.sprite.x;
    });
    await page.waitForTimeout(600);
    const s = await page.evaluate(() => {
        const p = window.__NEON.scene.getScene('Game').player;
        return { slashes: window.__slashes, moved: Math.abs(p.sprite.x - window.__x0), pad: { ...p.pad } };
    });
    expect(s.slashes).toBe(0);
    expect(s.moved).toBeLessThan(2);
    expect(s.pad).toEqual({ left: false, right: false, down: false, jump: false, slash: false, dash: false, slowmo: false });

    // The standard pad (index 1) still drives the hero: A jumps.
    const y0 = await page.evaluate(() => {
        const p = window.__NEON.scene.getScene('Game').player.sprite;
        window.__minY = p.y;
        const track = () => { window.__minY = Math.min(window.__minY, p.y); requestAnimationFrame(track); };
        track();
        window.__pads[1].buttons[0] = { pressed: true, touched: true, value: 1 };
        return p.y;
    });
    await page.waitForTimeout(250);
    await page.evaluate(() => { window.__pads[1].buttons[0] = { pressed: false, touched: false, value: 0 }; });
    expect(await page.evaluate(() => window.__minY)).toBeLessThan(y0 - 30);
    expect(errors).toEqual([]);
});
