// Order C (replayability): Shard pipeline (src/economy.js), parry rewards and hitstop,
// off-screen threat arrows, mini-events, synergies, risk pacts, bestiary and run summary.
import { test, expect } from '@playwright/test';
import { makeUnlockedSave } from './fixtures/save.js';

let errors = [];
test.beforeEach(({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

/** Seeds once, boots (NEON_ROOFTOPS unless the save picks another stage), waits for a live wave, then switches to the fixed-step clock (__step). */
async function boot(page, save = makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' })) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        localStorage.setItem('neon_katana_schema_version', '3');
        localStorage.setItem('neon_katana_save_v2', v);
    }, JSON.stringify(save));
    await page.goto('/');
    if ((save.selectedBiome ?? 'CAMPAIGN') === 'CAMPAIGN') { // the campaign intro skips with Tab
        await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 15_000 });
        await page.keyboard.press('Tab');
    }
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 15_000 });
    await page.evaluate(() => {
        const game = window.__NEON;
        game.loop.sleep();
        const DT = 1000 / 60;
        let now = performance.now();
        Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
        let t = game.loop.time;
        window.__step = async (n = 1) => {
            for (let i = 0; i < n; i++) { now += DT; t += DT; game.step(t, DT); await Promise.resolve(); }
        };
        const g = game.scene.getScene('Game');
        g.props.clear();
        g.player.invincibleUntil = 1e15;
    });
}

// ----- Commit 0: Shard award pipeline -----

test('economy: awardShards multiplies non-flat grants with carry, flat grants bypass, stub multiplier is 1', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const eco = await import('/src/economy.js');
        const got = [];
        const sink = (n) => got.push(n);
        eco.bindShardSink(sink);
        const base = eco.getShardMultiplier();
        const plain = eco.awardShards(3);
        eco.setShardBonus('test', 1.5);
        const mult = eco.getShardMultiplier();
        const a = eco.awardShards(1); // 1.5 -> 1, carry .5
        const b = eco.awardShards(1); // 1.5 + .5 -> 2
        const flat = eco.awardShards(50, { flat: true });
        const junk = [eco.awardShards(0), eco.awardShards(-4), eco.awardShards(NaN)];
        eco.bindShardSink(sink); // a new run clears the bonus sources
        const reset = eco.getShardMultiplier();
        eco.unbindShardSink(() => {}); // a stale sink never unbinds the live one
        eco.awardShards(2);
        eco.unbindShardSink(sink);
        const orphan = eco.awardShards(5); // no sink: computed but nowhere to land
        return { base, plain, mult, a, b, flat, junk, reset, orphan, got };
    });
    expect(r.base).toBe(1);
    expect(r.plain).toBe(3);
    expect(r.mult).toBe(1.5);
    expect([r.a, r.b]).toEqual([1, 2]);
    expect(r.flat).toBe(50);
    expect(r.junk).toEqual([0, 0, 0]);
    expect(r.reset).toBe(1);
    expect(r.orphan).toBe(5);
    expect(r.got).toEqual([3, 1, 2, 50, 2]);
});

test('economy: every GameScene grant lands through awardShards; bounty and tactical picks are flat', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const eco = await import('/src/economy.js');
        const g = window.__NEON.scene.getScene('Game');
        eco.setShardBonus('test', 2);
        const delta = (fn) => { const before = g.runShards; fn(); return g.runShards - before; };
        const pickup = delta(() => g.collectShard(400, 400, 3));
        const kill = delta(() => g.dropKillShards({ shardValue: 2, elite: false, type: 'grunt', sprite: { x: 400, y: 400 }, height: 40 }));
        g.combo = 0;
        g.startBounty(1);
        g.bounty = { ...g.bounty, id: 'deflector', title: 'DEFLECTOR', goal: 1, progress: 0 };
        const bounty = delta(() => g.bountyEvent('parry'));
        const tactical = delta(() => g.addRunShards(40, { flat: true }));
        eco.setShardBonus('test', null);
        return { pickup, kill, bounty, tactical };
    });
    expect(r.pickup).toBe(6);
    expect(r.kill).toBe(4);
    expect(r.bounty).toBe(25);
    expect(r.tactical).toBe(40);
});

// ----- Commit 1: parry rewards, 40 ms hitstop, off-screen threat arrows -----

/** In-page: removes every enemy and enemy shot (no wave clear, no drops). */
const WIPE = `(() => {
    const g = window.__NEON.scene.getScene('Game');
    for (const e of g.enemies) { e.dead = true; e.cleanup(); if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); } if (e.aura) e.aura.destroy(); }
    g.enemies = [];
    for (const b of g.bullets) b.destroy();
    g.bullets = [];
})()`;

test('perfect parry: dash ready at once, next slash +50% (only that one), 40 ms hitstop', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { CONFIG } = await import('/src/config.js');
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.dashCooldownTimer = 900;
        const dashBefore = p.dashCooldownTimer;
        g.timeController.hitstopEndRealTime = 0;
        p.slashState = 'active';
        p.slashHits = new Set();
        const sr = p.getSlashRect();
        const shot = new Bullet(g, sr.x + sr.w / 2, sr.y + sr.h / 2, -200, 0, {});
        g.bullets.push(shot);
        g.checkSlashHitsFor(p);
        const hitstopMs = g.timeController.hitstopEndRealTime - performance.now();
        const afterParry = { dash: p.dashCooldownTimer, armed: p.empowerNextSlash, current: p.slashEmpowered };
        p.slashState = 'idle';
        const swing = p.currentSwing();
        const plain = g.slashDamage(p, swing);
        p.slashCooldownTimer = 0;
        p.startSlash();
        const empowered = { on: p.slashEmpowered, armed: p.empowerNextSlash, dmg: g.slashDamage(p, p.currentSwing()) / g.slashDamage({ ...p, slashEmpowered: false, slashAerial: p.slashAerial }, p.currentSwing()) };
        p.slashState = 'idle';
        p.startSlash();
        const next = p.slashEmpowered;
        p.slashState = 'idle';
        return { dashBefore, deflected: shot.deflected, hitstopMs, micro: CONFIG.MICRO_HITSTOP, afterParry, plain, empowered, next, mult: CONFIG.PARRY_EMPOWER_MULT };
    }, WIPE);
    expect(r.dashBefore).toBeGreaterThan(0);
    expect(r.deflected).toBe(true);
    expect(r.micro).toBe(40);
    expect(r.hitstopMs).toBeCloseTo(40, 6);
    expect(r.afterParry).toEqual({ dash: 0, armed: true, current: false }); // the parrying swing is not empowered
    expect(r.mult).toBe(1.5);
    expect(r.empowered.on).toBe(true);
    expect(r.empowered.armed).toBe(false);
    expect(r.empowered.dmg).toBeCloseTo(1.5, 6);
    expect(r.next).toBe(false);
});

test('micro-hitstop: a melee kill freezes 40 ms, a non-lethal cut keeps the weapon hitstop; a melee parry pays the rewards', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const cut = (setup) => {
            eval(wipe);
            const e = g.spawnEnemy('rusher', { x: p.sprite.x + p.facing * 30, y: p.sprite.y }, 1, { eliteMod: null });
            setup(e);
            g.timeController.hitstopEndRealTime = 0;
            p.slashState = 'active';
            p.slashHits = new Set();
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            return { ms: g.timeController.hitstopEndRealTime - performance.now(), dead: e.dead };
        };
        const kill = cut((e) => { e.hp = 0.01; });
        const hit = cut((e) => { e.hp = 1e6; e.maxHp = 1e6; });
        p.dashCooldownTimer = 700;
        p.empowerNextSlash = false;
        const parry = cut((e) => { e.hp = 1e6; e.maxHp = 1e6; e.state = 'telegraph'; });
        return { kill, hit, parry, dash: p.dashCooldownTimer, armed: p.empowerNextSlash, weapon: g.weapon.hitStopMs ?? CONFIG.HITSTOP };
    }, WIPE);
    expect(r.kill.dead).toBe(true);
    expect(r.kill.ms).toBeCloseTo(40, 6);
    expect(r.hit.dead).toBe(false);
    expect(r.hit.ms).toBeCloseTo(r.weapon, 6);
    expect(r.parry.ms).toBeCloseTo(40, 6);
    expect(r.dash).toBe(0);
    expect(r.armed).toBe(true);
});

test('off-screen threats: ranged enemies and live boss shots beyond view + 50 px get an arrow; melee, near, on-screen and deflected do not', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const wv = g.cameras.main.worldView;
        // Off to whichever side has more room in the 2400 px world.
        const side = wv.x > 2400 - wv.right ? -1 : 1;
        const far = side > 0 ? wv.right + 200 : wv.x - 200;
        const near = side > 0 ? wv.right + 30 : wv.x - 30;
        const y = wv.y + wv.height / 2;
        const put = (type, x) => { const e = g.spawnEnemy(type, { x, y }, 1, { eliteMod: null }); e.sprite.x = x; e.sprite.y = y; return e; };
        put('gunner', far);
        put('drone', far);
        put('rusher', far);                 // melee: no arrow
        put('turret', near);                // inside the 50 px margin: no arrow
        put('gunner', wv.x + wv.width / 2); // on screen
        const shot = new Bullet(g, far, y, 0, 0, { fromBoss: true });
        const plain = new Bullet(g, far, y, 0, 0, {});       // a regular shot: no arrow
        const back = new Bullet(g, far, y, 0, 0, { fromBoss: true });
        back.deflected = true;
        g.bullets.push(shot, plain, back);
        g.updateThreatIndicators();
        const kinds = g.offscreenThreats.map((t) => t.kind).sort();
        const drawn = g.threatGfx.commandBuffer.length > 0;
        const gfx = { sf: g.threatGfx.scrollFactorX, depth: g.threatGfx.depth };
        eval(wipe);
        g.updateThreatIndicators();
        return { kinds, drawn, gfx, after: g.offscreenThreats.length, cleared: g.threatGfx.commandBuffer.length };
    }, WIPE);
    expect(r.kinds).toEqual(['bossShot', 'drone', 'gunner']);
    expect(r.drawn).toBe(true);
    expect(r.gfx).toEqual({ sf: 0, depth: 960 });
    expect(r.after).toBe(0);
    expect(r.cleared).toBe(0);
});
