// Neon Sovereign expansion, Phase 1 + Phase 2: 64x64 heroes, abilities and their failure contract,
// loadout persistence, Armory / retention line, the Phase 2 archetypes, elites, seeded waves, clean
// wave transitions and the frame budget.
// Node tests drive the real systems through tests/helpers/sovereignTestUtils.js; the browser tests
// at the bottom run the real game. Adapted from the expansion brief to the repo's APIs:
//   hero id 'titan09' (not 'titan-09'), hero numbers under hero.stats;
//   cast() returns true / false and the effect object is abilities.lastCast;
//   EnemySystem.spawn(type, x, y, wave, extra) (wave 0 = base HP), enemy hitbox is `r`;
//   kills go through CombatSystem.kill; MetaSave is an instance (saveLoadout validates);
//   the rail-spear lives in KATANA_STYLES, its cost in SOV.STYLE_COSTS.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { SOV } from '../src/data/sovereign.js';
import { HEROES, getHero } from '../src/data/sovereignHeroes.js';
import { ABILITIES, getAbility } from '../src/data/sovereignAbilities.js';
import { KATANA_STYLES } from '../src/data/katanaStyles.js';
import { MetaSave } from '../src/systems/MetaSave.js';
import { WaveDirector } from '../src/systems/WaveDirector.js';
import { PLAYER_FRAME, PLAYER_ANIMS } from '../src/systems/PixelArtFactory.js';
import {
    makePlayer,
    makeEnemy,
    makeScene,
    makeEnemySystem,
    makeAbilitySystem,
    tickMs,
    getBrightestPixelPerFrame,
    downscaleSilhouette32,
    buildRetentionLine,
    createArmoryHarness,
    resetStorage,
    writeRawSave,
} from './helpers/sovereignTestUtils.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test.describe('Neon Sovereign Expansion — Phase 1 & Phase 2 (Node)', () => {
    test('A/B. 64x64 player animations, scale 1, and hitbox r = 14', () => {
        expect(Object.keys(PLAYER_ANIMS)).toEqual(['idle', 'run', 'slash', 'dash-slash', 'parry', 'hit', 'death']);
        expect(PLAYER_FRAME).toBe(64);
        for (const heroId of Object.keys(HEROES)) {
            makeScene();
            const player = makePlayer({ heroId });
            expect(player.hitboxRadius).toBe(14);
            expect(player.spriteScale).toBe(1);
            expect(player.renderSize).toBe(64);
            for (const anim of Object.keys(PLAYER_ANIMS)) expect(getBrightestPixelPerFrame(player, anim).length).toBe(PLAYER_ANIMS[anim]);
        }
    });

    test('C. Dash-slash brightest pixel is invariant across frames within each hero', () => {
        const perHero = {};
        for (const heroId of Object.keys(HEROES)) {
            for (const styleId of ['neon_katana', 'twin_daggers', 'heavy_odachi', 'rail_spear']) {
                makeScene();
                const player = makePlayer({ heroId, styleId });
                const frames = getBrightestPixelPerFrame(player, 'dash-slash');
                expect(frames.length).toBeGreaterThan(1);
                for (const frame of frames) {
                    expect(frame.rgba).toEqual(frames[0].rgba);
                    expect(Math.abs(frame.x - frames[0].x)).toBeLessThanOrEqual(1);
                    expect(Math.abs(frame.y - frames[0].y)).toBeLessThanOrEqual(1);
                }
                perHero[heroId] = frames[0];
            }
        }
        // Heroes may differ from one another (they do: each visor sits elsewhere).
        expect(new Set(Object.values(perHero).map((f) => `${f.x},${f.y}`)).size).toBeGreaterThan(1);
    });

    test('D. Hero silhouettes are distinct at 32x32 and multipliers match spec', () => {
        const hashes = new Set();
        for (const heroId of Object.keys(HEROES)) {
            makeScene();
            const sig = JSON.stringify(downscaleSilhouette32(makePlayer({ heroId })));
            expect(hashes.has(sig)).toBe(false);
            hashes.add(sig);
        }
        expect(getHero('kairo')).toMatchObject({ id: 'kairo', stats: { hpMult: 1.0, speedMult: 1.0 } });
        expect(getHero('vex')).toMatchObject({ id: 'vex', stats: { hpMult: 0.8, speedMult: 1.2, dashCharges: 1 } });
        expect(getHero('titan09')).toMatchObject({ id: 'titan09', name: 'TITAN-09', stats: { hpMult: 1.4, speedMult: 0.9 } });
        expect(getHero('nyx')).toMatchObject({ id: 'nyx', stats: { hpMult: 1.0, speedMult: 1.0, parryWindowMs: 40 } });
    });

    test('D2. Hero multipliers compose with (never replace) Armory upgrades', () => {
        makeScene();
        const base = makePlayer({ heroId: 'kairo' });
        const titan = makePlayer({ heroId: 'titan09' });
        expect(titan.maxHp).toBeCloseTo(base.maxHp * 1.4, 1);
        const up = { maxHp: 3 };
        const baseUp = makePlayer({ heroId: 'kairo', upgrades: up });
        const titanUp = makePlayer({ heroId: 'titan09', upgrades: up });
        expect(baseUp.maxHp).toBeGreaterThan(base.maxHp);
        expect(titanUp.maxHp).toBeCloseTo(baseUp.maxHp * 1.4, 0);
        const vex = makePlayer({ heroId: 'vex', upgrades: { extraDash: 2 } });
        expect(vex.stats.dashCharges).toBe(1 + 1 + 1); // base + Armory + VEX
    });

    test('E. Input bindings map ability to F / Y / touch ABILITY without touching Q or E', () => {
        const input = src('src/systems/InputSystem.js');
        expect(input).toMatch(/case K\.F: this\.press\('ability'\)/);
        expect(input).toMatch(/case K\.Q: this\.press\('slowmoDown'\)/);
        expect(input).toMatch(/case K\.E: this\.press\('parry'\)/);
        expect(input).toMatch(/pads\.pressed\(i, 'y'\)\) this\.press\('ability'\)/);
        expect(input).not.toMatch(/case K\.(Q|E): this\.press\('ability'\)/);
        expect(src('src/systems/TouchControls.js')).toMatch(/id: 'ability', label: 'ABILITY'/);
    });

    test('F. Active abilities execute effects, cooldowns, and fail gracefully when invalid', () => {
        expect(getAbility('phase_blink').cooldownMs).toBe(7000);
        expect(getAbility('shadow_decoy').cooldownMs).toBe(8000);
        expect(getAbility('emp_shockwave').cooldownMs).toBe(10000);
        expect(getAbility('gravity_well').cooldownMs).toBe(12000);

        const scene = makeScene();
        const player = makePlayer({ heroId: 'kairo', abilityId: 'phase_blink' });
        player.stats.critChance = 0;
        const abilities = makeAbilitySystem(scene, player);
        const target = makeEnemy('rusher', { x: 160, y: 0, hp: 200 });
        const hpBefore = target.hp;

        expect(abilities.cast('phase_blink', { aim: { x: 160, y: 0 }, target })).toBe(true);
        expect(target.hp).toBeCloseTo(hpBefore - player.stats.slashDamage * 2.2, 5);
        expect(player.x).toBeGreaterThan(target.x); // landed behind it
        expect(player.invulnerableMs).toBeGreaterThanOrEqual(400);
        expect(abilities.getCooldownRemaining('phase_blink')).toBe(7000);

        const cdBefore = abilities.getCooldownRemaining('phase_blink');
        expect(() => abilities.cast('phase_blink', {})).not.toThrow();
        expect(abilities.cast('phase_blink', {})).toBe(false);
        expect(abilities.getCooldownRemaining('phase_blink')).toBe(cdBefore);
        expect(abilities.lastFailReason).toBe('cooldown');

        const decoySystem = makeAbilitySystem(scene, player);
        expect(decoySystem.cast('shadow_decoy', { aim: { x: 120, y: 80 } })).toBe(true);
        const decoy = decoySystem.lastCast;
        expect(decoy.aoeRadius).toBe(150);
        expect(decoy.exploded).toBe(false);
        tickMs(decoySystem, 3000);
        expect(decoy.exploded).toBe(true);
        expect(decoySystem.decoy).toBe(null);

        const empSystem = makeAbilitySystem(scene, player);
        const normalEnemy = makeEnemy('rusher', { x: 90, y: 0, hp: 100 });
        normalEnemy.shield = 40;
        const miniBoss = makeEnemy('brute', { x: 110, y: 0, hp: 400 });
        const fullBoss = makeEnemy('boss', { x: 130, y: 0, hp: 5000 });
        expect(empSystem.cast('emp_shockwave', { enemies: [normalEnemy, miniBoss, fullBoss] })).toBe(true);
        expect(empSystem.lastCast.radius).toBe(340);
        expect(normalEnemy.shield).toBe(0);
        expect(normalEnemy.stunMs).toBe(2000);
        expect(miniBoss.stunMs).toBe(1000);
        expect(fullBoss.stunMs).toBe(0);

        const gravSystem = makeAbilitySystem(scene, player);
        const pulledEnemy = makeEnemy('rusher', { x: player.x + 20, y: player.y + 150, hp: 120 });
        expect(gravSystem.cast('gravity_well', { aim: { x: player.x, y: player.y + 150 }, enemies: [pulledEnemy] })).toBe(true);
        const grav = gravSystem.lastCast;
        tickMs(gravSystem, 2500);
        expect(grav.collapsed).toBe(true);
        expect(pulledEnemy.hp).toBeLessThan(120);
    });

    test('F2. Graceful failure contract: no_target / out_of_range mutate nothing', () => {
        const scene = makeScene();
        const player = makePlayer({ heroId: 'kairo', abilityId: 'phase_blink', x: 1000, y: 1000 });
        const sys = makeAbilitySystem(scene, player);
        const snapshot = () => ({ x: player.x, y: player.y, inv: player.invulnUntil, cd: sys.getCooldownRemaining('phase_blink'), casts: sys.casts, lastCast: sys.lastCast });

        const dead = makeEnemy('rusher', { x: 1100, y: 1000, hp: 50 });
        scene.combat.kill(dead, 'slash');
        let before = snapshot();
        expect(sys.cast('phase_blink', { target: dead })).toBe(false);
        expect(sys.lastFailReason).toBe('no_target');
        expect(snapshot()).toEqual(before);
        expect(sys.denying()).toBe(true); // HUD red flash window (200 ms)

        const far = makeEnemy('rusher', { x: 1900, y: 1000, hp: 500 });
        before = snapshot();
        expect(sys.cast('phase_blink', { target: far })).toBe(false);
        expect(sys.lastFailReason).toBe('out_of_range');
        expect(far.hp).toBe(500);
        expect(snapshot()).toEqual(before);

        expect(sys.cast('gravity_well', { aim: { x: 1600, y: 1000 } })).toBe(false);
        expect(sys.lastFailReason).toBe('out_of_range');
        expect(sys.well).toBe(null);
        expect(sys.getCooldownRemaining('gravity_well')).toBe(0);

        // A valid cast clears the reason.
        expect(sys.cast('emp_shockwave')).toBe(true);
        expect(sys.lastFailReason).toBe(null);
    });

    test('G. MetaSave loadout defaults, round-trip, validation, and corrupt recovery', () => {
        resetStorage();
        const initial = new MetaSave().data;
        expect(initial.selectedHero).toBe('kairo');
        expect(initial.selectedStyle).toBe('neon_katana');
        expect(initial.selectedAbility).toBe('phase_blink');

        const meta = new MetaSave();
        meta.data.unlockedStyles.push('rail_spear'); // owned, so it may be selected
        meta.saveLoadout({ selectedHero: 'nyx', selectedStyle: 'rail_spear', selectedAbility: 'emp_shockwave' });
        const reloaded = new MetaSave().data;
        expect(reloaded.selectedHero).toBe('nyx');
        expect(reloaded.selectedStyle).toBe('rail_spear');
        expect(reloaded.selectedAbility).toBe('emp_shockwave');

        meta.saveLoadout({ selectedHero: 'not_a_hero', selectedStyle: 'not_owned_spear', selectedAbility: 'not_an_ability' });
        const sanitized = new MetaSave().data;
        expect(sanitized.selectedHero).toBe('kairo');
        expect(sanitized.selectedStyle).toBe('neon_katana');
        expect(sanitized.selectedAbility).toBe('phase_blink');

        // A known but unowned style falls back too, on save and on load.
        resetStorage();
        const fresh = new MetaSave();
        expect(fresh.saveLoadout({ selectedStyle: 'heavy_odachi' }).selectedStyle).toBe('neon_katana');
        writeRawSave(JSON.stringify({ ...fresh.data, selectedStyle: 'heavy_odachi', selectedHero: 'ghost' }));
        expect(new MetaSave().data).toMatchObject({ selectedStyle: 'neon_katana', selectedHero: 'kairo' });

        for (const raw of ['{not json', '[]', 'null', '"text"', JSON.stringify({ version: 99 })]) {
            writeRawSave(raw);
            let d;
            expect(() => { d = new MetaSave().data; }).not.toThrow();
            expect(d).toMatchObject({ selectedHero: 'kairo', selectedStyle: 'neon_katana', selectedAbility: 'phase_blink', cores: 0 });
        }
    });

    test('H. Armory includes rail_spear and supports Z/X/C/V + click selection', () => {
        const spear = KATANA_STYLES.rail_spear;
        expect(spear).toBeTruthy();
        expect(spear.cost).toBe(150);
        expect(SOV.STYLE_COSTS.rail_spear).toBe(150);
        expect(spear.modifiers).toEqual({ slashRangeMult: 1.45, armorBreakMult: 2.0, knockbackMult: 1.4, cooldownMult: 1.25 });

        const armory = createArmoryHarness({ cores: 300, unlockedStyles: ['neon_katana', 'twin_daggers', 'heavy_odachi'] });
        armory.pressKey('V');
        expect(armory.selectedStyle).toBe('rail_spear');
        expect(armory.cores).toBe(150);
        armory.pressKey('Z');
        expect(armory.selectedStyle).toBe('neon_katana');
        armory.clickSlot('rail_spear');
        expect(armory.selectedStyle).toBe('rail_spear');
        expect(armory.cores).toBe(150); // already owned: no second charge

        const poor = createArmoryHarness({ cores: 10 });
        expect(poor.pressKey('V')).toBe(false);
        expect(poor.selectedStyle).toBe('neon_katana');
    });

    test('I. GameOver retention line shows next unlock or maxed fallback', () => {
        const line = buildRetentionLine({ cores: 50, unlockedStyles: ['neon_katana'], upgrades: {} });
        expect(line).toContain('NEXT UNLOCK:');
        expect(line).toContain('50/');
        expect(line).toContain('CYBER CORES');
        expect(line).toBe('NEXT UNLOCK: REINFORCED CHASSIS — 50/15 CYBER CORES'); // cheapest: an upgrade at 15

        const maxedLine = buildRetentionLine({ allMaxed: true, cores: 999 });
        expect(maxedLine).toBe('ALL ARMORY UPGRADES UNLOCKED — PURSUE HIGH SCORES');
    });

    test('J/K/L. New enemies, mini-bosses, splitter clones, and elite modifiers work cleanly', () => {
        const scene = makeScene();
        makePlayer({ x: 1200, y: 1200 });
        const enemies = makeEnemySystem(scene);

        const stalker = enemies.spawn('stalker', 100, 100, 0);
        expect(stalker.hp).toBe(60);
        expect(stalker.r).toBe(12);
        expect(stalker.speed).toBeCloseTo(150 * 1.3);

        const sniper = enemies.spawn('sniper', 400, 100, 0);
        expect(sniper.hp).toBe(45);
        expect(sniper.r).toBe(12);

        const swarmPack = enemies.spawnPack('swarm', 200, 200, 0, 5);
        expect(swarmPack.length).toBeGreaterThanOrEqual(4);
        expect(swarmPack.length).toBeLessThanOrEqual(6);
        expect(swarmPack[0].hp).toBe(15);
        expect(swarmPack[0].r).toBe(8);
        expect(enemies.spawnPack('swarm', 200, 200, 0, 20).length).toBe(6);  // clamped to the pack size
        expect(enemies.spawnPack('swarm', 200, 200, 0, 1).length).toBe(4);

        const brute = enemies.spawn('brute', 300, 300, 0);
        expect(brute.hp).toBe(400);
        expect(brute.poolCost).toBe(3);
        expect(brute.isMiniBoss).toBe(true);

        const splitter = enemies.spawn('splitter', 350, 350, 0);
        expect(splitter.hp).toBe(300);
        expect(splitter.poolCost).toBe(3);
        const slotsBefore = enemies.slots;
        scene.combat.kill(splitter, 'slash');
        const clones = enemies.getClonesFor(splitter);
        expect(clones.length).toBe(2);
        expect(enemies.slots).toBe(slotsBefore - 3 + 2);
        // 200 ms post-split immunity.
        for (const clone of clones) expect(scene.combat.damageEnemy(clone, 50, 'slash').damage).toBe(0);
        scene.simNow += 201;
        for (const clone of clones) {
            expect(clone.hp).toBe(120);
            expect(clone.isClone).toBe(true);
            expect(clone.canSplit).toBe(false);
            expect(clone.r).toBeCloseTo(22 * 0.75);
            expect(clone.contactDmg).toBe(6);
            expect(scene.combat.damageEnemy(clone, 1, 'slash').damage).toBeGreaterThan(0);
            const live = enemies.count;
            scene.combat.kill(clone, 'slash');
            expect(enemies.getClonesFor(clone).length).toBe(0);
            expect(enemies.count).toBe(live - 1); // no recursive split
        }

        // Elite modifiers.
        const swift = enemies.spawn('rusher', 500, 500, 0, { elite: 'swift' });
        const armored = enemies.spawn('rusher', 520, 500, 0, { elite: 'armored' });
        const shielded = enemies.spawn('rusher', 540, 500, 0, { elite: 'shielded' });
        expect(swift.speed).toBeCloseTo(150 * 1.3);
        expect(armored.hp).toBeCloseTo(30 * 1.5);
        expect(armored.speed).toBeCloseTo(150 * 0.8);
        expect(shielded.shield).toBeCloseTo(30 * 0.3);
        scene.combat.damageEnemy(shielded, 100, 'ability'); // strips the shield (and kills it)
        const shielded2 = enemies.spawn('stalker', 560, 500, 0, { elite: 'shielded' });
        shielded2.shield = 0;
        shielded2.lastHitAt = scene.simNow;
        tickMs(enemies, 4900);
        expect(shielded2.shield).toBe(0);
        tickMs(enemies, 200);
        expect(shielded2.shield).toBeCloseTo(60 * 0.3);
        expect(scene.combat.rewards(swift)).toEqual({ score: 5, cores: 0 });  // 10 x 1.5 - flat 10
        expect(scene.combat.rewards(shielded2)).toEqual({ score: 65, cores: 5 }); // stalker 50 x 1.5, 3 x 1.5

        expect(WaveDirector.getEliteChance(1)).toBe(0);
        expect(WaveDirector.getEliteChance(4)).toBe(0);
        expect(WaveDirector.getEliteChance(5)).toBeCloseTo(0.10, 2);
        expect(WaveDirector.getEliteChance(10)).toBeCloseTo(0.25, 2);
        expect(WaveDirector.getEliteChance(20)).toBeLessThanOrEqual(0.30);
        expect(WaveDirector.getEliteChance(50)).toBe(0.30);
    });

    test('J2. Archetype behaviour: stalker blink + immune tail, sniper sightline, swarm lunge, brute slam', () => {
        const scene = makeScene({ seed: 99 });
        const player = makePlayer({ x: 1200, y: 1200 });
        player.aim = 0;
        const hits = [];
        player.takeDamage = (amount) => { hits.push(amount); return true; };
        const enemies = makeEnemySystem(scene);
        const D = SOV.ENEMIES;

        const st = enemies.spawn('stalker', 1320, 1200, 0);
        st.readyAt = 0;
        tickMs(enemies, 20);
        expect(st.ai).toBe('shimmer');
        tickMs(enemies, D.stalker.telegraphMs - D.stalker.invulnTailMs - 40);
        expect(enemies.isImmune(st)).toBe(false);
        tickMs(enemies, 60);
        expect(enemies.isImmune(st)).toBe(true);
        tickMs(enemies, 140);
        expect(st.ai).toBe('attack');
        expect(Math.hypot(st.x - player.x, st.y - player.y)).toBeLessThan(40); // blinked to flank / rear
        tickMs(enemies, D.stalker.attackMs + 20);
        expect(hits).toContain(8);
        enemies.clear();

        const sn = enemies.spawn('sniper', 1700, 1200, 0);
        sn.readyAt = 0;
        tickMs(enemies, 20);
        expect(sn.ai).toBe('charge');
        expect(sn.aiUntil - scene.simNow).toBeGreaterThanOrEqual(D.sniper.sightlineMinMs);
        tickMs(enemies, D.sniper.chargeMs);
        const rail = scene.projectiles.list[0];
        expect(rail).toBeTruthy();
        expect(rail).toMatchObject({ damage: 22, pierce: 1, owner: 'enemy' });
        enemies.clear();
        scene.projectiles.clear();

        const sw = enemies.spawn('swarm', 1300, 1200, 0);
        sw.readyAt = 0;
        tickMs(enemies, 20);
        expect(sw.ai).toBe('twitch');
        const x0 = sw.x;
        tickMs(enemies, D.swarm.telegraphMs);
        expect(sw.ai).toBe('lunge');
        tickMs(enemies, D.swarm.lungeMs + 20);
        expect(x0 - sw.x).toBeGreaterThan(80); // ~100 px dart toward the player
        enemies.clear();

        hits.length = 0;
        const knocks = [];
        player.knock = (ux, uy, f) => knocks.push(f);
        const br = enemies.spawn('brute', 1400, 1200, 0);
        br.readyAt = 0;
        tickMs(enemies, 20);
        expect(br.ai).toBe('windup');
        tickMs(enemies, D.brute.windupMs);
        expect(enemies.hazards.length).toBe(1);
        tickMs(enemies, D.brute.slamExpandMs);
        expect(hits).toEqual([18]);
        expect(knocks).toEqual([220]);
        tickMs(enemies, 200);
        expect(enemies.hazards.length).toBe(0);
    });

    test('K2. A wave with a splitter resolves only when parent + both clones die, then transitions cleanly', () => {
        const scene = makeScene({ seed: 4242 });
        makePlayer({ x: 1200, y: 1200 });
        scene.player.takeDamage = () => false;
        scene.fsm = { acceptsInput: true };
        scene.bosses = { done: false, begin() {} };
        const wd = new WaveDirector(scene, 4);
        wd.startWave();
        expect(wd.wave).toBe(4);
        expect(wd.mini.type).toBe('splitter');
        const killAll = (keep) => { for (const e of [...scene.enemies.list]) if (!keep.has(e)) scene.combat.kill(e, 'slash'); };

        for (let i = 0; i < 2000 && !wd.mini.spawned; i++) { wd.update(1 / 60); if (!wd.mini.spawned) killAll(new Set()); }
        expect(wd.mini.spawned).toBe(true);
        expect(wd.killed).toBeGreaterThanOrEqual(Math.ceil(wd.quota * 0.6));
        const [parent] = [...wd.mini.handles.keys()];
        expect(parent.type).toBe('splitter');

        for (let i = 0; i < 4000 && wd.killed < wd.quota; i++) { wd.update(1 / 60); killAll(new Set([parent])); }
        wd.update(1 / 60);
        expect(wd.phase).toBe('fight'); // quota met, mini-boss alive: no resolution

        scene.combat.kill(parent, 'slash');
        expect(wd.mini.handles.size).toBe(2);
        const clones = [...wd.mini.handles.keys()];
        expect(clones.every((c) => c.isClone && !c.canSplit)).toBe(true);
        wd.update(1 / 60);
        expect(wd.phase).toBe('fight');
        scene.combat.kill(clones[0], 'slash');
        scene.combat.kill(clones[0], 'slash'); // a second kill of the same handle never double-counts
        expect(wd.mini.handles.size).toBe(1);
        wd.update(1 / 60);
        expect(wd.phase).toBe('fight');

        // Leftovers that must not leak past the transition: an enemy shot and a slam ring.
        scene.projectiles.fire(1300, 1300, 10, 0);
        scene.enemies.hazards.push({ kind: 'slam', x: 0, y: 0, r: 0, prevR: 0, maxR: 280, t: 0, ms: 400, hit: true });
        scene.combat.kill(clones[1], 'slash');
        wd.update(1 / 60);
        expect(wd.phase).toBe('break');
        expect(wd.lastTransition).toMatchObject({ wave: 4, liveEnemies: 0, slots: 0, poolActive: 0, pendingSpawns: 0, projectiles: 0, hazards: 0, clean: true });
    });

    test('M. Wave composition, seeded RNG determinism, and clean transitions', () => {
        const w1 = WaveDirector.getWaveComposition(1);
        expect(w1.enemies).toContain('rusher');
        expect(w1.enemies).toContain('shooter');
        expect(w1.enemies).not.toContain('swarm');
        expect(w1.enemies).not.toContain('stalker');
        expect(w1.enemies).not.toContain('sniper');
        expect(w1.plan.every((p) => p.elites.every((x) => x === null))).toBe(true);

        expect(WaveDirector.getWaveComposition(3).enemies).toContain('swarm');
        const w4 = WaveDirector.getWaveComposition(4);
        expect(w4.miniBoss).toBe('splitter');
        expect(w4.midWaveProgress).toBeCloseTo(0.6, 2);
        expect(w4.plan.every((p) => p.elites.every((x) => x === null))).toBe(true);

        const w5 = WaveDirector.getWaveComposition(5);
        expect(w5).toMatchObject({ isBossWave: true, miniBoss: null, plan: [] });

        const w6 = WaveDirector.getWaveComposition(6);
        expect(w6.miniBoss).toBe('brute');
        expect(w6.enemies).toContain('stalker');
        const w7 = WaveDirector.getWaveComposition(7);
        expect(w7.miniBoss).toBe('splitter');
        expect(w7.enemies).toEqual(expect.arrayContaining(['sniper', 'stalker', 'swarm']));
        for (let n = 8; n <= 30; n++) {
            const c = WaveDirector.getWaveComposition(n);
            if (n % 5 === 0) expect(c.miniBoss).toBe(null); // never with a full boss
            else expect(['brute', 'splitter']).toContain(c.miniBoss);
        }
        for (const p of WaveDirector.getWaveComposition(9, { seed: 5 }).plan) {
            if (p.type === 'swarm') { expect(p.count).toBeGreaterThanOrEqual(4); expect(p.count).toBeLessThanOrEqual(6); }
        }

        const a = WaveDirector.getWaveComposition(8, { seed: 1234 });
        const b = WaveDirector.getWaveComposition(8, { seed: 1234 });
        expect(a).toEqual(b);
        expect(WaveDirector.getWaveComposition(8, { seed: 1235 }).plan).not.toEqual(a.plan);
        expect(a.seed).toBe((1234 + 8 * 7919) >>> 0);
        // Elite rolls: about 0.10 + 3 * 0.03 = 19% of wave 8 enemies.
        const members = a.plan.flatMap((p) => p.elites);
        const share = members.filter(Boolean).length / members.length;
        expect(share).toBeGreaterThan(0.05);
        expect(share).toBeLessThan(0.35);
    });

    test('N. No Math.random in gameplay systems and perf budget holds', () => {
        const enemySysSource = src('src/systems/EnemySystem.js');
        const updateMatch = enemySysSource.match(/update\s*\([\s\S]*?\n\s*\}/);
        expect(updateMatch).toBeTruthy();
        expect(updateMatch[0]).not.toMatch(/Math\.random\s*\(/);
        for (const f of ['EnemySystem', 'WaveDirector', 'CombatSystem', 'SovereignAbilitySystem', 'PerkSystem', 'ShrineSystem', 'XpSystem', 'BossDirector', 'SovereignPlayer']) {
            expect(src(`src/systems/${f}.js`), f).not.toMatch(/Math\.random\s*\(/);
        }

        const scene = makeScene();
        const enemies = makeEnemySystem(scene);
        for (let i = 0; i < 38; i++) enemies.spawn(i % 3 === 0 ? 'swarm' : 'rusher', i * 20, 100);
        enemies.spawn('brute', 400, 100);
        tickMs(enemies, 200); // warm-up (JIT)
        const ms = tickMs(enemies, 1000);
        expect(ms / 60).toBeLessThanOrEqual(3.5);
    });
});

// ----- In the real game -----

async function boot(page, mode, opts = {}) {
    await page.goto('/');
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate(([m, o]) => window.__sov.start(m, o), [mode, opts]);
}

test.describe('Neon Sovereign Expansion — in game', () => {
    test('denied ability cast: red HUD flash for 200 ms, lastFailReason, zero mutation', async ({ page }) => {
        await boot(page, 'feeltest');
        // No fixed sleeps (they flaked under parallel workers): the deny is read in the same tick it
        // happens, through the deterministic snapshot().abilityDenied signal, and the end of the
        // 200 ms flash is polled.
        const r = await page.evaluate(() => {
            const g = window.__sov.game();
            const a = g.abilities;
            const hud = window.__NEON.scene.getScene('SovHud');
            g.enemies.clear();
            a.cast();
            const before = { cd: a.remaining(), x: g.player.x, casts: a.casts, deniedCount: window.__sov.snapshot().abilityDenied.count };
            const denied = a.cast();
            const tintDuring = hud.abilIcon.tintTopLeft; // set by the 'ability:denied' event, no frame needed
            const after = { cd: a.remaining(), x: g.player.x, casts: a.casts };
            return { denied, reason: a.lastFailReason, before, after, tintDuring, signal: window.__sov.snapshot().abilityDenied };
        });
        expect(r.denied).toBe(false);
        expect(r.reason).toBe('cooldown');
        expect(r.signal).toEqual({ count: r.before.deniedCount + 1, reason: 'cooldown', flashing: true });
        expect(r.after.casts).toBe(r.before.casts);
        expect(r.after.x).toBe(r.before.x);
        expect(r.after.cd).toBeLessThanOrEqual(r.before.cd); // only time passed, nothing was added
        expect(r.tintDuring).toBe(0xff2244);
        // The flash ends on its own (200 ms) and the HUD drops the red tint.
        await expect.poll(() => page.evaluate(() => window.__sov.snapshot().abilityDenied.flashing), { timeout: 2000 }).toBe(false);
        await expect.poll(() => page.evaluate(() => window.__NEON.scene.getScene('SovHud').abilIcon.tintTopLeft), { timeout: 2000 }).not.toBe(0xff2244);
    });

    test('same run seed -> identical wave composition; Phase 2 sheets and animations exist', async ({ page }) => {
        await boot(page, 'run', { seed: 777 });
        const r = await page.evaluate(async () => {
            const g = window.__sov.game();
            const { WaveDirector } = await import('/src/systems/WaveDirector.js');
            const keys = ['enemy-stalker-walk', 'enemy-stalker-shimmer', 'enemy-stalker-strike', 'enemy-sniper-walk', 'enemy-sniper-charge',
                'enemy-swarm-skitter', 'enemy-swarm-lunge', 'enemy-brute-walk', 'enemy-brute-slam', 'enemy-splitter-walk'];
            return {
                seed: g.runSeed,
                live: JSON.stringify(WaveDirector.getWaveComposition(8, { seed: g.waves.runSeed })),
                again: JSON.stringify(WaveDirector.getWaveComposition(8, { seed: 777 })),
                sheets: keys.every((k) => g.textures.exists(k)),
                anims: keys.every((k) => g.anims.exists(`sov:${k}`)),
            };
        });
        expect(r.seed).toBe(777);
        expect(r.live).toBe(r.again);
        expect(r.sheets).toBe(true);
        expect(r.anims).toBe(true);
    });

    test('wave transition is clean: enemies, slots, shots and slam rings all gone', async ({ page }) => {
        await boot(page, 'run', { seed: 31 });
        await page.waitForFunction(() => window.__sov.game().waves.phase === 'fight', null, { timeout: 8000 });
        const r = await page.evaluate(async () => {
            const g = window.__sov.game();
            g.player.godMode = true;
            const p = g.player;
            const br = g.enemies.spawn('brute', p.x + 150, p.y, 1);
            br.readyAt = 0;
            const sn = g.enemies.spawn('sniper', p.x + 450, p.y, 1);
            sn.readyAt = 0;
            await new Promise((res) => setTimeout(res, 1100)); // brute windup -> ring, sniper rail
            const mid = { hazards: g.enemies.hazards.length + (br.ai === 'recover' ? 1 : 0), shots: g.projectiles.list.length };
            g.waves.killed = g.waves.quota;
            await new Promise((res) => setTimeout(res, 100));
            return { mid, t: g.waves.lastTransition, phase: g.waves.phase, live: g.enemies.count, pool: g.pools.count('enemies'), shots: g.projectiles.list.length };
        });
        expect(r.mid.hazards + r.mid.shots).toBeGreaterThan(0);
        expect(r.phase).toBe('break');
        expect(r.t).toMatchObject({ wave: 1, liveEnemies: 0, slots: 0, poolActive: 0, projectiles: 0, hazards: 0, clean: true });
        expect(r.live).toBe(0);
        expect(r.pool).toBe(0);
        expect(r.shots).toBe(0);
    });

    test('perf: SovGame.update stays within 3.5 ms/frame with 40 enemies (wave-8 mix + a mini-boss)', async ({ page }) => {
        await boot(page, 'feeltest', { seed: 8 });
        const r = await page.evaluate(async () => {
            const g = window.__sov.game();
            const { WaveDirector } = await import('/src/systems/WaveDirector.js');
            g.player.godMode = true;
            g.enemies.clear();
            const p = g.player;
            const plan = WaveDirector.getWaveComposition(8, { seed: 8 }).plan;
            g.enemies.spawn('brute', p.x + 260, p.y, 8);
            for (let i = 0; g.enemies.count < 40 && i < plan.length; i++) {
                const a = (i / 30) * Math.PI * 2;
                const x = p.x + Math.cos(a) * 380;
                const y = p.y + Math.sin(a) * 380;
                const e = plan[i];
                if (e.count > 1) g.enemies.spawnPack(e.type, x, y, 8, Math.min(e.count, 40 - g.enemies.count), e.elites);
                else g.enemies.spawn(e.type, x, y, 8, { elite: e.elites[0] || undefined });
            }
            const spawned = g.enemies.count;
            const orig = g.sys.sceneUpdate;
            const upd = [];
            g.sys.sceneUpdate = function (t, d) { const t0 = performance.now(); orig.call(this, t, d); upd.push(performance.now() - t0); };
            await new Promise((res) => setTimeout(res, 2500));
            g.sys.sceneUpdate = orig;
            upd.splice(0, 10); // warm-up
            const types = [...new Set(g.enemies.list.map((e) => e.type))];
            return { avg: upd.reduce((a, b) => a + b, 0) / upd.length, frames: upd.length, spawned, count: g.enemies.count, types };
        });
        expect(r.frames).toBeGreaterThan(30);
        expect(r.spawned).toBe(40);
        expect(r.count).toBe(40); // nothing kills them: the player only stands there (godMode)
        expect(r.types).toContain('brute');
        expect(r.avg).toBeLessThanOrEqual(3.5);
    });
});
