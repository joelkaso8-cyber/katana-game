/// Phase S: four characters, unlocks by kills / best wave / shards, the save fields,
// and the Characters panel (K, controller Back) with its input guard.
// Phase 2 moved the stats and passives into src/data/characters.js (Kairo on the
// KAZE save ID, Vex, Titan-09 on TITAN_X, Nyx) and replaced the passives with
// Flow State, Afterimage, Kinetic Armor and Overclock; the tests below follow that.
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
        airDashes: p.airDashMax, dashCd: Math.round(p.dashCooldown() * 1000) / 1000, passive: p.passive,
        jumpPower: p.jumpPower, gravity: p.gravityScale, airControl: p.airControl,
    };
});

test('the eight characters follow the registry table; a fresh save runs Kairo (KAZE)', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await startRun(page);
    const data = await page.evaluate(async () => {
        const c = await import('/src/characters.js');
        return {
            order: c.CHARACTER_ORDER,
            names: c.CHARACTER_ORDER.map((id) => c.CHARACTERS[id].name),
            table: c.CHARACTER_ORDER.map((id) => {
                const x = c.resolveCharacter(id);
                return [id, x.speed, x.maxHp, x.reach, x.cdr, x.airDashes, x.passive];
            }),
            kaze: c.resolveCharacter('KAZE'),
            unknown: c.resolveCharacter('SPOON').id,
            floor: c.characterMaxHp(1, 'VEX'),
        };
    });
    expect(data.order).toEqual(['KAZE', 'VEX', 'TITAN_X', 'NYX', 'PHANTOM', 'VOLT', 'RAZE', 'WRAITH', 'SWORDSMAN', 'CYBER_NINJA']);
    expect(data.names).toEqual(['KAIRO', 'VEX', 'TITAN-09', 'NYX', 'PHANTOM', 'VOLT', 'RAZE', 'WRAITH', 'SWORDSMAN', 'CYBER NINJA']);
    expect(data.table).toEqual([
        ['KAZE', 1, 1, 1, 0, 1, 'FLOW_STATE'],
        ['VEX', 1.25, 0.8, 1, 0.4, 2, 'AFTERIMAGE'],
        ['TITAN_X', 0.88, 1.45, 1.3, -0.1, 1, 'KINETIC_ARMOR'],
        ['NYX', 1, 1, 1, 0.25, 1, 'OVERCLOCK'],
        ['PHANTOM', 1.15, 0.85, 0.9, 0.3, 2, 'NIGHTFALL'],
        ['VOLT', 0.92, 1.25, 1.25, -0.05, 1, 'STATIC_CHARGE'],
        ['RAZE', 0.95, 1.3, 1.1, 0, 1, 'BLAST_STEP'],
        ['WRAITH', 1.05, 0.9, 1, 0.15, 1, 'SPECTRAL_ECHO'],
        ['SWORDSMAN', 0.95, 1.15, 1.1, -0.2, 1, 'STEADFAST'],
        ['CYBER_NINJA', 1.2, 0.9, 0.95, 0.2, 1, 'SHADOW_RUSH'],
    ]);
    expect(data.kaze).toEqual({
        id: 'KAZE', speed: 1, maxHp: 1, reach: 1, cdr: 0, airDashes: 1,
        jumpPower: 1, gravity: 1, airControl: 1, passive: 'FLOW_STATE',
    });
    expect(data.unknown).toBe('KAZE');
    expect(data.floor).toBe(1);
    // A fresh save runs Kairo with the base hero's movement numbers.
    expect(await heroStats(page)).toEqual({
        id: 'KAZE', maxHp: 70, speed: 1, reach: 1, airDashes: 1, dashCd: 500, passive: 'FLOW_STATE',
        jumpPower: 1, gravity: 1, airControl: 1,
    });
    expect(errors).toEqual([]);
});

for (const [id, expected] of [
    ['VEX', { maxHp: 56, speed: 1.25, reach: 1, airDashes: 2, dashCd: 300, passive: 'AFTERIMAGE', jumpPower: 1, gravity: 1, airControl: 1.1 }],
    ['TITAN_X', { maxHp: 102, speed: 0.88, reach: 1.3, airDashes: 1, dashCd: 550, passive: 'KINETIC_ARMOR', jumpPower: 1.08, gravity: 1.2, airControl: 0.85 }],
    ['NYX', { maxHp: 70, speed: 1, reach: 1, airDashes: 1, dashCd: 375, passive: 'OVERCLOCK', jumpPower: 1, gravity: 0.9, airControl: 1.5 }],
]) {
    test(`${id} plays with its own stats`, async ({ page }) => {
        await runAs(page, id);
        expect(await heroStats(page)).toEqual({ id, ...expected });
    });
}

test('AFTERIMAGE (Vex): a dash through an enemy leaves a trail that cuts once, feeds no combo and refunds the dash', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await runAs(page, 'VEX');
    // Two rushers: one in the dash path (with less HP than the trail deals), one far away.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.levelUp = () => { g.pendingLevelUps = 0; }; // level-up cards aren't under test (kill XP opens them from the first kills)
        const p = g.player;
        p.facing = 1;
        const [a, b] = g.enemies;
        a.hp = 0.5;
        a.invincibleUntil = 0;
        a.sprite.body.reset(p.sprite.x + 70, p.sprite.y);
        b.sprite.body.reset(2250, 600);
        window.__killsBefore = g.kills;
        window.__refund = null;
        const original = p.abilities.refund.bind(p.abilities);
        p.abilities.refund = (slot, f) => { const r = original(slot, f); window.__refund = { slot, f, r }; return r; };
    });
    await page.keyboard.down('Shift');
    await page.waitForTimeout(60);
    await page.keyboard.up('Shift');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').kills === window.__killsBefore + 1, null, { timeout: 3_000 });
    const vex = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { combo: g.combo, trails: g.trails.length, crossed: g.trails[0]?.crossed, hits: g.trails[0] ? g.trails[0].hit.size : -1 };
    });
    expect(vex).toEqual({ combo: 0, trails: 1, crossed: true, hits: 1 });
    // 50% of the 300 ms dash cooldown came back (dashCooldownRefund from the registry).
    expect(await page.evaluate(() => window.__refund)).toEqual({ slot: 'dash', f: 0.5, r: 150 });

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

    // A dash that crosses nobody leaves nothing behind.
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').trails.length === 0, null, { timeout: 3_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) e.sprite.body.reset(2250, 600);
        g.player.dashCooldownTimer = 0;
        g.player.facing = -1;
    });
    await page.keyboard.down('Shift');
    await page.waitForTimeout(60);
    await page.keyboard.up('Shift');
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').trails.length)).toBe(0);
    expect(errors).toEqual([]);
});

test('KINETIC ARMOR (Titan-09): hits taken and parried both count; every 3rd fires a slam', async ({ page }) => {
    const errors = trackErrors(page);
    await runAs(page, 'TITAN_X');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const [e, far] = g.enemies;
        far.sprite.body.reset(2250, 600);
        const take = () => { p.invincibleUntil = 0; return p.takeDamage(5, p.sprite.x + 50, 'melee'); };
        const steps = [];
        take();
        steps.push({ count: p.kineticCount, slam: !!g.lastKineticSlam });
        take();
        steps.push({ count: p.kineticCount, slam: !!g.lastKineticSlam });
        // Third: a melee parry (cut a rusher mid wind-up) counts as a blocked hit.
        p.invincibleUntil = Infinity;
        e.hp = 100;
        e.invincibleUntil = 0;
        e.state = 'telegraph';
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        steps.push({ count: p.kineticCount, slam: !!g.lastKineticSlam });
        return { steps, slam: g.lastKineticSlam && { count: g.lastKineticSlam.count, hits: g.lastKineticSlam.hits } };
    });
    expect(out.steps).toEqual([{ count: 1, slam: false }, { count: 2, slam: false }, { count: 3, slam: true }]);
    expect(out.slam).toEqual({ count: 3, hits: 1 });
    expect(errors).toEqual([]);
});

test('OVERCLOCK (Nyx): a parry cuts the ability cooldown by 1.5 s', async ({ page }) => {
    const errors = trackErrors(page);
    await runAs(page, 'NYX');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const [e, far] = g.enemies;
        far.sprite.body.reset(2250, 600);
        p.abilities.use('ability');
        const before = p.abilities.remaining('ability');
        e.hp = 100;
        e.invincibleUntil = 0;
        e.state = 'telegraph';
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        return { ability: g.runConfig.abilityId, before, after: p.abilities.remaining('ability') };
    });
    expect(out.ability).toBe('GRAVITY_WELL'); // Nyx's starting ability (no ability saved yet)
    expect(out.before - out.after).toBe(1500);
    expect(errors).toEqual([]);
});

test('FLOW STATE (Kairo): the combo window is 1 / 0.6 longer and S-Rank adds 20% damage', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await startRun(page);
    const out = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const base = g.playerDamage();
        g.combo = 0;
        g.bumpCombo();
        const window1 = g.comboTimer;
        const sMin = CONFIG.COMBO_RANKS.find((r) => r.rank === 'S').min;
        g.combo = sMin - 1;
        const belowS = g.playerDamage();
        g.combo = sMin;
        const atS = g.playerDamage();
        g.combo = 0;
        return { window1, decay: CONFIG.COMBO_DECAY_MS, base, belowS, atS };
    });
    expect(out.window1).toBeCloseTo(out.decay / 0.6, 6);
    expect(out.belowS).toBe(out.base);
    expect(out.atS / out.base).toBeCloseTo(1.2, 6);
    expect(errors).toEqual([]);
});


test('unlocks (save v3): stage progress or Shards, not kills; buying charges once; unknown ids are dropped; KAZE always owned', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const r = await page.evaluate(async () => {
        const m = await import('/src/save.js');
        const edit = (fn) => { const s = m.loadSave(); fn(s); m.writeSave(s); };
        const clear = (stage) => edit((s) => { s.progress.perStage[stage] = { bestWave: 30, bossesDefeated: [], wardensDefeated: [] }; });
        const out = { fresh: m.getCharacterState() };
        out.kills = m.finishRun({ result: 'defeat', wave: 16, kills: 150, weapon: 'KATANA' }).characters; // v2 rules: VEX + TITAN_X
        clear('CAMPAIGN');
        out.vex = m.syncCharacterUnlocks();
        clear('NEON_ROOFTOPS');
        out.titan = m.syncCharacterUnlocks();
        out.afterStages = m.getCharacterState();
        edit((s) => { s.currency.shards = 1300; }); // NYX costs 1200
        out.buy = m.acquireCharacter('NYX');
        out.shardsAfterBuy = m.getShards();
        out.again = m.acquireCharacter('NYX');
        out.shardsAfterAgain = m.getShards();
        out.unknown = m.acquireCharacter('SPOON');
        out.owned = m.getCharacterState().unlocked;
        // A tampered record: junk ids are dropped, the selection falls back to KAZE.
        const raw = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        raw.unlocks.characters = ['VEX', 'BOGUS'];
        raw.selectedCharacter = 'BOGUS';
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        const clean = m.loadSave();
        out.clean = { unlocked: clean.unlocks.characters, selected: clean.selectedCharacter };
        // Too poor to buy, and no stage cleared.
        raw.unlocks.characters = ['KAZE'];
        raw.progress.perStage = {};
        raw.currency.shards = 299;
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        out.poor = m.acquireCharacter('VEX');
        out.poorShards = m.getShards();
        return out;
    });
    expect(r.fresh).toMatchObject({ selected: 'KAZE', unlocked: ['KAZE'], bestWave: 0, kills: 0 });
    expect(r.kills).toEqual([]);
    expect(r.vex).toEqual(['VEX']);
    expect(r.titan).toEqual(['TITAN_X']);
    expect(r.afterStages).toMatchObject({ unlocked: ['KAZE', 'VEX', 'TITAN_X'], bestWave: 15, kills: 150 });
    expect(r.buy).toBe('bought');
    expect(r.shardsAfterBuy).toBe(100);
    expect(r.again).toBe('owned');
    expect(r.shardsAfterAgain).toBe(100);
    expect(r.unknown).toBe('unknown');
    expect(r.owned).toEqual(['KAZE', 'VEX', 'TITAN_X', 'NYX']);
    expect(r.clean).toEqual({ unlocked: ['KAZE', 'VEX'], selected: 'KAZE' });
    expect(r.poor).toBe('poor');
    expect(r.poorShards).toBe(299);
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

test('Characters panel: K opens it, 1-8 pick, ESC closes with the 150 ms lock (controller A included); K in a run does nothing', async ({ page }) => {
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
    expect((await menu()).label).toBe('HERO · KAIRO'); // Phase 2 display name for the KAZE save ID

    await page.keyboard.press('k');
    let s = await menu();
    expect(s.modal).toBe('characters');
    expect(s.states).toEqual(['SELECTED', 'SELECT', 'BUY  ◆ 750', 'BUY  ◆ 1200', 'BUY  ◆ 900', 'BUY  ◆ 1050', 'BUY  ◆ 1350', 'BUY  ◆ 1500', 'SELECT', 'SELECT']);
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
    // Phase 2: SPACE opens the Loadout screen; ENTER deploys.
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the Loadout arm delay
    await page.keyboard.press('Enter');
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
