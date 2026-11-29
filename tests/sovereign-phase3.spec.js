// Neon Sovereign Phase 3 (BUILD-CRAFT): perk data, additive stacking, hook perks,
// Mythic evolution drafts and shrines (bless / curse with its HUD timer).
import { test, expect } from '@playwright/test';

async function boot(page, mode = 'feeltest') {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('perk data: 20+ perks, 5+ per archetype, 6+ mythics with valid pairs', async ({ page }) => {
    await page.goto('/');
    const r = await page.evaluate(async () => {
        const { PERKS, MYTHICS, ARCHETYPES } = await import('/src/data/perks.js');
        const per = Object.fromEntries(Object.keys(ARCHETYPES).map((a) => [a, PERKS.filter((p) => p.arch === a).length]));
        const ids = new Set(PERKS.map((p) => p.id));
        return { total: PERKS.length, per, mythics: MYTHICS.length, pairsValid: MYTHICS.every((m) => m.evolveWith.length === 2 && m.evolveWith.every((id) => ids.has(id))) };
    });
    expect(r.total).toBeGreaterThanOrEqual(20);
    for (const n of Object.values(r.per)) expect(n).toBeGreaterThanOrEqual(5);
    expect(r.mythics).toBeGreaterThanOrEqual(6);
    expect(r.pairsValid).toBe(true);
});

test('stacking is additive and the HUD shows the stack count', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { PERKS } = await import('/src/data/perks.js');
        const g = window.__sov.game();
        const base = g.playerStats.critChance;
        const perk = PERKS.find((p) => p.id === 'volt_overload');
        g.perks.take({ kind: 'perk', perk });
        g.perks.take({ kind: 'perk', perk });
        await new Promise((res) => setTimeout(res, 100));
        return { add: g.playerStats.critChance - base, hud: window.__NEON.scene.getScene('SovHud').t.perks.text };
    });
    expect(r.add).toBeCloseTo(0.1);
    expect(r.hud).toContain('Overload x2');
});

test('hook perks: Neon Leech heals on kill, Arc Conductor chains to a second enemy', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { PERKS } = await import('/src/data/perks.js');
        const g = window.__sov.game();
        const take = (id) => g.perks.take({ kind: 'perk', perk: PERKS.find((p) => p.id === id) });
        take('crimson_leech');
        take('volt_arc');
        g.player.hp = 50;
        const a = g.enemies.spawn('dummy', 1300, 1200);
        g.combat.kill(a, 'slash');
        const healed = g.player.hp;
        const b = g.enemies.spawn('dummy', 1300, 1200, 1, { hp: 1000 });
        const c = g.enemies.spawn('dummy', 1400, 1200, 1, { hp: 1000 });
        g.combat.damageEnemy(b, 35, 'slash');
        return { healed, chained: c.hp < 1000 };
    });
    expect(r.healed).toBe(51);
    expect(r.chained).toBe(true);
});

test('owning a pair opens a MYTHIC PERK draft; Crimson Phantom Army repeats the Dash-Slash', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { PERKS } = await import('/src/data/perks.js');
        const g = window.__sov.game();
        const take = (id) => g.perks.take({ kind: 'perk', perk: PERKS.find((p) => p.id === id) });
        take('crimson_leech');
        take('chrono_echo');
        await new Promise((res) => setTimeout(res, 50));
        const hud = window.__NEON.scene.getScene('SovHud');
        const state = g.state;
        const kind = hud.overlay && hud.overlay.kind;
        const title = hud.overlay && hud.overlay.cards[0].title;
        await new Promise((res) => setTimeout(res, 200));
        hud.pick(0);
        const owned = g.perks.mythics.has('phantom_army');
        const p = g.player;
        p.godMode = true;
        p.sprite.setPosition(1000, 1200);
        p.aim = 0;
        g.input_.mouseAimAt = -Infinity;
        const tough = g.enemies.spawn('dummy', 1100, 1200, 1, { hp: 1000 });
        g.input_.press('dash');
        await new Promise((res) => setTimeout(res, 300));
        const afterDash = tough.hp;
        await new Promise((res) => setTimeout(res, 600));
        return { state, kind, title, owned, afterDash, afterPhantom: tough.hp, after: g.state };
    });
    expect(r.state).toBe('PERK_DRAFT');
    expect(r.kind).toBe('mythic');
    expect(r.title).toBe('Crimson Phantom Army');
    expect(r.owned).toBe(true);
    expect(r.afterPhantom).toBeLessThan(r.afterDash);
});

test('a high-tier draft offers an available Mythic, else Tier 3 only', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const { PERKS } = await import('/src/data/perks.js');
        const g = window.__sov.game();
        const plain = g.perks.roll(3, true).map((o) => o.perk.tier);
        g.perks.stacks.void_rift = 1;
        g.perks.stacks.chrono_dilation = 1;
        const offer = g.perks.roll(3, true);
        return { plain, first: offer[0].kind === 'mythic' ? offer[0].mythic.id : null, rest: offer.slice(1).map((o) => o.perk.tier), n: PERKS.length };
    });
    expect(r.plain.every((t) => t === 3)).toBe(true);
    expect(r.first).toBe('void_chronomancer');
    expect(r.rest.every((t) => t === 3)).toBe(true);
});

test('shrine: spawns between non-boss waves, CURSE = 1 HP glass cannon with a HUD timer, survival pays', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const sh = g.shrines;
        sh.rng = () => 0.99;               // curse index 1? keep chance roll high first
        sh.onWaveEnd(2);
        const noRoll = !sh.shrine;          // 0.99 >= 25%: no shrine
        sh.rng = () => 0;
        sh.onWaveEnd(4);                    // next wave is a boss wave: never
        const beforeBoss = !sh.shrine;
        sh.onWaveEnd(2);
        const spawned = !!sh.shrine;
        g.player.sprite.setPosition(sh.shrine.x, sh.shrine.y);
        await new Promise((res) => setTimeout(res, 100));
        const state = g.state;
        await new Promise((res) => setTimeout(res, 200));
        window.__NEON.scene.getScene('SovHud').pick(1);   // CURSE (rng 0 -> GLASS CANNON)
        const hp = g.player.hp;
        const dmg = g.playerStats.damageMult;
        await new Promise((res) => setTimeout(res, 100));
        const hudTimer = window.__NEON.scene.getScene('SovHud').t.curse.text;
        const cores = g.stats.cores;
        sh.curse.left = 1;
        await new Promise((res) => setTimeout(res, 100));
        return { noRoll, beforeBoss, spawned, state, hp, dmg, hudTimer, coresGained: g.stats.cores - cores, after: g.state, dmgAfter: g.playerStats.damageMult };
    });
    expect(r.noRoll).toBe(true);
    expect(r.beforeBoss).toBe(true);
    expect(r.spawned).toBe(true);
    expect(r.state).toBe('SHRINE');
    expect(r.hp).toBe(1);
    expect(r.dmg).toBeCloseTo(2);
    expect(r.hudTimer).toMatch(/GLASS CANNON · \d+s/);
    expect(r.coresGained).toBe(15);
    expect(r.after).toBe('PERK_DRAFT');
    expect(r.dmgAfter).toBeCloseTo(1);
});

test('no shrine while a BOSS_INTRO is open', async ({ page }) => {
    await boot(page, 'bosstest');
    await page.waitForFunction(() => window.__sov.game().state === 'BOSS_INTRO');
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        g.shrines.rng = () => 0;
        g.shrines.onWaveEnd(2);
        return !!g.shrines.shrine;
    });
    expect(r).toBe(false);
});
