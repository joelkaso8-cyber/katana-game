// Input foundation (adapted §0.9 / §0.10): controller focus in the menu and its
// panels (D-pad + A + B, 350 ms then 80 ms repeat, 150 ms close lock), damage
// haptics gated on sound, and the touch buttons' idle fade.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const B = { A: 0, B: 1, DOWN: 13, RIGHT: 15 };

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** One scripted standard pad; window.__rumbles counts vibrationActuator effects. */
async function fakePad(page) {
    await page.addInitScript(() => {
        window.__rumbles = [];
        window.__pads = [{
            index: 0, id: 'Test Pad 0', connected: true, mapping: 'standard', timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
            axes: [0, 0, 0, 0],
            vibrationActuator: { playEffect: (type, opts) => { window.__rumbles.push({ type, ...opts }); return Promise.resolve('complete'); } },
        }];
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
    });
}

const setButton = (page, btn, on) => page.evaluate(({ btn, on }) => {
    window.__pads[0].buttons[btn] = { pressed: on, touched: on, value: on ? 1 : 0 };
}, { btn, on });

async function press(page, btn, ms = 100) {
    await setButton(page, btn, true);
    await page.waitForTimeout(ms);
    await setButton(page, btn, false);
    await page.waitForTimeout(60);
}

test('controller focus: D-pad moves the ring, A presses, B closes, held D-pad repeats, A respects the close lock', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await fakePad(page);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').focusRing);
    const st = () => page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { ctx: m.focusCtx, index: m.focusIndex, modal: m.activeModal, ring: m.focusRing.visible, moves: m.focusMoves };
    });

    // Focus starts on START MISSION (after the three BUY buttons); the ring sits on it.
    await page.waitForTimeout(150);
    let s = await st();
    expect(s).toMatchObject({ ctx: 'main', index: 3, ring: true, modal: null });
    const onStart = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return Math.abs(m.focusRing.x - m.startBtn.x) < 1 && Math.abs(m.focusRing.y - m.startBtn.y) < 1;
    });
    expect(onStart).toBe(true);

    // Right twice: CO-OP, HEAT. A opens the Heat panel with focus on the chosen level.
    await press(page, B.RIGHT);
    await press(page, B.RIGHT);
    expect((await st()).index).toBe(5);
    await press(page, B.A);
    s = await st();
    expect(s).toMatchObject({ modal: 'heat', ctx: 'heat', index: 0 });

    // Down to Heat 1 (locked on a fresh save), A tries it: refused with the message.
    await page.waitForTimeout(200);
    await press(page, B.DOWN);
    await press(page, B.A);
    const msg = await page.evaluate(() => window.__NEON.scene.getScene('MenuScene').heatPanel.msg.text);
    expect(msg).toContain('HEAT 1 IS LOCKED');

    // B closes; an A inside the 150 ms lock does not reopen it; after the lock it does.
    await setButton(page, B.B, true);
    await page.waitForTimeout(40);
    await setButton(page, B.B, false);
    await setButton(page, B.A, true);
    await page.waitForTimeout(40);
    await setButton(page, B.A, false);
    s = await st();
    expect(s.modal).toBeNull();
    expect(s.index).toBe(5); // back on HEAT
    await page.waitForTimeout(200);
    await press(page, B.A);
    expect((await st()).modal).toBe('heat');
    await press(page, B.B);

    // Held D-pad: one step, then repeats after 350 ms, then every 80 ms.
    await page.waitForTimeout(200);
    const before = (await st()).moves;
    await setButton(page, B.DOWN, true);
    await page.waitForTimeout(300);
    const early = (await st()).moves - before;
    await page.waitForTimeout(300); // 600 ms held: 1 + about 4 repeats
    await setButton(page, B.DOWN, false);
    const total = (await st()).moves - before;
    expect(early).toBe(1);
    expect(total).toBeGreaterThanOrEqual(4);
    expect(total).toBeLessThanOrEqual(6);
    expect(errors).toEqual([]);
});

test('damage rumbles the hurt hero\'s controller; muted, it stays still', async ({ page }) => {
    const errors = trackErrors(page);
    await fakePad(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0;
    });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(5, g.player.sprite.x + 30);
    });
    await page.waitForFunction(() => window.__rumbles.length === 1);
    expect(await page.evaluate(() => window.__rumbles[0])).toMatchObject({ type: 'dual-rumble', duration: 140 });

    await page.keyboard.press('m'); // mute
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(5, g.player.sprite.x + 30);
    });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__rumbles.length)).toBe(1);
    expect(errors).toEqual([]);
});

test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('touch buttons fade to 35% after 4 s without a touch and wake on the next one', async ({ page }) => {
        test.setTimeout(30_000);
        const errors = trackErrors(page);
        await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
        await page.goto('/?touch=1');
        await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
        await page.keyboard.press('Tab');
        await page.waitForFunction(() => {
            const g = window.__NEON.scene.getScene('Game');
            return g.dialogueActive === false && g.runTime > 0;
        });
        await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            g.player.invincibleUntil = Infinity;
            window.__NEON.scene.getScene('UI').touchControls.lastTouchAt = performance.now();
        });
        const look = () => page.evaluate(() => {
            const tc = window.__NEON.scene.getScene('UI').touchControls;
            return { faded: tc.faded, alpha: tc.buttons[0].ring.alpha };
        });
        expect(await look()).toEqual({ faded: false, alpha: 1 });
        await page.waitForTimeout(4300);
        expect(await look()).toEqual({ faded: true, alpha: 0.35 });
        const box = await page.locator('#game canvas').boundingBox();
        await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height * 0.3);
        await page.waitForTimeout(100);
        expect(await look()).toEqual({ faded: false, alpha: 1 });
        expect(errors).toEqual([]);
    });
});
