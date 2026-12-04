// Phase J: save schema v2, four achievements with toasts, and the True Ending.
import { test, expect } from '@playwright/test';

const K = {
    INTRO_SEEN: 'neon_katana_intro_seen',
    SHARDS: 'neon_katana_shards',
    UPG_MAX_HP: 'neon_katana_upg_max_hp',
    UPG_DAMAGE: 'neon_katana_upg_damage',
    UPG_SLOWMO: 'neon_katana_upg_slowmo',
    MUTED: 'neon_katana_sound_muted',
    CLAYMORE: 'neon_katana_weapon_heavy_claymore',
    DAGGERS: 'neon_katana_weapon_twin_daggers',
    EQUIPPED: 'neon_katana_equipped_weapon',
    BEST_TIME: 'neon_katana_best_time',
    MAX_COMBO: 'neon_katana_max_combo',
    VERSION: 'neon_katana_schema_version',
    SAVE: 'neon_katana_save_v2',
};

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

// Seeds localStorage once per test, so the game's own writes survive reloads.
async function seed(page, values) {
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
}

async function skipIntro(page) {
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
}

async function startGameplay(page) {
    await page.goto('/');
    await skipIntro(page);
}

async function forceVance(page) {
    await page.evaluate(() => {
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
        g.player.invincibleUntil = 0;
        g.currentWave = 29;
        g.spawnWave(29);
    });
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.boss.kind === 'vance' && g.waveState === 'active'; },
        null,
        { timeout: 5_000 }
    );
}

async function killVance(page) {
    return page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__scripts = [];
        const play = g.playScript.bind(g);
        g.playScript = (script) => { window.__scripts.push(script.id); return play(script); };
        const b = g.boss;
        b.invincibleUntil = 0;
        const res = b.takeHit(b.sprite.x, 1, b.hp);
        if (res === 'kill') g.registerKill(b);
        return res;
    });
}

async function advanceDialogue(page) {
    for (let i = 0; i < 80; i++) {
        const visible = await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible);
        if (!visible) return;
        await page.keyboard.press('Space');
        await page.waitForTimeout(100);
    }
}

const readSave = (page) => page.evaluate(async () => (await import('/src/save.js')).loadSave());

const V1 = {
    [K.INTRO_SEEN]: '1',
    [K.SHARDS]: '320',
    [K.UPG_MAX_HP]: '3',
    [K.UPG_DAMAGE]: '1',
    [K.UPG_SLOWMO]: '5',
    [K.MUTED]: '1',
    [K.CLAYMORE]: '1',
    [K.EQUIPPED]: 'HEAVY_CLAYMORE',
    [K.BEST_TIME]: '612345',
    [K.MAX_COMBO]: '19',
};

test('a v1 save migrates (v1 -> v2 -> v3) on boot with every v1 key preserved', async ({ page }) => {
    const errors = trackErrors(page);
    await seed(page, V1);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const s = await page.evaluate(async (keys) => {
        const u = await import('/src/upgrades.js');
        const { audio } = await import('/src/audio.js');
        const values = {};
        for (const k of keys) values[k] = localStorage.getItem(k);
        return {
            values,
            version: localStorage.getItem('neon_katana_schema_version'),
            record: JSON.parse(localStorage.getItem('neon_katana_save_v2')),
            weapons: u.loadWeapons(),
            equipped: u.getEquippedWeapon(),
            shards: u.getShards(),
            upgrades: u.loadUpgrades(),
            muted: audio.muted,
        };
    }, Object.keys(V1));
    expect(s.values).toEqual(V1);
    expect(s.version).toBe('4');
    // No v2 record ever existed: the bought claymore carries over, no v2 free blades.
    expect(s.weapons).toEqual({ KATANA: true, HEAVY_CLAYMORE: true, TWIN_DAGGERS: false, RAIL_SPEAR: false, NEON_KATANA: false, CHRONO_BLADE: false, GRAVITY_DAGGER: false });
    expect(s.equipped).toBe('HEAVY_CLAYMORE');
    expect(s.shards).toBe(320 + 5 * 75); // + the SLOW-MO CAPACITY refund (level 5)
    // SLOW-MO CAPACITY is gone; its v1 key stays untouched for the v3 refund (data/migrations).
    expect(s.upgrades).toEqual({ maxHp: 3, damage: 1 });
    expect(s.muted).toBe(true);
    expect(s.record).toEqual({
        schemaVersion: 4,
        trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 },
            chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 320 },
            trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 320 },
        currency: { shards: 695 },
        unlocks: { characters: ['KAZE'], weapons: ['KATANA', 'HEAVY_CLAYMORE'], stages: ['CAMPAIGN'], trails: ['default'] },
        progress: { perStage: {} },
        bestiary: { encountered: [], killsByEnemyId: {} },
        runs: { dailyBest: {}, dailyActive: { dateKey: null, snapshot: null } },
        deaths: { byStage: {} },
        settings: { musicVolume: 80, sfxVolume: 80, screenShake: 100, keybinds: {} },
        chips: { unlocked: ['afterimage-dash', 'riposte-cascade', 'skykiller-protocol', 'hazard-siphon'], seen: [], mastery: {}, sigils: [] },
        corruption: { unlocked: false, level: 0, best: 0 },
    });
    expect(errors).toEqual([]);
});

test('migration is idempotent; a corrupt record under v3 is backed up and reset, a partial one is cleaned', async ({ page }) => {
    await seed(page, V1);
    await page.goto('/');
    const s = await page.evaluate(async (keys) => {
        const m = await import('/src/save.js');
        const v1 = () => keys.map((k) => localStorage.getItem(k));
        const before = v1();
        const first = m.migrateSave();               // already migrated on boot
        const raw1 = localStorage.getItem('neon_katana_save_v2');
        const second = m.migrateSave();
        const raw2 = localStorage.getItem('neon_katana_save_v2');

        // Progress made after migrating survives another migration call.
        m.unlockAchievement('trueEnding');
        const third = m.migrateSave();
        const keptUnlock = m.loadSave().achievements.trueEnding.unlocked;

        // From scratch: drop the v2 keys, migrate twice.
        localStorage.removeItem('neon_katana_schema_version');
        localStorage.removeItem('neon_katana_save_v2');
        const fresh1 = m.migrateSave();
        const freshRaw = localStorage.getItem('neon_katana_save_v2');
        const fresh2 = m.migrateSave();

        // Corrupt record (already v3): backed up as it was, reset to a fresh v3 save, nothing thrown.
        localStorage.setItem('neon_katana_save_v2', '{"schemaVersion":2,"lifetime":{"totalParries":7');
        const repaired = m.migrateSave();
        const backups = Object.keys(localStorage).filter((k) => k.startsWith('save_backup_')).map((k) => localStorage.getItem(k));
        localStorage.setItem('neon_katana_save_v2', JSON.stringify({ lifetime: { totalParries: 9, peakShards: 'x' } }));
        const partial = m.migrateSave();
        return {
            first: first.migrated, second: second.migrated, third: third.migrated, keptUnlock,
            sameRecord: raw1 === raw2,
            fresh1: fresh1.migrated, fresh2: fresh2.migrated,
            freshKept: freshRaw !== null,
            repaired: repaired.migrated, repairedSave: repaired.save, backups,
            partial: partial.save.lifetime,
            v1Same: JSON.stringify(before) === JSON.stringify(v1()),
            version: localStorage.getItem('neon_katana_schema_version'),
        };
    }, Object.keys(V1));
    expect(s).toMatchObject({
        first: false, second: false, third: false, keptUnlock: true, sameRecord: true,
        fresh1: true, fresh2: false, freshKept: true, repaired: false, v1Same: true, version: '4',
    });
    expect(s.backups).toEqual(['{"schemaVersion":2,"lifetime":{"totalParries":7']);
    expect(s.repairedSave.schemaVersion).toBe(4);
    expect(s.repairedSave.lifetime).toEqual({ totalParries: 0, peakShards: 0 });
    // A parseable but partial record is cleaned in place; the v1 balance is never re-imported under v3.
    expect(s.partial).toEqual({ totalParries: 9, peakShards: 0 });
});

test('parryMaster: a real parry counts, the 25th unlocks it, and it persists across a reload', async ({ page }) => {
    const errors = trackErrors(page);
    const save = {
        schemaVersion: 2, trueEndingUnlocked: false,
        achievements: { parryMaster: { unlocked: false, progress: 23 }, chronosGod: { unlocked: false }, shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false } },
        lifetime: { totalParries: 23, peakShards: 0 },
    };
    await seed(page, { [K.INTRO_SEEN]: '1', [K.VERSION]: '2', [K.SAVE]: JSON.stringify(save) });
    await startGameplay(page);

    // A real melee parry: a rusher mid wind-up right in front of the blade.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.invincibleUntil = Infinity;
        const [e, ...rest] = g.enemies;
        for (const o of rest) o.sprite.body.reset(2200, 630);
        e.hp = 10;
        e.invincibleUntil = 0;
        e.state = 'telegraph';
        e.stateTimer = 100000;
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        window.__target = e;
    });
    await page.keyboard.down('j');
    await page.waitForTimeout(100);
    await page.keyboard.up('j');
    await page.waitForFunction(() => window.__target.hp < 10, null, { timeout: 2_000 });
    let s = await readSave(page);
    expect(s.lifetime.totalParries).toBe(24);
    expect(s.achievements.parryMaster.unlocked).toBe(false);

    await page.evaluate(() => window.__NEON.scene.getScene('Game').onParry());
    s = await readSave(page);
    expect(s.lifetime.totalParries).toBe(25);
    expect(s.achievements.parryMaster).toEqual({ unlocked: true, progress: 25 });

    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    s = await readSave(page);
    expect(s.achievements.parryMaster.unlocked).toBe(true);
    expect(s.lifetime.totalParries).toBe(25);
    expect(errors).toEqual([]);
});

test('shardHoarder tracks the peak balance and unlocks at 500; it persists', async ({ page }) => {
    await seed(page, { [K.INTRO_SEEN]: '1', [K.SHARDS]: '495' });
    await startGameplay(page);
    await page.evaluate(() => window.__NEON.scene.getScene('Game').addRunShards(4));
    let s = await readSave(page);
    expect(s.lifetime.peakShards).toBe(499);
    expect(s.achievements.shardHoarder.unlocked).toBe(false);

    await page.evaluate(() => window.__NEON.scene.getScene('Game').addRunShards(1));
    s = await readSave(page);
    expect(s.lifetime.peakShards).toBe(500);
    expect(s.achievements.shardHoarder).toEqual({ unlocked: true, progress: 500 });

    // Spending shards later never lowers the peak.
    const after = await page.evaluate(async () => {
        localStorage.setItem('neon_katana_shards', '10');
        const m = await import('/src/save.js');
        m.recordShards(10);
        return m.loadSave();
    });
    expect(after.lifetime.peakShards).toBe(500);
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    expect((await readSave(page)).achievements.shardHoarder.unlocked).toBe(true);
});

test('toast: exact look, non-interactive, fires once per achievement and queues with a gap', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await startGameplay(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__unlockEvents = [];
        g.events.on('achievement-unlocked', (d) => window.__unlockEvents.push(d.id));
        // 25 parries: the 25th unlocks parryMaster, the re-triggers after it don't.
        for (let i = 0; i < 27; i++) g.onParry();
        g.unlock('parryMaster');
        g.unlock('chronosGod'); // queued behind the first toast
    });
    const look = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        const t = ui.toastActive.toast;
        const [bg, stripe, text] = t.list;
        return {
            depth: t.depth, scroll: [t.scrollFactorX, t.scrollFactorY],
            bg: { w: bg.width, h: bg.height, color: bg.fillColor, alpha: bg.fillAlpha },
            stripe: { w: stripe.width, h: stripe.height, color: stripe.fillColor, x: stripe.x },
            text: { str: text.text, x: text.x, y: text.y, size: text.style.fontSize, color: text.style.color, family: text.style.fontFamily },
            interactive: [t, bg, stripe, text].some((o) => !!o.input),
            queued: ui.toastQueue.map((d) => d.id),
            log: ui.toastLog.slice(),
        };
    });
    expect(look.depth).toBe(1000);
    expect(look.scroll).toEqual([0, 0]);
    expect(look.bg).toEqual({ w: 320, h: 48, color: 0x111a2e, alpha: 0.92 });
    expect(look.stripe).toEqual({ w: 4, h: 48, color: 0x22e0ff, x: 0 });
    expect(look.text).toMatchObject({ str: 'ACHIEVEMENT UNLOCKED: PARRY MASTER', x: 16, y: 24, size: '14px', color: '#ffffff' });
    expect(look.text.family).toContain('monospace');
    expect(look.interactive).toBe(false);
    expect(look.queued).toEqual(['chronosGod']);
    expect(look.log).toEqual(['PARRY MASTER']);
    expect(await page.evaluate(() => window.__unlockEvents)).toEqual(['parryMaster', 'chronosGod']);

    // Slides in to the top-right resting spot.
    await page.waitForTimeout(400);
    const rest = await page.evaluate(() => window.__NEON.scene.getScene('UI').toastActive.toast.x);
    expect(rest).toBe(1280 - 16 - 320);

    // 200 + 2600 + 200 ms on screen, then a 1.6 s gap before the queued one.
    await page.waitForTimeout(3000);
    const between = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        return { log: ui.toastLog.slice(), waiting: !!(ui.toastActive && ui.toastActive.waiting) };
    });
    expect(between).toEqual({ log: ['PARRY MASTER'], waiting: true });
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').toastLog.length === 2, null, { timeout: 3_000 });
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').toastLog)).toEqual(['PARRY MASTER', 'CHRONOS GOD']);

    // Re-triggering already unlocked achievements fires nothing.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.onParry();
        g.unlock('parryMaster');
        g.unlock('chronosGod');
    });
    await page.waitForTimeout(200);
    expect(await page.evaluate(() => window.__unlockEvents)).toEqual(['parryMaster', 'chronosGod']);
    expect(errors).toEqual([]);
});

test('beating Dr. Vance on wave 30 untouched: True Ending plays, trueEnding + chronosGod unlock and persist', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await startGameplay(page);
    await forceVance(page);
    // Untouched: nothing can land on the player during this short fight.
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
    expect(await killVance(page)).toBe('kill');

    let s = await readSave(page);
    expect(s.trueEndingUnlocked).toBe(true);
    expect(s.achievements.trueEnding.unlocked).toBe(true);
    expect(s.achievements.chronosGod.unlocked).toBe(true);

    await advanceDialogue(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').trueEndingShown === true, null, { timeout: 5_000 });
    const end = await page.evaluate(() => ({
        scripts: window.__scripts,
        trueEnding: window.__NEON.scene.getScene('Game').trueEnding,
        toasts: window.__NEON.scene.getScene('UI').toastLog.slice(0, 1),
    }));
    expect(end.scripts).toEqual(['vance-defeat', 'outro', 'true-ending']);
    expect(end.trueEnding).toBe(true);
    expect(end.toasts).toEqual(['TRUE ENDING']);

    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    s = await readSave(page);
    expect(s.trueEndingUnlocked).toBe(true);
    expect(s.achievements.chronosGod.unlocked).toBe(true);
    expect(errors).toEqual([]);
});

test('taking damage in the Vance fight still gives the True Ending but not chronosGod', async ({ page }) => {
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await startGameplay(page);
    await forceVance(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.takeDamage(10, g.player.sprite.x + 50);
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').vanceDamageTaken === true);
    await killVance(page);
    const s = await readSave(page);
    expect(s.trueEndingUnlocked).toBe(true);
    expect(s.achievements.trueEnding.unlocked).toBe(true);
    expect(s.achievements.chronosGod.unlocked).toBe(false);
});

test('a plain victory (no Vance kill) shows STAGE CLEAR and leaves trueEndingUnlocked false', async ({ page }) => {
    await seed(page, { [K.INTRO_SEEN]: '1' });
    await startGameplay(page);
    await page.evaluate(() => window.__NEON.scene.getScene('Game').triggerVictory());
    await advanceDialogue(page);
    await page.waitForTimeout(300);
    const s = await page.evaluate(() => ({
        trueEnding: window.__NEON.scene.getScene('Game').trueEnding,
        shown: window.__NEON.scene.getScene('UI').trueEndingShown,
    }));
    expect(s).toEqual({ trueEnding: false, shown: false });
    expect((await readSave(page)).trueEndingUnlocked).toBe(false);
});
