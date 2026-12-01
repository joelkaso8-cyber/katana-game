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

// ----- Commit 2: mid-run mini-events, getSpawnPlatforms -----

test('mini-events: waves 6/11/16/21/26 only (never a boss or W10 wave), deterministic per run seed, both kinds occur', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const m = await import('/src/miniEvents.js');
        const { BOSS_WAVES, W10_WARDEN_WAVE } = await import('/src/waves.js');
        const kinds = new Set();
        let stable = true;
        for (let seed = 1; seed <= 40; seed++) {
            for (const w of m.MINI_EVENT_WAVES) {
                const a = m.rollMiniEvent(seed, w);
                const b = m.rollMiniEvent(seed, w);
                kinds.add(a.kind);
                if (a.kind !== b.kind || a.rng() !== b.rng()) stable = false;
            }
        }
        const others = [];
        for (let w = 1; w <= 40; w++) if (m.rollMiniEvent(7, w)) others.push(w);
        // The same string seed the order names: `${runSeed}:events:${wave}`.
        const { createRng } = await import('/src/systems/Rng.js');
        const direct = createRng('7:events:6')();
        const viaHelper = m.miniEventRng(7, 6)();
        return {
            waves: m.MINI_EVENT_WAVES, clash: m.MINI_EVENT_WAVES.filter((w) => BOSS_WAVES.includes(w) || w === W10_WARDEN_WAVE),
            kinds: [...kinds].sort(), stable, others, same: direct === viaHelper,
            consts: [m.RISK_CRATE_MS, m.RISK_CRATE_SHARDS, m.NEON_SURGE_BONUS],
        };
    });
    expect(r.waves).toEqual([6, 11, 16, 21, 26]);
    expect(r.clash).toEqual([]);
    expect(r.kinds).toEqual(['neonSurge', 'riskCrate']);
    expect(r.stable).toBe(true);
    expect(r.others).toEqual([6, 11, 16, 21, 26]);
    expect(r.same).toBe(true);
    expect(r.consts).toEqual([8000, 50, 0.2]);
});

test('getSpawnPlatforms: permanent floor and ledges only; moving and timed platforms never appear; the crate prefers far platforms', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const m = await import('/src/miniEvents.js');
        const { createRng } = await import('/src/systems/Rng.js');
        const g = window.__NEON.scene.getScene('Game');
        const a = g.arena;
        const base = g.getSpawnPlatforms();
        // A moving ledge and a timed platform (Order E's list) are both left out.
        a.platforms.push({ top: 300, left: 900, right: 1100, move: { range: 100 } });
        a.timedPlatforms.push({ top: 250, left: 100, right: 300 });
        const after = g.getSpawnPlatforms();
        a.platforms.pop();
        a.timedPlatforms.pop();
        const copy = g.getSpawnPlatforms();
        copy[0].top = -1; // callers get fresh objects
        const fresh = g.getSpawnPlatforms()[0].top !== -1;
        // Far = centre more than 0.6 x ARENA_WIDTH (768 px) from the world centre (1200).
        const plats = [
            { top: 500, left: 1000, right: 1400 }, // centre 1200: near
            { top: 400, left: 100, right: 300 },   // centre 200: far
            { top: 450, left: 1400, right: 1700 }, // centre 1550: near
        ];
        const picks = new Set();
        for (let i = 0; i < 30; i++) {
            const s = m.pickCrateSpot(plats, createRng(i));
            picks.add(s.top);
            if (s.x < 100 || s.x > 300 || !s.far) picks.add('bad');
        }
        const near = m.pickCrateSpot(plats.filter((p) => p.top !== 400), createRng(3));
        return {
            ground: base[0].ground, all: base.every((p) => 'top' in p && 'left' in p && 'right' in p),
            sameLen: after.length === base.length, has250: after.some((p) => p.top === 250 || p.top === 300),
            fresh, picks: [...picks], nearFar: near.far, nearTop: [500, 450].includes(near.top),
        };
    });
    expect(r.ground).toBe(true);
    expect(r.all).toBe(true);
    expect(r.sameLen).toBe(true);
    expect(r.has250).toBe(false);
    expect(r.fresh).toBe(true);
    expect(r.picks).toEqual([400]);
    expect(r.nearFar).toBe(false);
    expect(r.nearTop).toBe(true);
});

/** In-page: a run seed whose `wave` rolls `kind`. */
const SEED_FOR = `((kind, wave) => import('/src/miniEvents.js').then((m) => { for (let s = 1; s < 500; s++) if (m.rollMiniEvent(s, wave).kind === kind) return s; return null; }))`;

/** In-page: clears the arena and starts wave index idx, stepping until it is live. */
const TO_WAVE = `(async (idx) => {
    const g = window.__NEON.scene.getScene('Game');
    for (const e of g.enemies) { e.dead = true; e.cleanup(); if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); } if (e.aura) e.aura.destroy(); }
    g.enemies = [];
    g.boss = null;
    g.currentWave = idx;
    g.spawnWave(idx);
    g.props.clear(); // no wave loot in the way of the shard counts
    for (let i = 0; i < 200 && g.waveState !== 'active'; i++) await window.__step(1);
})`;

test('Risk Crate: W6 puts it on a permanent platform for 8 s; touching it pays a flat +50; untouched it expires', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async ([seedFor, toWave]) => {
        const m = await import('/src/miniEvents.js');
        const eco = await import('/src/economy.js');
        const g = window.__NEON.scene.getScene('Game');
        g.runSeed = await eval(seedFor)('riskCrate', 6);
        await eval(toWave)(5);
        const c = g.miniEvents.crate;
        // Same spot as a fresh roll of this seed: deterministic.
        const ev = m.rollMiniEvent(g.runSeed, 6);
        const spot = m.pickCrateSpot(g.getSpawnPlatforms(), ev.rng);
        const onPlatform = g.getSpawnPlatforms().some((p) => p.top === spot.top && spot.x >= p.left && spot.x <= p.right);
        const banner = window.__NEON.scene.getScene('UI').eventText?.text ?? null;
        const ttl = c.endsAt - g.runTime;
        eco.setShardBonus('test', 3); // flat: the multiplier never touches it
        const before = g.runShards;
        g.player.sprite.body.reset(c.x, c.y);
        await window.__step(1);
        const paid = g.runShards - before;
        const gone = g.miniEvents.crate === null;
        eco.setShardBonus('test', null);
        // Again (same seed, same spot), untouched: it lapses after RISK_CRATE_MS of run time.
        g.player.sprite.body.reset(c.x < 1200 ? 2200 : 200, 400);
        await eval(toWave)(5);
        const c2 = g.miniEvents.crate;
        const before2 = g.runShards;
        g.runTime = c2.endsAt + 1;
        await window.__step(1);
        return {
            kind: g.miniEvents.log[0].kind, x: c.x, spotX: spot.x, onPlatform, banner, ttl,
            paid, gone, expired: g.miniEvents.crate === null, paid2: g.runShards - before2,
        };
    }, [SEED_FOR, TO_WAVE]);
    expect(r.kind).toBe('riskCrate');
    expect(r.x).toBeCloseTo(r.spotX, 6);
    expect(r.onPlatform).toBe(true);
    expect(r.banner).toMatch(/^RISK CRATE {2}\+50 SHARDS {2}\d+s$/);
    expect(r.ttl).toBeGreaterThan(7000); // less the spawn telegraph before the wave is live
    expect(r.ttl).toBeLessThanOrEqual(8000);
    expect(r.paid).toBe(50);
    expect(r.gone).toBe(true);
    expect(r.expired).toBe(true);
    expect(r.paid2).toBe(0);
});

test('Neon Surge: +20% on multiplied grants for that wave only, flat grants untouched; boss waves and other waves get nothing', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async ([seedFor, toWave]) => {
        const eco = await import('/src/economy.js');
        const g = window.__NEON.scene.getScene('Game');
        g.runSeed = await eval(seedFor)('neonSurge', 11);
        await eval(toWave)(10); // wave index 10 = W11
        const during = eco.getShardMultiplier();
        const overlay = !!(g.miniEvents.overlay && g.miniEvents.overlay.active);
        const banner = window.__NEON.scene.getScene('UI').eventText?.text ?? null;
        let before = g.runShards;
        g.collectShard(400, 400, 5);
        const pickup = g.runShards - before;
        before = g.runShards;
        g.addRunShards(40, { flat: true });
        const flat = g.runShards - before;
        // Wave clear: the surge ends.
        for (const e of g.enemies) e.dead = true;
        g.waveBacklog = [];
        for (let i = 0; i < 5 && g.waveState === 'active'; i++) await window.__step(1);
        const after = eco.getShardMultiplier();
        const overlayAfter = !!(g.miniEvents.overlay);
        // No event on W12 or on a boss wave, even if a caller asks.
        g.miniEvents.start(11);
        const w12 = g.miniEvents.active;
        g.miniEvents.start(5, true);
        const boss = g.miniEvents.active;
        return { during, overlay, banner, pickup, flat, after, overlayAfter, w12, boss, state: g.waveState };
    }, [SEED_FOR, TO_WAVE]);
    expect(r.during).toBeCloseTo(1.2, 9);
    expect(r.overlay).toBe(true);
    expect(r.banner).toBe('NEON SURGE  +20% SHARDS THIS WAVE');
    expect(r.pickup).toBe(6);
    expect(r.flat).toBe(40);
    expect(r.state).not.toBe('active');
    expect(r.after).toBe(1);
    expect(r.overlayAfter).toBe(false);
    expect(r.w12).toBe(null);
    expect(r.boss).toBe(null);
});

// ----- Commit 3: paired upgrade synergies -----

test('synergies: exactly 3 pairs, every member an existing shop / perk / skill id, +10% each', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const s = await import('/src/synergies.js');
        return {
            n: s.SYNERGIES.length, bonus: s.SYNERGY_BONUS,
            pairs: s.SYNERGIES.map((x) => [x.id, x.pair.map((id) => `${id}:${s.upgradeSource(id)}`), x.mechanic]),
            unknown: s.upgradeSource('focus'),
        };
    });
    expect(r.n).toBe(3);
    expect(r.bonus).toBe(0.1);
    expect(r.pairs).toEqual([
        ['razorCraft', ['edge:shop', 'heavyBlade:perk'], 'slash'],
        ['bloodMirror', ['vampiricParry:perk', 'vampiricEdge:skill'], 'deflect'],
        ['arcLength', ['arcaneSlash:perk', 'sharpenedSteel:skill'], 'arcane'],
    ]);
    expect(r.unknown).toBe(null); // removed slow-mo items are gone
});

test('RAZOR CRAFT: the second member (shop EDGE after the Heavy Blade perk) activates it at once; slash +10%; the toast fires once', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const p = g.player;
        g.applyPerk('heavyBlade');
        const half = [...g.synergies];
        g.shopActive = true;
        g.runShards = 500;
        g.buyShopUpgrade('edge');
        const on = [...g.synergies];
        const withIt = g.slashDamage(p, p.currentSwing());
        g.synergies.delete('razorCraft');
        const without = g.slashDamage(p, p.currentSwing());
        g.synergies.add('razorCraft');
        g.buyShopUpgrade('edge');  // a second EDGE: still one synergy, no second toast
        g.applyPerk('heavyBlade');
        g.shopActive = false;
        await window.__step(2);
        const toasts = [...ui.toastLog, ...ui.toastQueue.map((d) => d.title)].filter((t) => t === 'RAZOR CRAFT');
        const shown = ui.toastActive?.toast?.list?.[2]?.text ?? null;
        return { half, on, ratio: withIt / without, toasts, shown, final: [...g.synergies] };
    });
    expect(r.half).toEqual([]);
    expect(r.on).toEqual(['razorCraft']);
    expect(r.ratio).toBeCloseTo(1.1, 9);
    expect(r.toasts).toEqual(['RAZOR CRAFT']);
    expect(r.shown).toBe('SYNERGY: RAZOR CRAFT\nSlash damage +10%');
    expect(r.final).toEqual(['razorCraft']);
});

test('BLOOD MIRROR and ARC LENGTH: skill + perk pairs; a deflected shot and an arcane wave hit 10% harder', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        g.applySkill('vampiricEdge');
        const one = [...g.synergies];
        g.applyPerk('vampiricParry');
        g.applyPerk('arcaneSlash');
        g.applySkill('sharpenedSteel');
        const all = [...g.synergies].sort();
        // A deflected shot hitting a tough enemy.
        const e = g.spawnEnemy('rusher', { x: p.sprite.x + 300, y: p.sprite.y }, 1, { eliteMod: null });
        e.hp = e.maxHp = 1e6;
        const b = new Bullet(g, e.sprite.x, e.sprite.y, 0, 0, {});
        b.deflected = true;
        b.deflectedBy = p;
        const hp0 = e.hp;
        g.checkBulletHits(b);
        b.destroy();
        const deflectDmg = hp0 - e.hp;
        const deflectBase = g.playerDamage();
        // An arcane wave launched right on it, past the enemy's 100 ms hit i-frames.
        await window.__step(8);
        const hp1 = e.hp;
        g.arcaneWaves.push({ g: g.add.graphics({ x: e.sprite.x, y: e.sprite.y }), dir: 1, travelled: 0, hits: new Set() });
        g.updateArcaneWaves(0);
        const arcaneDmg = hp1 - e.hp;
        const arcaneBase = g.bladeDamage() * CONFIG.ARCANE_WAVE_DAMAGE_MULT;
        return { one, all, deflect: deflectDmg / deflectBase, arcane: arcaneDmg / arcaneBase };
    }, WIPE);
    expect(r.one).toEqual([]);
    expect(r.all).toEqual(['arcLength', 'bloodMirror']);
    expect(r.deflect).toBeCloseTo(1.1, 6);
    expect(r.arcane).toBeCloseTo(1.1, 6);
});

// ----- Commit 4: campaign Risk Pacts -----

test('pacts: gates W10 and W20, { id, modifiers[], offeredAtWave }, campaign-mode only, once per gate', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const p = await import('/src/pacts.js');
        const camp = { runMode: 'campaign', configMode: 'biome' };
        return {
            gates: p.PACT_GATES,
            pact: p.makePact(10),
            offered: [1, 5, 9, 10, 15, 20, 25, 30].filter((w) => p.pactOffered(w, camp)),
            endlessRun: p.pactOffered(10, { runMode: 'endless', configMode: 'biome' }),
            rotation: p.pactOffered(10, { runMode: 'campaign', configMode: 'endless' }),
            again: p.pactOffered(10, { ...camp, offered: [10] }),
            stack: p.pactMult([p.makePact(10), p.makePact(20)], 'damage'),
            none: p.pactMult([], 'shards'),
            cards: p.pactCards(p.makePact(20)).map((c) => [c.id, c.name, c.description]),
        };
    });
    expect(r.gates).toEqual([10, 20]);
    expect(r.pact).toEqual({
        id: 'pact_w10', offeredAtWave: 10,
        modifiers: [
            { stat: 'shards', mult: 1.35, label: '+35% Shards' },
            { stat: 'damage', mult: 1.2, label: '+20% damage' },
            { stat: 'enemySpeed', mult: 1.15, label: 'Enemies +15% speed' },
        ],
    });
    expect(r.offered).toEqual([10, 20]);
    expect(r.endlessRun).toBe(false);
    expect(r.rotation).toBe(false);
    expect(r.again).toBe(false);
    expect(r.stack).toBeCloseTo(1.44, 9);
    expect(r.none).toBe(1);
    expect(r.cards).toEqual([
        ['pact_w20', 'ACCEPT PACT', '+35% Shards. +20% damage. Enemies +15% speed.'],
        ['decline', 'DECLINE', 'Keep the run as it is.'],
    ]);
});

test('pact offer: holds the run on its cards; accepting gives x1.35 Shards, x1.2 damage, x1.15 enemy speed; W20 decline changes nothing; Endless keeps them and offers none', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const eco = await import('/src/economy.js');
        const { RunState } = await import('/src/runState.js');
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const p = g.player;
        const speedOf = () => { const e = g.spawnEnemy('rusher', { x: p.sprite.x + 400, y: p.sprite.y }, 1, { eliteMod: null }); const v = e.speedMult; eval(wipe); return v; };
        const dmg0 = g.playerDamage();
        const speed0 = speedOf();
        window.__NK_FORCE_MODAL__ = true;
        const pick = async (i) => { ui.skillArmedAt = 0; ui.pickSkill(i); await Promise.resolve(); };
        // W10: offered, the run pauses on two cards, ACCEPT.
        const w10 = g.offerPact(10);
        const held = { paused: g.isRunPaused(), cards: ui.skillOffers.map((o) => o.id), title: ui.skillContainer.list[1].text, pauseMenu: g.togglePause(true) };
        await pick(0);
        const accepted = await w10;
        const after = {
            id: accepted && accepted.id, paused: g.isRunPaused(), mult: eco.getShardMultiplier(),
            dmg: g.playerDamage() / dmg0, speed: speedOf() / speed0,
        };
        const again = await g.offerPact(10); // once per gate
        const cardsAgain = ui.skillOffers;
        // W20: DECLINE.
        const w20 = g.offerPact(20);
        await pick(1);
        const declined = await w20;
        const afterDecline = { mult: eco.getShardMultiplier(), dmg: g.playerDamage() / dmg0 };
        // Endless (W31+): no new pact, the accepted one still applies.
        g.pacts.offered = [];
        RunState.mode = 'endless';
        const endless = await g.offerPact(20);
        const endlessState = { mult: eco.getShardMultiplier(), dmg: g.playerDamage() / dmg0, accepted: g.pacts.accepted.map((x) => x.id) };
        RunState.mode = 'campaign';
        window.__NK_FORCE_MODAL__ = false;
        let before = g.runShards;
        g.collectShard(400, 400, 20);
        const pickup = g.runShards - before;
        return { held, after, again, cardsAgain, declined, afterDecline, endless, endlessState, offered: g.pacts.offered, pickup };
    }, WIPE);
    expect(r.held).toEqual({ paused: true, cards: ['pact_w10', 'decline'], title: 'RISK PACT  ·  WAVE 10', pauseMenu: false });
    expect(r.after.id).toBe('pact_w10');
    expect(r.after.paused).toBe(false);
    expect(r.after.mult).toBeCloseTo(1.35, 9);
    expect(r.after.dmg).toBeCloseTo(1.2, 9);
    expect(r.after.speed).toBeCloseTo(1.15, 9);
    expect(r.again).toBe(null);
    expect(r.cardsAgain).toBe(null);
    expect(r.declined).toBe(null);
    expect(r.afterDecline.mult).toBeCloseTo(1.35, 9);
    expect(r.afterDecline.dmg).toBeCloseTo(1.2, 9);
    expect(r.endless).toBe(null);
    expect(r.endlessState.mult).toBeCloseTo(1.35, 9);
    expect(r.endlessState.dmg).toBeCloseTo(1.2, 9);
    expect(r.endlessState.accepted).toEqual(['pact_w10']);
    expect(r.offered).toEqual([]);
    expect(r.pickup).toBe(27); // 20 x 1.35
});

for (const stage of ['NEON_ROOFTOPS', 'CAMPAIGN']) test(`pact flow (${stage}): clearing the W10 Warden offers the gate once (declined at once under automation) and the run moves on`, async ({ page }) => {
    await boot(page, makeUnlockedSave({ selectedBiome: stage }));
    const r = await page.evaluate(async (toWave) => {
        const g = window.__NEON.scene.getScene('Game');
        const calls = [];
        const orig = g.offerPact.bind(g);
        g.offerPact = (w) => { calls.push(w); return orig(w); };
        await eval(toWave)(9); // W10: the stage's Warden
        const warden = !!g.boss;
        for (const e of g.enemies) e.dead = true;
        g.waveBacklog = [];
        for (let i = 0; i < 600 && g.currentWave === 9 && !g.dialogueActive; i++) await window.__step(1);
        return { warden, calls, offered: g.pacts.offered, accepted: g.pacts.accepted.length };
    }, TO_WAVE);
    // The campaign's radio comms hold the next wave: skip them (Tab) like a player would.
    for (let i = 0; i < 5 && await page.evaluate(() => window.__NEON.scene.getScene('Game').dialogueActive); i++) {
        await page.keyboard.press('Tab');
        await page.evaluate(() => window.__step(2));
    }
    r.wave = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        for (let i = 0; i < 600 && g.currentWave === 9; i++) await window.__step(1);
        return g.currentWave;
    });
    expect(r.warden).toBe(true);
    expect(r.calls).toEqual([10]);
    expect(r.offered).toEqual([10]);
    expect(r.accepted).toBe(0);
    expect(r.wave).toBe(10);
});

// ----- Commit 5: bestiary, run summary, Phase 2 audio -----

test('bestiary data: 10 enemies, 11 Wardens, 5 bosses, unique ids, one short tip each, art loaded; module <= 250 LOC', async ({ page }) => {
    const fs = await import('node:fs');
    const loc = fs.readFileSync(new URL('../src/bestiary.js', import.meta.url), 'utf8').split(/\r?\n/).length;
    expect(loc).toBeLessThanOrEqual(250);
    await boot(page);
    const r = await page.evaluate(async () => {
        const b = await import('/src/bestiary.js');
        const g = window.__NEON.scene.getScene('Game');
        const list = b.bestiaryEntries();
        const groups = {};
        for (const e of list) groups[e.group] = (groups[e.group] || 0) + 1;
        return {
            groups, unique: new Set(list.map((e) => e.id)).size === list.length,
            longest: Math.max(...list.map((e) => e.tip.length)), empty: list.filter((e) => !e.tip).length,
            missingArt: list.filter((e) => e.art && !g.textures.exists(e.art)).map((e) => e.id),
            noArt: list.filter((e) => !e.art).map((e) => e.id),
        };
    });
    expect(r.groups).toEqual({ enemy: 10, warden: 11, boss: 5 });
    expect(r.unique).toBe(true);
    expect(r.empty).toBe(0);
    expect(r.longest).toBeLessThanOrEqual(60);
    expect(r.missingArt).toEqual([]);
    expect(r.noArt).toEqual(['SLUM_ENFORCER']); // kit sprite, tinted
});

test('bestiary tab: Records -> 3 shows encountered enemies with sprite, lifetime kills and tip; the rest stay silhouettes', async ({ page }) => {
    await page.addInitScript(() => {
        Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true });
    });
    const save = makeUnlockedSave({
        bestiary: { encountered: ['rusher', 'NEON_SENTINEL', 'DR_VANCE'], killsByEnemyId: { rusher: 12, DR_VANCE: 1 } },
    });
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        localStorage.setItem('neon_katana_schema_version', '3');
        localStorage.setItem('neon_katana_save_v2', v);
    }, JSON.stringify(save));
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').recordsBtn);
    await page.keyboard.press('t');
    await page.keyboard.press('3');
    const r = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        const rec = m.records;
        const texts = rec.body.list.filter((o) => typeof o.text === 'string').map((o) => o.text);
        const row = (id) => rec.bestiary.rows.find((x) => x.entry.id === id);
        const sprite = (id) => row(id).parts.find((o) => o.type === 'Image');
        return {
            tab: rec.tab, count: rec.count.text, rows: rec.bestiary.rows.length, hint: rec.container.list.find((o) => typeof o.text === 'string' && o.text.startsWith('1 /')).text,
            texts, unknown: texts.filter((t) => t === '???').length,
            rusher: { key: sprite('rusher').texture.key, tinted: sprite('rusher').isTinted },
            stalker: { key: sprite('stalker').texture.key, tinted: sprite('stalker').isTinted },
            vance: sprite('DR_VANCE').texture.key,
        };
    });
    expect(r.tab).toBe(2);
    expect(r.count).toBe('3 / 26 FOUND');
    expect(r.rows).toBe(26);
    expect(r.hint).toBe('1 / 2 / 3 or TAB to switch tabs  ·  ESC or click outside to close');
    expect(r.texts).toEqual(expect.arrayContaining([
        'RUSHER', '12 kills', 'Cut it while it winds up: the lunge becomes a parry.',
        'NEON SENTINEL', '0 kills', 'Aimed shots fly straight: deflect them home.',
        'DR. VANCE', '1 kill',
    ]));
    expect(r.unknown).toBe(23);
    expect(r.rusher).toEqual({ key: 'nk-enemy-rusher', tinted: false });
    expect(r.stalker).toEqual({ key: 'nk-enemy-stalker', tinted: true });
    expect(r.vance).toBe('nk-enemy-dr_vance_p1');
    await page.keyboard.press('Tab'); // cycles back to the first tab
    expect(await page.evaluate(() => window.__NEON.scene.getScene('MenuScene').records.tab)).toBe(0);
});

test('shard target: the cheapest locked item a Shard purchase opens; the bar is min(1, shards / cost)', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const rs = await import('/src/runSummary.js');
        const { loadSave } = await import('/src/save.js');
        const { CONFIG } = await import('/src/config.js');
        const base = loadSave();
        const locked = { ...base, unlocks: { characters: ['KAZE'], weapons: ['KATANA'], stages: ['CAMPAIGN'], trails: ['default'] } };
        const cheapestWeapon = CONFIG.WEAPON_ORDER.filter((id) => id !== 'KATANA').map((id) => CONFIG.WEAPONS[id].cost).filter(Boolean).sort((a, b) => a - b)[0];
        const onlyStages = { ...base, unlocks: { ...base.unlocks, stages: ['CAMPAIGN'] } };
        return {
            all: rs.shardTarget(base), allBar: rs.shardProgress(50, base),
            locked: rs.shardTarget(locked), cheapestWeapon,
            half: rs.shardProgress(cheapestWeapon / 2, locked).frac, over: rs.shardProgress(cheapestWeapon * 3, locked).frac,
            stage: rs.shardTarget(onlyStages),
        };
    });
    expect(r.all).toBe(null);           // the fixture save owns everything
    expect(r.allBar).toEqual({ target: null, shards: 50, frac: 1 });
    expect(r.locked.kind).toBe('weapons');
    expect(r.locked.cost).toBe(r.cheapestWeapon);
    expect(r.half).toBeCloseTo(0.5, 9);
    expect(r.over).toBe(1);
    expect(r.stage).toMatchObject({ kind: 'stages', id: 'NEON_ROOFTOPS', cost: 500 });
});

test('run summary on Game Over: wave, time, Perfect Parries, max combo, Shards earned, upgrade icons and the Shard bar', async ({ page }) => {
    const save = makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS', unlocks: { characters: ['KAZE'], weapons: ['KATANA'], stages: ['CAMPAIGN', 'NEON_ROOFTOPS'], trails: ['default'] } });
    await boot(page, save);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { Bullet } = await import('/src/bullet.js');
        const rs = await import('/src/runSummary.js');
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const p = g.player;
        // One real parry.
        p.slashState = 'active';
        p.slashHits = new Set();
        const sr = p.getSlashRect();
        g.bullets.push(new Bullet(g, sr.x + sr.w / 2, sr.y + sr.h / 2, -200, 0, {}));
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        g.maxCombo = 7;
        g.runShards = 75;
        g.shopBought = { edge: 2 };
        g.perks.heavyBlade = true;
        g.checkSynergies();
        g.runTime = 61_000;
        g.player.invincibleUntil = 0;
        g.triggerGameOver();
        for (let i = 0; i < 120 && !ui.runSummaryPanel; i++) await window.__step(1);
        const s = ui.runSummaryPanel;
        const target = rs.shardTarget();
        return {
            values: Object.fromEntries(Object.entries(s.values).map(([k, t]) => [k, t.text])),
            icons: s.icons.map((i) => [i.id, i.label.text]),
            frac: s.frac, target: s.target, expected: target, count: s.count.text, fillW: s.fill.width, w: s.width, banked: g.shards,
        };
    }, WIPE);
    expect(r.values).toEqual({ WAVE: '1', TIME: expect.stringMatching(/^0?1:0[01]/), 'PERFECT PARRIES': '1', 'MAX COMBO': 'x7', 'SHARDS EARNED': '+75' });
    expect(r.icons).toEqual([['edge', 'ED'], ['heavyBlade', 'HB'], ['razorCraft', 'RC']]);
    expect(r.target).toEqual(r.expected);
    expect(r.target.kind).toBe('weapons');
    expect(r.frac).toBeCloseTo(Math.min(1, r.banked / r.target.cost), 9);
    expect(r.count).toBe(`${Math.min(r.banked, r.target.cost)} / ${r.target.cost}`);
    expect(r.fillW).toBeCloseTo(Math.max(1, r.w * r.frac), 6);
});

test('run summary on Victory too', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        g.triggerVictory();
        for (let i = 0; i < 600 && !ui.runSummaryPanel; i++) await window.__step(1);
        return ui.runSummaryPanel ? { wave: ui.runSummaryPanel.values.WAVE.text, target: ui.runSummaryPanel.target } : null;
    });
    expect(r).toEqual({ wave: '1', target: null });
});

test('Phase 2 audio: boss at <= 50% HP runs the music x1.08; back to x1 above it, on defeat, on game over, on restart and quit-to-menu', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (toWave) => {
        const { audio, MUSIC_PHASE2_RATE } = await import('/src/audio.js');
        const g = window.__NEON.scene.getScene('Game');
        const out = { const: MUSIC_PHASE2_RATE };
        await eval(toWave)(4); // W5: the stage boss
        const b = g.boss;
        out.boss = !!b;
        b.hp = b.maxHp * 0.5 + 0.01;
        await window.__step(1);
        out.above = audio.musicRate;
        b.hp = b.maxHp * 0.5;
        await window.__step(1);
        out.half = audio.musicRate;
        b.dead = true;
        await window.__step(1);
        out.defeated = audio.musicRate;
        // The step scheduler: 16th notes at 112 x 1.08 BPM.
        const saved = { ctx: audio.ctx, voices: audio.musicVoices, next: audio.musicNext };
        const times = [];
        audio.ctx = { currentTime: 0 };
        audio.musicVoices = (_s, t) => times.push(t);
        audio.musicNext = 0;
        audio.setMusicRate(MUSIC_PHASE2_RATE);
        audio.scheduleMusic();
        out.step = times[1] - times[0];
        Object.assign(audio, { ctx: saved.ctx, musicNext: saved.next });
        audio.musicVoices = saved.voices;
        // Game over resets it.
        audio.setMusicRate(MUSIC_PHASE2_RATE);
        g.triggerGameOver();
        out.gameOver = audio.musicRate;
        // Restart and quit-to-menu (scene shutdown) reset it.
        audio.setMusicRate(MUSIC_PHASE2_RATE);
        g.scene.restart();
        await window.__step(2);
        out.restart = audio.musicRate;
        audio.setMusicRate(MUSIC_PHASE2_RATE);
        window.__NEON.scene.getScene('Game').quitToMenu();
        await window.__step(2);
        out.quit = audio.musicRate;
        return out;
    }, TO_WAVE);
    expect(r.const).toBe(1.08);
    expect(r.boss).toBe(true);
    expect(r.above).toBe(1);
    expect(r.half).toBe(1.08);
    expect(r.defeated).toBe(1);
    expect(r.step).toBeCloseTo(60 / (112 * 1.08) / 4, 9);
    expect(r.gameOver).toBe(1);
    expect(r.restart).toBe(1);
    expect(r.quit).toBe(1);
});

// ----- Commit 6: Walking Warden hitbox -----

test('Walking Warden (cyber_samurai): hitbox height = the native 64 px sprite, feet aligned; the Chronos Phantom keeps its box', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async (wipe) => {
        eval(wipe);
        const { MAPS } = await import('/src/data/maps.js');
        const { wardenFor } = await import('/src/systems/BiomeWaves.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const mapId = Object.keys(MAPS).find((id) => MAPS[id].biomeWarden && MAPS[id].biomeWarden.base === 'phantom');
        g.spawnBoss(g.wardenOpts(wardenFor({ mapId, cycle: 0 })), 9);
        const marker = g.children.list.filter((o) => o.type === 'Rectangle' && o.depth === 9).pop();
        const markerH = marker ? marker.height : null;
        for (let i = 0; i < 200 && !g.boss; i++) await window.__step(1); // the spawn telegraph
        const w = g.boss;
        const y0 = w.sprite.y;
        for (let i = 0; i < 30; i++) await window.__step(1); // settles on the floor, skin synced
        const frame = w.skin.sprite.frame;
        const out = {
            mapId, kind: w.kind, markerH, spawnBottom: y0 + w.height / 2, groundTop: CONFIG.GROUND_TOP, art: w.skin.sprite.texture.key,
            h: w.height, rectH: w.sprite.height, bodyH: w.sprite.body.height, frameH: frame.height,
            feetGap: Math.abs((w.sprite.body.y + w.sprite.body.height) - (w.skin.sprite.y + frame.height * w.skin.sprite.scaleY * (1 - w.skin.sprite.originY))),
            topGap: Math.abs(w.sprite.body.y - (w.skin.sprite.y - frame.height * w.skin.sprite.scaleY * w.skin.sprite.originY)),
        };
        // The campaign's Chronos Phantom (no Warden def) keeps the 1.3x boss box.
        w.dead = true;
        eval(wipe);
        g.boss = null;
        g.spawnBoss({ kind: 'phantom', name: 'CHRONOS PHANTOM', id: 'CHRONOS_PHANTOM' }, 19);
        for (let i = 0; i < 200 && !g.boss; i++) await window.__step(1);
        out.phantomH = g.boss.height;
        out.expectedPhantomH = Math.round(CONFIG.BOSS_HEIGHT * CONFIG.PHANTOM_SCALE);
        return out;
    }, WIPE);
    expect(r.kind).toBe('phantom');
    expect(r.art).toBe('nk-enemy-cyber_samurai');
    expect(r.frameH).toBe(64);
    expect([r.h, r.rectH, r.bodyH]).toEqual([64, 64, 64]);
    expect(r.markerH).toBe(64);                                  // the spawn marker matches
    expect(Math.abs(r.spawnBottom - (r.groundTop - 1))).toBeLessThanOrEqual(1); // spawned standing on the floor
    expect(r.feetGap).toBeLessThanOrEqual(1);
    expect(r.topGap).toBeLessThanOrEqual(1);
    expect(r.phantomH).toBe(r.expectedPhantomH);
});
