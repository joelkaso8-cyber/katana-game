// Phase 1: the src/data registries are pure data and agree with each other and
// with the save IDs the game already uses. Runs in Node (no page needed).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CHARACTERS, CHARACTER_ORDER, DEFAULT_CHARACTER_ID } from '../src/data/characters.js';
import { WEAPONS, WEAPON_ORDER, DEFAULT_WEAPON_ID } from '../src/data/weapons.js';
import { ABILITIES, ABILITY_ORDER, DEFAULT_ABILITY_ID, EFFECT_TYPES } from '../src/data/abilities.js';
import { MAPS, MAP_ORDER, BIOME_OPTIONS, DEFAULT_BIOME_OPTION_ID, WARDEN_BASES } from '../src/data/maps.js';
import { HOOKS, HOOK_ORDER, ON_HIT_SOURCES } from '../src/data/hooks.js';
import { CONFIG } from '../src/config.js';
import { CHARACTER_ORDER as LEGACY_CHARACTER_ORDER } from '../src/characters.js';

const FILES = ['characters', 'weapons', 'abilities', 'maps', 'hooks'];
const JUMP_REACH = 137;     // px a jump climbs (config.js layout comment)
const SIDE_GAP_MAX = 140;   // px sideways gap to a ledge one row below
const WALL_ZONE = 350;      // ledges this close to a wall are reached by wall-jump

function walk(value, path, visit) {
    visit(value, path);
    if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value)) walk(v, `${path}.${k}`, visit);
    }
}

test.describe('src/data registries', () => {
    test('files are pure data: no imports, no functions', () => {
        for (const name of FILES) {
            const src = readFileSync(new URL(`../src/data/${name}.js`, import.meta.url), 'utf8');
            expect(src, `${name}.js imports something`).not.toMatch(/^\s*import\b/m);
            expect(src.toLowerCase(), `${name}.js mentions phaser`).not.toContain('phaser');
        }
        const all = { CHARACTERS, WEAPONS, ABILITIES, MAPS, BIOME_OPTIONS, HOOKS };
        walk(all, 'data', (v, path) => expect(typeof v, path).not.toBe('function'));
    });

    test('registry sizes (4 weapons; 8 characters, abilities and maps), order lists match, ids are their keys', () => {
        // Characters, abilities and maps grew from 4 to 8 (Phantom, Volt, Raze, Wraith;
        // their signature abilities; Skyrail, Reactor Core, Data Spire, Junkyard).
        const sets = [
            // Cyber Arena: +2 heroes, +3 weapons, +1 ability (Chrono Shift was removed with slow-mo), +3 maps.
            [CHARACTERS, CHARACTER_ORDER, 10], [WEAPONS, WEAPON_ORDER, 7],
            [ABILITIES, ABILITY_ORDER, 9], [MAPS, MAP_ORDER, 11],
        ];
        for (const [reg, order, size] of sets) {
            expect(order).toHaveLength(size);
            expect(Object.keys(reg).sort()).toEqual([...order].sort());
            for (const [key, entry] of Object.entries(reg)) expect(entry.id).toBe(key);
        }
        expect(CHARACTERS[DEFAULT_CHARACTER_ID]).toBeTruthy();
        expect(WEAPONS[DEFAULT_WEAPON_ID]).toBeTruthy();
        expect(ABILITIES[DEFAULT_ABILITY_ID]).toBeTruthy();
        expect(BIOME_OPTIONS.find((o) => o.id === DEFAULT_BIOME_OPTION_ID)).toBeTruthy();
    });

    test('ids stay compatible with existing saves', () => {
        expect(CHARACTER_ORDER).toEqual(LEGACY_CHARACTER_ORDER);
        for (const id of CONFIG.WEAPON_ORDER) expect(WEAPON_ORDER).toContain(id);
        expect(DEFAULT_WEAPON_ID).toBe(CONFIG.DEFAULT_WEAPON);
        // Flat multipliers that player.js / game.js read today.
        for (const w of Object.values(WEAPONS)) {
            for (const k of ['cost', 'damage', 'reach', 'cooldown', 'knockback', 'comboGain', 'moveSpeed']) {
                expect(typeof w[k], `${w.id}.${k}`).toBe('number');
            }
        }
    });

    test('characters match the spec shape and reference real ids', () => {
        for (const c of Object.values(CHARACTERS)) {
            for (const k of ['hp', 'speed', 'dashCooldown', 'jumpPower', 'gravity']) {
                expect(c.stats[k], `${c.id}.stats.${k}`).toBeGreaterThan(0);
            }
            expect(c.silhouette.accentHex).toMatch(/^#[0-9a-f]{6}$/i);
            expect(Array.isArray(c.silhouette.colors)).toBe(true);
            expect(WEAPONS[c.startingWeaponId], `${c.id} weapon`).toBeTruthy();
            expect(ABILITIES[c.startingAbilityId], `${c.id} ability`).toBeTruthy();
            expect(c.passive.hooks.length).toBeGreaterThan(0);
            for (const h of c.passive.hooks) expect(HOOKS[h], `${c.id} hook ${h}`).toBeTruthy();
        }
        // Spec ordering of stats.
        const s = (id) => CHARACTERS[id].stats;
        expect(s('VEX').hp).toBeLessThan(Math.min(s('KAZE').hp, s('TITAN_X').hp, s('NYX').hp));
        expect(s('VEX').speed).toBeGreaterThan(Math.max(s('KAZE').speed, s('TITAN_X').speed, s('NYX').speed));
        expect(s('VEX').dashCooldown).toBeLessThan(Math.min(s('KAZE').dashCooldown, s('TITAN_X').dashCooldown, s('NYX').dashCooldown));
        // Vex is the fastest dasher: strictly below Nyx, the next-shortest dash.
        expect(s('VEX').dashCooldown).toBeLessThan(s('NYX').dashCooldown);
        expect(s('TITAN_X').hp).toBeGreaterThan(s('KAZE').hp);
        expect(s('TITAN_X').speed).toBeLessThan(s('KAZE').speed);
        expect(s('TITAN_X').gravity).toBeGreaterThan(s('KAZE').gravity);
        expect(s('NYX').airControl).toBeGreaterThan(s('KAZE').airControl);
    });

    test('weapons have valid combo chains and trait hooks', () => {
        for (const w of Object.values(WEAPONS)) {
            expect(w.comboChain.length).toBeGreaterThan(0);
            for (const step of w.comboChain) {
                expect(typeof step.anim).toBe('string');
                for (const k of ['w', 'h', 'offsetX']) expect(step.hitbox[k]).toBeGreaterThan(0);
                expect(typeof step.hitbox.offsetY).toBe('number');
                expect(step.dmgMult).toBeGreaterThan(0);
                expect(step.knockback).toBeGreaterThan(0);
                expect(step.parryWindowMs).toBeGreaterThan(0);
            }
            expect(w.swingSpeed).toBeGreaterThan(0);
            expect(typeof w.trail.color).toBe('number');
            expect(HOOKS[w.special.hook], `${w.id} hook`).toBeTruthy();
        }
        // The original three keep their old single swing as step 0 (Phase G tests rely on it).
        for (const id of ['KATANA', 'HEAVY_CLAYMORE', 'TWIN_DAGGERS']) {
            const hb = WEAPONS[id].comboChain[0].hitbox;
            expect(hb.w, `${id} step 0 width`).toBeCloseTo(CONFIG.SLASH_RANGE * WEAPONS[id].reach, 9);
            expect(hb.h, `${id} step 0 height`).toBe(CONFIG.PLAYER_HEIGHT + 12);
            expect(hb.offsetX, `${id} step 0 offset`).toBeCloseTo(CONFIG.PLAYER_WIDTH / 2 + hb.w / 2, 9);
            expect(hb.offsetY).toBe(0);
        }
        const maxParry = (id) => Math.max(...WEAPONS[id].comboChain.map((s) => s.parryWindowMs));
        expect(maxParry('KATANA')).toBeGreaterThanOrEqual(Math.max(maxParry('TWIN_DAGGERS'), maxParry('RAIL_SPEAR'), maxParry('HEAVY_CLAYMORE')));
    });

    test('abilities match the spec shape', () => {
        const cds = { SHADOW_DECOY: 8, EMP_SHOCKWAVE: 10, PHASE_BLINK: 7, GRAVITY_WELL: 12, VOID_STEP: 6, THUNDER_STRIKE: 10, CLUSTER_CHARGE: 9, PHASE_SHOT: 7, DEFLECT: 1.2 };
        for (const a of Object.values(ABILITIES)) {
            expect(a.cooldownSec).toBe(cds[a.id]);
            expect(EFFECT_TYPES).toContain(a.effectType);
            expect(typeof a.icon.shape).toBe('string');
            expect(typeof a.icon.color).toBe('number');
            expect(a.hudCooldownRing).toBe(true);
            expect(Object.keys(a.params).length).toBeGreaterThan(0);
        }
        expect(new Set(Object.values(ABILITIES).map((a) => a.effectType)).size).toBe(9);
    });

    test('maps: shape, bounds, reachable ledges, safe spawn', () => {
        const W = CONFIG.WORLD_WIDTH, G = CONFIG.GROUND_TOP;
        for (const m of Object.values(MAPS)) {
            for (const k of ['bg', 'accent', 'particle']) expect(typeof m.palette[k]).toBe('number');
            expect(m.bgLayers.length).toBeGreaterThan(0);
            expect(m.atmosphere.gravityScale).toBeGreaterThan(0);
            expect(WARDEN_BASES).toContain(m.biomeWarden.base);
            expect(m.biomeWarden.attackPattern.length).toBeGreaterThan(1);

            // Rows a ledge occupies (a moving one covers its whole range).
            const rows = (p) => (p.move && p.move.axis === 'y')
                ? [p.y, p.y - 120, p.y - 240].filter((y) => y >= p.y - p.move.range)
                : [p.y];
            for (const p of m.platforms) {
                expect(p.x - p.w / 2, `${m.id} ledge left`).toBeGreaterThanOrEqual(0);
                expect(p.x + p.w / 2, `${m.id} ledge right`).toBeLessThanOrEqual(W);
                expect([570, 450, 330], `${m.id} row`).toContain(p.y);
                if (p.move) continue;
                const left = p.x - p.w / 2, right = p.x + p.w / 2;
                const below = p.y + 120;
                if (below >= G || G - p.y <= JUMP_REACH) continue; // reached from the floor
                if (left < WALL_ZONE || right > W - WALL_ZONE) continue; // wall-jump
                const ok = m.platforms.some((q) => rows(q).includes(below)
                    && Math.max(q.x - q.w / 2 - right, left - (q.x + q.w / 2)) <= SIDE_GAP_MAX);
                expect(ok, `${m.id} ledge at ${p.x},${p.y} unreachable`).toBe(true);
            }

            // Nothing harmful within reach of the spawn points (x 200 / 290).
            for (const h of m.hazards) {
                if (h.xs) for (const x of h.xs) expect(x, `${m.id} ${h.type}`).toBeGreaterThan(420);
                if (h.segments) for (const [a] of h.segments) expect(a, `${m.id} ${h.type}`).toBeGreaterThan(420);
            }
        }
    });

    test('biome options cover campaign, every map and endless rotation', () => {
        const ids = BIOME_OPTIONS.map((o) => o.id);
        expect(ids).toContain('CAMPAIGN');
        expect(ids).toContain('ENDLESS_ROTATION');
        for (const id of MAP_ORDER) expect(ids).toContain(id);
        for (const o of BIOME_OPTIONS) {
            if (o.mode === 'biome') expect(MAPS[o.mapId]).toBeTruthy();
            if (o.mode === 'endless') {
                expect(o.swapEveryWaves).toBe(3);
                for (const id of o.rotation) expect(MAPS[id]).toBeTruthy();
            }
        }
    });

    test('onHit sources are pinned (barrels are deliberately not a source)', () => {
        expect(ON_HIT_SOURCES).toEqual(['slash', 'trail', 'kunai', 'deflect', 'ability', 'kinetic_armor']);
        expect(ON_HIT_SOURCES).not.toContain('barrel');
        // Every hit-emitting call site in the game names a listed source.
        const game = readFileSync(new URL('../src/scenes/game.js', import.meta.url), 'utf8');
        const effects = readFileSync(new URL('../src/systems/AbilitySystem.js', import.meta.url), 'utf8');
        const used = [...`${game}\n${effects}`.matchAll(/source: '([a-z_]+)'/g)].map((m) => m[1]);
        const hitSources = used.filter((s) => !['melee', 'bullet', 'hazard', 'enemy'].includes(s)); // onDamaged sources
        expect(hitSources.length).toBeGreaterThan(0);
        for (const s of hitSources) expect(ON_HIT_SOURCES, `source '${s}'`).toContain(s);
        for (const s of ['slash', 'deflect']) {
            expect(game, `reportHit(..., '${s}')`).toContain(`'${s}'`);
        }
    });

    test('hooks registry is complete', () => {
        expect(Object.keys(HOOKS).sort()).toEqual([...HOOK_ORDER].sort());
        for (const h of Object.values(HOOKS)) {
            expect(h.event).toMatch(/^hook:on[A-Z][A-Za-z]+$/);
            expect(['exists', 'phase2']).toContain(h.status);
        }
    });
});
