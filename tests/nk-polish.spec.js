// Neon Katana polish pass: saved settings, the ESC / Start pause menu, the shake gate,
// the H footer toggle, slash / dash input buffering, the parry pulse, ledge rim lights,
// far-layer tint, the synthwave loop, the low-HP pulse and the between-wave shard shop
// (skipped under automation like the perk draft unless a test forces it). Every test
// fails on console errors, page errors and HTTP errors.
import { test, expect } from '@playwright/test';
import { CHARACTER_ORDER } from '../src/data/characters.js';

const INTRO_SEEN = 'neon_katana_intro_seen';

function watch(page) {
    const problems = [];
    page.on('console', (m) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
    page.on('response', (r) => { if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`); });
    return problems;
}

async function seed(page, extra = {}) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, {
        [INTRO_SEEN]: '1', neon_katana_schema_version: '2',
        neon_katana_save_v2: JSON.stringify({
            schemaVersion: 2, trueEndingUnlocked: false,
            achievements: {
                parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
                shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
            },
            lifetime: { totalParries: 0, peakShards: 0 },
            unlockedCharacters: CHARACTER_ORDER,
        }),
        ...extra,
    });
}

/** Boots (Playwright auto-starts a campaign run) and restarts into the given biome run. */
async function startBiome(page, { hero = 'KAZE', map = 'NEON_ROOFTOPS', ability = 'PHASE_BLINK' } = {}) {
    if (!(await page.evaluate(() => !!window.__NEON))) await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    await page.evaluate(([c, a, b]) => {
        window.__NEON.registry.set('runConfig', { characterId: c, weaponId: 'KATANA', abilityId: a, biomeId: b });
        window.__NEON.registry.remove('coop');
        window.__NEON.scene.getScene('Game').handleRestart();
    }, [hero, ability, map]);
    await page.waitForFunction(([c, b]) => {
        const g = window.__NEON.scene.getScene('Game');
        return g && g.player && g.character.id === c && g.biomeMap && g.biomeMap.id === b
            && g.waveState === 'active' && g.runTime > 100 && window.__NEON.scene.isActive('UI');
    }, [hero, map], { timeout: 15_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const p of g.players) p.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.dead = true; if (e.cleanup) e.cleanup(); if (e.skin) e.skin.destroy(); }
        g.enemies = [];
    });
}

/**
 * startBiome clears wave 1; its wave break also calls offerShop. A test that forces the
 * shop open (window.__NK_FORCE_MODAL__) first waits until a wave is live with enemies
 * (no break pending), so the shop it opens is the only one.
 */
async function waitWaveBreakDone(page) {
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.waveState === 'active' && g.enemies.length > 0;
    }, null, { timeout: 10_000 });
}

async function tap(page, key) {
    await page.keyboard.down(key);
    await page.waitForTimeout(60);
    await page.keyboard.up(key);
}

const G = (page, fn, arg) => page.evaluate(`(${fn})(window.__NEON.scene.getScene('Game'), window.__NEON.scene.getScene('UI'), ${JSON.stringify(arg ?? null)})`);

// ---------------------------------------------------------------- settings

test('settings: defaults on, a fresh save writes no key, a toggle persists across a reload', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    const fresh = await page.evaluate(async () => {
        const { settings } = await import('/src/settings.js');
        return { all: settings.all(), stored: localStorage.getItem('neon_katana_settings') };
    });
    expect(fresh).toEqual({ all: { music: true, sfx: true, shake: true, controlsFooter: true }, stored: null });
    await page.evaluate(async () => (await import('/src/settings.js')).settings.set('shake', false));
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game')?.player);
    expect(await page.evaluate(async () => (await import('/src/settings.js')).settings.all()))
        .toEqual({ music: true, sfx: true, shake: false, controlsFooter: true });
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- pause menu

test('pause menu: ESC freezes the run, 4-7 flip saved toggles, ESC resumes; refused over a shop; RESTART and MAIN MENU work', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    const open = await G(page, (g, u) => ({ t: g.runTime, world: g.physics.world.isPaused, clock: g.time.paused, rows: u.pausePanel.rows.map((r) => r.text.text) }));
    expect(open.world).toBe(true);
    expect(open.clock).toBe(true);
    expect(open.rows).toEqual(['1  RESUME', '2  RESTART RUN', '3  MAIN MENU', '4  MUSIC  ON', '5  SFX  ON', '6  SCREEN SHAKE  ON', '7  CONTROLS FOOTER  ON']);
    await page.waitForTimeout(300);
    expect(await G(page, (g) => g.runTime)).toBe(open.t);           // nothing moves while paused
    for (const k of ['4', '5', '6', '7']) await page.keyboard.press(k);
    const flipped = await page.evaluate(async () => {
        const { settings } = await import('/src/settings.js');
        const u = window.__NEON.scene.getScene('UI');
        return { all: settings.all(), rows: u.pausePanel.rows.slice(3).map((r) => r.text.text), footer: u.controlsHint.map((o) => o.visible) };
    });
    expect(flipped.all).toEqual({ music: false, sfx: false, shake: false, controlsFooter: false });
    expect(flipped.rows).toEqual(['4  MUSIC  OFF', '5  SFX  OFF', '6  SCREEN SHAKE  OFF', '7  CONTROLS FOOTER  OFF']);
    expect(flipped.footer).toEqual([false, false]);
    for (const k of ['4', '5', '6', '7']) await page.keyboard.press(k);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').pauseMenuActive);
    expect(await G(page, (g, u) => ({ world: g.physics.world.isPaused, panel: !!u.pausePanel }))).toEqual({ world: false, panel: false });
    await page.waitForTimeout(200);
    expect(await G(page, (g) => g.runTime)).toBeGreaterThan(open.t); // running again

    // Over an open shop the pause menu is refused.
    await waitWaveBreakDone(page);
    await page.evaluate(() => {
        window.__NK_FORCE_MODAL__ = true;
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = 100;
        g.offerShop();
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').shopActive);
    expect(await G(page, (g) => g.togglePause(true))).toBe(false);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').shopActive);
    await page.evaluate(() => { window.__NK_FORCE_MODAL__ = false; });

    // RESTART RUN: a fresh run of the same biome.
    const runId = await G(page, (g) => g.runId);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    await page.keyboard.press('2');
    await page.waitForFunction((id) => {
        const g = window.__NEON.scene.getScene('Game');
        return g.runId > id && g.waveState === 'active' && !g.pauseMenuActive && !g.physics.world.isPaused;
    }, runId, { timeout: 10_000 });
    expect(await G(page, (g) => g.biomeMap.id)).toBe('NEON_ROOFTOPS');

    // MAIN MENU leaves the run for the menu (which, under Playwright, starts a new run).
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').runTime > 200);
    const before = await page.evaluate(() => {
        window.__menuCreated = false;
        window.__NEON.scene.getScene('MenuScene').events.once('create', () => { window.__menuCreated = true; });
        return window.__NEON.scene.getScene('Game').runId;
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    await page.keyboard.press('3');
    await page.waitForFunction((id) => {
        const g = window.__NEON.scene.getScene('Game');
        return window.__menuCreated && (window.__NEON.scene.isActive('MenuScene') || (g.runId > id && !g.pauseMenuActive));
    }, before, { timeout: 10_000 });
    expect(problems).toEqual([]);
});

test('pause menu from a controller: Start opens it, d-pad + A toggles, B resumes', async ({ page }) => {
    const problems = watch(page);
    await page.addInitScript(() => {
        window.__pads = [{
            index: 0, id: 'Test Pad 0', connected: true, mapping: 'standard', timestamp: 0,
            buttons: Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 })), axes: [0, 0, 0, 0],
        }];
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return window.__pads.slice(); }, configurable: true });
    });
    await seed(page);
    await startBiome(page);
    const press = async (b) => {
        await page.evaluate((i) => { window.__pads[0].buttons[i] = { pressed: true, touched: true, value: 1 }; }, b);
        await page.waitForTimeout(80);
        await page.evaluate((i) => { window.__pads[0].buttons[i] = { pressed: false, touched: false, value: 0 }; }, b);
        await page.waitForTimeout(80);
    };
    const BTN = { A: 0, B: 1, START: 9, DOWN: 13 };
    await press(BTN.START);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    for (let i = 0; i < 5; i++) await press(BTN.DOWN);       // to SCREEN SHAKE
    await press(BTN.A);
    expect(await page.evaluate(async () => (await import('/src/settings.js')).settings.get('shake'))).toBe(false);
    await press(BTN.A);
    await press(BTN.B);
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').pauseMenuActive);
    expect(await page.evaluate(async () => (await import('/src/settings.js')).settings.get('shake'))).toBe(true);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- feel

test('screen shake follows the setting; H hides and shows the footer (saved)', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    const shake = (on) => page.evaluate(async (v) => {
        const { settings } = await import('/src/settings.js');
        settings.set('shake', v);
        const cam = window.__NEON.scene.getScene('Game').cameras.main;
        cam.shakeEffect.reset();
        cam.shake(200, 0.01);
        return cam.shakeEffect.isRunning;
    }, on);
    expect(await shake(false)).toBe(false);
    expect(await shake(true)).toBe(true);
    await page.keyboard.press('h');
    expect(await G(page, (g, u) => u.controlsHint.map((o) => o.visible))).toEqual([false, false]);
    expect(await page.evaluate(async () => (await import('/src/settings.js')).settings.get('controlsFooter'))).toBe(false);
    await page.keyboard.press('h');
    expect(await G(page, (g, u) => u.controlsHint.map((o) => o.visible))).toEqual([true, true]);
    expect(problems).toEqual([]);
});

test('input buffer: a slash or dash pressed just before it is ready still fires; one pressed far too early does not', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__slashes = 0;
        g.events.on('player-slash', () => { window.__slashes += 1; });
    });
    // Ready in ~60 ms: the press is held in the 120 ms buffer and fires then.
    await G(page, (g) => { g.player.slashCooldownTimer = 60; });
    await tap(page, 'j');
    await page.waitForFunction(() => window.__slashes === 1, null, { timeout: 2000 });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').player.slashState === 'idle');
    // Ready in ~700 ms: the buffer runs out first, nothing fires.
    await page.waitForTimeout(400);
    await G(page, (g) => { g.player.slashCooldownTimer = 700; });
    await tap(page, 'j');
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => window.__slashes)).toBe(1);
    // Dash during hit-stop: buffered, fires when the hit-stop ends.
    const dashed = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__dashes = 0;
        g.events.on('player-dash', () => { window.__dashes += 1; });
        g.timeController.triggerHitstop(70);
        return g.timeController.isInHitstop();
    });
    expect(dashed).toBe(true);
    await tap(page, 'Shift');
    await page.waitForFunction(() => window.__dashes === 1, null, { timeout: 2000 });
    expect(problems).toEqual([]);
});

test('parry pulse: a parried shot sets off a white ring and a camera flash', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await waitWaveBreakDone(page); // a wave clear wipes enemy shots, so fire once the next wave is live
    await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        g.player.facing = 1;
        const b = new Bullet(g, g.player.sprite.x + 46, g.player.sprite.y, -CONFIG.BULLET_SPEED * 0.2, 0);
        g.bullets.push(b);
        window.__shot = b;
        window.__flash = false;
        const cam = g.cameras.main;
        const orig = cam.flash.bind(cam);
        cam.flash = (...a) => { window.__flash = true; return orig(...a); };
    });
    await tap(page, 'j');
    await page.waitForFunction(() => window.__shot.deflected === true, null, { timeout: 3000 });
    expect(await page.evaluate(() => window.__flash)).toBe(true);
    expect(problems).toEqual([]);
});

test('every one-way ledge has a rim light in the arena accent (moving ledges carry theirs); far art layers are tinted', async ({ page }) => {
    test.setTimeout(45_000);
    const problems = watch(page);
    await seed(page);
    for (const map of ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'DATA_SPIRE']) {
        await startBiome(page, { map });
        const r = await G(page, (g) => ({
            accent: g.biomeMap.palette.accent,
            rims: g.arena.platforms.map((p) => ({ has: !!p.rim, color: p.rim && p.rim.fillColor, onTop: p.rim && Math.abs(p.rim.y - (p.rect.y - 9 + 1)) < 1.5 })),
            tints: g.arena.artLayers.map((l) => l.img.tintTopLeft),
        }));
        expect(r.rims.length).toBeGreaterThan(0);
        for (const rim of r.rims) expect(rim).toEqual({ has: true, color: r.accent, onTop: true });
        if (map === 'DATA_SPIRE') expect(r.tints).toEqual([0x8890a8, 0xb4bccc, 0xffffff]);
    }
    // A moving ledge's rim follows it.
    await page.waitForTimeout(800);
    const moving = await G(page, (g) => g.arena.platforms.filter((p) => p.move).map((p) => Math.abs(p.rim.y - (p.rect.y - 9 + 1))));
    expect(moving.length).toBeGreaterThan(0);
    for (const d of moving) expect(d).toBeLessThan(1.5);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- audio, HUD

test('music: the synthwave loop runs in a run, stops when Music is off and comes back when on', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await page.keyboard.press('ArrowLeft'); // a gesture: unlocks Web Audio
    const st = () => page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        return { unlocked: audio.unlocked, playing: audio.musicPlaying, wanted: audio.musicWanted };
    });
    await page.waitForFunction(async () => (await import('/src/audio.js')).audio.musicPlaying, null, { timeout: 5000 });
    expect(await st()).toEqual({ unlocked: true, playing: true, wanted: true });
    await page.evaluate(async () => (await import('/src/settings.js')).settings.set('music', false));
    expect((await st()).playing).toBe(false);
    await page.evaluate(async () => (await import('/src/settings.js')).settings.set('music', true));
    expect((await st()).playing).toBe(true);
    // SFX off silences the effects bus only.
    const gains = await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        const { settings } = await import('/src/settings.js');
        settings.set('sfx', false);
        await new Promise((r) => setTimeout(r, 200));
        const off = audio.bus.gain.value;
        settings.set('sfx', true);
        await new Promise((r) => setTimeout(r, 200));
        return { off, on: audio.bus.gain.value };
    });
    expect(gains.off).toBeLessThan(0.01);
    expect(gains.on).toBeGreaterThan(0.3);
    expect(problems).toEqual([]);
});

test('low HP: the red bar pulses under 30% and is steady again once healed', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await G(page, (g) => { g.player.hp = g.player.maxHp * 0.2; });
    const alphas = [];
    for (let i = 0; i < 8; i++) {
        alphas.push(await G(page, (g, u) => u.hpFill.alpha));
        await page.waitForTimeout(70);
    }
    expect(Math.min(...alphas)).toBeLessThan(0.85);
    expect(Math.max(...alphas) - Math.min(...alphas)).toBeGreaterThan(0.1);
    await G(page, (g) => { g.player.hp = g.player.maxHp; });
    await page.waitForTimeout(100);
    expect(await G(page, (g, u) => u.hpFill.alpha)).toBe(1);
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- shard shop

test('shard shop: skipped under automation; forced open it sells run-only upgrades, prices rise, spent shards are not banked', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    // Automation: resolves at once, even with shards to spend (wave runs never stall).
    const skipped = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = 200;
        await g.offerShop();
        return { active: g.shopActive, shards: g.runShards };
    });
    expect(skipped).toEqual({ active: false, shards: 200 });
    // Forced: the panel opens and the run pauses.
    await waitWaveBreakDone(page);
    await page.evaluate(() => {
        window.__NK_FORCE_MODAL__ = true;
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = 100;
        window.__shopDone = false;
        g.offerShop().then(() => { window.__shopDone = true; });
    });
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('UI').shopPanel);
    const before = await G(page, (g) => ({ world: g.physics.world.isPaused, maxHp: g.player.maxHp, dmg: g.playerDamage(), dashMult: g.player.dashCooldownMult }));
    expect(before.world).toBe(true);
    for (const k of ['1', '2', '3']) await page.keyboard.press(k);   // 25 + 20 + 30 = 75
    const after = await G(page, (g, u) => ({
        shards: g.runShards, maxHp: g.player.maxHp, dmg: g.playerDamage(), dashMult: g.player.dashCooldownMult,
        bought: g.shopBought, vitalityPrice: g.shopPrice('vitality'),
        purse: u.shopPanel.purse.text,
    }));
    expect(after.shards).toBe(25);
    expect(after.maxHp).toBe(before.maxHp + 10);
    expect(after.dmg).toBeCloseTo(before.dmg * 1.15, 6);
    expect(after.dashMult).toBeCloseTo(before.dashMult * 0.9, 6);
    expect(after.bought).toEqual({ vitality: 1, quickstep: 1, edge: 1 });
    expect(after.vitalityPrice).toBe(38);                                // 25 x 1.5
    expect(after.purse).toBe('◆ 25');
    await page.keyboard.press('1');                                      // 38 > 25, can't afford: nothing changes
    expect(await G(page, (g) => g.runShards)).toBe(25);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__shopDone === true);
    expect(await G(page, (g, u) => ({ active: g.shopActive, world: g.physics.world.isPaused, panel: !!u.shopPanel })))
        .toEqual({ active: false, world: false, panel: false });
    expect(problems).toEqual([]);
});

// ---------------------------------------------------------------- pre-merge lifecycle checks

const settingsAll = (page) => page.evaluate(async () => (await import('/src/settings.js')).settings.all());

async function openForcedShop(page, shards) {
    await waitWaveBreakDone(page);
    await page.evaluate((n) => {
        window.__NK_FORCE_MODAL__ = true;
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = n;
        g.offerShop();
    }, shards);
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('UI').shopPanel);
}

async function pauseAndPick(page, key) {
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    await page.keyboard.press(key);
}

const freshRun = (page, id) => page.waitForFunction((prev) => {
    const g = window.__NEON.scene.getScene('Game');
    return g && g.player && g.runId > prev && g.waveState === 'active' && g.runTime > 100
        && !g.pauseMenuActive && !g.physics.world.isPaused && window.__NEON.scene.isActive('UI');
}, id, { timeout: 15_000 });

const shopState = (page) => G(page, (g) => ({
    bought: g.shopBought, dmgMult: g.shopDamageMult, dashMult: g.player.dashCooldownMult,
    maxHp: g.player.maxHp, runShards: g.runShards,
    prices: ['vitality', 'quickstep', 'edge'].map((id) => g.shopPrice(id)), shopActive: g.shopActive,
}));

test('shard shop: purchases and rising prices reset on RESTART RUN and MAIN MENU, are never saved; ESC that closes the shop does not pause', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    const base = await shopState(page);
    expect(base).toMatchObject({ bought: {}, dmgMult: 1, dashMult: 1, prices: [25, 20, 30], shopActive: false });
    const dump = () => page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));

    // Buy every upgrade, VITALITY twice: 25 + 38 + 20 + 30 = 113.
    await openForcedShop(page, 200);
    const stored = await dump();
    for (const k of ['1', '1', '2', '3']) await page.keyboard.press(k);
    const bought = await shopState(page);
    expect(bought.bought).toEqual({ vitality: 2, quickstep: 1, edge: 1 });
    expect(bought.prices).toEqual([56, 30, 45]);
    expect(bought.maxHp).toBe(base.maxHp + 20);
    expect(await dump()).toBe(stored);                                    // buying writes nothing
    expect(stored).not.toMatch(/shop|vitality|quickstep/i);

    // ESC leaves the shop; that same press must not open the pause menu.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').shopActive);
    await page.waitForTimeout(150);
    expect(await G(page, (g) => ({ paused: g.pauseMenuActive, world: g.physics.world.isPaused }))).toEqual({ paused: false, world: false });

    // RESTART RUN from the pause menu: everything back to base.
    let id = await G(page, (g) => g.runId);
    await pauseAndPick(page, '2');
    await freshRun(page, id);
    expect(await shopState(page)).toEqual({ ...base, runShards: 0 });

    // Buy again, then MAIN MENU: the next run (Playwright auto-starts one) is clean too.
    await openForcedShop(page, 100);
    await page.keyboard.press('3');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').shopActive);
    expect((await shopState(page)).dmgMult).toBeCloseTo(1.15, 6);
    await page.evaluate(() => { window.__NK_FORCE_MODAL__ = false; });
    id = await G(page, (g) => g.runId);
    await pauseAndPick(page, '3');
    await freshRun(page, id);
    const next = await shopState(page);
    expect(next).toMatchObject({ bought: {}, dmgMult: 1, dashMult: 1, prices: [25, 20, 30], runShards: 0, shopActive: false });
    expect(await dump()).not.toMatch(/shop|vitality|quickstep/i);
    expect(problems).toEqual([]);
});

test('shard shop QUICKSTEP stacks with the Overclocked Servos perk instead of being overwritten', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await openForcedShop(page, 100);
    await page.keyboard.press('2');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').shopActive);
    const r = await G(page, (g) => {
        g.applyPerk('overclockedServos');
        const once = g.player.dashCooldownMult;
        g.applyPerk('overclockedServos');                       // a repeat never compounds
        return { once, twice: g.player.dashCooldownMult };
    });
    expect(r.once).toBeCloseTo(0.9 * 0.75, 6);
    expect(r.twice).toBeCloseTo(0.9 * 0.75, 6);
    expect(problems).toEqual([]);
});

test('settings and the H footer toggle survive pause / resume, RESTART RUN, MAIN MENU and a reload', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    const footer = () => G(page, (g, u) => u.controlsHint.map((o) => o.visible));
    await page.keyboard.press('h');
    expect(await footer()).toEqual([false, false]);
    await pauseAndPick(page, '4');                               // MUSIC off
    await page.keyboard.press('6');                              // SCREEN SHAKE off
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').pauseMenuActive);
    const want = { music: false, sfx: true, shake: false, controlsFooter: false };
    expect(await settingsAll(page)).toEqual(want);
    expect(await footer()).toEqual([false, false]);

    let id = await G(page, (g) => g.runId);
    await pauseAndPick(page, '2');
    await freshRun(page, id);
    expect(await settingsAll(page)).toEqual(want);
    expect(await footer()).toEqual([false, false]);

    id = await G(page, (g) => g.runId);
    await pauseAndPick(page, '3');
    await freshRun(page, id);
    expect(await settingsAll(page)).toEqual(want);
    expect(await footer()).toEqual([false, false]);

    await page.reload();
    // The auto-started run after a reload opens on its story dialogue: the HUD is enough.
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        const u = window.__NEON?.scene?.getScene('UI');
        return g && g.player && window.__NEON.scene.isActive('UI') && u && u.controlsHint;
    }, null, { timeout: 15_000 });
    expect(await settingsAll(page)).toEqual(want);
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('neon_katana_settings'))))   // only changed keys are written
        .toEqual({ music: false, shake: false, controlsFooter: false });
    expect(await footer()).toEqual([false, false]);
    const shook = await page.evaluate(() => {
        const cam = window.__NEON.scene.getScene('Game').cameras.main;
        cam.shakeEffect.reset();
        cam.shake(200, 0.01);
        return cam.shakeEffect.isRunning;
    });
    expect(shook).toBe(false);
    await page.keyboard.press('h');                              // and back on, saved again
    expect(await footer()).toEqual([true, true]);
    expect((await settingsAll(page)).controlsFooter).toBe(true);
    expect(problems).toEqual([]);
});

test('pause traps gameplay input: slash / dash / jump pressed while paused never fire after resume', async ({ page }) => {
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await G(page, (g) => {
        window.__acts = { slash: 0, dash: 0 };
        const p = g.player;
        const s = p.startSlash.bind(p);
        const d = p.startDash.bind(p);
        p.startSlash = (...a) => { window.__acts.slash++; return s(...a); };
        p.startDash = (...a) => { window.__acts.dash++; return d(...a); };
    });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').pauseMenuActive);
    const y0 = await G(page, (g) => g.player.sprite.y);
    // (Space / Enter pick the focused menu row, so jump is tested on W.)
    for (const k of ['j', 'Shift', 'w']) await tap(page, k);
    await page.waitForTimeout(150);
    expect(await G(page, (g) => g.player.sprite.y)).toBe(y0);
    expect(await page.evaluate(() => window.__acts)).toEqual({ slash: 0, dash: 0 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.__NEON.scene.getScene('Game').pauseMenuActive);
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.__acts)).toEqual({ slash: 0, dash: 0 });
    expect(await G(page, (g) => g.player.slashState)).toBe('idle');
    expect(problems).toEqual([]);
});

test('music: one loop only across RESTART RUN; MAIN MENU stops it and drops the request', async ({ page }) => {
    test.setTimeout(60_000);
    const problems = watch(page);
    await seed(page);
    await startBiome(page);
    await page.keyboard.press('ArrowLeft');                      // a gesture: unlocks Web Audio
    await page.waitForFunction(async () => (await import('/src/audio.js')).audio.musicPlaying, null, { timeout: 5000 });
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__ticks = 0;
        const orig = audio.scheduleMusic.bind(audio);
        audio.scheduleMusic = (...a) => { window.__ticks++; return orig(...a); };
    });
    const rate = async () => {
        await page.evaluate(() => { window.__ticks = 0; });
        await page.waitForTimeout(1000);
        return page.evaluate(() => window.__ticks);
    };
    const one = await rate();
    expect(one).toBeGreaterThan(5);
    for (let i = 0; i < 2; i++) {
        const id = await G(page, (g) => g.runId);
        await pauseAndPick(page, '2');
        await freshRun(page, id);
    }
    expect(await page.evaluate(async () => (await import('/src/audio.js')).audio.musicPlaying)).toBe(true);
    expect(await rate()).toBeLessThan(one * 1.5 + 2);            // a stacked loop would double it
    // MAIN MENU: the old run's shutdown stops the loop and clears the request; the
    // auto-started next run asks again, so it plays once more as a single loop.
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__menuMusic = null;
        window.__NEON.scene.getScene('MenuScene').events.once('create', () => {
            window.__menuMusic = { playing: audio.musicPlaying, wanted: audio.musicWanted };
        });
    });
    const id = await G(page, (g) => g.runId);
    await pauseAndPick(page, '3');
    await freshRun(page, id);
    expect(await page.evaluate(() => window.__menuMusic)).toEqual({ playing: false, wanted: false });
    expect(await rate()).toBeLessThan(one * 1.5 + 2);
    expect(problems).toEqual([]);
});
