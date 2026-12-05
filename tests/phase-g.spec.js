// Phase G: weapon Armory (unlock, equip, persistence, stats) and the Chronos Phantom boss.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const SHARDS = 'neon_katana_shards';
const CLAYMORE = 'neon_katana_weapon_heavy_claymore';
const DAGGERS = 'neon_katana_weapon_twin_daggers';
const EQUIPPED = 'neon_katana_equipped_weapon';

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
        // Seed only once per test, so the game's own writes survive reloads.
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
}

async function skipDialogue(page) {
    await page.waitForFunction(
        () => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true,
        null,
        { timeout: 10_000 }
    );
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0;
    });
}

async function startGameplay(page) {
    await page.goto('/');
    await skipDialogue(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active', null, { timeout: 5_000 });
    // The player can't die while a test drives the boss around.
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
}

// Clears the current wave silently and spawns wave `index` (0-based) directly.
async function forceWave(page, index) {
    await page.evaluate((idx) => {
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
        g.currentWave = idx;
        g.spawnWave(idx);
    }, index);
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.waveState === 'active'; },
        null,
        { timeout: 5_000 }
    );
}

test('Armory: unlocking TWIN_DAGGERS persists across a scene restart and a reload', async ({ page }) => {
    const errors = trackErrors(page);
    // Real menu: report navigator.webdriver = false so the MenuScene stays up.
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    await seed(page, { [INTRO_SEEN]: '1', [SHARDS]: '250' }); // TWIN KUNAI costs 200
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').armoryBtn);

    await page.keyboard.press('a');
    await page.waitForFunction(() => !!window.__NEON.scene.getScene('MenuScene').armory);
    await page.keyboard.press('3');
    const afterUnlock = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return {
            msg: m.armory.msg.text,
            states: m.armory.cards.map((c) => c.state.text),
            // Save v3: the balance and the unlock live in the save record.
            shards: JSON.parse(localStorage.getItem('neon_katana_save_v2')).currency.shards,
            owned: JSON.parse(localStorage.getItem('neon_katana_save_v2')).unlocks.weapons.includes('TWIN_DAGGERS'),
            equipped: localStorage.getItem('neon_katana_equipped_weapon'),
        };
    });
    expect(afterUnlock.msg).toBe('TWIN KUNAI unlocked and equipped.'); // Phase 2 name (weapons.js)
    expect(afterUnlock.states[2]).toBe('EQUIPPED');
    expect(afterUnlock.shards).toBe(50);
    expect(afterUnlock.owned).toBe(true);
    expect(afterUnlock.equipped).toBe('TWIN_DAGGERS');

    // 50 shards left: the claymore stays locked.
    await page.keyboard.press('2');
    const poor = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        return { msg: m.armory.msg.text, owned: JSON.parse(localStorage.getItem('neon_katana_save_v2')).unlocks.weapons.includes('HEAVY_CLAYMORE') };
    });
    expect(poor.msg).toContain(': Complete CAMPAIGN OR 200 Shards');
    expect(poor.owned).toBe(false);

    // Escape closes the panel; SPACE opens the Loadout screen (Phase 2), ENTER deploys with the daggers.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__NEON.scene.getScene('MenuScene').armory === null);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(200); // past the Loadout arm delay
    await page.keyboard.press('Enter');
    await skipDialogue(page);
    const run1 = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { id: g.weapon.id, speed: g.player.weaponSpeedMult, cd: g.player.weaponCooldownMult, runId: g.runId };
    });
    expect(run1).toMatchObject({ id: 'TWIN_DAGGERS', speed: 1.15, cd: 0.5 });

    // R mid-run restarts the Game scene: the weapon is still equipped.
    await page.keyboard.press('r');
    await page.waitForFunction((id) => window.__NEON.scene.getScene('Game').runId === id + 1, run1.runId);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').weapon.id)).toBe('TWIN_DAGGERS');

    // A reload reads the same save.
    await page.reload();
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').armoryLabel);
    const reloaded = await page.evaluate(async () => {
        const u = await import('/src/upgrades.js');
        return {
            weapons: u.loadWeapons(),
            equipped: u.getEquippedWeapon(),
            label: window.__NEON.scene.getScene('MenuScene').armoryLabel.text,
        };
    });
    expect(reloaded.weapons).toEqual({ KATANA: true, HEAVY_CLAYMORE: false, TWIN_DAGGERS: true, RAIL_SPEAR: false, NEON_KATANA: false, CHRONO_BLADE: false, GRAVITY_DAGGER: false });
    expect(reloaded.equipped).toBe('TWIN_DAGGERS');
    expect(reloaded.label).toContain('TWIN KUNAI');
    expect(errors).toEqual([]);
});

test('a fresh save fights with the KATANA (all weapon multipliers 1)', async ({ page }) => {
    await seed(page, { [INTRO_SEEN]: '1' });
    await startGameplay(page);
    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { id: g.weapon.id, blade: g.bladeDamage(), base: g.playerDamage(), reach: g.player.reachMult };
    });
    expect(s).toEqual({ id: 'KATANA', blade: s.base, base: s.base, reach: 1 });
});

test('HEAVY_CLAYMORE deals 1.5x damage on a slash (and widens the reach 1.4x)', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [INTRO_SEEN]: '1', [CLAYMORE]: '1', [EQUIPPED]: 'HEAVY_CLAYMORE' });
    await startGameplay(page);

    const setup = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        // One target right in front of the blade; park the other far away.
        const [e, other] = g.enemies;
        if (other) other.sprite.body.reset(2200, 630);
        e.hp = 10;
        e.invincibleUntil = 0;
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        window.__target = e;
        return {
            id: g.weapon.id,
            expected: g.playerDamage() * 1.5,
            range: p.slashRange(),
            baseRange: CONFIG.SLASH_RANGE,
        };
    });
    expect(setup.id).toBe('HEAVY_CLAYMORE');
    expect(setup.range).toBeCloseTo(setup.baseRange * 1.4, 5);

    // Hold J across a few frames: the player polls key.isDown once per update.
    await page.keyboard.down('j');
    await page.waitForTimeout(100);
    await page.keyboard.up('j');
    await page.waitForFunction(() => window.__target.hp < 10, null, { timeout: 2_000 });
    const hp = await page.evaluate(() => window.__target.hp);
    expect(10 - hp).toBeCloseTo(setup.expected, 5);
    expect(errors).toEqual([]);
});

test('wave 10 is the NEON SENTINEL Warden; wave 20 spawns the Chronos Phantom; wave 15 the Vault Guardian', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [INTRO_SEEN]: '1' });
    await startGameplay(page);

    await forceWave(page, 9);
    const warden = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { isWarden: !!g.boss.isWarden, name: g.boss.name };
    });
    expect(warden).toEqual({ isWarden: true, name: 'NEON SENTINEL' });

    await forceWave(page, 19);
    const w20 = await page.evaluate(async () => {
        const { PhantomEnemy, BossEnemy } = await import('/src/enemy.js');
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        return {
            phantom: g.boss instanceof PhantomEnemy,
            kind: g.boss.kind,
            plainBoss: g.boss.constructor === BossEnemy,
            hp: g.boss.maxHp,
            name: g.boss.name,
            bar: ui.bossName.text,
            barVisible: ui.bossBarFill.visible,
        };
    });
    expect(w20).toEqual({
        phantom: true, kind: 'phantom', plainBoss: false, hp: 123,
        name: 'CHRONOS PHANTOM', bar: 'CHRONOS PHANTOM', barVisible: true,
    });

    await forceWave(page, 14);
    const w15 = await page.evaluate(async () => {
        const { PhantomEnemy, BossEnemy } = await import('/src/enemy.js');
        const g = window.__NEON.scene.getScene('Game');
        return {
            phantom: g.boss instanceof PhantomEnemy,
            boss: g.boss instanceof BossEnemy,
            kind: g.boss.kind,
            name: g.boss.name,
        };
    });
    expect(w15).toEqual({ phantom: false, boss: true, kind: 'guardian', name: 'VAULT GUARDIAN' });
    expect(errors).toEqual([]);
});

test('Phantom teleport stays inside [100, WORLD_WIDTH - 100] and never below the ground', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [INTRO_SEEN]: '1' });
    await startGameplay(page);
    await forceWave(page, 19); // the Chronos Phantom is the wave-20 boss

    const results = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const boss = g.boss;
        const out = [];
        const cases = [
            { x: 60, facing: 1 },      // behind = off the left edge -> clamped to 100
            { x: 2340, facing: -1 },   // behind = off the right edge -> clamped to 2300
            { x: 1200, facing: 1 },
            { x: 1200, facing: -1 },
            { x: 640, facing: 1, onLedge: true },
        ];
        for (const c of cases) {
            let y = CONFIG.GROUND_TOP - CONFIG.PLAYER_HEIGHT / 2;
            if (c.onLedge) {
                const ledge = g.arena.platforms.find((pl) => c.x >= pl.left && c.x <= pl.right);
                if (ledge) y = ledge.top - CONFIG.PLAYER_HEIGHT / 2;
            }
            p.sprite.body.reset(c.x, y);
            p.facing = c.facing;
            const r = boss.teleportBehind(p);
            out.push({
                ...c,
                x: r.x,
                bottom: boss.sprite.y + boss.height / 2,
                behind: Math.sign(r.x - c.x) === -c.facing || r.x === 100 || r.x === CONFIG.WORLD_WIDTH - 100,
            });
        }
        return { out, min: 100, max: CONFIG.WORLD_WIDTH - 100, ground: CONFIG.GROUND_TOP };
    });
    for (const r of results.out) {
        expect(r.x).toBeGreaterThanOrEqual(results.min);
        expect(r.x).toBeLessThanOrEqual(results.max);
        expect(r.bottom).toBeLessThanOrEqual(results.ground);
        expect(r.behind).toBe(true);
    }
    expect(results.out[0].x).toBe(100);
    expect(results.out[1].x).toBe(results.max);

    // Let physics run a moment: it settles on a surface, still in bounds.
    await page.waitForTimeout(400);
    const settled = await page.evaluate(() => {
        const b = window.__NEON.scene.getScene('Game').boss;
        return { x: b.sprite.x, bottom: b.sprite.y + b.height / 2 };
    });
    expect(settled.bottom).toBeLessThanOrEqual(results.ground + 0.5);
    expect(settled.x).toBeGreaterThanOrEqual(0);
    expect(settled.x).toBeLessThanOrEqual(results.max + 100);
    expect(errors).toEqual([]);
});

test('Phantom cycles dash, spread and teleport; its spread shots are parryable boss shots', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, { [INTRO_SEEN]: '1' });
    await startGameplay(page);
    await forceWave(page, 19); // the Chronos Phantom is the wave-20 boss

    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__shots = [];
        const push = g.bullets.push.bind(g.bullets);
        g.bullets.push = (...b) => { window.__shots.push(...b.map((x) => x.fromBoss)); return push(...b); };
    });
    await page.waitForFunction(
        () => window.__NEON.scene.getScene('Game').boss.actionLog.length >= 3,
        null,
        { timeout: 15_000 }
    );
    const s = await page.evaluate(() => ({
        log: window.__NEON.scene.getScene('Game').boss.actionLog.slice(0, 3),
        shots: window.__shots,
    }));
    expect(s.log).toEqual(['dash', 'spread', 'teleport']);
    expect(s.shots.length).toBeGreaterThanOrEqual(3);
    expect(s.shots.every(Boolean)).toBe(true);
    expect(errors).toEqual([]);
});
