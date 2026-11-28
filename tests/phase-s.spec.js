// Phase S: four characters (stats from characters.js; KAZE neutral), their passives
// (VEX shadow trail, TITAN-X quake, NYX arc), unlocks by kills / best wave / shards,
// the save fields, and the Characters panel (K, controller Back) with its input guard.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

function saveWith(extra) {
    return JSON.stringify({
        schemaVersion: 2, trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        ...extra,
    });
}

async function seed(page, values) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
}

async function startRun(page) {
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
}

const runAs = async (page, id) => {
    await seed(page, {
        [INTRO_SEEN]: '1', neon_katana_schema_version: '2',
        neon_katana_save_v2: saveWith({ unlockedCharacters: ['KAZE', 'VEX', 'TITAN_X', 'NYX'], selectedCharacter: id }),
    });
    await startRun(page);
};

const heroStats = (page) => page.evaluate(() => {
    const g = window.__NEON.scene.getScene('Game');
    const p = g.player;
    return {
        id: g.character.id, maxHp: p.maxHp, speed: p.charSpeedMult, reach: p.charReachMult,
        airDashes: p.airDashMax, dashCd: p.dashCooldown(), passive: p.passive,
    };
});

test('the four characters follow the table; KAZE plays exactly like the old hero', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await startRun(page);
    const data = await page.evaluate(async () => {
        const c = await import('/src/characters.js');
        return {
            order: c.CHARACTER_ORDER,
            table: c.CHARACTER_ORDER.map((id) => {
                const x = c.CHARACTERS[id];
                return [id, x.speed, x.maxHp, x.reach, x.cdr, x.airDashes, x.passive];
            }),
            kaze: c.resolveCharacter('KAZE'),
            floor: c.characterMaxHp(1, 'VEX'),
        };
    });
    expect(data.order).toEqual(['KAZE', 'VEX', 'TITAN_X', 'NYX']);
    expect(data.table).toEqual([
        ['KAZE', 1, 1, 1, 0, 1, null],
        ['VEX', 1.25, 0.85, 1, 0, 2, 'shadowTrail'],
        ['TITAN_X', 0.9, 1.4, 1.3, 0, 1, 'landStun'],
        ['NYX', 1, 1, 1, 0.35, 1, 'chainLightning'],
    ]);
    expect(data.kaze).toEqual({ id: 'KAZE', speed: 1, maxHp: 1, reach: 1, cdr: 0, airDashes: 1, passive: null });
    expect(data.floor).toBe(1);
    // A fresh save runs KAZE with the shipped numbers.
    expect(await heroStats(page)).toEqual({ id: 'KAZE', maxHp: 100, speed: 1, reach: 1, airDashes: 1, dashCd: 500, passive: null });
    expect(errors).toEqual([]);
});

for (const [id, expected] of [
    ['VEX', { maxHp: 85, speed: 1.25, reach: 1, airDashes: 2, dashCd: 500, passive: 'shadowTrail' }],
    ['TITAN_X', { maxHp: 140, speed: 0.9, reach: 1.3, airDashes: 1, dashCd: 500, passive: 'landStun' }],
    ['NYX', { maxHp: 100, speed: 1, reach: 1, airDashes: 1, dashCd: 325, passive: 'chainLightning' }],
]) {
    test(`${id} plays with its own stats`, async ({ page }) => {
        await runAs(page, id);
        expect(await heroStats(page)).toEqual({ id, ...expected });
    });
}

test('passives: VEX trail cuts once and feeds no combo; TITAN-X landing stuns; NYX arcs on the 4th and 8th slash', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await runAs(page, 'VEX');
    // Two rushers: one in the dash path (half a hit point left), one far away.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const [a, b] = g.enemies;
        a.hp = 0.5;
        a.invincibleUntil = 0;
        a.sprite.body.reset(p.sprite.x + 70, p.sprite.y);
        b.sprite.body.reset(2250, 600);
        window.__killsBefore = g.kills;
    });
    await page.keyboard.down('Shift');
    await page.waitForTimeout(60);
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').kills === window.__killsBefore + 1, null, { timeout: 3_000 });
    const vex = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { combo: g.combo, trails: g.trails.length, hits: g.trails[0] ? g.trails[0].hit.size : -1 };
    });
    expect(vex).toEqual({ combo: 0, trails: 1, hits: 1 });

    // The same trail never cuts the same enemy twice.
    const twice = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const t = g.trails[0];
        const e = g.enemies[0];
        e.hp = 10;
        e.invincibleUntil = 0;
        t.hit.add(e);
        const seg = t.segments[0];
        e.sprite.body.reset(seg.x, seg.y);
        g.updateTrails();
        return e.hp;
    });
    expect(twice).toBe(10);
    expect(errors).toEqual([]);
});

test('TITAN-X: a double-jump landing stuns nearby enemies (bosses excluded) and freezes their AI', async ({ page }) => {
    const errors = trackErrors(page);
    await runAs(page, 'TITAN_X');
    // A real double jump reports doubleJumped on landing.
    await page.evaluate(() => {
        window.__landed = [];
        window.__NEON.scene.getScene('Game').events.on('player-landed', (_pl, info) => window.__landed.push(info));
    });
    const tap = async () => { await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space'); };
    await tap();
    await page.waitForTimeout(120);
    await tap();
    await page.waitForFunction(() => window.__landed.length > 0, null, { timeout: 3_000 });
    expect((await page.evaluate(() => window.__landed))[0].doubleJumped).toBe(true);

    const quake = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const [near, far] = g.enemies;
        near.sprite.body.reset(p.sprite.x + 40, p.sprite.y);
        far.sprite.body.reset(Math.min(2300, p.sprite.x + 600), p.sprite.y);
        p.landShockReadyAt = 0;
        g.onPlayerLanded(p, { doubleJumped: true, aerialSlash: false });
        return { stunned: g.lastLandShock.stunned, near: near.stunnedUntil > g.runTime, far: !!(far.stunnedUntil > g.runTime) };
    });
    expect(quake).toEqual({ stunned: 1, near: true, far: false });
    // Frozen: a stunned rusher doesn't move while the stun lasts.
    const x0 = await page.evaluate(() => window.__NEON.scene.getScene('Game').enemies[0].sprite.x);
    await page.waitForTimeout(250);
    expect(Math.abs(await page.evaluate(() => window.__NEON.scene.getScene('Game').enemies[0].sprite.x) - x0)).toBeLessThan(2);
    expect(errors).toEqual([]);
});

test('NYX: every 4th slash chains lightning to a nearby enemy at 60% damage', async ({ page }) => {
    const errors = trackErrors(page);
    await runAs(page, 'NYX');
    const chains = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const [a, b] = g.enemies;
        const out = [];
        for (let n = 1; n <= 8; n++) {
            for (const e of [a, b]) { e.hp = 100; e.invincibleUntil = 0; e.state = 'patrol'; }
            a.sprite.body.reset(p.sprite.x + 40, p.sprite.y);
            b.sprite.body.reset(p.sprite.x + 110, p.sprite.y);
            g.lastChain = null;
            p.startSlash();
            p.slashState = 'active';
            p.slashHits = new Set();
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            out.push({ n, chain: g.lastChain ? g.lastChain.count : 0, bLost: 100 - b.hp, aLost: 100 - a.hp });
        }
        return out;
    });
    const fired = chains.filter((c) => c.chain > 0).map((c) => c.n);
    expect(fired).toEqual([4, 8]);
    const fourth = chains[3];
    expect(fourth.bLost / fourth.aLost).toBeCloseTo(0.6, 6);
    expect(chains[0].bLost).toBe(0);
    expect(errors).toEqual([]);
});

test('unlocks: kills, best wave and shards; buying charges once; unknown ids are dropped; KAZE always owned', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const r = await page.evaluate(async () => {
        const m = await import('/src/save.js');
        const out = { fresh: m.getCharacterState() };
        out.vex = m.finishRun({ result: 'defeat', wave: 5, kills: 150, weapon: 'KATANA' }).characters;
        out.titan = m.finishRun({ result: 'defeat', wave: 16, kills: 0, weapon: 'KATANA' }).characters;
        out.afterWaves = m.getCharacterState();
        localStorage.setItem('neon_katana_shards', '900');
        out.buy = m.acquireCharacter('NYX');
        out.shardsAfterBuy = localStorage.getItem('neon_katana_shards');
        out.again = m.acquireCharacter('NYX');
        out.shardsAfterAgain = localStorage.getItem('neon_katana_shards');
        out.unknown = m.acquireCharacter('SPOON');
        out.owned = m.getCharacterState().unlocked;
        // A tampered record: junk ids are dropped, the selection falls back to KAZE.
        const raw = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        raw.unlockedCharacters = ['VEX', 'BOGUS'];
        raw.selectedCharacter = 'BOGUS';
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        const clean = m.loadSave();
        out.clean = { unlocked: clean.unlockedCharacters, selected: clean.selectedCharacter };
        // Too poor to buy.
        raw.unlockedCharacters = ['KAZE'];
        delete raw.bestWave;
        raw.mastery = {};
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        localStorage.setItem('neon_katana_shards', '299');
        out.poor = m.acquireCharacter('VEX');
        out.poorShards = localStorage.getItem('neon_katana_shards');
        return out;
    });
    expect(r.fresh).toMatchObject({ selected: 'KAZE', unlocked: ['KAZE'], bestWave: 0, kills: 0 });
    expect(r.vex).toEqual(['VEX']);
    expect(r.titan).toEqual(['TITAN_X']);
    expect(r.afterWaves).toMatchObject({ unlocked: ['KAZE', 'VEX', 'TITAN_X'], bestWave: 15, kills: 150 });
    expect(r.buy).toBe('bought');
    expect(r.shardsAfterBuy).toBe('100');
    expect(r.again).toBe('owned');
    expect(r.shardsAfterAgain).toBe('100');
    expect(r.unknown).toBe('unknown');
    expect(r.owned).toEqual(['KAZE', 'VEX', 'TITAN_X', 'NYX']);
    expect(r.clean).toEqual({ unlocked: ['KAZE', 'VEX'], selected: 'KAZE' });
    expect(r.poor).toBe('poor');
    expect(r.poorShards).toBe('299');
    expect(errors).toEqual([]);
});

test('the selection round-trips through the save; a save without the fields runs KAZE', async ({ page }) => {
    await seed(page, { [INTRO_SEEN]: '1', neon_katana_schema_version: '2', neon_katana_save_v2: saveWith({ unlockedCharacters: ['KAZE', 'VEX'] }) });
    await startRun(page);
    expect((await heroStats(page)).id).toBe('KAZE');
    const picked = await page.evaluate(async () => (await import('/src/save.js')).selectCharacter('VEX'));
    expect(picked).toBe('VEX');
    expect(await page.evaluate(async () => (await import('/src/save.js')).selectCharacter('NYX'))).toBeNull(); // locked
    await page.reload();
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').character.id)).toBe('VEX');
});

test('Characters panel: K opens it, 1-4 pick, ESC closes with the 150 ms lock (controller A included); K in a run does nothing', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
        window.__pads = [{
            index: 0, id: 'Test Pad 0', connected: true, mapping: 'standard', timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
        }];
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
    });
    await seed(page, { [INTRO_SEEN]: '1', neon_katana_schema_version: '2', neon_katana_save_v2: saveWith({ unlockedCharacters: ['KAZE', 'VEX'] }) });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heroBtn);
    const menu = () => page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { modal: m.activeModal, label: m.heroLabel.text, game: window.__NEON.scene.isActive('Game'),
            states: m.charPanel ? m.charPanel.cards.map((c) => c.state.text) : null };
    });
    expect((await menu()).label).toBe('HERO · KAZE');

    await page.keyboard.press('k');
    let s = await menu();
    expect(s.modal).toBe('characters');
    expect(s.states).toEqual(['SELECTED', 'SELECT', 'BUY  ◆ 500', 'BUY  ◆ 800']);
    await page.keyboard.press('2');
    s = await menu();
    expect(s.label).toBe('HERO · VEX');
    expect(s.states[1]).toBe('SELECTED');

    // ESC closes; a controller A inside the 150 ms lock presses nothing.
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.__pads[0].buttons[0] = { pressed: true, touched: true, value: 1 }; });
    await page.waitForTimeout(50);
    await page.evaluate(() => { window.__pads[0].buttons[0] = { pressed: false, touched: false, value: 0 }; });
    s = await menu();
    expect(s).toMatchObject({ modal: null, game: false });

    // In a run, K is not a hotkey.
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').dialogueActive === false);
    await page.keyboard.press('k');
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => ({
        menu: window.__NEON.scene.isActive('MenuScene'), game: window.__NEON.scene.isActive('Game'),
        hero: window.__NEON.scene.getScene('Game').character.id,
    }))).toEqual({ menu: false, game: true, hero: 'VEX' });
    expect(errors).toEqual([]);
});
