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

// Snapshot of dialogue + run state from the live Phaser scenes.
function state(page) {
    return page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const u = window.__NEON.scene.getScene('UI');
        return {
            visible: u.dialogueVisible,
            speaker: u.currentSpeakerId,
            text: u.currentText,
            typing: u.isTyping,
            choices: u.currentChoices ? u.currentChoices.length : 0,
            skippable: u.lineSkippable,
            active: g.dialogueActive,
            runTime: g.runTime,
            tone: g.dialogueTone,
            paused: g.physics.world.isPaused,
            gameActive: window.__NEON.scene.isActive('Game'),
            uiActive: window.__NEON.scene.isActive('UI'),
        };
    });
}

async function openIntro(page) {
    await page.goto('/');
    await page.waitForFunction(
        () => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true,
        null,
        { timeout: 10_000 }
    );
}

// Presses SPACE (one press at a time, past the 90ms debounce) until `done` holds.
async function advanceUntil(page, done, maxPresses = 20) {
    for (let i = 0; i < maxPresses; i++) {
        const s = await state(page);
        if (done(s)) return s;
        await page.keyboard.press('Space');
        await page.waitForTimeout(150);
    }
    throw new Error('dialogue never reached the expected state');
}

const atChoiceLine = (s) => s.speaker === 'vance' && s.choices === 2 && !s.typing;

test('intro appears and pauses runTime', async ({ page }) => {
    const errors = trackErrors(page);
    await openIntro(page);

    let s = await state(page);
    expect(s.visible).toBe(true);
    expect(s.active).toBe(true);
    expect(s.speaker).toBe('vance');
    expect(s.skippable).toBe(false); // first time the intro is not skippable

    await page.waitForTimeout(1000);
    s = await state(page);
    expect(s.runTime).toBe(0);
    expect(s.paused).toBe(true);
    expect(errors).toEqual([]);
});

test('SPACE advances dialogue from Vance to Zero', async ({ page }) => {
    const errors = trackErrors(page);
    await openIntro(page);

    const first = await state(page);
    expect(first.speaker).toBe('vance');

    const s = await advanceUntil(page, (st) => st.speaker === 'zero');
    expect(s.speaker).toBe('zero');
    expect(s.text).toBe('Loud and clear, doctor.');
    expect(errors).toEqual([]);
});

test('choice 1 sets dialogueTone to cold', async ({ page }) => {
    const errors = trackErrors(page);
    await openIntro(page);
    await advanceUntil(page, atChoiceLine);

    await page.keyboard.press('1');
    await page.waitForTimeout(150);

    const s = await state(page);
    expect(s.tone).toBe('cold');
    expect(s.choices).toBe(0);
    expect(s.text.startsWith('Cold as always.')).toBe(true);
    expect(errors).toEqual([]);
});

test('choice 2 sets dialogueTone to unstable', async ({ page }) => {
    const errors = trackErrors(page);
    await openIntro(page);
    await advanceUntil(page, atChoiceLine);

    await page.keyboard.press('2');
    await page.waitForTimeout(150);

    const s = await state(page);
    expect(s.tone).toBe('unstable');
    expect(s.choices).toBe(0);
    expect(s.text.startsWith('Worse than yesterday')).toBe(true);
    expect(errors).toEqual([]);
});

test('TAB skips the intro on replays and runTime starts', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await openIntro(page);

    let s = await state(page);
    expect(s.skippable).toBe(true);
    expect(s.runTime).toBe(0);

    await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    s = await state(page);
    expect(s.visible).toBe(false);
    expect(s.active).toBe(false);
    expect(s.paused).toBe(false);

    await page.waitForTimeout(600);
    s = await state(page);
    expect(s.runTime).toBeGreaterThan(300);
    expect(errors).toEqual([]);
});

test('R restart after skipping the intro does not crash', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await openIntro(page);

    await page.keyboard.press('Tab');
    await page.waitForTimeout(800);
    expect((await state(page)).runTime).toBeGreaterThan(0);

    await page.keyboard.press('r');
    // The restart replays the intro (skippable, since it was seen).
    await page.waitForFunction(() => {
        const u = window.__NEON.scene.getScene('UI');
        return u.dialogueVisible === true && u.currentSpeakerId === 'vance';
    }, null, { timeout: 10_000 });

    const s = await state(page);
    expect(s.gameActive).toBe(true);
    expect(s.uiActive).toBe(true);
    expect(s.runTime).toBe(0);
    expect(s.skippable).toBe(true);
    expect(errors).toEqual([]);
});
