// Neon Sovereign Phase 1 content expansion: heroes, the Plasma Rail-Spear, active abilities
// (data, behaviour, input, HUD), the loadout selector with its MetaSave keys, and the
// "one more run" line on the Game Over screen.
import { test, expect } from '@playwright/test';

const META = 'neon_sovereign_v1_meta';
const UPGRADES = { maxHp: 0, magnetRadius: 0, critChance: 0, extraDash: 0, dashSlashWidth: 0, startingRerolls: 0, slowMoMax: 0, splatterDensity: 0 };
const save = (o = {}) => JSON.stringify({
    version: 1, cores: 0, upgrades: { ...UPGRADES }, unlockedStyles: ['neon_katana'], selectedStyle: 'neon_katana',
    clearedWaves: [], highScore: 0, lastRunSummary: null, ...o,
});

async function boot(page, mode = 'feeltest', meta = null, url = '/') {
    if (meta) await page.addInitScript(([k, v]) => { if (!sessionStorage.getItem('seeded')) { localStorage.setItem(k, v); sessionStorage.setItem('seeded', '1'); } }, [META, meta]);
    await page.goto(url);
    await page.waitForFunction(() => !!window.__sov);
    if (mode) await page.evaluate((m) => window.__sov.start(m), mode);
    else await toMenu(page);
}

/** Through SovBoot (it creates the MetaSave) to the Sovereign menu, as the real game does. */
async function toMenu(page) {
    await page.evaluate(() => {
        for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
        window.__NEON.scene.start('SovBoot', { next: 'SovMenu' });
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu') && !!window.__NEON.registry.get('sovMeta'));
}

// ----- Data -----

test('heroes: 4 heroes with the schema and the locked numbers', async ({ page }) => {
    await boot(page, null);
    const r = await page.evaluate(async () => {
        const { HEROES, HERO_ORDER } = await import('/src/data/sovereignHeroes.js');
        return { order: HERO_ORDER, heroes: HEROES };
    });
    expect(r.order).toEqual(['kairo', 'vex', 'titan09', 'nyx']);
    const statKeys = ['hpMult', 'speedMult', 'critDmgMult', 'dashCharges', 'knockbackMult', 'armorBreakMult', 'parryWindowMs', 'slowMoGainMult'];
    for (const h of Object.values(r.heroes)) {
        expect(Object.keys(h).sort()).toEqual(['accent', 'archetype', 'id', 'name', 'passives', 'silhouette', 'stats'].sort());
        expect(Object.keys(h.stats).sort()).toEqual([...statKeys].sort());
        expect(h.passives.length).toBeGreaterThan(0);
    }
    const { kairo, vex, titan09, nyx } = r.heroes;
    expect(kairo.accent).toBe(0x00ffff);
    expect(kairo.passives[0]).toMatchObject({ rankGate: 'A', critDmgMult: 1.15 });
    expect(vex).toMatchObject({ accent: 0xff00ff, stats: { hpMult: 0.8, speedMult: 1.2, dashCharges: 1 } });
    expect(titan09).toMatchObject({ name: 'TITAN-09', accent: 0xffaa00, stats: { hpMult: 1.4, speedMult: 0.9, knockbackMult: 1.3, armorBreakMult: 1.3 } });
    expect(nyx.stats).toMatchObject({ slowMoGainMult: 1.25, parryWindowMs: 40 });
});

test('abilities: 4 abilities with the schema, cooldowns and effect numbers', async ({ page }) => {
    await boot(page, null);
    const A = await page.evaluate(async () => (await import('/src/data/sovereignAbilities.js')).ABILITIES);
    expect(Object.keys(A)).toEqual(['phase_blink', 'shadow_decoy', 'emp_shockwave', 'gravity_well']);
    for (const a of Object.values(A)) {
        for (const k of ['id', 'name', 'cooldownMs', 'description', 'targeting', 'effects', 'icon']) expect(a, `${a.id}.${k}`).toHaveProperty(k);
        expect(a.icon).toBe(`sov:ability/${a.id}`);
    }
    const fx = (id, type) => A[id].effects.find((e) => e.type === type);
    expect([A.phase_blink.cooldownMs, A.shadow_decoy.cooldownMs, A.emp_shockwave.cooldownMs, A.gravity_well.cooldownMs]).toEqual([7000, 8000, 10000, 12000]);
    expect(fx('phase_blink', 'backstab').dmgMult).toBe(2.2);
    expect(fx('phase_blink', 'iframes').ms).toBe(400);
    expect(fx('shadow_decoy', 'decoy')).toMatchObject({ ms: 3000, radius: 150 });
    expect(fx('emp_shockwave', 'emp')).toMatchObject({ radius: 340, stunMs: 2000 });
    expect(fx('gravity_well', 'well').ms).toBe(2500);
});

// ----- Hero stats and passives -----

test('hero stats apply at run start; KAIRO crit bonus only at A-rank+; NYX gains more slow-mo', async ({ page }) => {
    await boot(page, null);
    const r = await page.evaluate(async () => {
        const { PlayerStats } = await import('/src/systems/PlayerStats.js');
        const base = { upgrades: {}, selectedStyle: 'neon_katana' };
        const st = (hero) => new PlayerStats().applyMeta({ ...base, selectedHero: hero });
        const k = st('kairo'); const v = st('vex'); const t = st('titan09'); const n = st('nyx');
        return {
            kairo: [k.maxHp, k.moveSpeed, k.dashCharges, k.parryWindow],
            vex: [v.maxHp, v.moveSpeed, v.dashCharges],
            titan: [t.maxHp, t.moveSpeed, t.knockback, t.armorBreak],
            nyx: [n.parryWindow, n.slowMoGainMult],
        };
    });
    expect(r.kairo).toEqual([100, 260, 1, 300]);
    expect(r.vex[0]).toBe(80);
    expect(r.vex[1]).toBeCloseTo(312);
    expect(r.vex[2]).toBe(2);
    expect(r.titan[0]).toBe(140);
    expect(r.titan[1]).toBeCloseTo(234);
    expect(r.titan[2]).toBeCloseTo(234);
    expect(r.titan[3]).toBeCloseTo(1.3);
    expect(r.nyx).toEqual([340, 1.25]);

    await page.evaluate(() => window.__sov.start('feeltest'));
    const c = await page.evaluate(() => {
        const g = window.__sov.game();
        const before = g.combat.rankCritMult();
        for (let i = 0; i < 20; i++) g.combo.addKill(g.simNow); // 20 kills in the window -> A or higher
        return { before, rank: g.combo.rank().rank, after: g.combat.rankCritMult() };
    });
    expect(c.before).toBe(1);
    expect(['A', 'S', 'SS', 'SSS']).toContain(c.rank);
    expect(c.after).toBe(1.15);
});

test('NYX: a kill gives 25% more slow-mo energy than KAIRO', async ({ page }) => {
    await boot(page, null);
    const gain = async (hero) => {
        await page.evaluate((h) => window.__NEON.registry.get('sovMeta').selectHero(h), hero);
        await page.evaluate(() => window.__sov.start('feeltest'));
        return page.evaluate(() => {
            const g = window.__sov.game();
            g.juice.energy = 0.1;
            const e = g.enemies.spawn('rusher', g.player.x + 300, g.player.y, 1);
            g.combat.kill(e, 'test');
            return g.juice.energy - 0.1;
        });
    };
    const k = await gain('kairo');
    const n = await gain('nyx');
    expect(n / k).toBeCloseTo(1.25);
});

// ----- Rail-Spear and the Armory -----

test('rail_spear: 150 cores via V, persists, and its modifiers reach combat (range, cooldown, break, knockback)', async ({ page }) => {
    await boot(page, null, save({ cores: 200 }));
    await page.evaluate(() => window.__NEON.scene.start('SovArmory', { from: 'SovMenu' }));
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovArmory'));
    await page.waitForTimeout(100);
    await page.keyboard.press('v');
    await page.waitForFunction(() => window.__NEON.registry.get('sovMeta').data.selectedStyle === 'rail_spear');
    const stored = await page.evaluate((k) => JSON.parse(localStorage.getItem(k)), META);
    expect(stored.cores).toBe(50);
    expect(stored.unlockedStyles).toContain('rail_spear');

    await page.evaluate(() => window.__sov.start('feeltest'));
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const st = g.playerStats;
        const p = g.player;
        p.aim = 0;
        const e = g.enemies.spawn('dummy', p.x + 125, p.y, 1, { hp: 10000 }); // past the base 96 px reach
        const hp = e.hp;
        g.combat.slash(p, 0);
        return { range: st.slashRange, cd: st.slashCooldown, armor: st.armorBreak, kb: st.knockback, hit: e.hp < hp, key: p.sprite.texture.key };
    });
    expect(r.range).toBeCloseTo(96 * 1.45);
    expect(r.cd).toBeCloseTo(220 * 1.25);
    expect(r.armor).toBe(2);
    expect(r.kb).toBeCloseTo(180 * 1.4);
    expect(r.hit).toBe(true);
    expect(r.key).toBe('player-idle-spear');
});

test('Armory: 4 weapon slots; Z / X / C / V and clicks pick the same weapons; locked ones show cost', async ({ page }) => {
    await boot(page, null, save({ cores: 0, unlockedStyles: ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear'] }));
    await page.evaluate(() => window.__NEON.scene.start('SovArmory', { from: 'SovMenu' }));
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovArmory'));
    const sel = () => page.evaluate(() => window.__NEON.registry.get('sovMeta').data.selectedStyle);
    const expected = ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear'];
    for (const [i, k] of ['z', 'x', 'c', 'v'].entries()) {
        await page.waitForTimeout(80);
        await page.keyboard.press(k);
        await expect.poll(sel).toBe(expected[i]);
    }
    for (const i of [2, 0, 3, 1]) {
        await page.waitForFunction(() => window.__NEON.scene.getScene('SovArmory').cards?.length === 4);
        await page.evaluate((n) => window.__NEON.scene.getScene('SovArmory').cards[n].emit('pointerdown', { rightButtonDown: () => false }), i);
        await expect.poll(sel).toBe(expected[i]);
    }
    const cards = await page.evaluate(() => window.__NEON.scene.getScene('SovArmory').cards.length);
    expect(cards).toBe(4);

    // A fresh save: the spear is locked and shows its price.
    await page.evaluate((k) => { localStorage.removeItem(k); sessionStorage.setItem('seeded', '1'); }, META);
    await page.reload();
    await page.waitForFunction(() => !!window.__sov);
    await toMenu(page);
    await page.evaluate(() => window.__NEON.scene.start('SovArmory', { from: 'SovMenu' }));
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovArmory'));
    const texts = await page.evaluate(() => window.__NEON.scene.getScene('SovArmory').children.list.filter((o) => o.type === 'Text').map((t) => t.text));
    expect(texts).toEqual(expect.arrayContaining(['150 ◆', '75 ◆', '120 ◆', 'EQUIPPED']));
    expect(texts.some((t) => t.includes('V  PLASMA RAIL-SPEAR'))).toBe(true);
});

// ----- Abilities: behaviour -----

test('PHASE BLINK: lands behind the nearest enemy, backstabs for 2.2x, 400 ms i-frames, 7 s cooldown', async ({ page }) => {
    await boot(page, 'feeltest', save({ selectedAbility: 'phase_blink' }));
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const p = g.player;
        g.enemies.clear();
        p.stats.critChance = 0;
        const x0 = p.x;
        const e = g.enemies.spawn('dummy', p.x + 150, p.y, 1, { hp: 10000 });
        const ok = g.abilities.cast();
        const again = g.abilities.cast();
        return {
            ok, again, behind: p.x > e.x, moved: p.x - x0, dmg: 10000 - e.hp, expect: p.stats.slashDamage * 2.2 * p.stats.damageMult,
            iframes: p.invulnUntil - p.pNow, invuln: p.invulnerable, left: g.abilities.remaining(),
        };
    });
    expect(r.ok).toBe(true);
    expect(r.again).toBe(false);
    expect(r.behind).toBe(true);
    expect(r.dmg).toBeCloseTo(r.expect);
    expect(r.iframes).toBe(400);
    expect(r.invuln).toBe(true);
    expect(r.left).toBe(7000);
});

test('SHADOW DECOY: enemies chase the hologram for 3 s, then it explodes for 150 px', async ({ page }) => {
    await boot(page, 'feeltest', save({ selectedAbility: 'shadow_decoy' }));
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const p = g.player;
        g.enemies.clear();
        g.abilities.cast();
        const d = g.abilities.decoy;
        const life = d.until - g.simNow;
        const targetIsDecoy = g.abilities.target(p) === d;
        p.sprite.x += 400; // walk away: the rusher must still go for the decoy
        const rusher = g.enemies.spawn('rusher', d.x - 300, d.y, 1, { hp: 10000 });
        const d0 = Math.hypot(rusher.x - d.x, rusher.y - d.y);
        await new Promise((res) => setTimeout(res, 300));
        const d1 = Math.hypot(rusher.x - d.x, rusher.y - d.y);
        rusher.x = 5; rusher.y = 5; // out of the blast
        const inR = g.enemies.spawn('dummy', d.x + 140, d.y, 1, { hp: 10000 });
        const outR = g.enemies.spawn('dummy', d.x + 165, d.y, 1, { hp: 10000 });
        d.until = g.simNow; // expire now
        await new Promise((res) => setTimeout(res, 80));
        return { life, targetIsDecoy, closer: d1 < d0, gone: g.abilities.decoy === null, inHit: inR.hp < 10000, outHit: outR.hp < 10000 };
    });
    expect(r.life).toBe(3000);
    expect(r.targetIsDecoy).toBe(true);
    expect(r.closer).toBe(true);
    expect(r).toMatchObject({ gone: true, inHit: true, outHit: false });
});

test('EMP SHOCKWAVE: 340 px clears enemy shots, strips shields, stuns non-bosses for 2 s', async ({ page }) => {
    await boot(page, 'feeltest', save({ selectedAbility: 'emp_shockwave' }));
    const r = await page.evaluate(() => {
        const g = window.__sov.game();
        const p = g.player;
        g.enemies.clear();
        const shotIn = g.projectiles.fire(p.x + 330, p.y, 0, 0);
        const shotOut = g.projectiles.fire(p.x - 360, p.y, 0, 0);
        const elite = g.enemies.spawn('elite', p.x + 200, p.y, 1, { hp: 10000 });
        const far = g.enemies.spawn('rusher', p.x, p.y + 380, 1, { hp: 10000 });
        const boss = g.enemies.spawn('rusher', p.x - 200, p.y, 1, { hp: 10000, isBoss: true });
        g.abilities.cast();
        return {
            shotIn: shotIn.life, shotOut: shotOut.life > 0, shield: elite.shield, shieldImg: !!elite.shieldImg,
            stun: elite.stunUntil - g.simNow, farStunned: far.stunUntil > g.simNow, bossStunned: boss.stunUntil > g.simNow,
        };
    });
    expect(r).toEqual({ shotIn: 0, shotOut: true, shield: 0, shieldImg: false, stun: 2000, farStunned: false, bossStunned: false });
});

test('GRAVITY WELL: a 2.5 s singularity at the aim point pulls enemies in, then collapses for damage', async ({ page }) => {
    await boot(page, 'feeltest', save({ selectedAbility: 'gravity_well' }));
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const p = g.player;
        g.enemies.clear();
        p.aim = 0;
        g.input_.mouseAimAt = -1e9; // aim from p.aim, not the mouse
        g.abilities.cast();
        const w = g.abilities.well;
        const life = w.until - g.simNow;
        // Pull and collapse are checked on separate dummies. `e` starts 240 px out (inside the 260 px
        // pull radius) and, pulled ~80 px, still ends outside the 130 px collapse radius; `core` sits inside it.
        const e = g.enemies.spawn('dummy', w.x, w.y + 240, 1, { hp: 10000 });
        const core = g.enemies.spawn('dummy', w.x + 60, w.y, 1, { hp: 10000 });
        // 300 ms of game (sim) time, not wall time: a hitch under parallel test load must not shorten the pull.
        const s0 = g.simNow;
        while (g.simNow - s0 < 300) await new Promise((res) => setTimeout(res, 16));
        const pulled = 240 - Math.hypot(e.x - w.x, e.y - w.y);
        const pulledEndDist = Math.hypot(e.x - w.x, e.y - w.y);
        w.until = g.simNow;
        await new Promise((res) => setTimeout(res, 80));
        return { life, dx: w.x - p.x, pulled, pulledEndDist, gone: g.abilities.well === null, hit: core.hp < 10000 };
    });
    expect(r.life).toBe(2500);
    expect(r.dx).toBeGreaterThan(150);
    expect(r.pulled).toBeGreaterThan(60); // 260 px/s over 300 ms of sim time is ~78 px
    expect(r.pulledEndDist).toBeGreaterThan(130); // the pulled dummy stays outside the collapse radius
    expect(r).toMatchObject({ gone: true, hit: true });
});

// ----- Input -----

test('input: F casts, Q and E never do; pad Y casts; touch ABILITY casts', async ({ page }) => {
    await page.addInitScript(() => {
        const btn = () => ({ pressed: false, touched: false, value: 0 });
        window.__pad = { index: 0, id: 'Test Pad', connected: true, mapping: 'standard', timestamp: 0, buttons: Array.from({ length: 17 }, btn), axes: [0, 0, 0, 0] };
        Object.defineProperty(Navigator.prototype, 'getGamepads', { value() { return [window.__pad]; }, configurable: true });
    });
    await boot(page, 'feeltest', null, '/?touch=1');
    const casts = () => page.evaluate(() => window.__sov.game().abilities.casts);
    const reset = () => page.evaluate(() => { const g = window.__sov.game(); g.abilities.readyAt = 0; g.enemies.clear(); });
    await reset();
    await page.keyboard.press('q');
    await page.keyboard.press('q');
    await page.keyboard.press('e');
    await page.waitForTimeout(150);
    expect(await casts()).toBe(0);
    await page.keyboard.press('f');
    await expect.poll(casts).toBe(1);

    await reset();
    await page.evaluate(() => { window.__pad.buttons[3] = { pressed: true, touched: true, value: 1 }; });
    await expect.poll(casts).toBe(2);
    await page.evaluate(() => { window.__pad.buttons[3] = { pressed: false, touched: false, value: 0 }; });

    await reset();
    await page.evaluate(() => {
        const tc = window.__NEON.scene.getScene('SovHud').touch;
        const b = tc.buttons.find((x) => x.id === 'ability');
        tc.onDown({ id: 9, x: b.x, y: b.y });
        tc.onUp({ id: 9 });
    });
    await expect.poll(casts).toBe(3);

    const src = await page.evaluate(async () => (await (await fetch('/src/systems/InputSystem.js')).text()));
    expect(src).toMatch(/case K\.F: this\.press\('ability'\)/);
    expect(src).not.toMatch(/case K\.(Q|E): this\.press\('ability'\)/);
});

test('HUD: the ability icon dims with a seconds counter on cooldown and is full colour when ready', async ({ page }) => {
    await boot(page, 'feeltest', save({ selectedAbility: 'emp_shockwave' }));
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const hud = window.__NEON.scene.getScene('SovHud');
        const wait = (ms) => new Promise((res) => setTimeout(res, ms));
        await wait(50);
        const ready = { key: hud.abilIcon.texture.key, alpha: hud.abilIcon.alpha, text: hud.t.abil.text };
        g.abilities.cast();
        await wait(50);
        const cd = { alpha: hud.abilIcon.alpha, text: hud.t.abil.text, left: g.abilities.remaining() };
        return { ready, cd };
    });
    expect(r.ready).toEqual({ key: 'sov:ability/emp_shockwave', alpha: 1, text: '' });
    expect(r.cd.alpha).toBeLessThan(1);
    expect(r.cd.text).toBe(String(Math.ceil(r.cd.left / 1000)));
    expect(r.cd.text).toBe('10');
});

// ----- MetaSave and the loadout -----

test('MetaSave: a legacy save gets hero / ability defaults silently and keeps its data', async ({ page }) => {
    const warns = [];
    page.on('console', (m) => { if (m.type() === 'warning' && m.text().includes('MetaSave')) warns.push(m.text()); });
    await boot(page, null, save({ cores: 77, highScore: 1234, unlockedStyles: ['neon_katana', 'twin_daggers'], selectedStyle: 'twin_daggers', clearedWaves: [1, 2] }));
    const d = await page.evaluate(() => window.__NEON.registry.get('sovMeta').data);
    expect(d).toMatchObject({ cores: 77, highScore: 1234, selectedStyle: 'twin_daggers', clearedWaves: [1, 2], selectedHero: 'kairo', selectedAbility: 'phase_blink' });
    expect(d.unlockedStyles).toEqual(['neon_katana', 'twin_daggers']);
    expect(warns).toEqual([]);
});

test('MetaSave: hero / weapon / ability round-trip across a reload; unknown ids are refused', async ({ page }) => {
    await boot(page, null, save({ unlockedStyles: ['neon_katana', 'heavy_odachi'] }));
    const ok = await page.evaluate(() => {
        const m = window.__NEON.registry.get('sovMeta');
        return [m.selectHero('nyx'), m.selectStyle('heavy_odachi'), m.selectAbility('gravity_well'), m.selectHero('nobody'), m.selectStyle('rail_spear')];
    });
    expect(ok).toEqual([true, true, true, false, false]);
    await page.reload();
    await page.waitForFunction(() => !!window.__sov);
    await toMenu(page);
    const d = await page.evaluate(() => window.__NEON.registry.get('sovMeta').data);
    expect([d.selectedHero, d.selectedStyle, d.selectedAbility]).toEqual(['nyx', 'heavy_odachi', 'gravity_well']);
});

test('loadout menu: 4 heroes, owned weapons only, 4 abilities; picks save at once and PLAY runs that build', async ({ page }) => {
    await boot(page, null, save({ unlockedStyles: ['neon_katana', 'heavy_odachi'] })); // lands on SovMenu
    const opts = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('SovMenu');
        return { hero: m.loadoutOptions('hero'), style: m.loadoutOptions('style'), ability: m.loadoutOptions('ability') };
    });
    expect(opts).toEqual({
        hero: ['kairo', 'vex', 'titan09', 'nyx'], style: ['neon_katana', 'heavy_odachi'],
        ability: ['phase_blink', 'shadow_decoy', 'emp_shockwave', 'gravity_well'],
    });
    const picks = () => page.evaluate((k) => { const d = JSON.parse(localStorage.getItem(k) || '{}'); return [d.selectedHero, d.selectedStyle, d.selectedAbility].join(' '); }, META);
    await page.waitForTimeout(80);
    for (const [key, want] of [['1', 'vex neon_katana phase_blink'], ['1', 'titan09 neon_katana phase_blink'], ['2', 'titan09 heavy_odachi phase_blink'], ['3', 'titan09 heavy_odachi shadow_decoy']]) {
        await page.keyboard.press(key);
        await expect.poll(picks).toBe(want); // each pick saves at once
    }
    await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('SovMenu');
        const box = m.slots[2].box;
        box.emit('pointerdown', { x: box.x + 50, rightButtonDown: () => false }); // right half: forward -> emp_shockwave
    });
    await expect.poll(picks).toBe('titan09 heavy_odachi emp_shockwave');
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__sov.game()?.sys.isActive() && window.__sov.game().simNow > 0);
    const g = await page.evaluate(() => {
        const s = window.__sov.game();
        return { loadout: s.loadout, mismatch: s.loadoutMismatch, key: s.player.sprite.texture.key, ability: s.abilities.id, hp: s.player.stats.maxHp };
    });
    expect(g).toEqual({ loadout: { hero: 'titan09', style: 'heavy_odachi', ability: 'emp_shockwave' }, mismatch: false, key: 'player-idle-odachi-titan09', ability: 'emp_shockwave', hp: 140 });

    await page.reload();
    await page.waitForFunction(() => !!window.__sov);
    await toMenu(page);
    const names = await page.evaluate(() => window.__NEON.scene.getScene('SovMenu').slots.map((s) => s.name.text));
    expect(names).toEqual(['TITAN-09', 'HEAVY ODACHI', 'EMP SHOCKWAVE  10s']);
});

// ----- Game Over: one more run -----

test('retention line: cheapest next unlock, weapon wins ties, maxed fallback, no crash on bad saves', async ({ page }) => {
    await boot(page, null);
    const r = await page.evaluate(async () => {
        const { nextUnlock, nextUnlockText, ALL_UNLOCKED_TEXT } = await import('/src/scenes/GameOverScene.js');
        const { defaultMeta } = await import('/src/systems/MetaSave.js');
        const fresh = { ...defaultMeta(), cores: 9 };
        const lvl = (n) => Object.fromEntries(Object.keys(fresh.upgrades).map((k) => [k, n]));
        return {
            fresh: nextUnlockText(fresh),
            upgradesAt3: nextUnlock({ ...fresh, upgrades: lvl(3) }),  // next upgrade 110 vs Twin Daggers 75 -> weapon
            upgradesAt2: nextUnlock({ ...fresh, upgrades: lvl(2) }),  // next upgrade 60 vs 75 -> upgrade
            maxed: nextUnlockText({ ...fresh, upgrades: lvl(5), unlockedStyles: ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear'] }),
            onlySpear: nextUnlock({ ...fresh, upgrades: lvl(5), unlockedStyles: ['neon_katana', 'twin_daggers', 'heavy_odachi'] }),
            all: ALL_UNLOCKED_TEXT,
            broken: [nextUnlockText(undefined), nextUnlockText(null), nextUnlockText({ unlockedStyles: 'x', upgrades: null, cores: 'lots' })],
        };
    });
    expect(r.fresh).toBe('NEXT UNLOCK: REINFORCED CHASSIS — 9/15 CYBER CORES');
    expect(r.upgradesAt3).toMatchObject({ kind: 'weapon', id: 'twin_daggers', cost: 75 });
    expect(r.upgradesAt2).toMatchObject({ kind: 'upgrade', cost: 60 });
    expect(r.maxed).toBe(r.all);
    expect(r.onlySpear).toMatchObject({ id: 'rail_spear', cost: 150 });
    for (const t of r.broken) expect(t).toBe('NEXT UNLOCK: REINFORCED CHASSIS — 0/15 CYBER CORES');
});

test('Game Over shows the next-unlock line above the buttons (fresh and corrupted saves)', async ({ page }) => {
    for (const seed of [null, '{oops']) {
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        if (seed) await page.evaluate(([k, v]) => localStorage.setItem(k, v), [META, seed]);
        else await page.goto('/').then(() => page.evaluate((k) => localStorage.removeItem(k), META));
        await page.goto('/');
        await page.waitForFunction(() => !!window.__sov);
        await toMenu(page);
        await page.evaluate(() => window.__NEON.scene.start('SovGameOver', { score: 0, waveReached: 1 }));
        await page.waitForFunction(() => window.__NEON.scene.isActive('SovGameOver'));
        const r = await page.evaluate(() => {
            const s = window.__NEON.scene.getScene('SovGameOver');
            const b = s.nextLine.getBounds();
            const btnTop = Math.min(...s.children.list.filter((o) => o.type === 'Rectangle').map((o) => o.getBounds().y));
            return { text: s.nextLine.text, bottom: b.y + b.height, btnTop };
        });
        expect(r.text).toBe('NEXT UNLOCK: REINFORCED CHASSIS — 0/15 CYBER CORES');
        expect(r.bottom).toBeLessThan(r.btnTop);
        expect(errors).toEqual([]);
    }
});
