// The 30-wave flow (src/waves.js): tiered scaling, concurrency and shot caps, and the
// readability floors as pure checks; in the live game, the wave lifecycle counts
// (scheduled / spawned / alive), off-bounds re-entry, the wave transition, high-wave
// telegraphs and parries, and the wave-30 GameComplete state. Live checks run on a
// fixed-step clock.
import { test, expect } from '@playwright/test';
import {
    WAVE_TIERS, ONBOARDING, ATTACK_COOLDOWN_FLOOR_MS, TELEGRAPH_FLOOR_MS,
    waveTier, waveDifficulty, waveCooldownMult, waveSpeedMult, waveParams, attackCooldownMs, telegraphMs,
    isWaveComplete, waveRemaining, waveProgressLabel,
} from '../src/waves.js';
import { CONFIG } from '../src/config.js';
import { MAPS, MAP_ORDER } from '../src/data/maps.js';

// ---------------------------------------------------------------- pure (Node)

test('tiers: waves 1-10, 11-20, 21-30; each tier climbs slower; Endless HP keeps rising, speed holds at W30', () => {
    expect(WAVE_TIERS.map((t) => t.lastWave)).toEqual([10, 20, 30]);
    for (let w = 1; w <= 30; w++) expect(waveTier(w), `wave ${w}`).toBe(WAVE_TIERS[Math.floor((w - 1) / 10)]);
    expect(waveTier(45)).toBe(WAVE_TIERS[2]);
    for (let w = 2; w <= 30; w++) {
        expect(waveDifficulty(w) - waveDifficulty(w - 1), `wave ${w}`).toBeCloseTo(waveTier(w).growth, 12);
        expect(waveSpeedMult(w) - waveSpeedMult(w - 1), `wave ${w}`).toBeCloseTo(waveTier(w).speedGrowth, 12);
    }
    const [a, b, c] = WAVE_TIERS;
    expect(a.growth > b.growth && b.growth > c.growth).toBe(true);
    expect(a.speedGrowth > b.speedGrowth && b.speedGrowth > c.speedGrowth).toBe(true);
    expect(waveSpeedMult(10)).toBeCloseTo(1.18, 12);
    expect(waveSpeedMult(20)).toBeCloseTo(1.3, 12);
    expect(waveSpeedMult(30)).toBeCloseTo(1.36, 12);
    expect(waveDifficulty(99)).toBeGreaterThan(waveDifficulty(30));
    expect(waveSpeedMult(99)).toBe(waveSpeedMult(30));
});

test('caps: 6 / 8 / 10 / 12 enemies at once and 8 / 10 / 12 enemy shots by tier', () => {
    for (let w = 1; w <= 30; w++) {
        const p = waveParams(w);
        const tier = Math.floor((w - 1) / 10);
        expect(p.maxConcurrent, `wave ${w}`).toBe(w <= ONBOARDING.lastWave ? ONBOARDING.maxConcurrent : [8, 10, 12][tier]);
        expect(p.maxProjectiles, `wave ${w}`).toBe([8, 10, 12][tier]);
        expect(p.cooldownMult, `wave ${w}`).toBe(waveCooldownMult(w));
    }
});

test('readability floors: cooldowns shrink per tier, never under 400 ms; telegraphs never under 300 ms', () => {
    expect(attackCooldownMs(500, 0.8)).toBe(ATTACK_COOLDOWN_FLOOR_MS);
    expect(attackCooldownMs(200)).toBe(ATTACK_COOLDOWN_FLOOR_MS);
    expect(attackCooldownMs(3000, 0.8)).toBe(2400);
    const cooldowns = [
        CONFIG.RUSHER_RECOVER_MS, CONFIG.GUNNER_RECOVER_MS, CONFIG.DRONE_DIVE_COOLDOWN_MIN, CONFIG.TURRET_FIRE_INTERVAL_MS,
        ...Object.values(CONFIG.ARCHETYPES).map((d) => d.recoverMs).filter(Boolean),
    ];
    for (let w = 1; w <= 30; w++) {
        for (const base of cooldowns) expect(attackCooldownMs(base, waveParams(w).cooldownMult)).toBeGreaterThanOrEqual(ATTACK_COOLDOWN_FLOOR_MS);
    }
    // The turret's wind-up still fits inside its shortest firing interval.
    expect(attackCooldownMs(CONFIG.TURRET_FIRE_INTERVAL_MS, 0.8)).toBeGreaterThan(CONFIG.TURRET_CHARGE_MS);

    // Wind-ups never scale with the wave; every authored one is at or above the floor.
    const telegraphs = [
        CONFIG.RUSHER_TELEGRAPH_MS, CONFIG.GUNNER_TELEGRAPH_MS, CONFIG.DRONE_TELEGRAPH_MS, CONFIG.TURRET_CHARGE_MS,
        CONFIG.BOSS_CHARGE_MS, CONFIG.PHANTOM_TELEGRAPH_MS, CONFIG.VANCE_TELEGRAPH_MS,
        ...Object.values(CONFIG.ARCHETYPES).flatMap((d) => [d.shimmerMs, d.telegraphMs, d.windupMs, d.sightMs]).filter(Boolean),
        ...MAP_ORDER.flatMap((id) => MAPS[id].biomeWarden.attackPattern.map((s) => s.telegraphMs)).filter(Boolean),
    ];
    for (const ms of telegraphs) expect(ms).toBeGreaterThanOrEqual(TELEGRAPH_FLOOR_MS);
    // Scaled ones (Endless Wardens down to x0.6, enraged Dr. Vance) are floored at runtime.
    expect(telegraphMs(300 * 0.6)).toBe(TELEGRAPH_FLOOR_MS);
    expect(telegraphMs(CONFIG.VANCE_TELEGRAPH_MS * CONFIG.VANCE_ENRAGE_TIME_MULT)).toBeGreaterThanOrEqual(TELEGRAPH_FLOOR_MS);
    expect(telegraphMs(450)).toBe(450);
});

test('wave state: complete only when every scheduled enemy has spawned and none is alive; HUD lines', () => {
    const s = (scheduledCount, spawnedCount, aliveWaveEnemies, waveState = 'active') => ({ scheduledCount, spawnedCount, aliveWaveEnemies, waveState });
    expect(isWaveComplete(s(12, 12, 0))).toBe(true);
    expect(isWaveComplete(s(16, 12, 0))).toBe(false); // backlog or telegraphs still to come
    expect(isWaveComplete(s(12, 12, 1))).toBe(false);
    expect(waveRemaining(s(16, 12, 5))).toBe(9);
    expect(waveProgressLabel(s(16, 12, 5))).toBe('ENEMIES LEFT 9 / 16');
    expect(waveProgressLabel(s(16, 0, 0, 'spawning'))).toBe('ENEMIES LEFT 16 / 16');
    expect(waveProgressLabel(s(0, 0, 0, 'spawning'))).toBe('');
    expect(waveProgressLabel(s(16, 16, 0, 'intermission'))).toBe('WAVE CLEARED');
    expect(waveProgressLabel(s(1, 1, 0, 'portal'))).toBe('ENTER THE PORTAL');
    expect(waveProgressLabel(s(1, 1, 0, 'complete'))).toBe('ALL 30 WAVES CLEARED');
});

// ---------------------------------------------------------------- live

const SAVE = (biome) => JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: {
        parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
        shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
    },
    lifetime: { totalParries: 0, peakShards: 0 },
    selectedBiome: biome,
});

let errors = [];
test.describe('live', () => {
    test.beforeEach(({ page }) => {
        errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    });
    test.afterEach(() => expect(errors).toEqual([]));

    /** A run of `biome` (CAMPAIGN skips its intro with Tab), then the fixed-step clock: __step(n). */
    async function boot(page, biome = 'NEON_ROOFTOPS') {
        const values = { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: SAVE(biome) };
        await page.addInitScript((v) => {
            if (sessionStorage.getItem('__seeded')) return;
            sessionStorage.setItem('__seeded', '1');
            for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
        }, values);
        await page.goto('/');
        if (biome === 'CAMPAIGN') {
            await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 15_000 });
            await page.keyboard.press('Tab');
        }
        await page.waitForFunction(() => {
            const g = window.__NEON?.scene?.getScene('Game');
            return !!(g && g.waveState === 'active' && g.enemies.length > 0);
        }, null, { timeout: 15_000 });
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
            window.__kill = () => { for (const e of g.enemies) e.dead = true; };
            // Jumps to wave index `idx` in one tick: the old wave is dropped before it can clear.
            window.__fresh = (idx) => { g.currentWave = idx; g.beginWave(); window.__kill(); g.boss = null; };
            window.__snap = () => ({ state: g.waveState, scheduled: g.scheduledCount, spawned: g.spawnedCount, alive: g.aliveWaveEnemies });
        });
    }

    test('W29: 16 scheduled, 12 at once; the wave holds through the backlog and clears at 16 / 16 / 0', async ({ page }) => {
        await boot(page);
        const r = await page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            const ui = window.__NEON.scene.getScene('UI');
            window.__fresh(28);
            g.spawnQueue(Array(16).fill('rusher'), 28);
            const queued = window.__snap();
            let maxAlive = 0;
            for (let i = 0; i < 120 && g.waveState !== 'active'; i++) await window.__step(1);
            await window.__step(1);
            const live = { ...window.__snap(), hud: ui.waveProgressText.text };
            window.__kill();
            await window.__step(1);
            const held = window.__snap();
            for (let i = 0; i < 120 && g.spawnedCount < 16; i++) { await window.__step(1); maxAlive = Math.max(maxAlive, g.aliveWaveEnemies); }
            const backlogIn = window.__snap();
            window.__kill();
            await window.__step(2);
            return { queued, live, held, backlogIn, maxAlive, end: { ...window.__snap(), hud: ui.waveProgressText.text } };
        });
        expect(r.queued).toEqual({ state: 'spawning', scheduled: 16, spawned: 0, alive: 0 });
        expect(r.live).toEqual({ state: 'active', scheduled: 16, spawned: 12, alive: 12, hud: 'ENEMIES LEFT 16 / 16' });
        expect(r.held).toEqual({ state: 'active', scheduled: 16, spawned: 12, alive: 0 }); // the last 4 still to come
        expect(r.backlogIn).toEqual({ state: 'active', scheduled: 16, spawned: 16, alive: 4 });
        expect(r.maxAlive).toBeLessThanOrEqual(12);
        expect(r.end).toEqual({ state: 'intermission', scheduled: 16, spawned: 16, alive: 0, hud: 'WAVE CLEARED' });
    });

    test('off-bounds enemies re-enter the arena and still count; the wave then clears', async ({ page }) => {
        await boot(page);
        const r = await page.evaluate(async () => {
            const { CONFIG } = await import('/src/config.js');
            const g = window.__NEON.scene.getScene('Game');
            const x = g.player.sprite.x + 500;
            const rusher = g.spawnEnemy('rusher', { x, y: 600 }, 5, { eliteMod: null });
            const drone = g.spawnEnemy('drone', { x, y: CONFIG.DRONE_HOVER_Y }, 5, { eliteMod: null });
            rusher.sprite.body.reset(1200, 900);  // sunk below the floor
            drone.sprite.body.reset(-300, 200);   // knocked off the left edge
            const before = window.__snap();
            await window.__step(1);
            const inside = (e) => e.sprite.x >= 0 && e.sprite.x <= CONFIG.WORLD_WIDTH && e.sprite.y >= 0 && e.sprite.y <= CONFIG.GROUND_TOP;
            const back = { rusher: inside(rusher), drone: inside(drone), alive: !rusher.dead && !drone.dead, counts: window.__snap() };
            window.__kill();
            await window.__step(1);
            return { before, back, end: window.__snap().state };
        });
        expect(r.back).toMatchObject({ rusher: true, drone: true, alive: true });
        expect(r.back.counts).toEqual(r.before);
        expect(r.end).toBe('intermission');
    });

    test('transition: clear -> intermission (enemy shots gone) -> next wave with fresh counts', async ({ page }) => {
        await boot(page);
        const r = await page.evaluate(async () => {
            const { Bullet } = await import('/src/bullet.js');
            const g = window.__NEON.scene.getScene('Game');
            const ui = window.__NEON.scene.getScene('UI');
            const shot = new Bullet(g, g.player.sprite.x + 400, 300, 0, 0, {});
            g.addEnemyShot(shot);
            const states = [g.waveState];
            const note = () => { if (states[states.length - 1] !== g.waveState) states.push(g.waveState); };
            window.__kill();
            await window.__step(2);
            note();
            const cleared = { shotGone: !shot.sprite.active, hud: ui.waveProgressText.text, wave: g.currentWave };
            let frames = 0;
            for (; frames < 600 && !(g.currentWave === 1 && g.waveState === 'active'); frames++) { await window.__step(1); note(); }
            return { states, cleared, frames, next: window.__snap(), wave: g.currentWave };
        });
        expect(r.cleared).toEqual({ shotGone: true, hud: 'WAVE CLEARED', wave: 0 });
        expect(r.states).toEqual(['active', 'intermission', 'spawning', 'active']);
        expect(r.frames).toBeLessThan(600);
        expect(r.wave).toBe(1);
        expect(r.next.state).toBe('active');
        expect(r.next.scheduled).toBeGreaterThan(0);
        expect(r.next.spawned).toBe(r.next.scheduled);
        expect(r.next.alive).toBe(r.next.scheduled);
    });

    test('shot cap: 12 regular enemy shots in flight on W29, 8 on W4; the rest fizzle', async ({ page }) => {
        await boot(page);
        const r = await page.evaluate(async () => {
            const { Bullet } = await import('/src/bullet.js');
            const g = window.__NEON.scene.getScene('Game');
            const hostile = () => g.bullets.filter((b) => !b.deflected && b.sprite.active).length;
            const fire = (n) => { for (let i = 0; i < n; i++) g.addEnemyShot(new Bullet(g, 200 + i * 30, 300, 0, 0, {})); };
            g.currentWave = 28;
            fire(20);
            const w29 = hostile();
            for (const b of g.bullets) b.destroy();
            await window.__step(1);
            g.currentWave = 3;
            fire(20);
            return { w29, w4: hostile() };
        });
        expect(r).toEqual({ w29: 12, w4: 8 });
    });

    test('W30 regulars: full wind-up, band-3 cooldown on the 400 ms floor, and a parry still gets its hit-stop', async ({ page }) => {
        await boot(page);
        const r = await page.evaluate(async () => {
            const { CONFIG } = await import('/src/config.js');
            const { Bullet } = await import('/src/bullet.js');
            const g = window.__NEON.scene.getScene('Game');
            const p = g.player;
            window.__fresh(29);
            const e = g.spawnEnemy('rusher', { x: p.sprite.x + 60, y: p.sprite.y }, 29, { eliteMod: null });
            const seen = {};
            for (let i = 0; i < 300 && !(seen.telegraph && seen.recover); i++) {
                await window.__step(1);
                if (!(e.state in seen)) seen[e.state] = e.stateTimer;
            }
            // Bullet parry on W30: the shot turns around and hit-stop holds DEFLECT_HITSTOP.
            p.slashState = 'active';
            p.slashHits = new Set();
            const sr = p.getSlashRect();
            const shot = new Bullet(g, sr.x + sr.w / 2, sr.y + sr.h / 2, -200, 0, {});
            g.bullets.push(shot);
            g.checkSlashHitsFor(p);
            const hitstopMs = g.timeController.hitstopEndRealTime - performance.now();
            p.slashState = 'idle';
            return {
                telegraph: seen.telegraph, recover: seen.recover, cooldownMult: e.cooldownMult,
                deflected: shot.deflected, hitstopMs, base: { tele: CONFIG.RUSHER_TELEGRAPH_MS, hitstop: CONFIG.DEFLECT_HITSTOP },
            };
        });
        expect(r.cooldownMult).toBeCloseTo(0.675, 9);
        expect(r.telegraph).toBe(r.base.tele);  // never shortened by the wave
        expect(r.recover).toBe(400);            // 500 x 0.675 = 337, held at the floor
        expect(r.deflected).toBe(true);
        expect(r.hitstopMs).toBeCloseTo(r.base.hitstop, 6);
    });

    test('wave 30: Dr. Vance falls -> GameComplete; keys released, nothing advances, R starts a new run', async ({ page }) => {
        await boot(page, 'CAMPAIGN');
        const r = await page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            const ui = window.__NEON.scene.getScene('UI');
            window.__fresh(29);
            g.spawnWave(29);
            for (let i = 0; i < 200 && g.waveState !== 'active'; i++) await window.__step(1);
            const boss = g.boss && g.boss.kind;
            const held = Object.values(g.player.keys)[0];
            held.isDown = true;
            g.boss.invincibleUntil = 0;
            g.hitEnemy(g.player, g.boss, g.boss.hp + 1, { source: 'slash' });
            const at = window.__snap();
            await window.__step(600);
            return {
                boss, victory: g.victory, held: held.isDown, at, after: window.__snap(), wave: g.currentWave,
                hud: ui.waveProgressText.text, runId: g.runId,
            };
        });
        expect(r.boss).toBe('vance');
        expect(r.victory).toBe(true);
        expect(r.held).toBe(false);
        expect(r.at.state).toBe('complete');
        expect(r.after).toEqual(r.at); // 10 s later: still complete, nothing spawned
        expect(r.wave).toBe(29);
        expect(r.hud).toBe('ALL 30 WAVES CLEARED');
        // R on the end card is not swallowed: a fresh run starts.
        await page.keyboard.press('r');
        await page.evaluate(() => window.__step(30));
        expect(await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            return { runId: g.runId, victory: g.victory, state: g.waveState };
        })).toMatchObject({ runId: r.runId + 1, victory: false });
    });
});
