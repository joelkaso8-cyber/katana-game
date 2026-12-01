// Order B, Commit 1b: progress, bestiary and unlock hooks (src/save.js) and their wiring
// in the GameScene. Hooks queue without writing; flush() writes once, synchronously, on
// a wave clear, before the Game Over card, at run end and every 30 s of a run.
import { test, expect } from '@playwright/test';
import { makeUnlockedSave } from './fixtures/save.js';

const RECORD = 'neon_katana_save_v2';

let errors = [];
test.beforeEach(({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

/** Seeds once, boots, waits for a live wave, then switches to the fixed-step clock (__step). */
async function boot(page, save) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        localStorage.setItem('neon_katana_schema_version', '3');
        localStorage.setItem('neon_katana_save_v2', v);
    }, JSON.stringify(save));
    await page.goto('/');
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
        // Jumps to wave index idx in one tick (the old wave never clears).
        window.__toWave = async (idx) => {
            for (const e of g.enemies) { e.dead = true; e.cleanup(); if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); } if (e.aura) e.aura.destroy(); }
            g.enemies = [];
            g.boss = null;
            g.currentWave = idx;
            g.spawnWave(idx);
            for (let i = 0; i < 200 && g.waveState !== 'active'; i++) await window.__step(1);
        };
    });
}

const stage = (page, id) => page.evaluate(([k, s]) => JSON.parse(localStorage.getItem(k)).progress.perStage[s] ?? null, [RECORD, id]);

test('recordWaveClear: no write until flush; bestWave max; boss ids on boss waves, Warden ids on W10, each once; W30 unlocks the next stage', async ({ page }) => {
    await boot(page, makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS', unlocks: { characters: ['KAZE'], weapons: ['KATANA'], stages: ['CAMPAIGN', 'NEON_ROOFTOPS'], trails: ['default'] } }));
    const r = await page.evaluate(async () => {
        const { save, loadSave } = await import('/src/save.js');
        const raw = () => localStorage.getItem('neon_katana_save_v2');
        const before = raw();
        save.recordWaveClear('CAMPAIGN', 5, 'SLUM_ENFORCER');
        save.recordWaveClear('CAMPAIGN', 5, 'SLUM_ENFORCER');      // dedupe
        save.recordWaveClear('CAMPAIGN', 7, 'SLUM_ENFORCER');      // not a boss wave
        save.recordWaveClear('CAMPAIGN', 10, 'NEON_SENTINEL', 'NEON_SENTINEL');
        save.recordWaveClear('CAMPAIGN', 4);                       // lower: bestWave stays
        save.recordWaveClear('BOGUS_STAGE', 30);                   // unknown stage: dropped
        const unchanged = raw() === before;
        const ok = save.flush();
        const mid = loadSave();
        save.recordWaveClear('CAMPAIGN', 30, 'DR_VANCE');
        save.flush();
        const end = loadSave();
        return { unchanged, ok, mid: mid.progress.perStage, end: end.progress.perStage.CAMPAIGN, unlocks: end.unlocks, again: save.flush() };
    });
    expect(r.unchanged).toBe(true);
    expect(r.ok).toBe(true);
    expect(r.mid).toEqual({ CAMPAIGN: { bestWave: 10, bossesDefeated: ['SLUM_ENFORCER'], wardensDefeated: ['NEON_SENTINEL'] } });
    expect(r.end).toEqual({ bestWave: 30, bossesDefeated: ['SLUM_ENFORCER', 'DR_VANCE'], wardensDefeated: ['NEON_SENTINEL'] });
    expect(r.unlocks).toMatchObject({ characters: ['KAZE', 'VEX'], weapons: ['KATANA', 'HEAVY_CLAYMORE'], stages: ['CAMPAIGN', 'NEON_ROOFTOPS'] });
    expect(r.again).toBe(true); // nothing queued: a no-op
});

test('bestiary: a spawn records the encounter, a kill counts; the 30 s flush writes them mid-wave', async ({ page }) => {
    await boot(page, makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' }));
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        g.levelUp = () => { g.pendingLevelUps = 0; }; // level-up cards aren't under test (kill XP opens them from the first kills)
        const read = () => JSON.parse(localStorage.getItem('neon_katana_save_v2')).bestiary;
        const turret = g.spawnEnemy('turret', { x: g.player.sprite.x + 500, y: 600 }, 3, { eliteMod: null });
        const before = read();
        turret.invincibleUntil = 0;
        g.hitEnemy(g.player, turret, turret.hp + 1, { source: 'slash' });
        g.saveFlushMs = 29_990; // the next frame crosses 30 s of run time
        await window.__step(1);
        return { before, after: read(), clock: g.saveFlushMs };
    });
    expect(r.before.encountered).not.toContain('turret');
    expect(r.after.encountered).toContain('turret');
    expect(r.after.encountered).toContain('rusher'); // wave 1's enemies
    expect(r.after.killsByEnemyId.turret).toBe(1);
    expect(r.clock).toBeLessThan(100);
});

test('a W5 boss clear is saved at once: a mid-run reload keeps bestWave 5 and the boss', async ({ page }) => {
    await boot(page, makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' }));
    await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        await window.__toWave(4);
        g.boss.invincibleUntil = 0;
        g.hitEnemy(g.player, g.boss, g.boss.hp + 1, { source: 'slash' });
        for (let i = 0; i < 300 && g.waveState === 'active'; i++) {
            for (let k = 0; k < 5 && g.skillSelectActive; k++) g.chooseSkill(g.skillOffers[0].id);
            await window.__step(1);
        }
    });
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect(await stage(page, 'NEON_ROOFTOPS')).toEqual({ bestWave: 5, bossesDefeated: ['SLUM_ENFORCER'], wardensDefeated: [] });
});

test('dying on W7 after the W5 clear keeps bestWave 5; the death flushes before the Game Over card', async ({ page }) => {
    await boot(page, makeUnlockedSave({ selectedBiome: 'NEON_ROOFTOPS' }));
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        await window.__toWave(4);
        g.boss.invincibleUntil = 0;
        g.hitEnemy(g.player, g.boss, g.boss.hp + 1, { source: 'slash' });
        for (let i = 0; i < 300 && g.waveState === 'active'; i++) {
            for (let k = 0; k < 5 && g.skillSelectActive; k++) g.chooseSkill(g.skillOffers[0].id);
            await window.__step(1);
        }
        await window.__toWave(6);
        // A kill queued in W7, then death: the card must find it already written.
        const e = g.spawnEnemy('rusher', { x: g.player.sprite.x + 400, y: 600 }, 6, { eliteMod: null });
        e.invincibleUntil = 0;
        g.hitEnemy(g.player, e, e.hp + 1, { source: 'slash' });
        const ui = window.__NEON.scene.getScene('UI');
        const show = ui.showGameOver.bind(ui);
        let atCard = null;
        ui.showGameOver = (stats) => { atCard = JSON.parse(localStorage.getItem('neon_katana_save_v2')).bestiary.killsByEnemyId.rusher ?? 0; return show(stats); };
        const killsBefore = JSON.parse(localStorage.getItem('neon_katana_save_v2')).bestiary.killsByEnemyId.rusher ?? 0;
        g.player.invincibleUntil = 0;
        g.player.hp = 0;
        for (let i = 0; i < 10 && !g.gameOver; i++) await window.__step(1);
        return { gameOver: g.gameOver, killsBefore, atCard };
    });
    expect(r.gameOver).toBe(true);
    expect(r.atCard).toBe(r.killsBefore + 1);
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect(await stage(page, 'NEON_ROOFTOPS')).toMatchObject({ bestWave: 5 });
});
