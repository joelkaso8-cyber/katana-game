// Phase M: PHANTOM BLADE (hitless wave-30 Vance fight), the NEON LEGEND cascade,
// and the Guide panel inside the menu's modal state machine. Uses the ?debug=1
// window.__test__ hooks (src/debug.js).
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

async function skipIntro(page) {
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

async function waitForVance(page) {
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return !!g.boss && g.boss.kind === 'vance' && g.waveState === 'active';
    }, null, { timeout: 5_000 });
}

const readSave = (page) => page.evaluate(async () => (await import('/src/save.js')).loadSave());

// Isolation: a fresh save before every test (intro marked seen so TAB skips it).
test.beforeEach(async ({ page }) => {
    await page.goto('/?debug=1');
    await page.waitForFunction(() => !!window.__test__ && !!window.__NEON?.scene);
    await page.evaluate((key) => {
        localStorage.clear();
        window.__test__.resetSave();
        localStorage.setItem(key, '1');
    }, INTRO_SEEN);
});

test('phantomBlade: wave-29 damage does not count; a hit in the wave-30 fight (even in the death frame) does', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await page.reload();
    await skipIntro(page);

    // (a) Hit on wave 29, then a clean wave-30 fight: PHANTOM BLADE unlocks.
    const hit29 = await page.evaluate(() => {
        const t = window.__test__;
        t.setWave(29);
        return t.damagePlayer(10);
    });
    expect(hit29).toBe(true);
    await page.evaluate(() => {
        const t = window.__test__;
        t.setWave(30);
        t.spawnVance();
    });
    await waitForVance(page);
    let s = await readSave(page);
    expect(s.flags).toEqual({ vanceHitless: true });
    const a = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity; // nothing lands during this short fight
        const b = g.boss;
        b.invincibleUntil = 0;
        const res = b.takeHit(b.sprite.x, 1, b.hp);
        if (res === 'kill') g.registerKill(b);
        return { res, wave: g.currentWave + 1 };
    });
    expect(a).toEqual({ res: 'kill', wave: 30 });
    s = await readSave(page);
    expect(s.achievements.phantomBlade).toEqual({ unlocked: true });

    // (b) Fresh save, wave-30 fight, a hit in the same frame Vance dies: locked.
    await page.evaluate((key) => {
        window.__test__.resetSave();
        localStorage.setItem(key, '1');
        window.__NEON.scene.getScene('Game').handleRestart();
    }, INTRO_SEEN);
    await skipIntro(page);
    await page.evaluate(() => {
        const t = window.__test__;
        t.setWave(30);
        t.spawnVance();
    });
    await waitForVance(page);
    const b = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const damaged = window.__test__.damagePlayer(10); // same synchronous frame as the kill below
        g.player.invincibleUntil = Infinity;
        const boss = g.boss;
        boss.invincibleUntil = 0;
        const res = boss.takeHit(boss.sprite.x, 1, boss.hp);
        if (res === 'kill') g.registerKill(boss);
        return { damaged, res };
    });
    expect(b).toEqual({ damaged: true, res: 'kill' });
    s = await readSave(page);
    expect(s.achievements.phantomBlade?.unlocked ?? false).toBe(false);
    expect(s.flags).toEqual({ vanceHitless: false });
    expect(s.achievements.trueEnding.unlocked).toBe(true);
    expect(errors).toEqual([]);
});

test('neonLegend unlocks itself on the last other achievement, once, toasted after it', async ({ page }) => {
    const errors = trackErrors(page);
    await page.reload();
    await skipIntro(page);
    const r = await page.evaluate(async () => {
        const { ACHIEVEMENTS, loadSave, achievementList } = await import('/src/save.js');
        const g = window.__NEON.scene.getScene('Game');
        const events = [];
        g.events.on('achievement-unlocked', (d) => events.push(d.id));
        const others = Object.keys(ACHIEVEMENTS).filter((id) => id !== 'neonLegend');
        const legend = () => !!loadSave().achievements.neonLegend?.unlocked;
        const steps = others.map((id) => ({ id, ids: window.__test__.forceUnlock(id), legend: legend() }));
        const repeats = [...others, 'neonLegend'].map((id) => window.__test__.forceUnlock(id));
        const row = achievementList().find((a) => a.def.id === 'neonLegend');
        const ui = window.__NEON.scene.getScene('UI');
        const toasts = [...ui.toastLog, ...ui.toastQueue.map((d) => d.title)];
        return { others, steps, repeats, events, row: { progress: row.progress, goal: row.goal }, toasts };
    });
    const last = r.others[r.others.length - 1];
    expect(r.others).toHaveLength(7);
    r.steps.slice(0, -1).forEach((st) => {
        expect(st.ids).toEqual([st.id]);
        expect(st.legend).toBe(false);
    });
    expect(r.steps.at(-1)).toEqual({ id: last, ids: [last, 'neonLegend'], legend: true });
    expect(r.repeats.every((ids) => ids.length === 0)).toBe(true);
    expect(r.events).toEqual([...r.others, 'neonLegend']);
    expect(r.row).toEqual({ progress: 7, goal: 7 });
    expect(r.toasts.filter((t) => t === 'NEON LEGEND')).toHaveLength(1);
    expect(r.toasts.at(-1)).toBe('NEON LEGEND');

    // Grandfathered: it survives a reload as unlocked.
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect((await readSave(page)).achievements.neonLegend).toEqual({ unlocked: true });

    // Without ?debug=1 the hooks are never installed.
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect(await page.evaluate(() => typeof window.__test__)).toBe('undefined');
    expect(errors).toEqual([]);
});

test('Guide: button, I and ? toggle it; switching panels never shows two or none; input guards hold', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await page.reload();
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').guideBtn);
    const domBefore = await page.evaluate(() => document.querySelectorAll('body *').length);
    const box = await page.locator('#game canvas').boundingBox();
    const toPage = (x, y) => ({ x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height });
    const state = () => page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        const open = [m.guide, m.armory, m.heatPanel, m.records].filter((p) => p && p.container.active && p.container.visible);
        return { active: m.activeModal, open: open.length, guide: !!m.guide };
    });
    const settle = () => page.waitForTimeout(200); // past the 140 ms fade-in

    // GUIDE button.
    const btn = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { x: m.guideBtn.x, y: m.guideBtn.y };
    });
    const at = toPage(btn.x, btn.y);
    await page.mouse.click(at.x, at.y);
    expect(await state()).toEqual({ active: 'guide', open: 1, guide: true });
    await settle();
    await page.keyboard.press('Escape');
    expect(await state()).toEqual({ active: null, open: 0, guide: false });

    // I opens it; A switches to the Armory with exactly one panel on every frame.
    await page.waitForTimeout(200);
    await page.keyboard.press('i');
    expect(await state()).toMatchObject({ active: 'guide', open: 1 });
    await settle();
    await page.evaluate(() => {
        window.__frames = [];
        const m = window.__NEON.scene.getScene('MenuScene');
        const tick = () => {
            const open = [m.guide, m.armory, m.heatPanel, m.records].filter((p) => p && p.container.active && p.container.visible);
            window.__frames.push(open.length);
            if (window.__frames.length < 20) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
    await page.keyboard.press('a');
    await page.waitForFunction(() => window.__frames.length >= 20);
    const frames = await page.evaluate(() => window.__frames);
    expect(frames.length).toBeGreaterThanOrEqual(10);
    expect(frames.every((n) => n === 1)).toBe(true);
    expect(await state()).toEqual({ active: 'armory', open: 1, guide: false });

    // ? switches back to the Guide, then toggles it closed.
    await settle();
    await page.keyboard.press('?');
    expect(await state()).toMatchObject({ active: 'guide', open: 1 });
    await settle();
    await page.keyboard.press('?');
    expect(await state()).toEqual({ active: null, open: 0, guide: false });
    expect(await page.evaluate(() => document.querySelectorAll('body *').length)).toBe(domBefore); // Phaser only

    // The close button stops its click: the panel closes, the 150 ms lock is armed, nothing behind it fires.
    await page.waitForTimeout(200);
    await page.keyboard.press('i');
    await settle();
    const closeAt = await page.evaluate(() => {
        const b = window.__NEON.scene.getScene('MenuScene').guide.closeBtn;
        return { x: b.x, y: b.y };
    });
    const cp = toPage(closeAt.x, closeAt.y);
    await page.mouse.click(cp.x, cp.y);
    const closed = await page.evaluate(() => ({
        active: window.__NEON.scene.getScene('MenuScene').activeModal,
        game: window.__NEON.scene.isActive('Game'),
        lockAhead: window.__NEON.registry.get('attackLockUntil') - performance.now(),
    }));
    expect(closed.active).toBeNull();
    expect(closed.game).toBe(false);
    expect(closed.lockAhead).toBeGreaterThan(0);
    expect(closed.lockAhead).toBeLessThanOrEqual(150);

    // Hold the mouse, open the Guide, release, close: the release is seen, nothing is flagged.
    await page.waitForTimeout(200);
    const empty = toPage(40, 40);
    await page.mouse.move(empty.x, empty.y);
    await page.mouse.down();
    await page.keyboard.press('i');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('MenuScene').pointerReleasedSinceOpen)).toBe(false);
    await page.mouse.up();
    await settle();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => ({
        released: window.__NEON.scene.getScene('MenuScene').pointerReleasedSinceOpen,
        requireRelease: !!window.__NEON.registry.get('requireRelease'),
    }))).toEqual({ released: true, requireRelease: false });

    // Held through open and close, then into the run: no slash until it is released.
    await page.waitForTimeout(200);
    await page.mouse.down();
    await page.keyboard.press('i');
    await settle();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => !!window.__NEON.registry.get('requireRelease'))).toBe(true);
    await page.keyboard.press('Space');
    // Phase 2: SPACE opens the Loadout screen; ENTER deploys (the button is still held).
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the Loadout arm delay
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__slashes = 0;
        const original = audio.playSlash.bind(audio);
        audio.playSlash = () => { window.__slashes++; original(); };
    });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 300;
    });
    expect(await page.evaluate(() => window.__slashes)).toBe(0);
    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForFunction(() => window.__slashes >= 1, null, { timeout: 2_000 });
    expect(errors).toEqual([]);
});
