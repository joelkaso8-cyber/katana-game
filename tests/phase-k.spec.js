// Phase K: Heat 0-5 (stacked modifiers, shard bonus, unlock by clearing wave 30),
// the menu's Heat panel (Armory input guard) and the sparse v2 save fields.
import { test, expect } from '@playwright/test';

const K = {
    INTRO_SEEN: 'neon_katana_intro_seen',
    SHARDS: 'neon_katana_shards',
    UPG_MAX_HP: 'neon_katana_upg_max_hp',
    CLAYMORE: 'neon_katana_weapon_heavy_claymore',
    EQUIPPED: 'neon_katana_equipped_weapon',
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

/** A v2 record with the given Heat state (other fields at their defaults). */
function heatSave(selected, unlocked, bestCleared = -1) {
    return JSON.stringify({
        schemaVersion: 2,
        trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        selectedHeat: selected,
        heat: { unlocked, bestCleared },
    });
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
        g.currentWave = 29;
        g.spawnWave(29);
    });
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.boss.kind === 'vance' && g.waveState === 'active'; },
        null,
        { timeout: 5_000 }
    );
}

async function killVance(page) {
    return page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__defeat = null;
        window.addEventListener('boss:defeated', (e) => { window.__defeat = e.detail; }, { once: true });
        const b = g.boss;
        b.invincibleUntil = 0;
        const res = b.takeHit(b.sprite.x, 1, b.hp);
        if (res === 'kill') g.registerKill(b);
        return res;
    });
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

test('Heat save fields are sparse, validated and clamped; v1 keys stay untouched', async ({ page }) => {
    const errors = trackErrors(page);
    const v1 = { [K.INTRO_SEEN]: '1', [K.SHARDS]: '120', [K.UPG_MAX_HP]: '2', [K.CLAYMORE]: '1', [K.EQUIPPED]: 'HEAVY_CLAYMORE' };
    await seed(page, v1);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const s = await page.evaluate(async (keys) => {
        const m = await import('/src/save.js');
        const { Storage } = await import('/src/config.js');
        const snap = () => keys.map((k) => localStorage.getItem(k));
        const before = snap();
        const fresh = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        const out = {
            freshKeys: Object.keys(fresh).sort(),
            freshState: m.getHeatState(),
            lockedPick: m.setSelectedHeat(1),
            junkPick: m.setSelectedHeat('hot'),
            firstClear: m.recordHeatClear(0),
            repeatClear: m.recordHeatClear(0),
            afterClear: m.getHeatState(),
            pick1: m.setSelectedHeat(1),
            pickTooHigh: m.setSelectedHeat(9),
            storageHook: Storage.save.selectedHeat,
        };
        out.migrate = m.migrateSave().migrated;
        out.kept = m.getHeatState();
        // A damaged record: junk Heat fields are cleaned, never thrown on.
        const raw = JSON.parse(localStorage.getItem('neon_katana_save_v2'));
        raw.selectedHeat = 'junk';
        raw.heat = { unlocked: 99, bestCleared: 'x' };
        localStorage.setItem('neon_katana_save_v2', JSON.stringify(raw));
        const cleaned = m.loadSave();
        out.cleaned = { selectedHeat: cleaned.selectedHeat, heat: cleaned.heat };
        out.v1Same = JSON.stringify(before) === JSON.stringify(snap());
        return out;
    }, Object.keys(v1));
    expect(s.freshKeys).toEqual(['achievements', 'bestiary', 'chips', 'corruption', 'currency', 'deaths', 'lifetime', 'progress', 'runs', 'schemaVersion', 'settings', 'trueEndingUnlocked', 'unlocks']); // save v3 core keys
    expect(s.freshState).toEqual({ selected: 0, unlocked: 0, bestCleared: -1 });
    expect(s.lockedPick).toBeNull();
    expect(s.junkPick).toBeNull();
    expect(s.firstClear).toBe(1);
    expect(s.repeatClear).toBeNull();
    expect(s.afterClear).toEqual({ selected: 0, unlocked: 1, bestCleared: 0 });
    expect(s.pick1).toBe(1);
    expect(s.pickTooHigh).toBeNull();
    expect(s.storageHook).toBe(1);
    expect(s.migrate).toBe(false);
    expect(s.kept).toEqual({ selected: 1, unlocked: 1, bestCleared: 0 });
    expect(s.cleaned).toEqual({ selectedHeat: 0, heat: { unlocked: 5, bestCleared: -1 } });
    expect(s.v1Same).toBe(true);
    expect(errors).toEqual([]);
});

test('heatModifiers stack level by level and the shard bonus grows 15% per level', async ({ page }) => {
    await page.goto('/');
    const m = await page.evaluate(async () => {
        const { heatModifiers, clampHeat } = await import('/src/heat.js');
        const pick = (h) => {
            const x = heatModifiers(h);
            return {
                heat: x.heat, hp: x.enemyHpMult, dmg: x.enemyDamageMult, elite: x.eliteBonus,
                speed: x.enemySpeedMult, player: x.playerHpMult, shards: x.shardMult, active: x.active.map((l) => l.id),
            };
        };
        return { h0: pick(0), h2: pick(2), h5: pick(5), junk: pick('x'), clamp: [clampHeat(-3), clampHeat(2.9), clampHeat(77)] };
    });
    expect(m.h0).toEqual({ heat: 0, hp: 1, dmg: 1, elite: 0, speed: 1, player: 1, shards: 1, active: [] });
    expect(m.h2).toEqual({ heat: 2, hp: 1.25, dmg: 1.25, elite: 0, speed: 1, player: 1, shards: 1.3, active: ['armored', 'lethal'] });
    expect(m.h5).toEqual({
        heat: 5, hp: 1.25, dmg: 1.25, elite: 0.1, speed: 1.15, player: 0.75, shards: 1.75,
        active: ['armored', 'lethal', 'swarm', 'overclock', 'fragile'],
    });
    expect(m.junk.heat).toBe(0);
    expect(m.clamp).toEqual([0, 2, 5]);
});

test('Heat 0 leaves the run untouched; Heat 5 applies every modifier to enemies, bosses and the player', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await page.goto('/');
    await skipIntro(page);
    const h0 = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const r = g.enemies.find((e) => e.type === 'rusher');
        return {
            heat: g.heat, maxHp: g.player.maxHp, taken: g.player.damageTakenMult, rusherHp: r.hp, speed: r.speedMult,
            hud: window.__NEON.scene.getScene('UI').waveText.text,
        };
    });
    expect(h0).toMatchObject({ heat: 0, maxHp: 70, taken: 1, rusherHp: 4, speed: 1 });
    expect(h0.hud).not.toContain('HEAT');

    await page.evaluate((save) => {
        localStorage.setItem('neon_katana_save_v2', save);
        window.__NEON.scene.getScene('Game').handleRestart();
    }, heatSave(5, 5, 4));
    await skipIntro(page);
    await page.waitForTimeout(100);
    const h5 = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const r = g.enemies.find((e) => e.type === 'rusher');
        const before = g.player.hp;
        g.player.invincibleUntil = 0;
        g.player.takeDamage(10, g.player.sprite.x + 40);
        return {
            heat: g.heat, maxHp: g.player.maxHp, taken: g.player.damageTakenMult, lost: before - g.player.hp,
            rusherHp: r.hp, speed: r.speedMult, eliteW1: g.eliteChance(0), eliteW4: g.eliteChance(3), eliteW29: g.eliteChance(28),
            hud: window.__NEON.scene.getScene('UI').waveText.text,
        };
    });
    expect(h5).toMatchObject({
        heat: 5, maxHp: 53, taken: 1.25, lost: 16.25, rusherHp: 5, speed: 1.15, eliteW1: 0,
    });
    expect(h5.eliteW4).toBeCloseTo(0.28, 10);
    expect(h5.eliteW29).toBeCloseTo(0.45, 10);
    expect(h5.hud).toContain('HEAT 5');

    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
    await forceVance(page);
    const boss = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hp: g.boss.hp, maxHp: g.boss.maxHp, speed: g.boss.speedMult };
    });
    expect(boss).toEqual({ hp: 175, maxHp: 175, speed: 1 }); // 80 x BOSS_HP_MULT 1.75 x 1.25; bosses keep their own pace
    expect(errors).toEqual([]);
});

test('clearing wave 30 at Heat 2 unlocks Heat 3, pays the shard bonus and reports heat 2', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: heatSave(2, 2, 1) });
    await page.goto('/');
    await skipIntro(page);
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').runShards = 40; });
    await forceVance(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(10, g.player.sprite.x + 50);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').vanceDamageTaken === true);
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
    expect(await killVance(page)).toBe('kill');

    const run = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { detail: window.__defeat, earned: g.shardsEarned, expected: Math.round((g.runShards + 20) * 1.3), unlocked: g.heatUnlocked };
    });
    expect(run.detail).toEqual({ boss: 'vance', wave: 30, heat: 2 });
    expect(run.earned).toBe(run.expected);
    expect(run.unlocked).toBe(3);
    let s = await readSave(page);
    expect(s.heat).toEqual({ unlocked: 3, bestCleared: 2 });
    expect(s.selectedHeat).toBe(2);
    expect(s.achievements.chronosGod.unlocked).toBe(false); // hit taken, and Heat 2 < 3

    await advanceDialogue(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').trueEndingShown === true, null, { timeout: 5_000 });
    const line = await page.evaluate(() => window.__NEON.scene.getScene('UI').heatEndText.text);
    expect(line).toContain('HEAT 2');
    expect(line).toContain('+30% SHARDS');
    expect(line).toContain('HEAT 3 UNLOCKED');

    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    s = await readSave(page);
    expect(s.heat.unlocked).toBe(3);
    expect(errors).toEqual([]);
});

test('chronosGod unlocks at Heat 3+ even when Dr. Vance lands a hit', async ({ page }) => {
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: heatSave(3, 3, 2) });
    await page.goto('/');
    await skipIntro(page);
    await forceVance(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 0;
        g.player.takeDamage(10, g.player.sprite.x + 50);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').vanceDamageTaken === true);
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
    await killVance(page);
    const s = await readSave(page);
    expect(s.achievements.chronosGod.unlocked).toBe(true);
    expect(s.heat).toEqual({ unlocked: 4, bestCleared: 3 });
});

// ----- Menu Heat panel (real menu: navigator.webdriver reported as false) -----

async function openMenu(page, save) {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: save });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heatBtn);
}

async function toPage(page, x, y) {
    const box = await page.locator('#game canvas').boundingBox();
    return { x: box.x + (x / 1280) * box.width, y: box.y + (y / 720) * box.height };
}

async function countSlashes(page) {
    await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        window.__slashes = 0;
        const original = audio.playSlash.bind(audio);
        audio.playSlash = () => { window.__slashes++; original(); };
    });
}

const menuState = (page) => page.evaluate(() => {
    const m = window.__NEON.scene.getScene('MenuScene');
    return {
        open: !!m.heatPanel,
        label: m.heatLabel && m.heatLabel.active ? m.heatLabel.text : null,
        msg: m.heatPanel ? m.heatPanel.msg.text : null,
        menu: window.__NEON.scene.isActive('MenuScene'),
        game: window.__NEON.scene.isActive('Game'),
    };
});

test('Heat panel: keys and clicks pick unlocked levels, locked ones are refused, Space cannot start', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page, heatSave(0, 2, 1));
    expect((await menuState(page)).label).toBe('HEAT  0 / 2');

    await page.keyboard.press('h');
    expect((await menuState(page)).open).toBe(true);
    await page.keyboard.press('2');
    expect((await menuState(page)).label).toBe('HEAT  2 / 2');
    await page.keyboard.press('4');
    let st = await menuState(page);
    expect(st.label).toBe('HEAT  2 / 2');
    expect(st.msg).toContain('HEAT 4 IS LOCKED');
    await page.keyboard.press('Space');
    st = await menuState(page);
    expect(st).toMatchObject({ open: true, menu: true, game: false });

    // Row 1 sits at y = 110 + 90 + 58 + 25 in game pixels: a click selects it.
    const row1 = await toPage(page, 640, 283);
    await page.mouse.click(row1.x, row1.y);
    st = await menuState(page);
    expect(st).toMatchObject({ open: true, label: 'HEAT  1 / 2' });
    expect((await readSave(page)).selectedHeat).toBe(1);
    expect(errors).toEqual([]);
});

test('Heat panel: an outside click closes it without starting, arms the lockout, and a held click never slashes', async ({ page }) => {
    const errors = trackErrors(page);
    await openMenu(page, heatSave(1, 1, 0));
    await page.keyboard.press('h');
    const ys = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { start: m.startBtn.y, heat: m.heatBtn.y, heatX: m.heatBtn.x };
    });

    // Close by clicking the dim right over the HEAT button: the click stops on the
    // dim, so the panel closes and does not reopen.
    const over = await toPage(page, ys.heatX, ys.heat);
    await page.mouse.click(over.x, over.y);
    const closed = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return {
            open: !!m.heatPanel,
            game: window.__NEON.scene.isActive('Game'),
            lockAhead: window.__NEON.registry.get('attackLockUntil') - performance.now(),
            locked: m.pointerLocked(),
        };
    });
    expect(closed.open).toBe(false);
    expect(closed.game).toBe(false);
    expect(closed.lockAhead).toBeGreaterThan(0);
    expect(closed.lockAhead).toBeLessThanOrEqual(150);
    expect(closed.locked).toBe(true);

    await page.waitForTimeout(200); // past the 150 ms menu lockout

    const start = await toPage(page, 640, ys.start);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    // Phase 2: START opens the Loadout screen; ENTER deploys with the button still held.
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the Loadout arm delay
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await countSlashes(page);
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 300;
    });
    const held = await page.evaluate(() => ({
        slashes: window.__slashes,
        heat: window.__NEON.scene.getScene('Game').heat,
        hud: window.__NEON.scene.getScene('UI').waveText.text,
    }));
    expect(held.slashes).toBe(0);
    expect(held.heat).toBe(1);
    expect(held.hud).toContain('HEAT 1');

    await page.mouse.up();
    await page.waitForTimeout(100);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await page.waitForFunction(() => window.__slashes >= 1, null, { timeout: 2_000 });
    expect(errors).toEqual([]);
});
