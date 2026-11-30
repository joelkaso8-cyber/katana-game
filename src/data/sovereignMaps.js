// Neon Sovereign maps (Part 1). Pure data plus small pure helpers (no Phaser), so Node tests
// import them as the game does. The run reads one map: WaveDirector (waveTable, enemyPool,
// miniBosses), BossDirector (mapBoss), MapSystem (landmarks, props, hazardRules, atmosphere)
// and the floor painter in MapArt.js (floorKey).
//
// World: every map spans the same 2400 x 2400 world (SOV.WORLD_W / WORLD_H); `bounds` is what
// physics, camera, clamps and spawns use. The player spawns at the centre (1200, 1200): solids
// and hazards stay >= 450 px from it (CENTRE_CLEAR) so a fresh run never starts boxed in or hurt.
//
// landmarks: { kind, x, y } with the kind's solids from LANDMARK_KINDS (circles that block the
//   player and enemies; projectiles fly over them). props: { kind, x, y } ground decor, no collision.
// hazardRules: one rule per hazard kind, `at` lists its spots [x, y, offsetMs]. State machine on
//   sim time (deterministic, no RNG): idle (before the first cycle) -> telegraph (warning drawn and
//   heard, no damage) -> active (hurts the player once per cycle: damage + the rule's effects) ->
//   cooldown -> telegraph ... A spot's first telegraph starts at its anchor = startMs + offsetMs
//   (>= 2.5 s into the run); a boss can re-anchor spots to fire together (MapSystem.syncHazards).
//   Effects: armorPen (share of the player's armor ignored), knockback (px/s away from the centre),
//   burnDps / burnMs (damage over time), slow / slowMs (move speed x (1 - slow)).
// HAZARD_ENEMY: non-boss enemies inside an active hazard take damageMult of its damage, once per
//   cycle, plus knockback and a short stagger. `enabled` switches it off as a whole.
// waveTable: [[maxWave, weights]] like the original WEIGHTS; only enemyPool types appear in it.
//   Waves 1-5 per map (Part 2): 1 onboarding (rusher / shooter, one hazard cycle), 2 flankers
//   (wavePatterns[2] = 'flank': spawns come from behind landmarks), 3 the named mini-boss mid-wave
//   with its escorts, 4 an elite-synergy mix (Shielded Elite units + ranged pressure; no modifier
//   rolls before wave 5), 5 the map boss.
// namedMiniBoss: wave 3's named mini-boss (SOV.ENEMIES), joining at NAMED_MINI_PROGRESS of the
//   quota with miniEscorts [[type, count]] around it.
// miniBosses: wave 4 -> [0]; from wave 6 even waves -> [1] (when there is one), odd -> [0].
// mapBoss: the boss of wave 5; later bosses continue the cycle from it (SOV_BOSS_IDS order).
// atmosphere: camera bg, perimeter colours, rain streak cap, the particle `mote` (MapArt draws
//   its own texture per map) and the hazard warning colour.
import { SOV } from './sovereign.js';

/** Boss ids in BossDirector archetype order (SOV.BOSS_NAMES). */
export const SOV_BOSS_IDS = ['chrono_enforcer', 'volt_behemoth', 'crimson_samurai'];
export const CENTRE_CLEAR = 450;

/** Hazards against non-boss enemies (mini-bosses included): half damage, a shove and a stagger. */
export const HAZARD_ENEMY = { enabled: true, damageMult: 0.5, knockback: 200, staggerMs: 350 };
export const HAZARD_START_MS = 2500;
/** Wave 3's named mini-boss joins once this share of the quota is down (mid-wave). */
export const NAMED_MINI_PROGRESS = 0.5;

const FULL = { x: 0, y: 0, w: SOV.WORLD_W, h: SOV.WORLD_H };

/** Collision circles per landmark kind, relative to the landmark (dx, dy, r). */
export const LANDMARK_KINDS = {
    water_tower: { label: 'Water tower', solids: [[0, 0, 70]] },
    ac_unit: { label: 'AC unit', solids: [[0, 0, 46]] },
    antenna_mast: { label: 'Antenna mast', solids: [[0, 0, 22]] },
    neon_billboard: { label: 'Neon billboard', solids: [[-70, 0, 22], [0, 0, 22], [70, 0, 22]] },
    obsidian_pillar: { label: 'Obsidian pillar', solids: [[0, 0, 38]] },
    stone_lantern: { label: 'Stone lantern', solids: [[0, 0, 26]] },
    obsidian_gate: { label: 'Obsidian gate', solids: [[-120, 0, 30], [120, 0, 30]] },
    torii_gate: { label: 'Torii gate', solids: [[-92, 0, 16], [92, 0, 16]] },
    sacred_tree: { label: 'Sacred tree', solids: [[0, 0, 72]] },
    broken_shrine: { label: 'Broken shrine', solids: [[0, 0, 56]] },
    stone_stele: { label: 'Stone stele', solids: [[0, 0, 24]] },
};

export const SOV_MAPS = {
    neon_rooftops: {
        id: 'neon_rooftops',
        name: 'NEON ROOFTOPS',
        theme: 'Rain-slicked neon rooftops: water tower, AC units and a billboard above the city.',
        bounds: FULL,
        floorKey: 'sov-arena',
        // The original wave mix (Phase 2), unchanged: the default map plays as before.
        waveTable: [
            [1, { rusher: 0.67, shooter: 0.33 }],
            [2, { rusher: 0.6, shooter: 0.4 }],
            [3, { rusher: 0.52, shooter: 0.3, elite: 0.1, swarm: 0.06 }],
            [4, { rusher: 0.3, shooter: 0.3, elite: 0.25, swarm: 0.07, sniper: 0.08 }],
            [6, { rusher: 0.42, shooter: 0.24, elite: 0.1, swarm: 0.07, stalker: 0.17 }],
            [7, { rusher: 0.36, shooter: 0.2, elite: 0.1, swarm: 0.07, stalker: 0.14, sniper: 0.13 }],
            [Infinity, { rusher: 0.3, shooter: 0.18, elite: 0.1, swarm: 0.08, stalker: 0.17, sniper: 0.17 }],
        ],
        enemyPool: ['rusher', 'shooter', 'elite', 'swarm', 'stalker', 'sniper'],
        miniBosses: ['splitter', 'brute'],
        namedMiniBoss: 'overclocked_enforcer',
        miniEscorts: [['rusher', 2], ['shooter', 1]],
        wavePatterns: { 2: 'flank' },
        mapBoss: 'chrono_enforcer',
        hazardRules: [
            {
                kind: 'steam_vent', label: 'Steam vents', radius: 70, telegraphMs: 1100, activeMs: 1400, cooldownMs: 5500,
                damage: 15, armorPen: 0.5, knockback: 260,
                at: [[900, 560, 0], [1720, 1240, 800], [760, 1560, 1600], [1500, 1820, 2400]],
            },
        ],
        landmarks: [
            { kind: 'water_tower', x: 560, y: 640 },
            { kind: 'ac_unit', x: 1780, y: 760 },
            { kind: 'ac_unit', x: 1720, y: 1780 },
            { kind: 'antenna_mast', x: 620, y: 1720 },
            { kind: 'neon_billboard', x: 1200, y: 380 },
        ],
        props: [
            ...[[420, 1100], [980, 300], [1460, 600], [2040, 1100], [2000, 1500], [1080, 2060], [380, 2000], [300, 300]].map(([x, y]) => ({ kind: 'vent_grate', x, y })),
            ...[[1200, 60], [1200, 2340], [60, 1200], [2340, 1200]].map(([x, y]) => ({ kind: 'railing', x, y })),
            ...[[860, 900], [1560, 1000], [940, 1440], [1460, 1480]].map(([x, y]) => ({ kind: 'cable_run', x, y })),
        ],
        atmosphere: {
            bg: SOV.COLORS.bg, border: [0x00f0ff, 0xff2a6d], rain: 200, warn: 0x9fe8ff,
            mote: { kind: 'neon_mist', colors: [0x00f0ff, 0xff2a6d, 0xb14dff], count: 40, rise: true },
        },
    },

    obsidian_courtyard: {
        id: 'obsidian_courtyard',
        name: 'OBSIDIAN COURTYARD',
        theme: 'Cracked obsidian courtyard: a ring of pillars, stone lanterns and a gate, ember-lit.',
        bounds: FULL,
        floorKey: 'sov-floor-obsidian_courtyard',
        waveTable: [
            [1, { rusher: 0.67, shooter: 0.33 }],
            [2, { rusher: 0.45, shooter: 0.2, stalker: 0.35 }],
            [3, { rusher: 0.45, shooter: 0.25, stalker: 0.15, elite: 0.15 }],
            [4, { rusher: 0.25, shooter: 0.3, elite: 0.3, stalker: 0.15 }],
            [6, { rusher: 0.4, shooter: 0.2, elite: 0.15, stalker: 0.17, swarm: 0.08 }],
            [Infinity, { rusher: 0.32, shooter: 0.18, elite: 0.16, stalker: 0.22, swarm: 0.12 }],
        ],
        enemyPool: ['rusher', 'shooter', 'elite', 'stalker', 'swarm'],
        miniBosses: ['brute', 'splitter'],
        namedMiniBoss: 'lantern_warden',
        miniEscorts: [['shooter', 2], ['rusher', 1]],
        wavePatterns: { 2: 'flank' },
        mapBoss: 'volt_behemoth',
        hazardRules: [
            {
                kind: 'lantern_flare', label: 'Lantern flares', radius: 90, telegraphMs: 1300, activeMs: 1000, cooldownMs: 6500,
                damage: 25, burnDps: 5, burnMs: 2000,
                at: [[760, 760, 0], [1640, 760, 1000], [1640, 1640, 2000], [760, 1640, 3000]],
            },
        ],
        landmarks: [
            { kind: 'obsidian_pillar', x: 1200, y: 640 },
            { kind: 'obsidian_pillar', x: 1760, y: 1200 },
            { kind: 'obsidian_pillar', x: 1200, y: 1760 },
            { kind: 'obsidian_pillar', x: 640, y: 1200 },
            { kind: 'stone_lantern', x: 760, y: 760 },
            { kind: 'stone_lantern', x: 1640, y: 760 },
            { kind: 'stone_lantern', x: 1640, y: 1640 },
            { kind: 'stone_lantern', x: 760, y: 1640 },
            { kind: 'obsidian_gate', x: 1200, y: 300 },
        ],
        props: [
            { kind: 'rune_circle', x: 1200, y: 1200 },
            ...[[420, 420], [1980, 420], [1980, 1980], [420, 1980], [1200, 2100], [300, 1200]].map(([x, y]) => ({ kind: 'gravel_rake', x, y })),
            ...[[980, 1000], [1440, 980], [1420, 1430], [960, 1420], [520, 900], [1900, 1500], [1500, 2000], [880, 2040]].map(([x, y]) => ({ kind: 'ember_crack', x, y })),
        ],
        atmosphere: {
            bg: 0x0b0709, border: [0x5a4a52, 0xff6a2a], rain: 0, warn: 0xff8a3d,
            mote: { kind: 'ember', colors: [0xff6a2a, 0xffb347, 0xff3b1f], count: 46, rise: true },
        },
    },

    shrine_ruins: {
        id: 'shrine_ruins',
        name: 'SHRINE RUINS',
        theme: 'Overgrown shrine ruins: torii gates, a sacred tree, roots that burst from the moss.',
        bounds: FULL,
        floorKey: 'sov-floor-shrine_ruins',
        waveTable: [
            [1, { rusher: 0.67, shooter: 0.33 }],
            [2, { rusher: 0.4, shooter: 0.25, swarm: 0.35 }],
            [3, { rusher: 0.4, shooter: 0.25, swarm: 0.2, elite: 0.15 }],
            [4, { rusher: 0.25, shooter: 0.2, elite: 0.3, sniper: 0.15, swarm: 0.1 }],
            [6, { rusher: 0.36, shooter: 0.22, swarm: 0.16, elite: 0.1, sniper: 0.16 }],
            [Infinity, { rusher: 0.3, shooter: 0.17, swarm: 0.16, elite: 0.1, sniper: 0.17, stalker: 0.1 }],
        ],
        enemyPool: ['rusher', 'shooter', 'elite', 'swarm', 'sniper', 'stalker'],
        miniBosses: ['splitter'],
        namedMiniBoss: 'rootbound_tengu',
        miniEscorts: [['swarm', 4], ['rusher', 1]],
        wavePatterns: { 2: 'flank' },
        mapBoss: 'crimson_samurai',
        hazardRules: [
            {
                // Wide patches by the sacred tree and on both torii approaches.
                kind: 'root_eruption', label: 'Root eruptions', radius: 130, telegraphMs: 1200, activeMs: 1800, cooldownMs: 6000,
                damage: 10, slow: 0.4, slowMs: 2000,
                at: [[700, 900, 0], [1200, 470, 400], [1200, 1930, 800], [1700, 1500, 1200]],
            },
        ],
        landmarks: [
            { kind: 'torii_gate', x: 1200, y: 640 },
            { kind: 'torii_gate', x: 1200, y: 1760 },
            { kind: 'sacred_tree', x: 560, y: 760 },
            { kind: 'broken_shrine', x: 1820, y: 820 },
            { kind: 'stone_stele', x: 700, y: 1780 },
        ],
        props: [
            ...[[460, 1180], [960, 420], [1960, 1220], [1560, 2020], [380, 2040], [2060, 420], [1000, 1980], [1880, 1880]].map(([x, y]) => ({ kind: 'root_cluster', x, y })),
            ...[[880, 900], [1540, 940], [1500, 1460], [900, 1500], [300, 600], [2100, 1700]].map(([x, y]) => ({ kind: 'moss_stone', x, y })),
            ...[[1200, 1000], [1200, 1400], [1200, 860], [1200, 1540], [1040, 1200], [1360, 1200]].map(([x, y]) => ({ kind: 'petal_drift', x, y })),
        ],
        atmosphere: {
            bg: 0x070b08, border: [0x2f6b3a, 0xd4ff8a], rain: 70, warn: 0xd4ff8a,
            mote: { kind: 'firefly', colors: [0xd4ff8a, 0xfff3a8, 0xffb7d5], count: 36, rise: false },
        },
    },
};

export const SOV_MAP_ORDER = ['neon_rooftops', 'obsidian_courtyard', 'shrine_ruins'];
export const DEFAULT_SOV_MAP = 'neon_rooftops';

/** Map by id, or the default map for an unknown id. */
export const getSovMap = (id) => SOV_MAPS[id] || SOV_MAPS[DEFAULT_SOV_MAP];

/** Archetype index (0..2) of the boss of `wave` on `map`: the map boss first, then the cycle. */
export function bossArchetypeFor(map, bossIndex) {
    return (SOV_BOSS_IDS.indexOf(map.mapBoss) + Math.max(0, bossIndex)) % SOV_BOSS_IDS.length;
}

/** Every blocking circle of a map, in world px: [{ x, y, r, kind }]. */
export function mapSolids(map) {
    const out = [];
    for (const l of map.landmarks) {
        for (const [dx, dy, r] of LANDMARK_KINDS[l.kind].solids) out.push({ x: l.x + dx, y: l.y + dy, r, kind: l.kind });
    }
    return out;
}

/**
 * Pushes a circle (x, y, r) out of every solid it overlaps; returns { x, y, hit }. Cheap: a map
 * has <= 12 solids, so this runs per body per frame.
 */
export function pushOutOfSolids(solids, x, y, r) {
    let hit = false;
    for (const s of solids) {
        const dx = x - s.x;
        const dy = y - s.y;
        const min = s.r + r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= min * min) continue;
        const d = Math.sqrt(d2) || 0.0001;
        const ux = d2 ? dx / d : 1;
        const uy = d2 ? dy / d : 0;
        x = s.x + ux * min;
        y = s.y + uy * min;
        hit = true;
    }
    return { x, y, hit };
}

/**
 * Every hazard spot of a map: [{ ...rule (no `at`), x, y, offsetMs, anchor, periodMs }]. periodMs =
 * telegraph + active + cooldown; anchor = when the first telegraph starts (sim ms).
 */
export function mapHazards(map) {
    return map.hazardRules.flatMap(({ at, ...rule }) => at.map(([x, y, offsetMs]) => ({
        ...rule, x, y, offsetMs, anchor: HAZARD_START_MS + offsetMs, periodMs: rule.telegraphMs + rule.activeMs + rule.cooldownMs,
    })));
}

/**
 * Hazard state at sim time `now`: { state: 'idle' | 'telegraph' | 'active' | 'cooldown', t (0..1
 * through that state), cycle (index since the anchor, for once-per-cycle damage; -1 while idle) }.
 * A spot with `once` (a boss's temporary eruption) runs one cycle, then stays 'cooldown'.
 */
export function hazardPhase(h, now) {
    const tt = now - h.anchor;
    if (tt < 0) return { state: 'idle', t: h.anchor > 0 ? 1 + tt / h.anchor : 0, cycle: -1 };
    const cycle = h.once ? 0 : Math.floor(tt / h.periodMs);
    const p = h.once ? Math.min(tt, h.periodMs) : tt - cycle * h.periodMs;
    if (p < h.telegraphMs) return { state: 'telegraph', t: p / h.telegraphMs, cycle };
    if (p < h.telegraphMs + h.activeMs) return { state: 'active', t: (p - h.telegraphMs) / h.activeMs, cycle };
    return { state: 'cooldown', t: Math.min(1, (p - h.telegraphMs - h.activeMs) / h.cooldownMs), cycle };
}

/** ms left in the hazard's current phase at sim ms `now` (0 once a one-shot spot has run out). */
export function hazardPhaseRemaining(h, now) {
    const tt = now - h.anchor;
    if (tt < 0) return -tt;
    const p = h.once ? Math.min(tt, h.periodMs) : tt - Math.floor(tt / h.periodMs) * h.periodMs;
    for (const end of [h.telegraphMs, h.telegraphMs + h.activeMs, h.periodMs]) if (p < end) return end - p;
    return 0;
}
