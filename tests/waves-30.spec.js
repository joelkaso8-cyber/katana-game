// Order S: the 30-wave stage structure (src/waves.js), the run seed (src/runState.js),
// string seeds for createRng, onboarding waves 1-4, boss cadence and minion caps,
// and the post-boss heal. Pure checks run in Node; live checks on the fixed-step clock.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import {
    WAVE_COUNT, BOSS_WAVES, W10_WARDEN_WAVE, DIFFICULTY_GROWTH, BASE_DIFFICULTY, POST_BOSS_HEAL_FRACTION,
    POST_BOSS_HEAL_WAVES, ONBOARDING, BOSS_MINION_CAPS, ENEMY_WEIGHTS, W30_REUSE_HP_MULT, CAMPAIGN_BOSSES,
    CAMPAIGN_STAGE_ID, WARDEN_MAP, waveDifficulty, waveKind, waveParams, budgetCost, fitQueue, bossCadence,
    buildCadence, bossHpMult, campaignBossFor,
} from '../src/waves.js';
import { RunState, RUN_MODES, startNewRun, discardRun, ensureRunSeed } from '../src/runState.js';
import { createRng, stringToSeed } from '../src/systems/Rng.js';
import { MAP_ORDER, MAPS } from '../src/data/maps.js';
import { CONFIG } from '../src/config.js';

// ---------------------------------------------------------------- pure (Node)

test('shared constants: 30 waves, bosses on 5/15/20/25/30, the Warden on 10, growth 0.09, heal 0.15', () => {
    expect(WAVE_COUNT).toBe(30);
    expect(CONFIG.WAVES).toHaveLength(WAVE_COUNT);
    expect(BOSS_WAVES).toEqual([5, 15, 20, 25, 30]);
    expect(W10_WARDEN_WAVE).toBe(10);
    expect(DIFFICULTY_GROWTH).toBe(0.09);
    expect(BASE_DIFFICULTY).toBe(1);
    expect(POST_BOSS_HEAL_FRACTION).toBe(0.15);
    expect(POST_BOSS_HEAL_WAVES).toEqual([5, 15, 20, 25]);
    expect(ENEMY_WEIGHTS).toEqual({ grunt: 1, elite: 3, warden: 8 });
    const kinds = Array.from({ length: WAVE_COUNT }, (_, i) => waveKind(i + 1));
    expect(kinds.filter((k) => k === 'boss')).toHaveLength(5);
    expect(kinds.indexOf('warden')).toBe(9);
    expect(kinds.filter((k) => k === 'fight')).toHaveLength(24);
});

test('waveDifficulty(wave): +0.09 per wave through W10, then +0.06 to W20 and +0.03 to W30', () => {
    expect(waveDifficulty(1)).toBe(1);
    expect(waveDifficulty(2)).toBeCloseTo(1.09, 12);
    for (let w = 1; w <= 10; w++) expect(waveDifficulty(w)).toBeCloseTo(BASE_DIFFICULTY * (1 + DIFFICULTY_GROWTH * (w - 1)), 12);
    expect(waveDifficulty(11)).toBeCloseTo(1.87, 12);
    expect(waveDifficulty(20)).toBeCloseTo(2.41, 12);
    expect(waveDifficulty(30)).toBeCloseTo(2.71, 12);
    expect(waveParams(17).difficulty).toBe(waveDifficulty(17));
});

test('onboarding waves 1-4: hpScale 1, budget 8, 6 at once, 1 Elite, no swarm; wave 5+ on its tier caps', () => {
    expect(ONBOARDING).toMatchObject({ lastWave: 4, hpScale: 1, enemyBudget: 8, maxConcurrent: 6, maxElites: 1, swarmEvents: false });
    for (let w = 1; w <= 4; w++) {
        expect(waveParams(w)).toMatchObject({ onboarding: true, hpScale: 1, enemyBudget: 8, maxConcurrent: 6, maxElites: 1, swarmEvents: false });
        expect(waveParams(w).intermissionMs).toBeLessThan(CONFIG.WAVE_INTERMISSION_MS); // snappy cadence
    }
    expect(waveParams(5)).toMatchObject({ onboarding: false, hpScale: 1, enemyBudget: null, maxConcurrent: 8, maxElites: null, swarmEvents: true, intermissionMs: null });
    // Budget: grunts cost 1, Elites 3. Nine grunts on wave 2 trim to 6 (+ room for its one Elite = 8).
    expect(budgetCost(6, 1)).toBe(8);
    const q = fitQueue(Array(9).fill('rusher'), 2);
    expect(q).toHaveLength(6);
    expect(fitQueue(['swarm', 'rusher', 'swarm'], 3)).toEqual(['drone', 'rusher', 'drone']);
    expect(fitQueue(['swarm', 'rusher'], 6)).toEqual(['swarm', 'rusher']); // swarms return after onboarding
    // The authored campaign waves 1-4 already fit the budget.
    for (let w = 1; w <= 4; w++) {
        const d = CONFIG.WAVES[w - 1];
        const n = (d.rushers ?? 0) + (d.gunners ?? 0) + (d.drones ?? 0) + (d.turrets ?? 0);
        expect(budgetCost(n, Math.min(n, 1)), `wave ${w}`).toBeLessThanOrEqual(ONBOARDING.enemyBudget);
    }
});

test('bossCadence: every stage maps 5/10/15/20/25/30; W10 is a Warden, the rest five unique campaign bosses', () => {
    expect(Object.keys(bossCadence).sort()).toEqual([CAMPAIGN_STAGE_ID, ...MAP_ORDER].sort());
    for (const [stage, cadence] of Object.entries(bossCadence)) {
        expect(Object.keys(cadence).map(Number).sort((a, b) => a - b), stage).toEqual([5, 10, 15, 20, 25, 30]);
        expect(WARDEN_MAP[cadence[10]], `${stage} W10`).toBeTruthy();
        const bosses = BOSS_WAVES.map((w) => cadence[w]);
        for (const id of bosses) expect(CAMPAIGN_BOSSES[id], `${stage} ${id}`).toBeTruthy();
        expect(new Set(bosses).size, stage).toBe(5);
        expect(bosses).not.toContain(cadence[10]); // the milestone is distinct from the campaign bosses
        expect(bossHpMult(stage, 30)).toBe(1);     // five unique: no W30 reuse
    }
    expect(bossCadence.CAMPAIGN).toEqual({ 5: 'SLUM_ENFORCER', 10: 'NEON_SENTINEL', 15: 'VAULT_GUARDIAN', 20: 'CHRONOS_PHANTOM', 25: 'WARDEN_PRIME', 30: 'DR_VANCE' });
    for (const id of MAP_ORDER) expect(bossCadence[id][10]).toBe(MAPS[id].biomeWarden.id);
    // CONFIG.WAVES is built from the cadence.
    for (const w of BOSS_WAVES) expect(CONFIG.WAVES[w - 1].boss.id).toBe(bossCadence.CAMPAIGN[w]);
    expect(CONFIG.WAVES[9].boss).toEqual({ id: 'NEON_SENTINEL', warden: 'NEON_SENTINEL' });
    expect(campaignBossFor('CAMPAIGN', 10)).toBeNull();
    expect(campaignBossFor('CAMPAIGN', 7)).toBeNull();
});

test('W30 fallback: a stage with fewer than 5 campaign bosses reuses its W20 boss at 1.5x HP (documented)', () => {
    const four = buildCadence(['A', 'B', 'C', 'D'], 'WARDEN');
    expect(four).toEqual({ 5: 'A', 10: 'WARDEN', 15: 'B', 20: 'C', 25: 'D', 30: 'C' });
    expect(W30_REUSE_HP_MULT).toBe(1.5);
    expect(bossHpMult('X', 30, four)).toBe(1.5);
    expect(bossHpMult('X', 20, four)).toBe(1);
    const three = buildCadence(['A', 'B', 'C'], 'WARDEN');
    expect(three[30]).toBe(three[20]);
    expect(buildCadence(['A', 'B', 'C', 'D', 'E'], 'W')).toEqual({ 5: 'A', 10: 'W', 15: 'B', 20: 'C', 25: 'D', 30: 'E' });
    const src = readFileSync(new URL('../src/waves.js', import.meta.url), 'utf8');
    expect(src).toMatch(/fewer than BOSS_WAVES\.length unique bosses fills W30 by reusing its W20 boss/);
});

test('boss-minion caps: W5 0, W15 4, W20 0, W25 6, W30 8; no minions on fights or the Warden', () => {
    expect(BOSS_MINION_CAPS).toEqual({ 5: 0, 15: 4, 20: 0, 25: 6, 30: 8 });
    expect(BOSS_WAVES.map((w) => waveParams(w).minionCap)).toEqual([0, 4, 0, 6, 8]);
    expect(waveParams(10).minionCap).toBe(0);
    expect(waveParams(12).minionCap).toBe(0);
});

test('createRng accepts string seeds; RunState starts in campaign mode with no seed', () => {
    const a = createRng('2026-12-01');
    const b = createRng('2026-12-01');
    const seqA = Array.from({ length: 5 }, a);
    expect(Array.from({ length: 5 }, b)).toEqual(seqA);
    expect(Array.from({ length: 5 }, createRng(stringToSeed('2026-12-01')))).toEqual(seqA);
    expect(Array.from({ length: 5 }, createRng('2026-12-02'))).not.toEqual(seqA);
    expect(stringToSeed('abc')).toBe(stringToSeed('abc'));
    expect(Number.isInteger(stringToSeed('abc')) && stringToSeed('abc') >= 0).toBe(true);
    expect(Array.from({ length: 3 }, createRng(7))).toEqual(Array.from({ length: 3 }, createRng(7))); // numbers still work

    expect(RUN_MODES).toEqual(['campaign', 'endless', 'bossRush', 'daily', 'dojo']);
    expect(RunState.mode).toBe('campaign');
    expect(RunState.runSeed).toBeNull();
    expect(startNewRun(1764547200123)).toBe(1764547200123 >>> 0);
    expect(RunState.runSeed).toBe(1764547200123 >>> 0);
    expect(ensureRunSeed()).toBe(1764547200123 >>> 0);
    discardRun();
    expect(RunState.runSeed).toBeNull();
    expect(typeof ensureRunSeed()).toBe('number');
    discardRun();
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

    async function boot(page, biome = 'NEON_ROOFTOPS') {
        const values = { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: SAVE(biome) };
        await page.addInitScript((v) => {
            if (sessionStorage.getItem('__seeded')) return;
            sessionStorage.setItem('__seeded', '1');
            for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
        }, values);
        await page.goto('/');
        await page.waitForFunction(() => {
            const g = window.__NEON?.scene?.getScene('Game');
            return !!(g && g.waveState === 'active' && g.enemies.length > 0);
        }, null, { timeout: 15_000 });
    }

    /** Fixed-step clock: window.__step(n) advances n 60 Hz frames. */
    async function fixedStep(page) {
        await page.evaluate(() => {
            const game = window.__NEON;
            game.loop.sleep();
            const DT = 1000 / 60;
            let now = performance.now();
            Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
            let t = game.loop.time;
            window.__step = async (n = 1, dt = DT) => {
                for (let i = 0; i < n; i++) { now += dt; t += dt; game.step(t, dt); await Promise.resolve(); }
            };
            const g = game.scene.getScene('Game');
            g.props.clear();
            g.player.invincibleUntil = 1e15;
        });
    }

    /** Clears the wave silently and spawns wave `index` (0-based), stepping until it is live. */
    async function toWave(page, index) {
        await page.evaluate(async (idx) => {
            const g = window.__NEON.scene.getScene('Game');
            for (const e of g.enemies) {
                e.dead = true;
                e.cleanup();
                if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); }
                if (e.aura) e.aura.destroy();
            }
            g.enemies = [];
            g.boss = null;
            g.waveBacklog = [];
            g.currentWave = idx;
            g.spawnWave(idx);
            for (let i = 0; i < 200 && g.waveState !== 'active'; i++) await window.__step(1);
        }, index);
    }

    test('runSeed: a number from the clock, kept by an R restart, discarded on quit-to-menu', async ({ page }) => {
        await boot(page);
        const first = await page.evaluate(async () => {
            const { RunState } = await import('/src/runState.js');
            const g = window.__NEON.scene.getScene('Game');
            return { seed: g.runSeed, state: RunState.runSeed, runId: g.runId, mode: g.runMode };
        });
        expect(first.seed).toBe(first.state);
        expect(Number.isInteger(first.seed) && first.seed >= 0 && first.seed < 2 ** 32).toBe(true);
        expect(first.mode).toBe('campaign');
        await page.keyboard.press('r');
        await page.waitForFunction((id) => {
            const g = window.__NEON.scene.getScene('Game');
            return g.runId > id && g.waveState === 'active';
        }, first.runId, { timeout: 10_000 });
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').runSeed)).toBe(first.seed);
        const quit = await page.evaluate(async () => {
            const { RunState } = await import('/src/runState.js');
            window.__NEON.scene.getScene('Game').quitToMenu();
            return RunState.runSeed;
        });
        expect(quit).toBeNull();
        // Under automation the menu starts a new run at once: a new seed.
        await page.waitForFunction(() => {
            const g = window.__NEON.scene.getScene('Game');
            return window.__NEON.scene.isActive('Game') && g.waveState === 'active' && typeof g.runSeed === 'number';
        }, null, { timeout: 10_000 });
    });

    test('onboarding live: HP x1.75 (rounded up), one Elite at most, waves 1-4 fit the budget', async ({ page }) => {
        await boot(page);
        await fixedStep(page);
        const r = await page.evaluate(async () => {
            const { CONFIG } = await import('/src/config.js');
            const g = window.__NEON.scene.getScene('Game');
            const x = g.player.sprite.x + 600;
            const y = g.player.sprite.y;
            const turret1 = g.spawnEnemy('turret', { x, y }, 0, { eliteMod: null }).hp;
            const turret6 = g.spawnEnemy('turret', { x, y }, 5, { eliteMod: null }).hp;
            // Wave 4 with every roll an Elite: only one becomes one.
            const before = new Set(g.enemies);
            g.eliteChance = () => 1;
            g.spawnQueue(['rusher', 'rusher', 'rusher', 'gunner'], 3);
            for (let i = 0; i < 60 && g.spawnsPending > 0; i++) await window.__step(1);
            const w4 = g.enemies.filter((e) => !before.has(e));
            return { turret1, turret6, base: CONFIG.TURRET_HP, spawned: w4.length, elites: w4.filter((e) => e.elite).length, dmg: g.waveDamageMult };
        });
        expect(r.turret1).toBe(Math.ceil(r.base * 1.75));          // 6 -> 11
        expect(r.turret6).toBe(Math.ceil(r.base * (1 + 0.09 * 5) * 1.75)); // wave 6: 6 x 1.45 x 1.75 -> 16
        expect(r.spawned).toBe(4);
        expect(r.elites).toBe(1);
        expect(r.dmg).toBeCloseTo(1.25 * 1.045, 9); // waveDamageMult(4)
    });

    test('boss minions: W15 brings at most 4, staggered; W20 none; caps 6 and 8 on W25 and W30', async ({ page }) => {
        await boot(page);
        await fixedStep(page);
        await toWave(page, 14);
        const w15 = await page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            g.boss.invincibleUntil = 1e15;
            const minions = () => g.enemies.filter((e) => e.bossMinion && !e.dead).length;
            await window.__step(120);                 // 2 s: before the first stagger
            const early = minions();
            let max = 0;
            for (let i = 0; i < 1500; i++) { await window.__step(1); max = Math.max(max, minions()); }
            return { name: g.boss.name, cap: g.minionCap, early, max, now: minions() };
        });
        expect(w15).toMatchObject({ name: 'VAULT GUARDIAN', cap: 4, early: 0, max: 4, now: 4 });
        await toWave(page, 19);
        const w20 = await page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            g.boss.invincibleUntil = 1e15;
            await window.__step(600);
            return { name: g.boss.name, cap: g.minionCap, minions: g.enemies.filter((e) => e.bossMinion).length };
        });
        expect(w20).toEqual({ name: 'CHRONOS PHANTOM', cap: 0, minions: 0 });
        await toWave(page, 24);
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').minionCap)).toBe(6);
        await toWave(page, 29);
        expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').minionCap)).toBe(8);
    });

    /** Kills the boss of wave `idx` at 10 HP and steps until the wave clears. */
    async function killBossAndClear(page, idx) {
        await toWave(page, idx);
        return page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            const p = g.player;
            p.hp = 10;
            g.boss.invincibleUntil = 0;
            g.hitEnemy(p, g.boss, g.boss.hp + 1, { source: 'slash' });
            for (let i = 0; i < 300 && g.waveState === 'active'; i++) {
                for (let k = 0; k < 5 && g.skillSelectActive; k++) g.chooseSkill(g.skillOffers[0].id);
                await window.__step(1);
            }
            return { hp: p.hp, maxHp: p.maxHp, state: g.waveState };
        });
    }

    test('post-boss heal: clearing the W5 boss heals 15% of max HP', async ({ page }) => {
        await boot(page);
        await fixedStep(page);
        const w5 = await killBossAndClear(page, 4);
        expect(w5.state).not.toBe('active');
        expect(w5.hp).toBe(10 + Math.round(w5.maxHp * 0.15));
    });

    test('post-boss heal: the W10 Warden milestone gives none', async ({ page }) => {
        await boot(page);
        await fixedStep(page);
        const w10 = await killBossAndClear(page, 9);
        expect(w10.state).not.toBe('active');
        expect(w10.hp).toBe(10);
    });
});
