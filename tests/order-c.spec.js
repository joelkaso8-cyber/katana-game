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
