// Phase L: Run Archive, career totals, weapon Mastery, the INFERNO / BLADE MASTER
// achievements, end-card notes and the menu's Records panel (Armory input guard).
import { test, expect } from '@playwright/test';

const K = {
    INTRO_SEEN: 'neon_katana_intro_seen',
    SHARDS: 'neon_katana_shards',
    VERSION: 'neon_katana_schema_version',
    SAVE: 'neon_katana_save_v2',
};

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

async function seed(page, values) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
}

function baseSave(extra = {}) {
    return {
        schemaVersion: 2,
        trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        ...extra,
    };
}

async function skipIntro(page) {
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

async function forceVance(page) {
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.dead = true;
            e.cleanup();
            if (e.skin) {
                e.skin.destroy();
                g.skins = g.skins.filter((s) => s !== e.skin);
            }
            if (e.aura) e.aura.destroy();
        }
        g.enemies = [];
        g.boss = null;
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        g.player.invincibleUntil = Infinity;
        g.currentWave = 29;
        g.spawnWave(29);
    });
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.boss.kind === 'vance' && g.waveState === 'active'; },
        null,
        { timeout: 5_000 }
    );
}

async function advanceDialogue(page) {
    for (let i = 0; i < 80; i++) {
        const visible = await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible);
        if (!visible) return;
        await page.keyboard.press('Space');
        await page.waitForTimeout(100);
    }
}

const readSave = (page) => page.evaluate(async () => (await import('/src/save.js')).loadSave());

test('finishRun: archive newest first and capped at 10, career totals, Mastery ranks, junk cleaned', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1', [K.SHARDS]: '40' });
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const s = await page.evaluate(async () => {
        const m = await import('/src/save.js');
        const out = {};
        out.freshKeys = Object.keys(JSON.parse(localStorage.getItem('neon_katana_save_v2'))).sort();
        out.freshArchive = m.getArchive();
        out.freshCareer = m.getCareer();
        out.freshMastery = m.getMastery('KATANA');

        const first = m.finishRun({
            result: 'defeat', wave: 7, heat: 0, timeMs: 65432, kills: 30, maxCombo: 9, shards: 12, weapon: 'KATANA', at: 1000,
        });
        out.first = first;
        out.masteryAfterFirst = m.getMastery('KATANA');

        const abandoned = m.finishRun({ result: 'abandoned', wave: 3, kills: 10, weapon: 'KATANA' });
        out.abandoned = { entry: abandoned.entry, archived: m.getArchive().length, career: m.getCareer().runs, kills: m.getMastery('KATANA').kills };

        for (let i = 0; i < 11; i++) {
            m.finishRun({ result: i === 10 ? 'victory' : 'defeat', wave: i === 10 ? 30 : 8 + i, kills: 5, weapon: 'TWIN_DAGGERS', at: 2000 + i, trueEnding: i === 10, cleared: i === 10, heat: 2 });
        }
        const archive = m.getArchive();
        out.capped = { length: archive.length, newest: archive[0], waves: archive.map((r) => r.wave) };
        out.career = m.getCareer();
        out.daggers = m.getMastery('TWIN_DAGGERS');

        out.v2Same = m.migrateSave().migrated;
        out.keptAfterMigrate = m.getArchive().length;

        // Junk archive / mastery / career fields are cleaned on read, never thrown on.
        const raw = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        raw.archive = [null, 'x', { result: 'boom', wave: 99, heat: 'hot', weapon: 'SPOON', kills: -4 }];
        raw.mastery = { KATANA: { kills: 'many', bestHeat: 12 }, SPOON: { kills: 9 } };
        raw.career = { runs: -1, kills: 3.7 };
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        const clean = m.loadSave();
        out.clean = { archive: clean.archive, mastery: clean.mastery, career: clean.career };
        return out;
    });
    expect(s.freshKeys).toEqual(['achievements', 'bestiary', 'chips', 'corruption', 'currency', 'deaths', 'lifetime', 'progress', 'runs', 'schemaVersion', 'settings', 'trueEndingUnlocked', 'unlocks']); // save v3 core keys
    expect(s.freshArchive).toEqual([]);
    expect(s.freshCareer).toEqual({ runs: 0, victories: 0, trueEndings: 0, kills: 0 });
    expect(s.freshMastery).toEqual({ kills: 0, clears: 0, bestHeat: -1, rank: 0, next: 25 });

    expect(s.first.entry).toEqual({
        at: 1000, result: 'defeat', wave: 7, heat: 0, timeMs: 65432, kills: 30, maxCombo: 9, shards: 12, weapon: 'KATANA', trueEnding: false,
    });
    expect(s.first.rankUp).toBe(1);
    expect(s.first.achievements).toEqual([]);
    expect(s.masteryAfterFirst).toEqual({ kills: 30, clears: 0, bestHeat: -1, rank: 1, next: 100 });
    expect(s.abandoned).toEqual({ entry: null, archived: 1, career: 1, kills: 40 });

    expect(s.capped.length).toBe(10);
    expect(s.capped.newest).toMatchObject({ result: 'victory', wave: 30, trueEnding: true, weapon: 'TWIN_DAGGERS', heat: 2 });
    expect(s.capped.waves).toEqual([30, 17, 16, 15, 14, 13, 12, 11, 10, 9]);
    expect(s.career).toEqual({ runs: 12, victories: 1, trueEndings: 1, kills: 85 });
    expect(s.daggers).toMatchObject({ kills: 55, clears: 1, bestHeat: 2, rank: 1 });
    expect(s.v2Same).toBe(false);
    expect(s.keptAfterMigrate).toBe(10);

    expect(s.clean.archive).toEqual([
        { at: 0, result: 'defeat', wave: 30, heat: 0, timeMs: 0, kills: 0, maxCombo: 0, shards: 0, weapon: 'KATANA', trueEnding: false },
    ]);
    expect(s.clean.mastery).toEqual({ KATANA: { kills: 0, clears: 0, bestHeat: 5 } });
    expect(s.clean.career).toEqual({ runs: 0, victories: 0, trueEndings: 0, kills: 3 });
    expect(errors).toEqual([]);
});

test('a defeat is archived, Mastery III unlocks BLADE MASTER with a toast and the end card names the rank', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await page.goto('/');
    await skipIntro(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.kills = 250;
        g.maxCombo = 12;
        g.player.hp = 0; // the real game-over path: update() sees hp <= 0
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').gameOver === true);
    const out = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        return { toasts: ui.toastLog.slice(), notes: ui.heatEndText ? ui.heatEndText.text : null };
    });
    expect(out.toasts).toEqual(['BLADE MASTER']);
    expect(out.notes).toContain('KATANA MASTERY III');

    const s = await readSave(page);
    expect(s.archive).toHaveLength(1);
    expect(s.archive[0]).toMatchObject({ result: 'defeat', wave: 1, heat: 0, kills: 250, maxCombo: 12, weapon: 'KATANA', trueEnding: false });
    expect(s.career).toEqual({ runs: 1, victories: 0, trueEndings: 0, kills: 250 });
    expect(s.mastery.KATANA).toEqual({ kills: 250, clears: 0, bestHeat: -1 });
    expect(s.achievements.bladeMaster).toEqual({ unlocked: true, progress: 250 });

    // R on the end screen restarts (Playwright); the finished run is not banked twice.
    await page.keyboard.press('r');
    await skipIntro(page);
    expect((await readSave(page)).archive).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('a mid-run restart banks Mastery kills but is not archived', async ({ page }) => {
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await page.goto('/');
    await skipIntro(page);
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').kills = 7; });
    await page.keyboard.press('r');
    await skipIntro(page);
    const s = await readSave(page);
    expect(s.mastery).toEqual({ KATANA: { kills: 7, clears: 0, bestHeat: -1 } });
    expect(s.archive).toBeUndefined();
    expect(s.career).toBeUndefined();
});

test('clearing wave 30 at Heat 5 unlocks INFERNO and archives a TRUE END clear', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    const save = baseSave({ selectedHeat: 5, heat: { unlocked: 5, bestCleared: 4 } });
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: JSON.stringify(save) });
    await page.goto('/');
    await skipIntro(page);
    await forceVance(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const b = g.boss;
        b.invincibleUntil = 0;
        if (b.takeHit(b.sprite.x, 1, b.hp) === 'kill') g.registerKill(b);
    });
    const s = await readSave(page);
    expect(s.achievements.inferno).toEqual({ unlocked: true });
    expect(s.archive[0]).toMatchObject({ result: 'victory', wave: 30, heat: 5, trueEnding: true });
    expect(s.mastery.KATANA).toMatchObject({ clears: 1, bestHeat: 5 });
    expect(s.career).toMatchObject({ runs: 1, victories: 1, trueEndings: 1 });
    expect(s.heat).toEqual({ unlocked: 5, bestCleared: 5 });

    await advanceDialogue(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').trueEndingShown === true, null, { timeout: 5_000 });
    const toasts = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        return [...ui.toastLog, ...ui.toastQueue.map((d) => d.title)];
    });
    expect(toasts).toEqual(expect.arrayContaining(['TRUE ENDING', 'CHRONOS GOD', 'INFERNO']));
    expect(errors).toEqual([]);
});

// ----- Menu Records panel (real menu: navigator.webdriver reported as false) -----

const RICH = baseSave({
    trueEndingUnlocked: true,
    achievements: {
        parryMaster: { unlocked: false, progress: 23 }, chronosGod: { unlocked: true },
        shardHoarder: { unlocked: false, progress: 140 }, trueEnding: { unlocked: true },
        bladeMaster: { unlocked: false, progress: 120 },
    },
    heat: { unlocked: 1, bestCleared: 0 },
    archive: [
        { at: Date.UTC(2026, 10, 27, 18, 5), result: 'victory', wave: 30, heat: 0, timeMs: 1234000, kills: 410, maxCombo: 31, shards: 260, weapon: 'KATANA', trueEnding: true },
        { at: Date.UTC(2026, 10, 26, 9, 40), result: 'defeat', wave: 12, heat: 0, timeMs: 402000, kills: 96, maxCombo: 14, shards: 70, weapon: 'HEAVY_CLAYMORE', trueEnding: false },
    ],
    career: { runs: 2, victories: 1, trueEndings: 1, kills: 506 },
    mastery: { KATANA: { kills: 120, clears: 1, bestHeat: 0 }, HEAVY_CLAYMORE: { kills: 96, clears: 0, bestHeat: -1 } },
});

async function openMenu(page) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: JSON.stringify(RICH) });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').recordsBtn);
}

async function toPage(page, x, y) {
    const box = await page.locator('#game canvas').boundingBox();
    return { x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height };
}

const panelTexts = (page) => page.evaluate(() => {
    const r = window.__NEON.scene.getScene('MenuScene').records;
    if (!r) return null;
    return { tab: r.tab, texts: r.body.list.filter((o) => typeof o.text === 'string').map((o) => o.text) };
});

test('Records panel: achievements with progress, the Run Archive and Mastery, switched by keys and clicks', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page);
    const domBefore = await page.evaluate(() => document.querySelectorAll('body *').length);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('MenuScene').recordsLabel.text)).toBe('RECORDS · 2 / 6');

    await page.keyboard.press('t');
    let p = await panelTexts(page);
    expect(p.tab).toBe(0);
    for (const title of ['TRUE ENDING', 'PARRY MASTER', 'CHRONOS GOD', 'SHARD HOARDER', 'INFERNO', 'BLADE MASTER']) {
        expect(p.texts).toContain(title);
    }
    expect(p.texts).toEqual(expect.arrayContaining(['23 / 25', '140 / 500', '120 / 250']));
    expect(p.texts.filter((t) => t === 'UNLOCKED')).toHaveLength(2);
    expect(p.texts).toContain('LOCKED'); // INFERNO has no progress bar

    await page.keyboard.press('2');
    p = await panelTexts(page);
    expect(p.tab).toBe(1);
    const joined = p.texts.join('\n');
    expect(joined).toContain('RUNS 2');
    expect(joined).toContain('TRUE ENDINGS 1');
    // Phase 2 weapon names (weapons.js): CYBER-KATANA, HEAVY NODACHI, TWIN KUNAI.
    expect(joined).toContain('CYBER-KATANA  ·  MASTERY II');
    expect(joined).toContain('HEAVY NODACHI  ·  MASTERY I');
    expect(joined).toContain('TWIN KUNAI  ·  MASTERY —');
    const rows = p.texts.filter((t) => /^\d{4}-\d{2}-\d{2}/.test(t));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('TRUE END');
    expect(rows[0]).toContain('30/30');
    expect(rows[1]).toContain('DEFEAT');
    expect(rows[1]).toContain('HEAVY NODACHI');

    // Tab clicks: tab 1 at x = 640 - 280 (three tabs since the Order C Bestiary), y = 60 + 72.
    const tab0 = await toPage(page, 360, 132);
    await page.mouse.click(tab0.x, tab0.y);
    expect((await panelTexts(page)).tab).toBe(0);
    await page.keyboard.press('Tab');
    expect((await panelTexts(page)).tab).toBe(1);

    // Space while the panel is open never starts the mission; the panel is pure Phaser (no DOM).
    await page.keyboard.press('Space');
    expect(await page.evaluate(() => ({
        game: window.__NEON.scene.isActive('Game'),
        dom: document.querySelectorAll('body *').length,
    }))).toEqual({ game: false, dom: domBefore });

    // Outside click closes it and arms the lockout; the menu stays.
    const outside = await toPage(page, 40, 40);
    await page.mouse.click(outside.x, outside.y);
    const closed = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return {
            open: !!m.records,
            menu: window.__NEON.scene.isActive('MenuScene'),
            game: window.__NEON.scene.isActive('Game'),
            lockAhead: window.__NEON.registry.get('attackLockUntil') - performance.now(),
        };
    });
    expect(closed).toMatchObject({ open: false, menu: true, game: false });
    expect(closed.lockAhead).toBeGreaterThan(0);
    expect(closed.lockAhead).toBeLessThanOrEqual(150);

    // The Armory cards show each weapon's Mastery.
    await page.keyboard.press('a');
    const armory = await page.evaluate(() => window.__NEON.scene.getScene('MenuScene').armory.container.list
        .filter((o) => typeof o.text === 'string' && o.text.startsWith('MASTERY')).map((o) => o.text));
    // Phase 2 adds a 4th Armory weapon (RAIL_SPEAR, no kills yet).
    // Cyber Arena adds 3 more (no kills yet).
    expect(armory).toEqual(['MASTERY II  ·  120 kills', 'MASTERY I  ·  96 kills', ...Array(5).fill('MASTERY —  ·  0 kills')]);
    expect(errors).toEqual([]);
});

test('Records panel: the panel swallows clicks over the buttons, an outside click closes it, and a held click never slashes', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page);
    await page.keyboard.press('t');
    const pos = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { x: m.recordsBtn.x, y: m.recordsBtn.y, start: m.startBtn.y };
    });
    // The tall panel covers the RECORDS button: the click is swallowed, nothing behind it fires.
    const over = await toPage(page, pos.x, pos.y);
    await page.mouse.click(over.x, over.y);
    expect(await page.evaluate(() => ({
        open: !!window.__NEON.scene.getScene('MenuScene').records,
        game: window.__NEON.scene.isActive('Game'),
    }))).toEqual({ open: true, game: false });

    // Beside the panel (x 1220 is past its right edge at 1160): the dim closes it.
    const beside = await toPage(page, 1220, pos.y);
    await page.mouse.click(beside.x, beside.y);
    expect(await page.evaluate(() => !!window.__NEON.scene.getScene('MenuScene').records)).toBe(false);
    await page.waitForTimeout(200);

    const start = await toPage(page, 640, pos.start);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    // Phase 2: START opens the Loadout screen; ENTER deploys with the button still held.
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
