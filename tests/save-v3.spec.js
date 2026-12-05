// Order B, Commit 1a: save schema v3 (src/save.js). Fresh-save locks and labels,
// v1 -> v2 -> v3 and v2 -> v3 migration with the per-level removed-perk refund,
// corrupt-save backups (3 kept, none older than 7 days), Shard purchase vs stage
// progress (no double gate), and Shards kept when the hero dies mid-run.
import { test, expect } from '@playwright/test';
import { makeUnlockedSave } from './fixtures/save.js';

const RECORD = 'neon_katana_save_v2';
const VERSION = 'neon_katana_schema_version';

/** Seeds localStorage once (before the first load), then boots the game. */
async function boot(page, values = {}) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        localStorage.setItem('neon_katana_intro_seen', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
}

const record = (page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), RECORD);

function watchErrors(page) {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    return errors;
}

test('fresh save: every v3 key at its default; only KAZE, KATANA and CAMPAIGN are open', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    const r = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const lo = await import('/src/loadout.js');
        const up = await import('/src/upgrades.js');
        const s = save.loadSave();
        const avail = lo.availability();
        const open = (slot) => Object.keys(avail[slot]).filter((id) => avail[slot][id]);
        return {
            version: localStorage.getItem('neon_katana_schema_version'),
            keys: {
                currency: s.currency, unlocks: s.unlocks, progress: s.progress, bestiary: s.bestiary,
                runs: s.runs, deaths: s.deaths, settings: s.settings, schemaVersion: s.schemaVersion,
            },
            open: { character: open('character'), weapon: open('weapon'), biome: open('biome') },
            // Locked picks are refused everywhere: direct calls, a forged run config, the saved picks.
            selectVex: save.selectCharacter('VEX'),
            equipClaymore: up.equipWeapon('HEAVY_CLAYMORE'),
            pickRooftops: save.setAbilityBiomePicks({ ability: 'PHASE_BLINK', biome: 'NEON_ROOFTOPS' }),
            forged: lo.resolveRunConfig({ character: 'VEX', weapon: 'HEAVY_CLAYMORE', ability: 'PHASE_BLINK', biome: 'NEON_ROOFTOPS' }),
            labels: [save.unlockLabel('stages', 'NEON_ROOFTOPS'), save.unlockLabel('characters', 'VEX'), save.unlockLabel('weapons', 'HEAVY_CLAYMORE')],
        };
    });
    expect(r.version).toBe('4');
    expect(r.keys).toEqual({
        schemaVersion: 4,
        currency: { shards: 0 },
        unlocks: { characters: ['KAZE'], weapons: ['KATANA'], stages: ['CAMPAIGN'], trails: ['default'] },
        progress: { perStage: {} },
        bestiary: { encountered: [], killsByEnemyId: {} },
        runs: { dailyBest: {}, dailyActive: { dateKey: null, snapshot: null } },
        deaths: { byStage: {} },
        settings: { musicVolume: 80, sfxVolume: 80, screenShake: 100, keybinds: {} },
    });
    expect(r.open).toEqual({ character: ['KAZE'], weapon: ['KATANA'], biome: ['CAMPAIGN'] });
    expect(r.selectVex).toBeNull();
    expect(r.equipClaymore).toBe(false);
    expect(r.pickRooftops).toBe(false);
    expect(r.forged).toMatchObject({ characterId: 'KAZE', weaponId: 'KATANA', biomeId: 'CAMPAIGN', mode: 'campaign' });
    expect(r.labels).toEqual(['Complete CAMPAIGN', 'Complete CAMPAIGN OR 450 Shards', 'Complete CAMPAIGN OR 200 Shards']);
    expect(errors).toEqual([]);
});

test('unlocks: Shards buy heroes without the stage; stages are earned only, never bought', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page);
    const r = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const s = save.loadSave();
        s.currency.shards = 600;
        save.writeSave(s);
        const stage = save.buyUnlock('stages', 'NEON_ROOFTOPS'); // no price: refused, nothing spent
        const bought = save.buyUnlock('characters', 'VEX'); // 450
        const left = save.getShards();
        const poor = save.buyUnlock('characters', 'NYX'); // 1200 > 150
        const owned = save.buyUnlock('characters', 'VEX');
        // Stage progress: wave 30 of CAMPAIGN opens stage, hero and weapon 2 for free.
        const p = save.loadSave();
        p.progress.perStage.CAMPAIGN = { bestWave: 30, bossesDefeated: [], wardensDefeated: [] };
        const added = save.checkUnlocks(p);
        save.writeSave(p);
        const after = save.loadSave();
        return { stage, bought, left, poor, owned, added, shardsAfter: after.currency.shards, unlocks: after.unlocks };
    });
    expect(r).toMatchObject({ stage: 'poor', bought: 'bought', left: 150, poor: 'poor', owned: 'owned', shardsAfter: 150 });
    expect(r.added).toEqual([
        ...['overvolt-conduit', 'glass-ronin', 'phantom-sheathe', 'ion-siphon'].map((id) => ({ kind: 'chips', id })), // M9: wave 30 passes every chip milestone
        { kind: 'stages', id: 'NEON_ROOFTOPS' }, { kind: 'weapons', id: 'HEAVY_CLAYMORE' },
    ]); // VEX was already bought
    expect(r.unlocks).toMatchObject({ characters: ['KAZE', 'VEX'], weapons: ['KATANA', 'HEAVY_CLAYMORE'], stages: ['CAMPAIGN', 'NEON_ROOFTOPS'] });
    expect(errors).toEqual([]);
});

const V2_RECORD = JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: { parryMaster: { unlocked: false, progress: 3 }, chronosGod: { unlocked: false }, shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false } },
    lifetime: { totalParries: 3, peakShards: 90 },
    unlockedCharacters: ['KAZE', 'VEX'], selectedCharacter: 'VEX', selectedBiome: 'SKY_TEMPLE', bestWave: 12,
});

test('v2 -> v3: Shards + refund move to currency, ownership and picks survive, settings become volumes; idempotent', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, {
        [VERSION]: '2', [RECORD]: V2_RECORD,
        neon_katana_shards: '120', neon_katana_upg_slowmo: '3', neon_katana_weapon_rail_spear: '1',
        neon_katana_settings: JSON.stringify({ music: false, sfx: true, shake: false }),
    });
    const s = await record(page);
    expect(s.schemaVersion).toBe(4);
    expect(s.currency.shards).toBe(120 + 3 * 75); // SLOW-MO CAPACITY level 3 refunds 225
    expect(s.unlocks.characters).toEqual(['KAZE', 'VEX', 'SWORDSMAN', 'CYBER_NINJA']); // + the v2 free heroes
    expect(s.unlocks.weapons).toEqual(['KATANA', 'RAIL_SPEAR', 'NEON_KATANA', 'CHRONO_BLADE', 'GRAVITY_DAGGER']);
    expect(s.unlocks.stages).toEqual(['CAMPAIGN', 'SKY_TEMPLE']); // the picked stage stays playable
    expect(s.selectedCharacter).toBe('VEX');
    expect(s.progress.perStage).toEqual({ CAMPAIGN: { bestWave: 12, bossesDefeated: [], wardensDefeated: [] } });
    expect(s.settings).toEqual({ musicVolume: 0, sfxVolume: 80, screenShake: 0, keybinds: {} });
    expect(s.lifetime).toEqual({ totalParries: 3, peakShards: 120 });
    const again = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        return {
            run: save.migrateSave(), version: localStorage.getItem('neon_katana_schema_version'),
            legacy: [localStorage.getItem('neon_katana_shards'), localStorage.getItem('neon_katana_settings')],
        };
    });
    expect(again.run).toMatchObject({ migrated: false, refund: 0 });
    expect(again.run.save.currency.shards).toBe(345);
    expect(again.version).toBe('4');
    expect(again.legacy[0]).toBe('120'); // v1 keys and the legacy settings key are never touched
    expect(JSON.parse(again.legacy[1])).toEqual({ music: false, sfx: true, shake: false });
    expect(errors).toEqual([]);
});

test('v1 -> v2 -> v3 chain: a pre-Phase-J save (no record, no version) migrates in one boot', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, { neon_katana_shards: '50', neon_katana_upg_slowmo: '5', neon_katana_weapon_heavy_claymore: '1' });
    const s = await record(page);
    expect(await page.evaluate((k) => localStorage.getItem(k), VERSION)).toBe('4');
    expect(s.schemaVersion).toBe(4);
    expect(s.currency.shards).toBe(50 + 5 * 75);
    expect(s.lifetime.peakShards).toBe(50);
    expect(s.unlocks.weapons).toEqual(['KATANA', 'HEAVY_CLAYMORE']); // no v2 record: no v2 free blades
    expect(s.unlocks.characters).toEqual(['KAZE']);
    expect(s.unlocks.stages).toEqual(['CAMPAIGN']);
    expect(errors).toEqual([]);
});

test('refund: SLOW-MO CAPACITY pays 75 per owned level (0-5); run-only perks pay nothing', async ({ page }) => {
    await boot(page);
    const refunds = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        const out = [];
        for (let lv = 0; lv <= 5; lv++) {
            localStorage.setItem('neon_katana_upg_slowmo', String(lv));
            out.push(save.removedPerkRefund());
        }
        localStorage.setItem('neon_katana_upg_slowmo', '9'); // over the cap: still level 5
        out.push(save.removedPerkRefund());
        return out;
    });
    expect(refunds).toEqual([0, 75, 150, 225, 300, 375, 375]);
});

test('corrupt save: console.error, raw string backed up, fresh v3; at most 3 backups, none older than 7 days', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, { [VERSION]: '3', [RECORD]: '{"schemaVersion":3, oops' });
    const first = await page.evaluate(() => {
        const keys = Object.keys(localStorage).filter((k) => k.startsWith('save_backup_'));
        return { keys, raw: keys.map((k) => localStorage.getItem(k)), record: JSON.parse(localStorage.getItem('neon_katana_save_v2')) };
    });
    expect(first.keys).toHaveLength(1);
    expect(first.keys[0]).toMatch(/^save_backup_\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
    expect(first.raw).toEqual(['{"schemaVersion":3, oops']);
    expect(first.record.schemaVersion).toBe(4);
    expect(first.record.unlocks.characters).toEqual(['KAZE']);
    expect(errors.some((e) => e.includes('[save] the save record is corrupt'))).toBe(true);

    const pruned = await page.evaluate(async () => {
        const save = await import('/src/save.js');
        for (const k of Object.keys(localStorage)) if (k.startsWith('save_backup_')) localStorage.removeItem(k);
        const day = 24 * 60 * 60 * 1000;
        const at = (msAgo) => `save_backup_${new Date(Date.now() - msAgo).toISOString()}`;
        localStorage.setItem(at(10 * day), 'ten days old');
        localStorage.setItem(at(3 * day), 'three days old');
        localStorage.setItem(at(2 * day), 'two days old');
        localStorage.setItem(at(1 * day), 'one day old');
        localStorage.setItem('neon_katana_save_v2', 'not json');
        save.loadSave();
        const kept = Object.keys(localStorage).filter((k) => k.startsWith('save_backup_')).sort().map((k) => localStorage.getItem(k));
        // Five corrupt loads in a row never leave more than 3 backups.
        for (let i = 0; i < 5; i++) {
            localStorage.setItem('neon_katana_save_v2', `corrupt ${i}`);
            save.loadSave();
            await new Promise((r) => setTimeout(r, 3)); // distinct ISO timestamps
        }
        const backups = Object.keys(localStorage).filter((k) => k.startsWith('save_backup_')).sort().map((k) => localStorage.getItem(k));
        return { kept, backups, valid: save.loadSave().schemaVersion };
    });
    expect(pruned.kept).toEqual(['two days old', 'one day old', 'not json']);
    expect(pruned.backups).toEqual(['corrupt 2', 'corrupt 3', 'corrupt 4']);
    expect(pruned.valid).toBe(4);
});

test('Shards earned in a run are kept when the hero dies mid-run (and after a reload)', async ({ page }) => {
    const errors = watchErrors(page);
    await boot(page, { [VERSION]: '3', [RECORD]: JSON.stringify(makeUnlockedSave({ currency: { shards: 10 }, selectedBiome: 'NEON_ROOFTOPS' })) });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game')?.waveState === 'active', null, { timeout: 15_000 });
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.runShards = 37;
        g.player.invincibleUntil = 0;
        g.player.hp = 0;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').gameOver === true, null, { timeout: 5_000 });
    expect((await record(page)).currency.shards).toBe(47);
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect((await record(page)).currency.shards).toBe(47);
    expect(errors).toEqual([]);
});
