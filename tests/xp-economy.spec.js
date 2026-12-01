// Order B, Commit 2: kill-only XP by tier and the level cost curve (src/xp.js), the
// tune-xp gate (scripts/tune-xp.js), and no XP from wave clears or idle time in a run.
import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { XP_BY_TIER, XP_LEVEL_CAP, XP_BASE_COST, xpTier, levelCost, xpToReach, levelForXp } from '../src/xp.js';
import { makeUnlockedSave } from './fixtures/save.js';

test('XP by tier: grunt 1, elite 4, warden 15, boss 25', () => {
    expect(XP_BY_TIER).toEqual({ grunt: 1, elite: 4, warden: 15, boss: 25 });
    expect(xpTier({ type: 'rusher' })).toBe('grunt');
    expect(xpTier({ type: 'brute' })).toBe('grunt');
    expect(xpTier({ type: 'gunner', elite: true })).toBe('elite');
    expect(xpTier({ type: 'boss', isWarden: true })).toBe('warden');
    expect(xpTier({ type: 'boss' })).toBe('boss');
});

test('level cost = round(base x 1.35^(L - 1)), at least 1; capped at level 20', () => {
    for (let l = 1; l < XP_LEVEL_CAP; l++) {
        expect(levelCost(l), `level ${l}`).toBe(Math.max(1, Math.round(XP_BASE_COST * Math.pow(1.35, l - 1))));
        expect(xpToReach(l + 1) - xpToReach(l)).toBe(levelCost(l));
    }
    expect(xpToReach(1)).toBe(0);
    expect(xpToReach(XP_LEVEL_CAP + 5)).toBe(xpToReach(XP_LEVEL_CAP)); // nothing past the cap
    expect(levelForXp(0)).toBe(1);
    expect(levelForXp(1e9)).toBe(XP_LEVEL_CAP);
});

test('tune-xp: W1-20 XP at a beginner pace lands in [0.85, 0.90] of the cost to the cap (exit 0)', () => {
    const out = execFileSync(process.execPath, ['scripts/tune-xp.js'], { encoding: 'utf8' });
    const ratio = Number(out.match(/ratio ([\d.]+)/)[1]);
    expect(ratio).toBeGreaterThanOrEqual(0.85);
    expect(ratio).toBeLessThanOrEqual(0.9);
    expect(out).toContain('OK');
});

test('in a run: kills pay their tier; a wave clear and idle time pay nothing; the cap stops level-ups', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript((save) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        localStorage.setItem('neon_katana_schema_version', '3');
        localStorage.setItem('neon_katana_save_v2', save);
    }, JSON.stringify(makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' })));
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 15_000 });
    const r = await page.evaluate(async () => {
        const game = window.__NEON;
        game.loop.sleep();
        const DT = 1000 / 60;
        let now = performance.now();
        Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
        let t = game.loop.time;
        const step = async (n) => { for (let i = 0; i < n; i++) { now += DT; t += DT; game.step(t, DT); await Promise.resolve(); } };
        const g = game.scene.getScene('Game');
        g.player.invincibleUntil = 1e15;
        g.props.clear();
        g.levelUp = () => {}; // keep the cards out of the way; levels are still counted
        const x = g.player.sprite.x + 500;
        const gain = (enemy) => {
            const before = g.xp;
            enemy.invincibleUntil = 0;
            g.hitEnemy(g.player, enemy, enemy.hp + 1, { source: 'slash' });
            return g.xp - before;
        };
        const grunt = gain(g.spawnEnemy('rusher', { x, y: 600 }, 2, { eliteMod: null }));
        const elite = gain(g.spawnEnemy('rusher', { x, y: 600 }, 6, { eliteMod: 'swift' }));
        for (const e of g.enemies) e.invincibleUntil = 1e15; // wave 1 stays alive: nobody is killed
        const idleBefore = g.xp;
        await step(600); // 10 s of play
        const idle = g.xp - idleBefore;
        // A wave clear: every enemy removed without a kill.
        const clearBefore = g.xp;
        for (const e of g.enemies) e.dead = true;
        await step(2);
        const clear = { state: g.waveState, xp: g.xp - clearBefore };
        // The cap: a huge XP gain stops at level 20.
        g.gainXp(1e6);
        return { grunt, elite, idle, clear, level: g.level, next: g.xpForNextLevel() };
    });
    expect(r.grunt).toBe(1);
    expect(r.elite).toBe(4);
    expect(r.idle).toBe(0);
    expect(r.clear).toEqual({ state: 'intermission', xp: 0 });
    expect(r.level).toBe(20);
    expect(r.next).toBe(Infinity);
    expect(errors).toEqual([]);
});

test('Warden and boss kills pay 15 and 25', async ({ page }) => {
    await page.addInitScript((save) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        localStorage.setItem('neon_katana_schema_version', '3');
        localStorage.setItem('neon_katana_save_v2', save);
    }, JSON.stringify(makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' })));
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 15_000 });
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 1e15;
        g.levelUp = () => {};
        const waitBoss = async () => { for (let i = 0; i < 200 && !(g.boss && !g.boss.dead); i++) await new Promise((res) => setTimeout(res, 16)); return g.boss; };
        const kill = (b) => { const before = g.xp; b.invincibleUntil = 0; g.hitEnemy(g.player, b, b.hp + 1, { source: 'slash' }); return g.xp - before; };
        const reset = (idx) => {
            for (const e of g.enemies) { e.dead = true; }
            g.boss = null;
            g.currentWave = idx;
            g.spawnWave(idx);
        };
        reset(9);
        const warden = kill(await waitBoss());
        reset(4);
        const boss = kill(await waitBoss());
        return { warden, boss };
    });
    expect(r).toEqual({ warden: 15, boss: 25 });
});
