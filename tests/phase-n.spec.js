// Phase N: on-screen touch controls for phones (src/touch.js). Desktop stays
// keyboard-only; ?touch=1 forces the buttons on so a touch-enabled Chromium can
// drive them with real touch events (several fingers at once through CDP).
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

async function skipIntroByKey(page) {
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

// Game coordinates (1280 x 720) -> page CSS pixels (the canvas is FIT-scaled).
async function mapper(page) {
    const box = await page.locator('#game canvas').boundingBox();
    return (x, y) => ({ x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height });
}

async function buttonsAt(page) {
    const at = await mapper(page);
    const defs = await page.evaluate(async () => (await import('/src/touch.js')).TOUCH_BUTTONS);
    const out = {};
    for (const d of defs) out[d.id] = at(d.x, d.y);
    return out;
}

const controls = (page) => page.evaluate(() => {
    const tc = window.__NEON.scene.getScene('UI').touchControls;
    return tc ? { visible: tc.buttons.every((b) => b.ring.visible), skip: tc.skipBtn.visible, state: { ...tc.state } } : null;
});

test('desktop (no touch, no ?touch=1) stays keyboard-only: no on-screen buttons', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await skipIntroByKey(page);
    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { touchMode: g.touchMode, playerTouch: g.player.touchMode, controls: window.__NEON.scene.getScene('UI').touchControls };
    });
    expect(s).toEqual({ touchMode: false, playerTouch: false, controls: null });
    expect(errors).toEqual([]);
});

test.describe('touch device', () => {
    test.use({ hasTouch: true });

    test('two fingers move and jump at once; SLOW holds slow-mo; SLASH and DASH taps fire; a tap elsewhere does nothing', async ({ page }) => {
        test.setTimeout(45_000);
        const errors = trackErrors(page);
        await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
        await page.goto('/?touch=1');
        await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });

        // Intro (skippable on a replay): buttons hidden, SKIP shown; tapping SKIP ends it.
        let c = await controls(page);
        expect(c).toMatchObject({ visible: false, skip: true });
        const at = await mapper(page);
        const skip = at(1160, 458);
        await page.touchscreen.tap(skip.x, skip.y);
        await page.waitForFunction(() => {
            const g = window.__NEON.scene.getScene('Game');
            return g.dialogueActive === false && g.runTime > 200 && g.waveState === 'active';
        }, null, { timeout: 10_000 });
        c = await controls(page);
        expect(c).toMatchObject({ visible: true, skip: false });
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.touchMode)).toBe(true);

        await page.evaluate(async () => {
            const { audio } = await import('/src/audio.js');
            const g = window.__NEON.scene.getScene('Game');
            g.player.invincibleUntil = Infinity;
            window.__slashes = 0;
            window.__dashes = 0;
            const slash = audio.playSlash.bind(audio);
            const dash = audio.playDash.bind(audio);
            audio.playSlash = () => { window.__slashes++; slash(); };
            audio.playDash = () => { window.__dashes++; dash(); };
        });

        const btn = await buttonsAt(page);
        const cdp = await page.context().newCDPSession(page);
        const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', {
            type, touchPoints: points.map((p, id) => ({ x: p.x, y: p.y, id })),
        });

        // RIGHT + JUMP held together.
        const start = await page.evaluate(() => {
            const p = window.__NEON.scene.getScene('Game').player.sprite;
            window.__minY = p.y;
            const track = () => { window.__minY = Math.min(window.__minY, p.y); window.__trackId = requestAnimationFrame(track); };
            track();
            return { x: p.x, y: p.y };
        });
        await touch('touchStart', [btn.right, btn.jump]);
        await page.waitForTimeout(350);
        const held = await controls(page);
        await touch('touchEnd', []);
        const moved = await page.evaluate(() => {
            cancelAnimationFrame(window.__trackId);
            const p = window.__NEON.scene.getScene('Game').player.sprite;
            return { x: p.x, minY: window.__minY };
        });
        expect(held.state).toMatchObject({ right: true, jump: true, left: false, slash: false });
        expect(moved.x).toBeGreaterThan(start.x + 40);
        expect(moved.minY).toBeLessThan(start.y - 30);
        await page.waitForTimeout(150);
        expect((await controls(page)).state).toMatchObject({ right: false, jump: false });

        // SLOW held: slow-mo on; released: off.
        await touch('touchStart', [btn.slowmo]);
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').timeController.slowmoActive)).toBe(true);
        await touch('touchEnd', []);
        await page.waitForTimeout(200);
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').timeController.slowmoActive)).toBe(false);

        // A tap on the open arena is not a mouse click in touch mode: no slash.
        const open = at(640, 300);
        await page.touchscreen.tap(open.x, open.y);
        await page.waitForTimeout(150);
        expect(await page.evaluate(() => window.__slashes)).toBe(0);

        // SLASH and DASH taps (a quick tap is latched for a frame).
        await page.touchscreen.tap(btn.slash.x, btn.slash.y);
        await page.waitForFunction(() => window.__slashes === 1, null, { timeout: 2_000 });
        await page.waitForTimeout(600);
        await page.touchscreen.tap(btn.dash.x, btn.dash.y);
        await page.waitForFunction(() => window.__dashes === 1, null, { timeout: 2_000 });
        expect(await page.evaluate(() => window.__slashes)).toBe(1);
        expect(errors).toEqual([]);
    });

    test('end card: buttons hide, CONTINUE ignores an instant tap, then restarts the run', async ({ page }) => {
        const errors = trackErrors(page);
        await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
        await page.goto('/?touch=1');
        await skipIntroByKey(page);
        const runId = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            g.player.hp = 0;
            return g.runId;
        });
        await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true);
        expect((await controls(page)).visible).toBe(false);
        const pos = await page.evaluate(() => {
            const b = window.__NEON.scene.getScene('UI').continueBtn;
            return { x: b.x, y: b.y };
        });
        const at = await mapper(page);
        const cont = at(pos.x, pos.y);
        await page.touchscreen.tap(cont.x, cont.y); // inside the 500 ms arm delay
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').gameOver)).toBe(true);
        await page.waitForTimeout(600);
        await page.touchscreen.tap(cont.x, cont.y);
        await page.waitForFunction((id) => {
            const g = window.__NEON.scene.getScene('Game');
            return g.runId > id && g.gameOver === false;
        }, runId, { timeout: 5_000 });
        expect(errors).toEqual([]);
    });
});
