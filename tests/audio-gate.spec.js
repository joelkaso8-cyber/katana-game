// Audio unlock gate (Hapi 0): while the browser holds Web Audio until a user gesture,
// the menu opens behind a "PRESS ANY KEY OR CLICK TO START" prompt. The first key,
// click or tap resumes the AudioContext and dismisses it; that input does not also act
// on the menu. It shows once per session, never again after R.
//
// Under the test server (__TEST__) the gate is off unless a page opts in with
// window.__forceStartGate (test Chromium's own audio lock depends on evaluate() timing).
// These tests opt in and install a fake browser lock: a real AudioContext whose `state`
// reads 'suspended' until resume() follows a key, click or touch (window.__audio
// records the resumes), or 'running' for a browser that allows audio. No wall-clock waits: every wait is on
// a game condition or a frame count.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const PROMPT = 'PRESS ANY KEY OR CLICK TO START';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** Real menu (webdriver reported false), intro seen, optionally a gesture-locked AudioContext. */
async function boot(page, { locked = true, pads = 0 } = {}) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        window.__forceStartGate = true;
    });
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.addInitScript((isLocked) => {
        const Real = window.AudioContext;
        // Like a browser's autoplay rule: resume() only works once a key, click or touch
        // has happened (Playwright reports user activation from the start, so it is tracked here).
        window.__audio = { resumes: 0, gesture: !isLocked };
        for (const ev of ['keydown', 'pointerdown', 'touchstart']) {
            window.addEventListener(ev, () => { window.__audio.gesture = true; }, { capture: true });
        }
        class LockedAudioContext extends Real {
            get state() { return this.__state || (isLocked ? 'suspended' : 'running'); }
            resume() {
                if (!window.__audio.gesture) return Promise.reject(new Error('no gesture'));
                this.__state = 'running';
                window.__audio.resumes++;
                this.dispatchEvent(new Event('statechange'));
                return Promise.resolve();
            }
        }
        window.AudioContext = LockedAudioContext;
        window.webkitAudioContext = LockedAudioContext;
    }, locked);
    if (pads > 0) {
        await page.addInitScript((n) => {
            const mk = (index) => ({
                index, id: `Test Pad ${index}`, connected: true, mapping: 'standard', timestamp: 0,
                buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })),
                axes: [0, 0, 0, 0],
            });
            window.__pads = [];
            for (let i = 0; i < n; i++) window.__pads[i] = mk(i);
            Object.defineProperty(Navigator.prototype, 'getGamepads', {
                value() { return window.__pads.slice(); }, configurable: true,
            });
        }, pads);
    }
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn);
}

/** Waits until the game has run `n` more frames (frame-counted, not timed). */
async function frames(page, n = 3) {
    const f0 = await page.evaluate(() => window.__NEON.loop.frame);
    await page.waitForFunction((f) => window.__NEON.loop.frame >= f, f0 + n);
}

const gateState = (page) => page.evaluate(async () => {
    const { audio } = await import('/src/audio.js');
    const m = window.__NEON.scene.getScene('MenuScene');
    return {
        gate: !!m.startGate,
        prompt: m.startGate ? m.startGate.prompt.text : null,
        audio: audio.ctx ? audio.ctx.state : null,
        resumes: window.__audio ? window.__audio.resumes : null,
        modal: m.activeModal,
        menu: window.__NEON.scene.isActive('MenuScene'),
        loadout: window.__NEON.scene.isActive('Loadout'),
    };
});

/** Page coordinates of a point in game space (the canvas is scaled to fit). */
async function toPage(page, x, y) {
    const box = await page.locator('#game canvas').boundingBox();
    const size = await page.evaluate(() => ({ w: window.__NEON.scale.width, h: window.__NEON.scale.height }));
    return { x: box.x + (x * box.width) / size.w, y: box.y + (y * box.height) / size.h };
}

test('locked audio: the menu opens behind the start gate; a key resumes audio, dismisses it, and does not act on the menu', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page);
    expect(await gateState(page)).toMatchObject({ gate: true, prompt: PROMPT, audio: 'suspended', resumes: 0, modal: null });

    // C would open CO-OP; on the gate it only unlocks audio.
    await page.keyboard.press('c');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('MenuScene').startGate);
    await frames(page);
    expect(await gateState(page)).toMatchObject({ gate: false, audio: 'running', modal: null, menu: true });
    expect((await gateState(page)).resumes).toBeGreaterThanOrEqual(1);

    // The menu now takes input as usual.
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__NEON.scene.getScene('MenuScene').activeModal === 'coop');
    expect(errors).toEqual([]);
});

test('a click dismisses the gate and unlocks audio; the click does not press the button under it', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page);
    const btn = await page.evaluate(() => {
        const b = window.__NEON.scene.getScene('MenuScene').startBtn;
        return { x: b.x, y: b.y };
    });
    const at = await toPage(page, btn.x, btn.y);
    await page.mouse.click(at.x, at.y);
    await page.waitForFunction(() => !window.__NEON.scene.getScene('MenuScene').startGate);
    await frames(page);
    expect(await gateState(page)).toMatchObject({ gate: false, audio: 'running', menu: true, loadout: false, modal: null });
    expect(errors).toEqual([]);
});

test.describe('touch', () => {
    test.use({ hasTouch: true });

    test('a tap (touchstart) dismisses the gate and unlocks audio', async ({ page }) => {
        const errors = trackErrors(page);
        await boot(page);
        expect((await gateState(page)).gate).toBe(true);
        const at = await toPage(page, 640, 120);
        await page.touchscreen.tap(at.x, at.y);
        await page.waitForFunction(() => !window.__NEON.scene.getScene('MenuScene').startGate);
        expect(await gateState(page)).toMatchObject({ gate: false, audio: 'running', menu: true, loadout: false });
        expect(errors).toEqual([]);
    });
});

test('a controller press alone cannot unlock audio, so it leaves the gate up', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, { pads: 1 });
    await page.evaluate(() => { const b = window.__pads[0].buttons[9]; b.pressed = true; b.value = 1; }); // Start
    await frames(page, 4);
    await page.evaluate(() => { const b = window.__pads[0].buttons[9]; b.pressed = false; b.value = 0; });
    await frames(page, 2);
    expect(await gateState(page)).toMatchObject({ gate: true, audio: 'suspended', loadout: false, modal: null });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('MenuScene').startGate);
    expect(await gateState(page)).toMatchObject({ gate: false, audio: 'running', loadout: false });
    expect(errors).toEqual([]);
});

test('the gate shows once per session: R after a run goes straight to the live menu', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await boot(page);
    await page.keyboard.press('Space'); // dismisses the gate only
    await page.waitForFunction(() => !window.__NEON.scene.getScene('MenuScene').startGate);
    await frames(page);

    // Solo run: SPACE -> Loadout, ENTER deploys, TAB skips the intro.
    await page.keyboard.press('Space');
    // The Loadout ignores input until its own open lock passes (armed()).
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout') && window.__NEON.scene.getScene('Loadout').armed());
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Game') && window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').runTime > 0);

    // Audio gets suspended again mid-run (a phone does this in the background); the gate still stays away.
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        audio.ctx.__state = 'suspended';
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(9999, g.player.sprite.x + 20);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').endCardShown === true);
    await page.keyboard.press('r');
    await page.waitForFunction(() => window.__NEON.scene.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').coopBtn, null, { timeout: 10_000 });
    expect((await gateState(page)).gate).toBe(false);

    // The first key acts on the menu right away.
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__NEON.scene.getScene('MenuScene').activeModal === 'coop');
    expect((await gateState(page)).gate).toBe(false);
    expect(errors).toEqual([]);
});

test('no gate when the browser already allows audio', async ({ page }) => {
    const errors = trackErrors(page);
    await boot(page, { locked: false });
    await frames(page);
    expect(await gateState(page)).toMatchObject({ gate: false, modal: null });
    await page.keyboard.press('c');
    await page.waitForFunction(() => window.__NEON.scene.getScene('MenuScene').activeModal === 'coop');
    expect(errors).toEqual([]);
});
