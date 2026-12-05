// Main-game expansion (adapted to the side-view game): seeded run RNG and the Daily
// Run, the retention layer (Data-Cache tiers, Game Over recap + CLOSEST CALL + NEXT
// UNLOCK, hero Mastery, Assist), the F ability binding, wave scaling, Elite
// modifiers and the Splitter. Pure modules are tested in Node; the rest in a live run
// on the fixed-step clock, like cyber-arena.spec.js.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import {
    CACHE_TIERS, rollCacheTier, closestCall, deflectAccuracy, buildRecapLines, buildRetentionLine, ALL_UNLOCKED_LINE,
    dayId, addDailyEntry, heroMasteryRank, sanitizeAssist, assistActive, parryWindowBonus, ASSIST_DEFAULTS,
} from '../src/retention.js';
import { createRng, seedGameRng, rand, shuffle } from '../src/systems/Rng.js';
import { CHARACTERS } from '../src/data/characters.js';

// ---------------------------------------------------------------- pure (Node)

test('O. Data-Cache tiers: weights sum to 1, every roll lands in a tier, the last tier catches the rest', () => {
    const sum = CACHE_TIERS.reduce((a, t) => a + t.weight, 0);
    expect(Math.abs(sum - 1)).toBeLessThan(1e-9);
    const at = (r) => rollCacheTier(() => r).id;
    expect([at(0), at(0.6999), at(0.7), at(0.9199), at(0.92), at(0.99), at(0.9999999), at(1)])
        .toEqual(['common', 'common', 'rare', 'rare', 'epic', 'legendary', 'legendary', 'legendary']);
    expect(new Set(CACHE_TIERS.map((t) => t.flashColor)).size).toBe(4);
    // Seeded: the same seed rolls the same tiers.
    const rolls = (seed) => { const r = createRng(seed); return Array.from({ length: 50 }, () => rollCacheTier(r).id); };
    expect(rolls(1234)).toEqual(rolls(1234));
    // Roughly the right mix over many rolls.
    const r = createRng(7);
    const n = { common: 0, rare: 0, epic: 0, legendary: 0 };
    for (let i = 0; i < 20000; i++) n[rollCacheTier(r).id]++;
    expect(n.common / 20000).toBeGreaterThan(0.67);
    expect(n.legendary).toBeGreaterThan(0);
});

test('P. recap lines, deflect accuracy and the CLOSEST CALL pick', () => {
    expect(deflectAccuracy(3, 1)).toBe(75);
    expect(deflectAccuracy(0, 0)).toBe(0);
    expect(closestCall({ wave: 8, bestWave: 9 })).toBe('CLOSEST CALL: 1 WAVE SHORT OF YOUR BEST (9)');
    expect(closestCall({ wave: 7, bestWave: 9 })).toContain('2 WAVES SHORT');
    expect(closestCall({ wave: 3, bestWave: 9, minHpFrac: 0.12 })).toBe('CLOSEST CALL: SURVIVED ON 12% HP');
    expect(closestCall({ wave: 3, bestWave: 0, minHpFrac: 0.8 })).toContain('CLEAN RUN');
    const lines = buildRecapLines({ wave: 6, kills: 40, maxCombo: 12, parries: 4, hitsTaken: 4, damageDealt: 123.4, minHpFrac: 0.2, bestWave: 0 });
    expect(lines).toEqual([
        'WAVES 6  ·  KILLS 40  ·  BEST COMBO x12',
        'DEFLECT 50%  ·  DAMAGE DEALT 123',
        'CLOSEST CALL: SURVIVED ON 20% HP',
    ]);
    // Assist is noted neutrally, never hidden.
    expect(buildRecapLines({ wave: 1, kills: 0, maxCombo: 0, parries: 0, hitsTaken: 0, damageDealt: 0, assistUsed: true })[3]).toMatch(/^ASSIST ON/);
});

test('I. NEXT UNLOCK: the cheapest unowned weapon or upgrade level, weapons win ties, then the maxed line', () => {
    const weapons = [{ name: 'CLAYMORE', cost: 150, owned: false }, { name: 'KATANA', cost: 0, owned: true }];
    const upgrades = [{ name: 'MAX HP', cost: 50, level: 1, max: 5 }, { name: 'DMG', cost: 150, level: 0, max: 5 }];
    expect(buildRetentionLine({ shards: 30, weapons, upgrades })).toBe('NEXT UNLOCK: MAX HP — 30/50 SHARDS');
    expect(buildRetentionLine({ shards: 30, weapons, upgrades: [upgrades[1]] })).toBe('NEXT UNLOCK: CLAYMORE — 30/150 SHARDS');
    const maxed = upgrades.map((u) => ({ ...u, level: 5 }));
    expect(buildRetentionLine({ shards: 999, weapons: [{ ...weapons[0], owned: true }], upgrades: maxed })).toBe(ALL_UNLOCKED_LINE);
});

test('Q. Daily seed: YYYYMMDD, per-day top-5 board, assist runs never enter', () => {
    expect(dayId(new Date(2026, 10, 30))).toBe(20261130);
    let board = [{ day: 20261129, wave: 30, kills: 1, timeMs: 1 }]; // yesterday drops off
    for (const [wave, kills] of [[3, 5], [7, 1], [7, 9], [2, 0], [9, 9], [4, 4]]) {
        board = addDailyEntry(board, { day: 20261130, wave, kills, timeMs: 1000 });
    }
    expect(board.map((e) => [e.wave, e.kills])).toEqual([[9, 9], [7, 9], [7, 1], [4, 4], [3, 5]]);
    expect(addDailyEntry(board, { day: 20261130, wave: 99, kills: 0, timeMs: 0, assistUsed: true })).toEqual(board);
    // The same seed replays the same rolls on the main-game stream.
    const sample = (seed) => { seedGameRng(seed); return [rand(), rand(), shuffle([1, 2, 3, 4, 5, 6])]; };
    expect(sample(20261130)).toEqual(sample(20261130));
    expect(sample(20261130)).not.toEqual(sample(20261201));
});

test('R. hero Mastery ranks: waves 5 / 8 / 11 / 14, a no-hit run one rank higher', () => {
    expect([4, 5, 8, 11, 14, 30].map((w) => heroMasteryRank(w))).toEqual([0, 1, 2, 3, 4, 4]);
    expect(heroMasteryRank(14, true)).toBe(5);
    expect(heroMasteryRank(5, true)).toBe(2);
    expect(heroMasteryRank(4, true)).toBe(0);
});

test('S. Assist settings: validated ranges, flagged when changed, Nyx +40 stacks to +120', () => {
    expect(sanitizeAssist(null)).toEqual(ASSIST_DEFAULTS);
    expect(sanitizeAssist({ parryWindowDeltaMs: -100, damageTakenMult: 0.6, autoAimStrength: 2 }))
        .toEqual({ parryWindowDeltaMs: -40, damageTakenMult: 1, autoAimStrength: 1 });
    expect(sanitizeAssist({ parryWindowDeltaMs: 200, damageTakenMult: 0.5, autoAimStrength: 'x' }))
        .toEqual({ parryWindowDeltaMs: 80, damageTakenMult: 0.5, autoAimStrength: 0 });
    expect(assistActive(ASSIST_DEFAULTS)).toBe(false);
    expect(assistActive({ ...ASSIST_DEFAULTS, autoAimStrength: 0.25 })).toBe(true);
    expect(CHARACTERS.NYX.parryWindowBonusMs).toBe(40);
    expect(parryWindowBonus(CHARACTERS.NYX.parryWindowBonusMs, { parryWindowDeltaMs: 80 })).toBe(120);
    expect(parryWindowBonus(undefined, { parryWindowDeltaMs: -40 })).toBe(-40);
});

test('N. no Math.random in main-game gameplay code (sound and cosmetic VFX excepted)', () => {
    const files = [
        'src/scenes/game.js', 'src/enemy.js', 'src/player.js', 'src/archetypes.js', 'src/perks.js', 'src/skills.js',
        'src/hazards.js', 'src/arena.js', 'src/props.js', 'src/wardens.js', 'src/retention.js', 'src/biomeHazards.js',
    ];
    for (const f of files) expect(fs.readFileSync(f, 'utf8'), f).not.toMatch(/Math\.random\(|Date\.now\(|setTimeout\(/);
});

// ---------------------------------------------------------------- live run (browser)

const INTRO_SEEN = 'neon_katana_intro_seen';
const SAVE = (extra = {}) => JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: {
        parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
        shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
    },
    lifetime: { totalParries: 0, peakShards: 0 },
    ...extra,
});

async function startRun(page, extra = {}) {
    // A biome run: no story intro, wave 1 starts at once.
    const values = { [INTRO_SEEN]: '1', neon_katana_schema_version: '2', neon_katana_save_v2: SAVE({ selectedBiome: 'CYBER_CITY', ...extra }) };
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
        for (const e of g.enemies) { e.state = 'recover'; e.stateTimer = 1e9; }
    });
}
const step = (page, n = 1) => page.evaluate((k) => window.__step(k), n);

test('E. BINDINGS from the real input module: ability on Q / F, Y, ABILITY; E is unbound; F casts', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { BINDINGS } = await import('/src/player.js');
        const p = window.__NEON.scene.getScene('Game').player;
        return { b: JSON.parse(JSON.stringify(BINDINGS)), hasE: !!p.keys.E, hasQ: !!p.keys.Q, hasF: !!p.keys.F };
    });
    expect(r.b.ability).toEqual({ keyboard: ['Q', 'F'], gamepad: 'y', touch: 'ability' });
    expect([r.hasE, r.hasQ, r.hasF]).toEqual([false, true, true]);
    await page.keyboard.down('f');
    await step(page, 2);
    await page.keyboard.up('f');
    await step(page, 2);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.abilities.remaining('ability'))).toBeGreaterThan(0);
});

test('S2. Assist in a run: damage taken, Nyx + assist parry bonus, the run is flagged and unranked', async ({ page }) => {
    await startRun(page, {
        selectedCharacter: 'NYX', unlockedCharacters: ['KAZE', 'NYX'],
        assist: { parryWindowDeltaMs: 80, damageTakenMult: 0.5, autoAimStrength: 0.5 },
    });
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        g.waveDamageMult = 1;
        p.invincibleUntil = 0;
        const before = p.hp;
        p.takeDamage(20, p.sprite.x + 50, 'hazard');
        return { assistUsed: g.assistUsed, bonus: p.parryBonusMs, aim: p.autoAim, lost: before - p.hp };
    });
    expect(r).toEqual({ assistUsed: true, bonus: 120, aim: 0.5, lost: 10 });
});

test('J-M. wave scaling, Elite modifiers (shield soak, EMP strip, regen) and the Splitter', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.levelUp = () => { g.pendingLevelUps = 0; }; // level-up cards aren't under test (kill XP opens them from the first kills)
        const x = g.player.sprite.x + 400;
        const y = g.player.sprite.y;
        // Wave 10 (index 9): HP ceil(2 x waveDifficulty 1.81 x 1.75) = 7, speed x1.18, enemy hits x1.25 x 1.11 (waveDamageMult).
        const plain = g.spawnEnemy('rusher', { x, y }, 9, { eliteMod: null });
        g.spawnQueue([], 9);
        const scaled = { hp: plain.hp, speed: plain.speedMult, dmgMult: g.waveDamageMult };
        const p = g.player;
        p.invincibleUntil = 0;
        let hp = p.hp;
        p.takeDamage(20, x, 'melee');
        const meleeLost = hp - p.hp;
        // Shielded Elite: the shield soaks first, EMP strips it, it refills after 5 s unhurt.
        const sh = g.spawnEnemy('rusher', { x, y }, 0, { eliteMod: 'shielded' });
        const shield0 = sh.shieldHp;
        const hp0 = sh.hp;
        sh.invincibleUntil = 0;
        sh.takeHit(x, 1, 1);
        const afterHit = { shield: sh.shieldHp, hp: sh.hp };
        sh.shieldHp = 0; // what EMP_SHOCKWAVE does (stripsShields)
        const swift = g.spawnEnemy('rusher', { x, y }, 0, { eliteMod: 'swift' });
        const armored = g.spawnEnemy('rusher', { x, y }, 0, { eliteMod: 'armored' });
        // Splitter: two clones on death, clones never split, the wave waits for them.
        const sp = g.spawnEnemy('splitter', { x, y }, 3, { eliteMod: null });
        const before = g.enemies.length;
        sp.hp = 0; sp.dead = true;
        g.registerKill(sp);
        const clones = g.enemies.slice(before);
        clones.forEach((c) => { c.dead = true; g.registerKill(c); });
        return {
            scaled, meleeLost, shield0, hp0, afterHit, swift: swift.speedMult, armored: { hp: armored.hp, speed: armored.speedMult },
            splitter: { shards: sp.shardValue, canSplit: sp.canSplit },
            clones: clones.map((c) => ({ canSplit: c.canSplit, shards: c.shardValue, dmg: c.damageMult })),
            afterClones: g.enemies.length - before,
        };
    });
    expect(r.scaled.hp).toBe(7);
    expect(r.scaled.speed).toBeCloseTo(1.18, 5);
    expect(r.scaled.dmgMult).toBeCloseTo(1.25 * 1.11, 5);
    expect(r.meleeLost).toBe(28); // round(20 x 1.3875)
    // Elite at wave 1: hp 2 x2 (Elite) = 4, shield round(4 x 0.3) = 1 (set before the onboarding HP x0.6).
    expect(r.shield0).toBe(1);
    expect(r.afterHit).toEqual({ shield: 0, hp: r.hp0 });
    expect(r.swift).toBeGreaterThan(1.25 * 1.3 - 0.01);
    expect(r.armored.speed).toBeLessThan(1.25);
    expect(r.splitter).toEqual({ shards: 20, canSplit: true });
    expect(r.clones).toEqual([{ canSplit: false, shards: 2, dmg: 0.5 }, { canSplit: false, shards: 2, dmg: 0.5 }]);
    expect(r.afterClones).toBe(2); // only the two clones were ever added

    // The refill: 5 s without a hit.
    const regen = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const sh = g.enemies.find((e) => e.eliteMod === 'shielded');
        g.player.invincibleUntil = 1e15;
        for (const e of g.enemies) { e.state = 'recover'; e.stateTimer = 1e9; }
        await window.__step(150); // 2.5 s
        const mid = sh.shieldHp;
        await window.__step(160); // past 5 s
        return { mid, end: sh.shieldHp, max: sh.shieldMax };
    });
    expect(regen.mid).toBe(0);
    expect(regen.end).toBe(regen.max);
});

test('O2. a chest is a Data Cache: seeded tier, bonus after the reveal beat (or a skip)', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = 1e15;
        const x = g.player.sprite.x;
        g.openChest(x, g.player.sprite.y);
        const pending = !!g.cacheReveal;
        const tier = g.lastCacheTier;
        g.skipCacheReveal({ code: 'Enter' });
        await window.__step(1);
        return { pending, tier, after: g.cacheReveal };
    });
    expect(r.pending).toBe(true);
    expect(['common', 'rare', 'epic', 'legendary']).toContain(r.tier);
    expect(r.after).toBeNull();
});

test('P2. Game Over: recap with CLOSEST CALL and NEXT UNLOCK; Enter restarts in under 0.5 s', async ({ page }) => {
    await startRun(page);
    const card = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        g.triggerGameOver();
        await window.__step(2);
        const ui = window.__NEON.scene.getScene('UI');
        return { recap: ui.recapTexts.map((t) => t.text), line: ui.retentionText.text, runId: g.runId };
    });
    expect(card.recap).toHaveLength(3);
    expect(card.recap[2]).toMatch(/^CLOSEST CALL: /);
    expect(card.line).toMatch(/^(NEXT UNLOCK: .+ — \d+\/\d+ SHARDS|ALL ARMORY UPGRADES UNLOCKED — PURSUE HIGH SCORES)$/);
    await step(page, 20); // past the end card's 250 ms arm
    await page.evaluate(() => window.__NEON.loop.wake());
    const t0 = Date.now();
    await page.keyboard.press('Enter');
    await page.waitForFunction((id) => window.__NEON.scene.getScene('Game').runId !== id, card.runId);
    expect(Date.now() - t0).toBeLessThan(500);
});

test('G/H/R2. save: retention fields round-trip, assist runs skip Mastery and the board, corrupt JSON falls back', async ({ page }) => {
    await startRun(page, { bestWave: 4, mastery: { KATANA: { kills: 9, clears: 0, bestHeat: -1 } } });
    const r = await page.evaluate(async () => {
        const S = await import('/src/save.js');
        const kept = S.getMastery('KATANA').kills; // an older v2 save keeps its fields
        const fresh = S.getAssist();
        S.setAssist({ parryWindowDeltaMs: 500, damageTakenMult: 0.75 });
        const stored = S.getAssist();
        const assisted = S.recordRetention({ hero: 'KAZE', wavesCompleted: 11, assistUsed: true, daily: true, day: 20261130, kills: 50 });
        const ranked = S.recordRetention({ hero: 'KAZE', wavesCompleted: 8, daily: true, day: 20261130, kills: 20 });
        const day1 = S.markDayPlayed(20261130);
        const day1again = S.markDayPlayed(20261130);
        const board = S.getDaily().boards.KAZE;
        localStorage.setItem('neon_katana_save_v2', '{not json');
        const broken = S.loadSave();
        return { kept, fresh, stored, assisted, ranked, day1, day1again, board, brokenAssist: S.getAssist(), brokenSchema: broken.schemaVersion };
    });
    expect(r.kept).toBe(9);
    expect(r.fresh).toEqual({ parryWindowDeltaMs: 0, damageTakenMult: 1, autoAimStrength: 0 });
    expect(r.stored).toEqual({ parryWindowDeltaMs: 80, damageTakenMult: 0.75, autoAimStrength: 0 });
    expect(r.assisted.masteryRank).toBe(0);
    expect(r.assisted.board).toEqual([]);
    expect(r.ranked).toMatchObject({ masteryRank: 2, rankUp: 2 });
    expect(r.board).toEqual([{ day: 20261130, wave: 8, kills: 20, timeMs: 0 }]);
    expect(r.day1again).toBe(r.day1);
    expect(r.brokenAssist).toEqual({ parryWindowDeltaMs: 0, damageTakenMult: 1, autoAimStrength: 0 });
    expect(r.brokenSchema).toBe(4); // corrupt JSON: backed up, fresh v3 (save-v3.spec)
});

test('Q2. a Daily Run seeds from the date and stays daily through R', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const normal = g.runSeed;
        const { dayId } = await import('/src/retention.js');
        // What the menu's DAILY RUN sends: the saved loadout plus daily: true.
        const runConfig = { characterId: g.character.id, weaponId: g.weapon.id, abilityId: g.runConfig.abilityId, biomeId: 'CYBER_CITY' };
        g.scene.restart({ runConfig, daily: true });
        await new Promise((res) => setTimeout(res, 0));
        await window.__step(2);
        const daily = window.__NEON.scene.getScene('Game');
        const first = { seed: daily.runSeed, day: daily.dailyDay };
        daily.handleRestart();
        await window.__step(2);
        const again = window.__NEON.scene.getScene('Game');
        return { normal, first, again: again.runSeed, today: dayId() };
    });
    expect(r.first).toEqual({ seed: r.today, day: r.today });
    expect(r.again).toBe(r.today);
});
