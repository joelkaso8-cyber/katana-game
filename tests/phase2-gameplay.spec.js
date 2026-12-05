// Phase 2 in the running game: hook emission order and payloads, the four active
// abilities through AbilitySystem, weapon combo chains and traits, biome loading,
// and the Vex-below-Nyx dash invariant at runtime. Under Playwright the menu and
// Loadout screen are skipped, so each test seeds the saved loadout it needs.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const WEAPON_KEYS = {
    HEAVY_CLAYMORE: 'neon_katana_weapon_heavy_claymore',
    TWIN_DAGGERS: 'neon_katana_weapon_twin_daggers',
    RAIL_SPEAR: 'neon_katana_weapon_rail_spear',
};

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

function saveWith(extra) {
    return JSON.stringify({
        schemaVersion: 2, trueEndingUnlocked: false,
        achievements: {
            parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
            shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
        },
        lifetime: { totalParries: 0, peakShards: 0 },
        unlockedCharacters: ['KAZE', 'VEX', 'TITAN_X', 'NYX'],
        ...extra,
    });
}

/** Seeds a loadout (all characters and weapons owned) and plays into wave 1. */
async function runWith(page, { character = 'KAZE', weapon = 'KATANA', ability, biome } = {}) {
    const extra = { selectedCharacter: character };
    if (ability) extra.selectedAbility = ability;
    if (biome) extra.selectedBiome = biome;
    const values = {
        [INTRO_SEEN]: '1', neon_katana_schema_version: '2', neon_katana_save_v2: saveWith(extra),
        neon_katana_equipped_weapon: weapon,
    };
    for (const k of Object.values(WEAPON_KEYS)) values[k] = '1';
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto('/');
    // Campaign runs open with the intro dialogue (TAB skips it). Biome runs have no
    // story since Phase 3, so they go straight to wave 1.
    await page.waitForFunction(() => {
        const g = window.__NEON?.scene?.getScene('Game');
        return window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true
            || !!(g && g.biomeRun && g.waveState === 'active');
    }, null, { timeout: 10_000 });
    if (await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible === true)) await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active' && g.enemies.length >= 2;
    }, null, { timeout: 10_000 });
    // Freeze the wave-1 rushers out of the way and make the hero untouchable by default.
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.player.invincibleUntil = Infinity;
        for (const e of g.enemies) { e.sprite.body.reset(2250, 600); e.stunnedUntil = Infinity; }
        g.hooks.log.length = 0;
    });
}

const tap = async (page, key, ms = 60) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); };
const log = (page) => page.evaluate(() => window.__NEON.scene.getScene('Game').hooks.log.map(({ seq, ...rest }) => rest));

// ---------------------------------------------------------------- hooks

test('hooks: a killing melee parry emits onHit, then onParry, then onDamaged { blocked: true }', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page);
    const out = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies[0];
        e.hp = 0.5;
        e.invincibleUntil = 0;
        e.state = 'telegraph';
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        return { log: g.hooks.log.map(({ seq, ...r }) => r), rusher: CONFIG.RUSHER_DAMAGE };
    });
    expect(out.log).toEqual([
        { name: 'onHit', damage: 1, source: 'slash', comboStep: 0, result: 'kill' },
        { name: 'onParry', kind: 'melee', bullet: null, amount: out.rusher },
        { name: 'onDamaged', amount: out.rusher, blocked: true, source: 'melee' },
        { name: 'onKill', airborne: false, element: null }, // Protocol Chips M2: registerKill emits onKill
    ]);
    expect(errors).toEqual([]);
});

test('hooks: a bullet parry, a deflected hit and a hit taken carry source, amount and blocked', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page);
    const out = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const legacy = [];
        const onLegacy = (amount) => legacy.push(amount);
        g.events.on('player-damaged', onLegacy);
        // Parry a gunner bullet with a live blade.
        const b = new Bullet(g, p.sprite.x + p.facing * 38, p.sprite.y, -p.facing * 100, 0);
        g.bullets.push(b);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        // The deflected bullet hits an enemy: onHit with source 'deflect', credited to the parrier.
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        b.sprite.body.reset(e.sprite.x, e.sprite.y);
        const gone = g.checkBulletHits(b);
        // A hit taken: the legacy event keeps its number payload, the hook gets the object.
        p.invincibleUntil = 0;
        p.takeDamage(10, p.sprite.x + 30, 'melee');
        p.invincibleUntil = Infinity;
        g.events.off('player-damaged', onLegacy);
        return { log: g.hooks.log.map(({ seq, ...r }) => r), legacy, gone, bulletDmg: CONFIG.BULLET_DAMAGE, deflectedBy: b.deflectedBy === p };
    });
    expect(out.log).toEqual([
        { name: 'onParry', kind: 'bullet', enemy: null, amount: out.bulletDmg },
        { name: 'onDamaged', amount: out.bulletDmg, blocked: true, source: 'bullet' },
        { name: 'onHit', damage: 1, source: 'deflect', comboStep: null, result: 'hit' },
        { name: 'onDamaged', amount: 13, blocked: false, source: 'melee' }, // 10 x waveDamageMult(1)
    ]);
    expect(out.legacy).toEqual([13]); // blocked hits never reach the old 'player-damaged' listeners
    expect(out.gone).toBe(true);
    expect(out.deflectedBy).toBe(true);
    expect(errors).toEqual([]);
});

test('hooks: onDash on a real dash; onComboDecay on timeout and on damage', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page);
    await tap(page, 'Shift');
    expect((await log(page)).filter((h) => h.name === 'onDash')).toEqual([{ name: 'onDash' }]);
    const timeout = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.hooks.log.length = 0;
        g.combo = 3;
        g.comboTimer = 1;
        g.updateCombo(5);
        return g.hooks.log.map(({ seq, ...r }) => r);
    });
    expect(timeout).toEqual([{ name: 'onComboDecay', combo: 3, rank: 'C', reason: 'timeout' }]);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.hooks.log.length = 0;
        g.combo = 6;
        g.comboTimer = 99999;
        g.player.invincibleUntil = 0;
        g.player.takeDamage(1, g.player.sprite.x + 30, 'bullet');
        g.player.invincibleUntil = Infinity;
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').combo === 0);
    expect((await log(page)).filter((h) => h.name === 'onComboDecay')).toEqual([
        { name: 'onComboDecay', combo: 6, rank: 'B', reason: 'damage' },
    ]);
    expect(errors).toEqual([]);
});

test('Kinetic Armor slam reports onHit with source kinetic_armor (not ability)', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { character: 'TITAN_X' });
    const sources = await page.evaluate(async () => {
        const { PASSIVES } = await import('/src/characters.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        e.sprite.body.reset(p.sprite.x + 40, p.sprite.y);
        g.kineticSlam(p, PASSIVES.KINETIC_ARMOR);
        return g.hooks.log.filter((h) => h.name === 'onHit').map((h) => h.source);
    });
    expect(sources).toEqual(['kinetic_armor']);
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- abilities

test('Phase Blink on Q: onAbilityActivate precedes the backstab onHit; a second press is gated by the cooldown', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { ability: 'PHASE_BLINK' });
    const setup = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        e.sprite.body.reset(p.sprite.x + 200, p.sprite.y);
        window.__e = e;
        return { ex: e.sprite.x, ew: e.width, base: g.bladeDamage() };
    });
    await tap(page, 'q');
    await tap(page, 'q');
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        return {
            log: g.hooks.log.map(({ seq, ...r }) => r).filter((h) => h.name !== 'onDash'),
            px: p.sprite.x, facing: p.facing, lost: 100 - window.__e.hp,
            remaining: p.abilities.remaining('ability'), ready: p.abilities.canUse('ability'),
        };
    });
    expect(out.log).toEqual([
        { name: 'onAbilityActivate', abilityId: 'PHASE_BLINK', effectType: 'blink', cooldownMs: 7000 },
        { name: 'onHit', damage: setup.base * 2.5, source: 'ability', comboStep: null, result: 'hit' },
    ]);
    expect(out.px).toBeCloseTo(setup.ex + setup.ew / 2 + 46, 0);
    expect(out.facing).toBe(-1);
    expect(out.lost).toBeCloseTo(setup.base * 2.5, 6);
    expect(out.ready).toBe(false);
    expect(out.remaining).toBeGreaterThan(6000);
    expect(errors).toEqual([]);
});

test('Shadow Decoy draws aggro, then bursts on expiry and leaves the target list', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { ability: 'SHADOW_DECOY' });
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        e.sprite.body.reset(p.sprite.x + 60, p.sprite.y);
        const used = p.abilityCtl.tryActivate();
        const decoy = g.decoys[0];
        const targetsDecoy = g.enemyTarget(e.sprite.x, e.sprite.y) === decoy;
        const lootStaysHero = g.nearestPlayer(e.sprite.x, e.sprite.y) === p;
        p.abilities.tick(3000);
        return { used, targetsDecoy, lootStaysHero, after: g.decoys.length, lost: 100 - e.hp, dmg: g.playerDamage() * 3 };
    });
    expect(out).toMatchObject({ used: true, targetsDecoy: true, lootStaysHero: true, after: 0 });
    expect(out.lost).toBeCloseTo(out.dmg, 6);
    expect(errors).toEqual([]);
});

test('EMP Shockwave clears enemy bullets, strips shields, stuns and chips', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { ability: 'EMP_SHOCKWAVE' });
    const out = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { ABILITIES } = await import('/src/data/abilities.js');
        const P = ABILITIES.EMP_SHOCKWAVE.params;
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        e.stunnedUntil = 0;
        e.shieldHp = 2;
        e.sprite.body.reset(p.sprite.x + 200, p.sprite.y);
        const b = new Bullet(g, p.sprite.x + 120, p.sprite.y, 0, 0);
        g.bullets.push(b);
        p.abilityCtl.tryActivate();
        p.abilityCtl.update(P.expandMs);
        const res = {
            bulletGone: !b.sprite.active, shield: e.shieldHp, stunned: e.stunnedUntil > g.runTime,
            lost: 100 - e.hp, dmg: g.playerDamage() * P.damage,
        };
        p.abilities.tick(P.expandMs);
        res.ended = p.abilityCtl.active === null;
        return res;
    });
    expect(out).toMatchObject({ bulletGone: true, shield: 0, stunned: true, ended: true });
    expect(out.lost).toBeCloseTo(out.dmg, 6);
    expect(errors).toEqual([]);
});

test('Gravity Well pulls enemies toward its centre, then collapses for damage', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { ability: 'GRAVITY_WELL' });
    const out = await page.evaluate(async () => {
        const { ABILITIES } = await import('/src/data/abilities.js');
        const P = ABILITIES.GRAVITY_WELL.params;
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        p.abilityCtl.tryActivate();
        const c = p.abilityCtl.active.state.center;
        e.sprite.body.reset(c.x + 150, c.y);
        p.abilityCtl.update(16);
        const vx = e.sprite.body.velocity.x;
        p.abilities.tick(P.durationMs);
        return { vx, pull: P.pullSpeed, lost: 100 - e.hp, dmg: g.playerDamage() * P.collapseDamage, ended: p.abilityCtl.active === null };
    });
    expect(out.vx).toBe(-out.pull);
    expect(out.lost).toBeCloseTo(out.dmg, 6);
    expect(out.ended).toBe(true);
    expect(errors).toEqual([]);
});

for (const ability of ['SHADOW_DECOY', 'EMP_SHOCKWAVE', 'PHASE_BLINK', 'GRAVITY_WELL']) {
    test(`${ability} triggers from the Q key with no console errors and shows a HUD ring`, async ({ page }) => {
        const errors = trackErrors(page);
        await runWith(page, { ability });
        await tap(page, 'q');
        await page.waitForTimeout(150);
        const out = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const ui = window.__NEON.scene.getScene('UI');
            return {
                activations: g.hooks.log.filter((h) => h.name === 'onAbilityActivate').map((h) => h.abilityId),
                ring: ui.abilityRing ? ui.abilityRing.def.id : null,
                progress: g.player.abilities.progress('ability'),
            };
        });
        expect(out.activations).toEqual([ability]);
        expect(out.ring).toBe(ability);
        expect(out.progress).toBeLessThan(1);
        expect(errors).toEqual([]);
    });
}

// ---------------------------------------------------------------- weapons

test('Cyber-Katana: the 3-hit chain cycles within the reset window, and a cut right after a dash hits 1.5x', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { weapon: 'KATANA' });
    const out = await page.evaluate(async () => {
        const { WEAPONS, COMBO_CHAIN_RESET_MS } = await import('/src/data/weapons.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const steps = [];
        for (let i = 0; i < 4; i++) {
            p.startSlash();
            steps.push({ step: p.chainStep, w: p.getSlashRect().w, windup: p.slashTimer });
            p.slashState = 'idle';
            p.sinceSlashMs = COMBO_CHAIN_RESET_MS - 1;
        }
        p.sinceSlashMs = COMBO_CHAIN_RESET_MS + 1;
        p.startSlash();
        const afterGap = p.chainStep;
        p.slashState = 'idle';
        p.chainStep = 0;
        const swing = p.currentSwing();
        const base = g.slashDamage(p, swing);
        p.abilities.reset('dash');
        p.abilities.use('dash');
        const fresh = g.slashDamage(p, swing);
        const sp = WEAPONS.KATANA.special.params;
        p.abilities.tick(CONFIG.DASH_DURATION + sp.windowMs + 1);
        const stale = g.slashDamage(p, swing);
        return { steps, afterGap, base, fresh, stale, widths: WEAPONS.KATANA.comboChain.map((s) => s.hitbox.w), windup: CONFIG.SLASH_WINDUP };
    });
    expect(out.steps.map((s) => s.step)).toEqual([0, 1, 2, 0]);
    expect(out.steps.map((s) => s.w)).toEqual([out.widths[0], out.widths[1], out.widths[2], out.widths[0]]);
    expect(out.steps[0].windup).toBe(out.windup);
    expect(out.afterGap).toBe(0);
    expect(out.fresh / out.base).toBeCloseTo(1.5, 6);
    expect(out.stale).toBe(out.base);
    expect(errors).toEqual([]);
});

test('Heavy Nodachi: parried bullets return at 2x speed and size; one blocked cut breaks a shield', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { weapon: 'HEAVY_CLAYMORE' });
    const out = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const b = new Bullet(g, p.sprite.x + p.facing * 40, p.sprite.y, -p.facing * 100, 0);
        g.bullets.push(b);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        const v = b.sprite.body.velocity;
        const speed = Math.hypot(v.x, v.y);
        // A shielded enemy blocks the cut, and the shield shatters.
        const e = g.enemies[0];
        e.hp = 100;
        e.invincibleUntil = 0;
        e.shieldHp = 3;
        e.guard = () => (e.shieldHp > 0 ? 'blocked' : null);
        e.sprite.body.reset(p.sprite.x + p.facing * 40, p.sprite.y);
        p.slashState = 'active';
        p.slashHits = new Set();
        g.checkSlashHitsFor(p);
        p.slashState = 'idle';
        return { speed, size: b.size, base: CONFIG.BULLET_DEFLECT_SPEED, baseSize: CONFIG.BULLET_SIZE, shield: e.shieldHp, hp: e.hp };
    });
    expect(out.speed).toBeCloseTo(out.base * 2, 3);
    expect(out.size).toBe(out.baseSize * 2);
    expect(out).toMatchObject({ shield: 0, hp: 100 });
    expect(errors).toEqual([]);
});

test('Twin Kunai: every 3rd slash hit throws a piercing kunai that damages enemies down the line', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { weapon: 'TWIN_DAGGERS' });
    const counts = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        p.facing = 1;
        const [a, b] = g.enemies;
        b.hp = 100;
        b.invincibleUntil = 0;
        b.sprite.body.reset(p.sprite.x + 300, p.sprite.y);
        window.__b = b;
        const out = [];
        for (let i = 0; i < 3; i++) {
            a.hp = 100;
            a.invincibleUntil = 0;
            a.state = 'patrol';
            a.sprite.body.reset(p.sprite.x + 34, p.sprite.y);
            p.slashState = 'active';
            p.slashHits = new Set();
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            out.push(g.kunais.length);
        }
        a.sprite.body.reset(2250, 600);
        return out;
    });
    expect(counts).toEqual([0, 0, 1]);
    await page.waitForFunction(() => window.__b.hp < 100, null, { timeout: 3_000 });
    expect((await log(page)).some((h) => h.name === 'onHit' && h.source === 'kunai')).toBe(true);
    expect(errors).toEqual([]);
});

test('Plasma Rail-Spear: cuts straight through shields and knocks armoured types back 1.6x harder', async ({ page }) => {
    const errors = trackErrors(page);
    await runWith(page, { weapon: 'RAIL_SPEAR' });
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const e = g.enemies[0];
        const cut = (type) => {
            e.type = type;
            e.hp = 100;
            e.invincibleUntil = 0;
            e.state = 'patrol';
            e.sprite.body.reset(p.sprite.x + p.facing * 60, p.sprite.y);
            p.chainStep = 0;
            p.slashState = 'active';
            p.slashHits = new Set();
            g.checkSlashHitsFor(p);
            p.slashState = 'idle';
            return { vx: Math.abs(e.sprite.body.velocity.x), lost: 100 - e.hp };
        };
        e.shieldHp = 3;
        e.guard = () => (e.shieldHp > 0 ? 'blocked' : null);
        const shielded = cut('rusher');
        const shieldAfter = e.shieldHp;
        const plain = cut('rusher');
        const armoured = cut('brute');
        e.type = 'rusher';
        return { shielded, shieldAfter, plain, armoured };
    });
    expect(out.shielded.lost).toBeGreaterThan(0);  // the shield never blocked it
    expect(out.shieldAfter).toBe(3);               // ...and was not spent
    expect(out.armoured.vx / out.plain.vx).toBeCloseTo(1.6, 3);
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- biomes and invariants

for (const [biome, mapId] of [
    ['NEON_ROOFTOPS', 'NEON_ROOFTOPS'], ['SUBTERRANEAN_REACTOR', 'SUBTERRANEAN_REACTOR'],
    ['SKY_TEMPLE', 'SKY_TEMPLE'], ['ORBITAL_SPIRE', 'ORBITAL_SPIRE'], ['ENDLESS_ROTATION', 'NEON_ROOFTOPS'],
]) {
    test(`biome ${biome} loads its map: palette, ledges and gravity from maps.js`, async ({ page }) => {
        const errors = trackErrors(page);
        await runWith(page, { biome, character: 'TITAN_X' });
        const out = await page.evaluate(async (id) => {
            const { MAPS } = await import('/src/data/maps.js');
            const g = window.__NEON.scene.getScene('Game');
            const m = MAPS[id];
            return {
                mapId: g.runConfig.mapId, theme: g.arena.theme.name, ledges: g.arena.platforms.length,
                expectedLedges: m.platforms.length, gravity: g.player.gravityScale,
                expectedGravity: 1.2 * m.atmosphere.gravityScale, hazard: g.hazards.kind,
            };
        }, mapId);
        expect(out.mapId).toBe(mapId);
        expect(out.ledges).toBe(out.expectedLedges);
        expect(out.gravity).toBeCloseTo(out.expectedGravity, 9);
        expect(out.hazard).toBeNull();
        expect(errors).toEqual([]);
    });
}

test('campaign biome keeps the story run: stage themes, no biome map', async ({ page }) => {
    await runWith(page, { biome: 'CAMPAIGN' });
    const out = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { mode: g.runConfig.mode, map: g.biomeMap, theme: g.arena.theme.name };
    });
    expect(out).toEqual({ mode: 'campaign', map: null, theme: 'NEON SLUMS' });
});

test('dash invariant at runtime: Vex dashes strictly faster than Nyx (and everyone else)', async ({ page }) => {
    await runWith(page);
    const cds = await page.evaluate(async () => {
        const c = await import('/src/characters.js');
        const p = window.__NEON.scene.getScene('Game').player;
        const out = {};
        for (const id of c.CHARACTER_ORDER) {
            p.setCharacter(c.resolveCharacter(id));
            out[id] = p.dashCooldown();
        }
        p.setCharacter(c.resolveCharacter('KAZE'));
        return out;
    });
    expect(cds.VEX).toBeLessThan(cds.NYX);
    for (const id of ['KAZE', 'TITAN_X', 'NYX']) expect(cds.VEX).toBeLessThan(cds[id]);
});
