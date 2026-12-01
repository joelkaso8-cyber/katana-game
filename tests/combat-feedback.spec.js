// Combat feedback pass: frame-delta clamp, Phase Shot ends when spent or off the arena,
// Deflect stuns the exact attacker, telegraph audio cues, floating damage numbers,
// "Eliminated by" on the Game Over card, and Endless Rotation's between-biome pick.
// Live runs on the fixed-step clock, like main-expansion.spec.js.
import { test, expect } from '@playwright/test';

const SAVE = (extra = {}) => JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: {
        parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
        shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
    },
    lifetime: { totalParries: 0, peakShards: 0 },
    selectedBiome: 'CYBER_CITY',
    ...extra,
});

// Every test must run without a console error or an uncaught exception.
let errors = [];
test.beforeEach(({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
});
test.afterEach(() => expect(errors).toEqual([]));

async function startRun(page, extra = {}) {
    const values = { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: SAVE(extra) };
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
        window.__step = async (n = 1, dt = DT) => {
            for (let i = 0; i < n; i++) { now += dt; t += dt; game.step(t, dt); await Promise.resolve(); }
        };
        const g = game.scene.getScene('Game');
        g.props.clear();
        g.player.invincibleUntil = 1e15;
        for (const e of g.enemies) { e.state = 'recover'; e.stateTimer = 1e9; e.sprite.body.reset(2250, 600); }
    });
}

test('1a. a long frame advances the run by at most 50 ms', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const before = g.runTime;
        await window.__step(1, 400); // a 400 ms hitch (tab switch, GC pause)
        return g.runTime - before;
    });
    expect(r).toBeCloseTo(50, 6);
});

test('1b. Phase Shot finishes as soon as it leaves the arena or spends its range', async ({ page }) => {
    await startRun(page, { selectedAbility: 'PHASE_SHOT' });
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const ctl = p.abilityCtl;
        const fire = async (x) => {
            p.sprite.body.reset(x, p.sprite.y);
            p.facing = 1;
            p.abilities.reset('ability');
            ctl.tryActivate();
            const started = !!ctl.active;
            let frames = 0;
            while (ctl.active && frames < 400) { await window.__step(1); frames++; }
            return { started, frames, effects: p.abilities.activeEffects('ability').length };
        };
        return { edge: await fire(g.worldWidth - 60), field: await fire(100) };
    });
    // Off the right edge after a few frames (the old code waited out a 1.3 s timeout).
    expect(r.edge.started).toBe(true);
    expect(r.edge.frames).toBeLessThan(12);
    // 1100 px at 900 px/s: ~73 frames, well before the 3.7 s safety timeout.
    expect(r.field.frames).toBeGreaterThan(60);
    expect(r.field.frames).toBeLessThan(80);
    expect(r.field.effects).toBe(0);
});

test('1c. Deflect stuns the attacker itself; a hazard name falls back to the nearest enemy', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const y = p.sprite.y;
        const near = g.spawnEnemy('rusher', { x: p.sprite.x + 40, y }, 0, { eliteMod: null });
        const far = g.spawnEnemy('rusher', { x: p.sprite.x + 140, y }, 0, { eliteMod: null });
        p.parryUntil = g.runTime + 1000;
        const hp0 = p.hp;
        const landed = p.takeDamage(20, near.sprite.x, 'melee', far);
        const first = { landed, hp: p.hp === hp0, far: far.stunnedUntil > g.runTime, near: (near.stunnedUntil || 0) > g.runTime };
        p.takeDamage(20, near.sprite.x, 'melee', 'Laser Grid');
        return { first, fallbackNear: near.stunnedUntil > g.runTime };
    });
    expect(r.first).toEqual({ landed: false, hp: true, far: true, near: false });
    expect(r.fallbackNear).toBe(true);
});

test('2. telegraph cues: once per archetype wind-up, vents, biome hazard warnings; every cue shape builds', async ({ page }) => {
    await startRun(page, { selectedBiome: 'NEON_ROOFTOPS' }); // laser grids: off -> warn -> live
    await page.mouse.click(5, 5); // a gesture: audio unlocks
    const r = await page.evaluate(async () => {
        const { audio, SoundFX } = await import('/src/audio.js');
        const g = window.__NEON.scene.getScene('Game');
        const calls = [];
        const real = audio.playTelegraph;
        audio.playTelegraph = (kind) => calls.push(kind);
        const x = g.player.sprite.x + 600;
        const y = g.player.sprite.y;
        const stalker = g.spawnEnemy('stalker', { x, y }, 0, { eliteMod: null });
        stalker.setState('telegraph', 500);
        stalker.setState('telegraph', 500); // still winding up: no second cue
        stalker.setState('recover', 100);
        stalker.setState('telegraph', 500);
        const brute = g.spawnEnemy('brute', { x, y }, 0, { eliteMod: null });
        brute.setState('telegraph', 500);
        const archetypes = calls.splice(0);
        g.hazards.setup(20, false, g.player.sprite.x);
        const v = g.hazards.vents[0];
        v.phase = 'idle';
        v.t = 0;
        g.hazards.update(1);
        const vent = calls.splice(0);
        // Neon Rooftops' laser grids: run their clock ~8 s and collect the warnings.
        for (let i = 0; i < 500; i++) g.biomeHazards.update(16);
        const biome = calls.splice(0);
        audio.playTelegraph = real;
        // The real graph (unwrapped, so a broken node would throw here).
        const built = [];
        for (const k of ['sniper', 'laser', 'brute', 'geyser', 'stalker', 'teleport', 'emp', 'other']) {
            SoundFX.prototype.playTelegraph.call(audio, k);
            built.push(k);
        }
        return { archetypes, vent, biome, built, ctx: audio.ctx ? audio.ctx.state : 'none' };
    });
    expect(r.archetypes).toEqual(['stalker', 'stalker', 'brute']);
    expect(r.vent).toEqual(['geyser']);
    expect(r.biome.length).toBeGreaterThan(0);
    expect(r.biome.every((k) => k === 'laser')).toBe(true);
    expect(r.biome.length).toBeLessThanOrEqual(2); // in-sync grids share one cue per warning
    expect(r.built).toHaveLength(8);
    expect(r.ctx).toBe('running'); // the cues really ran through Web Audio
});

test('2b. a Warden encounter cues every move with its mapped telegraph', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { audio } = await import('/src/audio.js');
        const { MAPS } = await import('/src/data/maps.js');
        const g = window.__NEON.scene.getScene('Game');
        // One step of every move any biome's Warden uses; short active phases keep the test quick.
        const steps = new Map();
        for (const m of Object.values(MAPS)) {
            for (const s of m.biomeWarden?.attackPattern || []) {
                if (!steps.has(s.move)) steps.set(s.move, { ...s, durationMs: s.durationMs ? 200 : undefined });
            }
        }
        const def = Object.values(MAPS).find((m) => m.biomeWarden?.base === 'guardian').biomeWarden;
        g.spawnBoss({ warden: { ...def, attackPattern: [...steps.values()] }, name: def.name, tint: def.tint, hp: 1e6 });
        let w;
        for (let i = 0; i < 120 && !(w = g.enemies.find((e) => e.isWarden)); i++) await window.__step(1);
        const cues = {};
        const real = audio.playTelegraph;
        audio.playTelegraph = (kind) => { cues[w.pattern.step.move] = kind; };
        for (let i = 0; i < 3000 && w.pattern.log.length < steps.size; i++) await window.__step(1);
        audio.playTelegraph = real;
        return { cues, performed: w.pattern.log.length, moves: steps.size };
    });
    expect(r.moves).toBe(11);
    expect(r.performed).toBe(11);
    expect(r.cues).toEqual({
        aimedShot: 'sniper', shotSpread: 'sniper', laserSweep: 'laser', plasmaGeyser: 'geyser', dash: 'brute',
        billboardDrop: 'brute', teleportBehind: 'teleport', gustPush: 'stalker', windSlash: 'stalker',
        orbitShots: 'emp', singularityPull: 'emp',
    });
});

test('3a. damage numbers: white, gold for crits, never 0, BLOCKED on a shield', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const shown = [];
        const real = g.vfx.floatText.bind(g.vfx);
        g.vfx.floatText = (x, y, text, color, size) => { shown.push([text, color]); return real(x, y, text, color, size); };
        // Wave 14 (index 13): HP ceil(2 x 2.05) = 5, so 1.4 + 2.6 leaves it standing.
        const e = g.spawnEnemy('rusher', { x: p.sprite.x + 300, y: p.sprite.y }, 13, { eliteMod: null });
        g.hitEnemy(p, e, 1.4, { source: 'ability' });
        e.invincibleUntil = 0;
        g.hitEnemy(p, e, 2.6, { source: 'ability', crit: true });
        g.vfx.damageNumber(0, 0, 0.3);
        g.vfx.damageNumber(0, 0, 5, { blocked: true });
        return shown;
    });
    expect(r).toEqual([['1', '#ffffff'], ['3', '#ffdd66'], ['1', '#ffffff'], ['BLOCKED', '#8899aa']]);
});

test('3c. an AEGIS shield shows BLOCKED for a front cut and for a deflected shot', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const shown = [];
        const real = g.vfx.floatText.bind(g.vfx);
        g.vfx.floatText = (x, y, text, color, size) => { shown.push(text); return real(x, y, text, color, size); };
        const a = g.spawnEnemy('aegis', { x: p.sprite.x + 60, y: p.sprite.y }, 0, { eliteMod: null });
        a.facing = -1; // shield toward the hero
        a.shieldHp = 999;
        const hp0 = a.hp;
        // A ground cut straight into the shield.
        p.slashState = 'active';
        p.slashHits = new Set();
        p.getSlashRect = () => ({ x: a.sprite.x - a.width / 2 - 10, y: a.sprite.y - a.height / 2, w: 20, h: a.height });
        g.checkSlashHitsFor(p);
        delete p.getSlashRect;
        p.slashState = 'idle';
        const cut = shown.splice(0);
        // A deflected shot flying into the same shield.
        const shot = new Bullet(g, a.sprite.x - a.width / 2 + 2, a.sprite.y, 300, 0, {});
        shot.deflected = true;
        const consumed = g.checkBulletHits(shot);
        shot.destroy();
        return { cut, shot: shown.splice(0), consumed, hpKept: a.hp === hp0, shieldHit: a.shieldHp < 999 };
    });
    expect(r.cut).toEqual(['BLOCKED']);
    expect(r.shot).toEqual(['BLOCKED']);
    expect(r.consumed).toBe(true);
    expect(r.hpKept).toBe(true);
    expect(r.shieldHit).toBe(true);
});

test('3b. the last hit is named on the PREDICTION FAILED card', async ({ page }) => {
    await startRun(page);
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const names = [];
        const hit = (attacker, source = 'melee') => {
            p.invincibleUntil = 0;
            p.takeDamage(1, p.sprite.x + 20, source, attacker);
            names.push(p.lastDamageBy);
        };
        const rusher = g.spawnEnemy('rusher', { x: p.sprite.x + 300, y: p.sprite.y }, 0, { eliteMod: null });
        const splitter = g.spawnEnemy('splitter', { x: p.sprite.x + 300, y: p.sprite.y }, 0, { eliteMod: null });
        hit(rusher);
        hit(splitter);
        hit('Plasma Vent', 'hazard');
        hit({ name: 'WARDEN PRIME', type: 'boss' });
        hit(null, 'bullet');
        p.takePoison(1);
        names.push(p.lastDamageBy);
        g.triggerGameOver();
        await window.__step(1);
        const ui = window.__NEON.scene.getScene('UI');
        // Breathing room: the gap to the card lines just above and below "Eliminated by".
        const el = ui.eliminatedText.getBounds();
        const others = ui.children.list.filter((o) => o.type === 'Text' && o.depth === 201 && o !== ui.eliminatedText).map((o) => o.getBounds());
        const gapAbove = Math.min(...others.filter((b) => b.centerY < el.centerY).map((b) => el.top - b.bottom));
        const gapBelow = Math.min(...others.filter((b) => b.centerY > el.centerY).map((b) => b.top - el.bottom));
        return { names, card: ui.eliminatedText.text, gapAbove, gapBelow };
    });
    expect(r.names).toEqual(['Rusher', 'Splitter', 'Plasma Vent', 'WARDEN PRIME', 'Bullet', 'Toxic Puddle']);
    expect(r.card).toBe('Eliminated by: Toxic Puddle');
    expect(r.gapAbove).toBeGreaterThanOrEqual(4);
    expect(r.gapBelow).toBeGreaterThanOrEqual(2);
    await page.screenshot({ path: test.info().outputPath('game-over-card.png') });
});

test('4. Endless Rotation: a Warden kill offers REPAIR / SHARD CACHE / EXTRA BOON before the portal', async ({ page }) => {
    await startRun(page, { selectedBiome: 'ENDLESS_ROTATION' });
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const p = g.player;
        // The pick is skipped under automation (like the perk draft); pretend to be a player.
        Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
        g.biomeWave = { ...g.biomeWave, warden: true, last: false };
        p.hp = 10;
        g.advanceBiomeRun();
        const open = {
            active: g.tacticalSelectActive, paused: g.isRunPaused(), physics: g.physics.world.isPaused, clock: g.time.paused,
            offers: (ui.skillOffers || []).map((o) => o.id), portalBefore: !!g.portal,
        };
        ui.skillArmedAt = 0;
        ui.pickSkill(0); // REPAIR SYSTEMS
        const after = {
            active: g.tacticalSelectActive, physics: g.physics.world.isPaused, clock: g.time.paused,
            hp: p.hp, portal: !!g.portal, waveState: g.waveState,
        };
        Object.defineProperty(navigator, 'webdriver', { get: () => true, configurable: true });
        return { open, after };
    });
    expect(r.open).toEqual({ active: true, paused: true, physics: true, clock: true, offers: ['heal', 'shards', 'draft'], portalBefore: false });
    expect(r.after).toEqual({ active: false, physics: false, clock: false, hp: 50, portal: true, waveState: 'portal' });
});

test('4b. under automation the pick is skipped and the portal opens at once (tests never stall)', async ({ page }) => {
    await startRun(page, { selectedBiome: 'ENDLESS_ROTATION' });
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.biomeWave = { ...g.biomeWave, warden: true, last: false };
        g.advanceBiomeRun();
        return { active: g.tacticalSelectActive, portal: !!g.portal };
    });
    expect(r).toEqual({ active: false, portal: true });
});
