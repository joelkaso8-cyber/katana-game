// Cyber Arena expansion: 2 heroes (Swordsman, Cyber Ninja), 3 weapons (Neon Katana,
// Chrono Blade, Gravity Dagger), 2 Q abilities (Chrono Shift, Deflect), the dash VFX,
// 3 maps (Cyber City, Neon Dojo, Bio-Electric Lab), the quadrant loadout and the glow.
//
// Gameplay checks start a real biome run (the menu skips itself under Playwright and
// the Game reads the seeded loadout), then stop Phaser's loop and drive it with a fixed
// 1/60 s step and a simulated performance.now, like combat.spec.js.
import { test, expect } from '@playwright/test';
import { CHARACTERS, CHARACTER_ORDER } from '../src/data/characters.js';
import { WEAPONS, WEAPON_ORDER } from '../src/data/weapons.js';
import { ABILITIES, ABILITY_ORDER } from '../src/data/abilities.js';
import { MAPS, MAP_ORDER, BIOME_OPTIONS } from '../src/data/maps.js';
import { BIOME_WAVES } from '../src/data/biomeWaves.js';

const INTRO_SEEN = 'neon_katana_intro_seen';
const EQUIPPED = 'neon_katana_equipped_weapon';
const NEW_HEROES = ['SWORDSMAN', 'CYBER_NINJA'];
const NEW_WEAPONS = ['NEON_KATANA', 'CHRONO_BLADE', 'GRAVITY_DAGGER'];
const NEW_ABILITIES = ['CHRONO_SHIFT', 'DEFLECT'];
const NEW_MAPS = ['CYBER_CITY', 'NEON_DOJO', 'BIO_LAB'];

function trackErrors(page) {
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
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
        ...extra,
    });
}

/** A biome run with this loadout, live at wave 1, then on the fixed-step clock. */
async function startRun(page, { character, weapon, ability, biome, query = '' }) {
    const values = {
        [INTRO_SEEN]: '1', [EQUIPPED]: weapon, neon_katana_schema_version: '2',
        neon_katana_save_v2: saveWith({ selectedCharacter: character, selectedAbility: ability, selectedBiome: biome }),
    };
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, values);
    await page.goto('/' + query);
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
            for (let i = 0; i < n; i++) {
                now += DT;
                t += DT;
                game.step(t, DT);
                await Promise.resolve();
            }
        };
        const g = game.scene.getScene('Game');
        g.props.clear();
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        // Park every enemy where it stands (recover with a huge timer).
        for (const e of g.enemies) { e.state = 'recover'; e.stateTimer = 1e9; }
    });
}

const step = (page, n = 1) => page.evaluate((k) => window.__step(k), n);
async function tapKey(page, key) {
    await page.keyboard.down(key);
    await step(page, 1);
    await page.keyboard.up(key);
    await step(page, 1);
}

// ---------------------------------------------------------------- data

test('registries: the new heroes, weapons, abilities and maps are wired with their data', () => {
    for (const id of NEW_HEROES) {
        expect(CHARACTER_ORDER).toContain(id);
        expect(CHARACTERS[id].unlock).toEqual({ starter: true });
        expect(CHARACTERS[id].art.file).toMatch(/^assets\/characters\//);
    }
    // Brief: Swordsman 200 ms parry / x0.9 damage taken; Cyber Ninja 150 ms / x1.1, faster, shorter dash.
    const sw = CHARACTERS.SWORDSMAN; const nj = CHARACTERS.CYBER_NINJA;
    expect([sw.parryWindowMs, nj.parryWindowMs]).toEqual([200, 150]);
    expect([sw.stats.damageTaken, nj.stats.damageTaken]).toEqual([0.9, 1.1]);
    expect(nj.stats.speed).toBeGreaterThan(sw.stats.speed);
    expect(nj.stats.dashCooldown).toBeLessThan(sw.stats.dashCooldown);
    expect([sw.trailColor, nj.trailColor]).toEqual([0xffe600, 0xff007f]);

    for (const id of NEW_WEAPONS) {
        expect(WEAPON_ORDER).toContain(id);
        expect(WEAPONS[id].cost).toBe(0);
    }
    // Reach 80 > 64 > 44, damage 14 > 10 > 6, cooldown 320 > 220 > 120 (relative), hit-stop 55 > 40 > 25.
    const W = (id) => WEAPONS[id];
    const reach = (id) => Math.max(...W(id).comboChain.map((s) => s.hitbox.w));
    expect(reach('CHRONO_BLADE')).toBeGreaterThan(reach('NEON_KATANA'));
    expect(reach('NEON_KATANA')).toBeGreaterThan(reach('GRAVITY_DAGGER'));
    expect(W('CHRONO_BLADE').damage).toBeGreaterThan(W('NEON_KATANA').damage);
    expect(W('NEON_KATANA').damage).toBeGreaterThan(W('GRAVITY_DAGGER').damage);
    expect(W('CHRONO_BLADE').cooldown).toBeGreaterThan(W('NEON_KATANA').cooldown);
    expect(W('NEON_KATANA').cooldown).toBeGreaterThan(W('GRAVITY_DAGGER').cooldown);
    expect(NEW_WEAPONS.map((id) => W(id).hitStopMs)).toEqual([40, 55, 25]);
    expect(W('CHRONO_BLADE').special.params.chronoRefundMs).toBe(400);
    expect(W('GRAVITY_DAGGER').special.params.pullForce).toBe(120);

    for (const id of NEW_ABILITIES) expect(ABILITY_ORDER).toContain(id);
    expect(ABILITIES.CHRONO_SHIFT.cooldownSec).toBe(8);
    expect(ABILITIES.CHRONO_SHIFT.params).toEqual({ durationMs: 2500, slowFactor: 0.25 });
    expect(ABILITIES.DEFLECT.cooldownSec).toBe(1.2);

    for (const id of NEW_MAPS) {
        expect(MAP_ORDER).toContain(id);
        expect(BIOME_OPTIONS.some((o) => o.mapId === id)).toBe(true);
        expect(BIOME_WAVES[id].fights.length).toBe(6); // six fight templates for the 30-wave stage
        expect(MAPS[id].art.layers).toHaveLength(3);
    }
    expect([MAPS.CYBER_CITY.palette.bg, MAPS.NEON_DOJO.palette.bg, MAPS.BIO_LAB.palette.bg]).toEqual([0x0a0b14, 0x121024, 0x050a0a]);
    expect(MAPS.BIO_LAB.palette.accent).toBe(0x00ff66);
    expect(MAPS.CYBER_CITY.art.fx.rain.count).toBeGreaterThan(0);
    expect(MAPS.BIO_LAB.art.fx.vats.length).toBeGreaterThan(1);
    expect(MAPS.NEON_DOJO.art.fx.scrolls.length).toBeGreaterThan(0);
});

test('starter heroes and cost-0 weapons are owned on a fresh save without writing the unlock list', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('Game'));
    const r = await page.evaluate(async () => {
        localStorage.clear();
        const save = await import('/src/save.js');
        const up = await import('/src/upgrades.js');
        const lo = await import('/src/loadout.js');
        const fresh = save.getCharacterState();
        const out = {
            unlocked: fresh.unlocked,
            owns: ['SWORDSMAN', 'CYBER_NINJA', 'VEX'].map((id) => save.ownsCharacter(id)),
            earned: save.characterEarned('SWORDSMAN'),
            weapons: ['NEON_KATANA', 'CHRONO_BLADE', 'GRAVITY_DAGGER', 'HEAVY_CLAYMORE'].map((id) => up.isWeaponUnlocked(id)),
        };
        out.select = save.selectCharacter('CYBER_NINJA');
        out.after = save.getCharacterState();
        out.sync = save.syncCharacterUnlocks();
        out.acquire = save.acquireCharacter('SWORDSMAN');
        out.avail = lo.availability();
        out.saved = lo.saveLoadout({ character: 'SWORDSMAN', weapon: 'GRAVITY_DAGGER', ability: 'DEFLECT', biome: 'NEON_DOJO' });
        return out;
    });
    expect(r.unlocked).toEqual(['KAZE']);
    expect(r.owns).toEqual([true, true, false]);
    expect(r.earned).toBe(false);
    expect(r.weapons).toEqual([true, true, true, false]);
    expect(r.select).toBe('CYBER_NINJA');
    expect(r.after.selected).toBe('CYBER_NINJA');
    expect(r.after.unlocked).toEqual(['KAZE']);   // never written into the unlock list
    expect(r.sync).toEqual([]);
    expect(r.acquire).toBe('owned');
    for (const id of NEW_HEROES) expect(r.avail.character[id]).toBe(true);
    for (const id of NEW_WEAPONS) expect(r.avail.weapon[id]).toBe(true);
    expect(r.saved).toEqual({ character: 'SWORDSMAN', weapon: 'GRAVITY_DAGGER', ability: 'DEFLECT', biome: 'NEON_DOJO' });
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Chrono Shift

test('Chrono Shift slows enemies, their attacks and shots to 25% while the hero, clocks and UI keep full speed', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'SWORDSMAN', weapon: 'NEON_KATANA', ability: 'CHRONO_SHIFT', biome: 'CYBER_CITY' });
    // Reference: an enemy walking at 200 px/s and a shot at 300 px/s over 30 frames, normal time.
    const measure = () => page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const e = g.enemies[0];
        e.update = function () { this.sprite.body.setVelocityX(200); };   // a plain walker
        e.sprite.body.reset(900, e.sprite.y);
        const { Bullet } = await import('/src/bullet.js');
        const b = new Bullet(g, 600, 300, 300, 0, {});
        g.bullets.push(b);
        const x0 = e.sprite.x; const b0 = b.sprite.x; const born = b.spawnedAt;
        await window.__step(30);
        const out = { enemy: e.sprite.x - x0, shot: b.sprite.x - b0, shotAgeShift: b.spawnedAt - born };
        b.destroy(); g.bullets = g.bullets.filter((x) => x !== b);
        return out;
    });
    const normal = await measure();
    expect(normal.enemy).toBeGreaterThan(90);
    expect(normal.shot).toBeGreaterThan(140);

    await tapKey(page, 'q');
    const during = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return {
            mod: g.chrono.timeModifier, sceneTime: g.time.timeScale, world: g.physics.world.timeScale,
            abilityActive: !!g.player.abilityCtl.active,
        };
    });
    expect(during).toMatchObject({ mod: 0.25, sceneTime: 1, world: 1, abilityActive: true });
    const slowed = await measure();
    expect(slowed.enemy / normal.enemy).toBeGreaterThan(0.2);
    expect(slowed.enemy / normal.enemy).toBeLessThan(0.3);
    expect(slowed.shot / normal.shot).toBeGreaterThan(0.2);
    expect(slowed.shot / normal.shot).toBeLessThan(0.3);
    expect(slowed.shotAgeShift).toBeGreaterThan(300);   // the slowed shot's lifetime was extended

    // Enemy AI timers get 25% of each frame.
    const ai = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const e = g.enemies[1] || g.enemies[0];
        let got = 0;
        const orig = e.update;
        e.update = function (time, delta) { got += delta; };
        await window.__step(10);
        e.update = orig;
        return got;
    });
    expect(ai).toBeCloseTo((1000 / 60) * 0.25 * 10, 0);
    // The hero runs at full speed: 20 frames holding D cover more than half of
    // MOVE_SPEED x 0.95 x 1/3 s (~82 px); a slowed hero would make ~20 px.
    const x0 = await page.evaluate(() => {
        const pl = window.__NEON.scene.getScene('Game').player;
        pl.sprite.body.reset(400, pl.sprite.y);
        return pl.sprite.x;
    });
    await page.keyboard.down('d');
    await step(page, 20);
    await page.keyboard.up('d');
    const heroMoved = await page.evaluate(() => window.__NEON.scene.getScene('Game').player.sprite.x) - x0;
    expect(heroMoved).toBeGreaterThan(41);

    // 2.5 s later everything is back to normal time.
    await step(page, 160);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').chrono.timeModifier)).toBe(1);
    expect(errors).toEqual([]);
});

test('Chrono Shift also slows bosses: a stage boss fire timer, a Warden attack pattern and their shots', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'SWORDSMAN', weapon: 'NEON_KATANA', ability: 'CHRONO_SHIFT', biome: 'BIO_LAB' });
    // Spawn a hovering stage boss and the map's Warden (each appears after its telegraph).
    await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const { MAPS } = await import('/src/data/maps.js');
        const def = MAPS.BIO_LAB.biomeWarden;
        g.spawnBoss({});
        g.spawnBoss({ warden: def, name: def.name, tint: def.tint, hp: 500 });
        for (let i = 0; i < 120 && g.enemies.filter((e) => e.type === 'boss').length < 2; i++) await window.__step(1);
        g.player.invincibleUntil = Infinity;
    });
    /** 30 frames: how far each boss clock ran, and how far a boss shot flew. */
    const measure = () => page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const bosses = g.enemies.filter((e) => e.type === 'boss');
        const stage = bosses.find((b) => !b.pattern);
        const warden = bosses.find((b) => b.pattern);
        stage.fireTimer = 1e6;                         // no shot inside the window
        warden.pattern.phase = 'gap';
        warden.pattern.timer = 1e6;
        const { Bullet } = await import('/src/bullet.js');
        const shot = new Bullet(g, 300, 200, 300, 0, { fromBoss: true });
        stage.onShotFired(shot);                       // the same path its own shots take
        const t0 = { fire: stage.fireTimer, pattern: warden.pattern.timer, x: shot.sprite.x };
        await window.__step(30);
        const out = { fire: t0.fire - stage.fireTimer, pattern: t0.pattern - warden.pattern.timer, shot: shot.sprite.x - t0.x, inList: g.bullets.includes(shot) };
        shot.destroy();
        g.bullets = g.bullets.filter((b) => b !== shot);
        return out;
    });
    const normal = await measure();
    expect(normal.fire).toBeCloseTo(500, -1);          // 30 frames of 16.7 ms
    expect(normal.pattern).toBeCloseTo(500, -1);
    expect(normal.inList).toBe(true);
    await tapKey(page, 'q');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').chrono.timeModifier)).toBe(0.25);
    const slowed = await measure();
    for (const k of ['fire', 'pattern', 'shot']) {
        expect(slowed[k] / normal[k], k).toBeGreaterThan(0.2);
        expect(slowed[k] / normal[k], k).toBeLessThan(0.3);
    }
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- Deflect + resolution order

test('Deflect: parry beats i-frames, shots fly back, a melee attacker is stunned; then i-frames, then damage', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'CYBER_NINJA', weapon: 'GRAVITY_DAGGER', ability: 'DEFLECT', biome: 'NEON_DOJO' });
    await tapKey(page, 'q');
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const out = { parrying: pl.isParrying(), window: pl.parryUntil - g.runTime };
        // 1. Parry first, even while invulnerable.
        pl.invincibleUntil = performance.now() + 10_000;
        out.gateWhileBoth = g.combat.gate(pl, { fromX: pl.sprite.x + 30, source: 'melee' });
        pl.invincibleUntil = 0;
        // A shot flying at the hero turns around.
        const { Bullet } = await import('/src/bullet.js');
        const b = new Bullet(g, pl.sprite.x + 50, pl.sprite.y, -300, 0, {});
        g.bullets.push(b);
        await window.__step(1);
        out.shotDeflected = b.deflected;
        out.shotFliesAway = Math.sign(b.sprite.body.velocity.x) === 1;
        // Melee: the attacker next to the hero is stunned, no damage.
        const e = g.enemies[0];
        e.sprite.body.reset(pl.sprite.x + 40, e.sprite.y);
        const hp = pl.hp;
        out.meleeLanded = pl.takeDamage(20, e.sprite.x, 'melee');
        out.hpKept = pl.hp === hp;
        out.stunned = e.stunnedUntil > g.runTime;
        // Hazards are not parried.
        out.hazardGate = g.combat.gate(pl, { fromX: pl.sprite.x, source: 'hazard' });
        out.log = g.combat.log.map((x) => x.kind);
        return out;
    });
    expect(r.parrying).toBe(true);
    expect(r.window).toBeLessThanOrEqual(150);       // Cyber Ninja's 150 ms window
    expect(r.window).toBeGreaterThan(100);
    expect(r.gateWhileBoth).toBe('deflected');
    expect(r.shotDeflected).toBe(true);
    expect(r.shotFliesAway).toBe(true);
    expect(r.meleeLanded).toBe(false);
    expect(r.hpKept).toBe(true);
    expect(r.stunned).toBe(true);
    expect(r.hazardGate).toBe('hit');
    expect(r.log).toEqual(['melee', 'bullet', 'melee']);

    // Window over: i-frames come next, then damage (x1.1 for the Cyber Ninja).
    await step(page, 20);
    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const out = { parrying: pl.isParrying() };
        pl.invincibleUntil = performance.now() + 1000;
        out.gateIframes = g.combat.gate(pl, { fromX: pl.sprite.x, source: 'melee' });
        pl.invincibleUntil = 0;
        const hp = pl.hp;
        out.landed = pl.takeDamage(10, pl.sprite.x + 30, 'melee');
        out.dealt = Math.round((hp - pl.hp) * 100) / 100;
        out.hitstop = g.timeController.isInHitstop();
        return out;
    });
    expect(after.parrying).toBe(false);
    expect(after.gateIframes).toBe('immune');
    expect(after.landed).toBe(true);
    expect(after.dealt).toBe(11);
    // The hit's spark burst + hit-stop run on the next frame (justDamaged).
    await step(page, 1);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').timeController.isInHitstop())).toBe(true);
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- weapons + dash + sparks

test('weapon traits: Neon Katana refunds slow-mo, Chrono Blade cuts the ability clock, Gravity Dagger pulls enemies in', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'SWORDSMAN', weapon: 'CHRONO_BLADE', ability: 'CHRONO_SHIFT', biome: 'BIO_LAB' });
    const r = await page.evaluate(async () => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const { WEAPONS } = await import('/src/data/weapons.js');
        const e = g.enemies[0];
        const hit = () => g.hooks.emit('onHit', { player: pl, enemy: e, damage: 1, source: 'slash', comboStep: 0, result: 'hit' });
        const out = {};
        // Chrono Blade: ability cooldown -400 ms per landed cut.
        pl.abilities.use('ability');
        const before = pl.abilities.remaining('ability');
        hit();
        out.chrono = before - pl.abilities.remaining('ability');
        // Neon Katana: +4% slow-mo energy.
        g.weapon = WEAPONS.NEON_KATANA;
        const tc = g.timeController;
        tc.slowmoEnergy = 50;
        hit();
        out.neon = Math.round((tc.slowmoEnergy - 50) * 100) / 100;
        out.max = tc.maxEnergy;
        // Gravity Dagger: a grounded enemy 150 px away is tugged 36 px toward the target.
        g.weapon = WEAPONS.GRAVITY_DAGGER;
        const other = g.enemies[1];
        e.sprite.body.reset(1000, e.sprite.y);
        other.sprite.body.reset(1150, e.sprite.y);
        other.hovers = false;
        hit();
        out.pull = 1150 - other.sprite.x;
        out.pulled = g.lastGravityPull.pulled.length;
        return out;
    });
    expect(r.chrono).toBe(400);
    expect(r.neon).toBeCloseTo(r.max * 0.04, 5);
    expect(r.pull).toBeCloseTo(36, 0);
    expect(r.pulled).toBe(1);
    expect(errors).toEqual([]);
});

test('dash VFX: speed lines along the dash direction (facing when standing still), sparks cleaned up', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'CYBER_NINJA', weapon: 'GRAVITY_DAGGER', ability: 'DEFLECT', biome: 'CYBER_CITY' });
    const angle = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        pl.dashDirection = 0;
        pl.sprite.body.setVelocity(0, 0);
        pl.facing = -1;
        return g.dashAngle(pl);
    });
    expect(angle).toBeCloseTo(Math.PI, 6);           // zero velocity -> facing (left)
    await page.evaluate(() => { const pl = window.__NEON.scene.getScene('Game').player; pl.facing = 1; });
    await tapKey(page, 'Shift');
    const r = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const emitters = g.children.list.filter((o) => o.type === 'ParticleEmitter').length;
        return { last: g.vfx.lastDash, emitters, spark: g.textures.exists('spark') };
    });
    expect(r.spark).toBe(true);
    expect(r.last.angle).toBe(0);
    expect(r.last.color).toBe(0xff007f);             // the Cyber Ninja's trail colour
    expect(r.emitters).toBeGreaterThan(0);
    await step(page, 30);                            // > 350 ms: every burst emitter is gone
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').children.list.filter((o) => o.type === 'ParticleEmitter').length)).toBe(0);
    expect(errors).toEqual([]);
});

// ---------------------------------------------------------------- maps

for (const [biome, check] of [
    ['CYBER_CITY', (a) => a.rain > 0 && a.signs >= 4 && a.reflections],
    ['NEON_DOJO', (a) => a.signs >= 2 && a.motes > 0],
    ['BIO_LAB', (a) => a.vats >= 6 && a.arcsFired >= 1],
]) {
    test(`${biome}: art layers, map dressing and hazards build; dressing freezes with the world`, async ({ page }) => {
        const errors = trackErrors(page);
        await startRun(page, { character: 'SWORDSMAN', weapon: 'NEON_KATANA', ability: 'DEFLECT', biome });
        await step(page, 150);   // 2.5 s: the lab's first arc (every 1.7 s, first at half) has fired
        const a = await page.evaluate(() => {
            const g = window.__NEON.scene.getScene('Game');
            const at = g.arena.atmosphere;
            return {
                map: g.biomeMap.id, layers: g.arena.artLayers.length,
                rain: at.rain ? at.rain.drops.length : 0, motes: at.motes ? at.motes.dots.length : 0,
                signs: at.signs.length, vats: at.vats.length, arcsFired: at.arcsFired, reflections: !!at.reflections,
                hazards: g.biomeHazards.items ? g.biomeHazards.items.length : null, t: at.t,
            };
        });
        expect(a.map).toBe(biome);
        expect(a.layers).toBe(3);
        expect(check(a)).toBe(true);
        // Hit-stop freezes the dressing's clock.
        const frozen = await page.evaluate(async () => {
            const g = window.__NEON.scene.getScene('Game');
            const at = g.arena.atmosphere;
            g.timeController.triggerHitstop(500);
            await window.__step(2);
            const t0 = at.t;
            await window.__step(10);
            return at.t - t0;
        });
        expect(frozen).toBe(0);
        expect(errors).toEqual([]);
    });
}

// ---------------------------------------------------------------- loadout + glow

test('loadout: four neon quadrants (maps, characters, abilities, weapons) with previews; DEPLOY runs the picks', async ({ page }) => {
    const errors = trackErrors(page);
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }));
    await page.addInitScript((k) => localStorage.setItem(k, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').heroBtn);
    await page.waitForTimeout(200);
    await page.keyboard.press('Space');
    await page.waitForFunction(() => window.__NEON.scene.isActive('Loadout'));
    await page.waitForTimeout(250);
    const layout = await page.evaluate(() => {
        const l = window.__NEON.scene.getScene('Loadout');
        return l.columns.map((c) => ({ slot: c.slot, title: c.title.text, x: c.bg.x, y: c.bg.y, w: c.bg.width, h: c.bg.height }));
    });
    const at = Object.fromEntries(layout.map((q) => [q.slot, q]));
    expect(at.biome.title).toBe('MAPS');
    expect(at.character.title).toBe('CHARACTERS');
    expect(at.ability.title).toBe('SPELLS & ABILITIES');
    expect(at.weapon.title).toBe('WEAPONS');
    // MAPS top-left, CHARACTERS top-right, ABILITIES bottom-left, WEAPONS bottom-right; no overlap, all on screen.
    expect(at.biome.x).toBeLessThan(at.character.x);
    expect(at.biome.y).toBe(at.character.y);
    expect(at.ability.x).toBe(at.biome.x);
    expect(at.ability.y).toBeGreaterThan(at.biome.y + at.biome.h / 2 + at.ability.h / 2 - 1);
    expect(at.weapon.x).toBe(at.character.x);
    for (const q of layout) {
        expect(q.x - q.w / 2).toBeGreaterThanOrEqual(0);
        expect(q.x + q.w / 2).toBeLessThanOrEqual(1280);
        expect(q.y + q.h / 2).toBeLessThan(640);
    }
    // Pick the new content through the keys: 1 character, 2 weapon, 3 ability, 4 biome.
    const pick = async (key, slot, id) => {
        await page.keyboard.press(key);
        for (let i = 0; i < 16; i++) {
            if (await page.evaluate((s) => window.__NEON.scene.getScene('Loadout').selection[s], slot) === id) return;
            await page.keyboard.press('ArrowRight');
        }
        throw new Error(`could not reach ${id}`);
    };
    await pick('1', 'character', 'CYBER_NINJA');
    await pick('2', 'weapon', 'CHRONO_BLADE');
    await pick('3', 'ability', 'CHRONO_SHIFT');
    await pick('4', 'biome', 'BIO_LAB');
    const prev = await page.evaluate(() => {
        const l = window.__NEON.scene.getScene('Loadout');
        return {
            hero: l.heroPreview.visible && l.heroPreview.texture.key,
            weapon: l.weaponPreview.img && l.weaponPreview.img.texture.key,
            ability: l.abilityPreview.id, arena: l.arenaPreview.mapId,
        };
    });
    expect(prev).toEqual({ hero: 'nk-hero-cyberninja', weapon: 'lo-weapon-CHRONO_BLADE', ability: 'CHRONO_SHIFT', arena: 'BIO_LAB' });
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return window.__NEON.scene.isActive('Game') && g && g.player && g.biomeMap;
    }, null, { timeout: 10_000 });
    const run = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hero: g.player.character, weapon: g.weapon.id, ability: g.player.abilityCtl.def.id, map: g.biomeMap.id };
    });
    expect(run).toEqual({ hero: 'CYBER_NINJA', weapon: 'CHRONO_BLADE', ability: 'CHRONO_SHIFT', map: 'BIO_LAB' });
    expect(errors).toEqual([]);
});

test('glow: auto is off under automation (and on software WebGL), G turns the bloom on and off and saves it', async ({ page }) => {
    const errors = trackErrors(page);
    await startRun(page, { character: 'SWORDSMAN', weapon: 'NEON_KATANA', ability: 'DEFLECT', biome: 'CYBER_CITY' });
    const auto = await page.evaluate(async () => {
        const glow = await import('/src/vfx/glow.js');
        const g = window.__NEON.scene.getScene('Game');
        return { soft: glow.isSoftwareRenderer(window.__NEON), bloom: !!g.bloomFX, choice: glow.glowChoice(), webgl: glow.fxAvailable(g) };
    });
    expect(auto.choice).toBe('auto');
    expect(auto.bloom).toBe(false);   // navigator.webdriver: auto = off
    // G flips what is showing and saves it; G again flips back.
    const pressG = async () => {
        await page.keyboard.down('g'); await step(page, 1); await page.keyboard.up('g'); await step(page, 1);
        return page.evaluate(() => ({ bloom: !!window.__NEON.scene.getScene('Game').bloomFX, saved: localStorage.getItem('neon_katana_glow') }));
    };
    const first = await pressG();
    expect(first.saved).toBe(auto.bloom ? '0' : '1');
    if (auto.webgl) expect(first.bloom).toBe(!auto.bloom);
    const second = await pressG();
    expect(second.saved).toBe(auto.bloom ? '1' : '0');
    if (auto.webgl) expect(second.bloom).toBe(auto.bloom);
    // Settings record untouched (the pause-menu toggles have their own key).
    expect(await page.evaluate(() => localStorage.getItem('neon_katana_settings'))).toBeNull();
    expect(errors).toEqual([]);
});
