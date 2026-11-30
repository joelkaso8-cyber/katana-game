// Biomes (Phase 1 registry, pure data: no imports, no functions).
// A biome run picks one map; a Biome Warden closes every WARDEN_EVERY_WAVES waves
// and opens a portal to the next biome (Endless Rotation) or the same one.
// The 30-wave story campaign is its own option and keeps CONFIG.THEMES / WAVES.
//
// World: 2400 x 720, floor top at y 680, hero spawns at x 200 (P2 at x 290).
// platforms: one-way ledges as { x, y, w } centres (same format as
// CONFIG.PLATFORM_LAYOUTS). Rows sit at y 570 / 450 / 330, 120 px apart (a jump
// reaches 137 px); every ledge is within 140 px sideways of one a row below, or
// within 350 px of a wall (wall-jump). `kind` picks the procedural look; `move`
// makes a moving platform (axis, range px upward/rightward, periodMs).
// hazards: { type, ...params }; Phase 2 builds them next to the existing pads,
// barriers and vents in src/hazards.js. Ground hazards never hit airborne heroes.
// biomeWarden.attackPattern: steps the Warden cycles through (src/wardens.js MOVES):
// each telegraphs for telegraphMs (scaled by its escalation), then acts; steps with
// durationMs stay active that long. Unknown moves are a test failure (phase3 tests).
// bgLayers: procedural shapes, back to front. scrollFactor follows the camera
// (0 = fixed to the view, 1 = moves with the world).
// art (the four maps added after the originals): image parallax layers, back to
// front, { key, file, scale, scrollFactor }, a 16x16 platform tile and a lighting
// wash; src/arena.js draws them instead of the shared kit backdrop. Files come from
// public/assets/arenas (scripts/gen-nk-assets.mjs; Skyrail is CC0, see CREDITS.md).
// Their hazards use the types added in src/biomeHazards.js for them:
//   billboardSurge  ledges that electrify on a cycle (off -> warn -> live)
//   slickZone       floor stretches with low traction (dashes and stops slide)
//   energyBeam      horizontal beams across part of the arena (off -> warn -> live)
//   empPulse        an arena-wide pulse that jams active abilities for jamMs
//   toxicPuddle     floor puddles: a grounded hero is poisoned (damage every tickMs,
//                   lasting lingerMs after leaving)
//   scrapCover      destructible piles: stop enemy shots, break after hp slashes
export const WARDEN_EVERY_WAVES = 3;
export const MAP_ORDER = ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'SKY_TEMPLE', 'ORBITAL_SPIRE', 'SKYRAIL_ROOFTOP', 'REACTOR_CORE', 'DATA_SPIRE', 'JUNKYARD_SLUMS'];
export const WARDEN_BASES = ['guardian', 'phantom'];   // existing boss classes in enemy.js

// Loadout "Biome" column, in order. 'campaign' = the existing story run.
export const BIOME_OPTIONS = [
    { id: 'CAMPAIGN', name: 'CAMPAIGN', mode: 'campaign', description: 'The 30-floor Chronos Protocol story run.' },
    { id: 'NEON_ROOFTOPS', name: 'NEON ROOFTOPS', mode: 'biome', mapId: 'NEON_ROOFTOPS' },
    { id: 'SUBTERRANEAN_REACTOR', name: 'SUBTERRANEAN REACTOR', mode: 'biome', mapId: 'SUBTERRANEAN_REACTOR' },
    { id: 'SKY_TEMPLE', name: 'SKY TEMPLE', mode: 'biome', mapId: 'SKY_TEMPLE' },
    { id: 'ORBITAL_SPIRE', name: 'ORBITAL SPIRE', mode: 'biome', mapId: 'ORBITAL_SPIRE' },
    { id: 'SKYRAIL_ROOFTOP', name: 'SKYRAIL ROOFTOP', mode: 'biome', mapId: 'SKYRAIL_ROOFTOP' },
    { id: 'REACTOR_CORE', name: 'REACTOR CORE', mode: 'biome', mapId: 'REACTOR_CORE' },
    { id: 'DATA_SPIRE', name: 'DATA SPIRE', mode: 'biome', mapId: 'DATA_SPIRE' },
    { id: 'JUNKYARD_SLUMS', name: 'JUNKYARD SLUMS', mode: 'biome', mapId: 'JUNKYARD_SLUMS' },
    {
        id: 'ENDLESS_ROTATION', name: 'ENDLESS ROTATION', mode: 'endless',
        description: 'Biome swaps through a portal after every Warden.',
        rotation: ['NEON_ROOFTOPS', 'SUBTERRANEAN_REACTOR', 'SKY_TEMPLE', 'ORBITAL_SPIRE'],
        swapEveryWaves: 3,
    },
];
export const DEFAULT_BIOME_OPTION_ID = 'CAMPAIGN';

export const MAPS = {
    NEON_ROOFTOPS: {
        id: 'NEON_ROOFTOPS',
        name: 'NEON ROOFTOPS',
        description: 'Rain-slick roofs and billboards above a cyber skyline.',
        palette: { bg: 0x0b0d16, accent: 0xff4fa3, particle: 0x7fd8ff },
        bgLayers: [
            { id: 'sky-glow', shape: 'gradient', colors: [0x0b0d16, 0x2a0f2e], scrollFactor: 0 },
            { id: 'far-skyline', shape: 'buildings', color: 0x151a2c, alpha: 1, count: 22, minH: 180, maxH: 420, scrollFactor: 0.2 },
            { id: 'neon-signs', shape: 'signs', colors: [0xff4fa3, 0x66e0ff, 0xffdd66], alpha: 0.55, count: 9, scrollFactor: 0.35 },
            { id: 'near-skyline', shape: 'buildings', color: 0x1d2236, alpha: 1, count: 14, minH: 120, maxH: 260, scrollFactor: 0.5 },
        ],
        platforms: [
            { x: 300, y: 570, w: 220, kind: 'roof' }, { x: 640, y: 450, w: 200, kind: 'billboard' },
            { x: 880, y: 570, w: 200, kind: 'roof' }, { x: 420, y: 330, w: 160, kind: 'billboard' },
            { x: 1100, y: 450, w: 220, kind: 'billboard' }, { x: 1340, y: 570, w: 220, kind: 'roof' },
            { x: 1280, y: 330, w: 180, kind: 'billboard' }, { x: 1600, y: 450, w: 200, kind: 'billboard' },
            { x: 1860, y: 570, w: 220, kind: 'roof' }, { x: 2000, y: 450, w: 180, kind: 'billboard' },
            { x: 2220, y: 330, w: 180, kind: 'billboard' },
        ],
        hazards: [
            // Vertical laser walls, floor to sky: warn (thin flicker), then live.
            { type: 'laserGrid', xs: [760, 1480, 2080], width: 10, warnMs: 900, activeMs: 700, offMs: 2600, damage: 15, color: 0xff3366 },
        ],
        atmosphere: {
            particles: { type: 'rain', color: 0x7fd8ff, count: 90, speed: 900, angle: 12, alpha: 0.35 },
            lighting: { ambient: 0x2a1d3a, vignette: 0.25, flicker: 'neon' },
            gravityScale: 1,
        },
        biomeWarden: {
            id: 'NEON_SENTINEL',
            name: 'NEON SENTINEL',
            base: 'guardian',
            hp: 18, hpPerCycle: 8, tint: 0xff4fa3,
            attackPattern: [
                { move: 'aimedShot', telegraphMs: 350, shots: 1, speed: 320 },
                { move: 'laserSweep', telegraphMs: 700, durationMs: 1200, speed: 420, damage: 15, width: 12 },
                { move: 'billboardDrop', telegraphMs: 600, count: 2, width: 120, damage: 20, spacing: 180 },
            ],
        },
    },
    SUBTERRANEAN_REACTOR: {
        id: 'SUBTERRANEAN_REACTOR',
        name: 'SUBTERRANEAN REACTOR',
        description: 'Plasma pools between catwalks, steam vents and freight elevators.',
        palette: { bg: 0x120806, accent: 0xff7a2e, particle: 0xffc27a },
        bgLayers: [
            { id: 'heat-haze', shape: 'gradient', colors: [0x120806, 0x3a1206], scrollFactor: 0 },
            { id: 'pipes', shape: 'pipes', color: 0x2a1a14, alpha: 1, count: 12, scrollFactor: 0.3 },
            { id: 'reactor-core', shape: 'core', color: 0xff7a2e, alpha: 0.35, x: 1200, radius: 220, scrollFactor: 0.4 },
            { id: 'girders', shape: 'girders', color: 0x33221a, alpha: 1, count: 10, scrollFactor: 0.6 },
        ],
        platforms: [
            { x: 300, y: 570, w: 240, kind: 'catwalk' }, { x: 620, y: 450, w: 180, kind: 'catwalk' },
            { x: 900, y: 570, w: 220, kind: 'catwalk' }, { x: 820, y: 330, w: 160, kind: 'catwalk' },
            { x: 1120, y: 570, w: 110, kind: 'elevator', move: { axis: 'y', range: 240, periodMs: 4200 } },
            { x: 1340, y: 330, w: 180, kind: 'catwalk' }, { x: 1420, y: 570, w: 220, kind: 'catwalk' },
            { x: 1700, y: 450, w: 180, kind: 'catwalk' }, { x: 1960, y: 570, w: 200, kind: 'catwalk' },
            { x: 2160, y: 570, w: 110, kind: 'elevator', move: { axis: 'y', range: 240, periodMs: 3800 } },
            { x: 2250, y: 330, w: 180, kind: 'catwalk' },
        ],
        hazards: [
            // Floor stretches of plasma (x ranges); the spawn side stays safe.
            { type: 'plasmaFloor', segments: [[460, 840], [1500, 1880]], damage: 8, tickMs: 400, color: 0xff5a1e },
            { type: 'steamUpdraft', xs: [1010, 2060], width: 60, height: 420, lift: -820, warnMs: 600, activeMs: 1400, offMs: 2200 },
        ],
        atmosphere: {
            particles: { type: 'embers', color: 0xffc27a, count: 50, speed: 60, angle: -90, alpha: 0.6 },
            lighting: { ambient: 0x3a1408, vignette: 0.35, flicker: 'pulse' },
            gravityScale: 1,
        },
        biomeWarden: {
            id: 'CORE_FORGEMASTER',
            name: 'CORE FORGEMASTER',
            base: 'phantom',
            hp: 22, hpPerCycle: 8, tint: 0xff7a2e,
            attackPattern: [
                { move: 'dash', telegraphMs: 420, speed: 680, damage: 20 },
                { move: 'plasmaGeyser', telegraphMs: 800, count: 3, spacing: 260, damage: 20, width: 60, height: 260, durationMs: 500 },
                { move: 'shotSpread', telegraphMs: 400, shots: 3, spread: 0.22, speed: 320 },
            ],
        },
    },
    SKY_TEMPLE: {
        id: 'SKY_TEMPLE',
        name: 'SKY TEMPLE',
        description: 'Floating shrines, drifting blossoms and gusts that shove you mid-air.',
        palette: { bg: 0x0f0c1a, accent: 0xffb3c8, particle: 0xffd1dc },
        bgLayers: [
            { id: 'dusk', shape: 'gradient', colors: [0x0f0c1a, 0x3a2040], scrollFactor: 0 },
            { id: 'moon', shape: 'disc', color: 0xffe9d6, alpha: 0.5, x: 980, y: 160, radius: 70, scrollFactor: 0.05 },
            { id: 'cloud-bank', shape: 'clouds', color: 0x2a2238, alpha: 0.8, count: 8, scrollFactor: 0.25 },
            { id: 'pagodas', shape: 'pagodas', color: 0x1f1a2c, alpha: 1, count: 6, scrollFactor: 0.45 },
        ],
        platforms: [
            { x: 300, y: 570, w: 200, kind: 'shrine' }, { x: 560, y: 450, w: 110, kind: 'bridge' },
            { x: 820, y: 570, w: 200, kind: 'shrine' }, { x: 760, y: 330, w: 160, kind: 'shrine' },
            { x: 1000, y: 450, w: 100, kind: 'bridge' }, { x: 1240, y: 570, w: 200, kind: 'shrine' },
            { x: 1260, y: 330, w: 160, kind: 'shrine' }, { x: 1450, y: 450, w: 110, kind: 'bridge' },
            { x: 1720, y: 570, w: 200, kind: 'shrine' }, { x: 1700, y: 330, w: 160, kind: 'shrine' },
            { x: 1900, y: 450, w: 110, kind: 'bridge' }, { x: 2120, y: 570, w: 200, kind: 'shrine' },
            { x: 2240, y: 330, w: 160, kind: 'shrine' },
        ],
        hazards: [
            // Sideways push on airborne heroes and flying enemies; streaks warn first.
            { type: 'windGust', periodMs: 5000, warnMs: 700, durationMs: 1800, force: 240, airOnly: true, directions: [-1, 1] },
        ],
        atmosphere: {
            particles: { type: 'petals', color: 0xffd1dc, count: 40, speed: 70, angle: 200, alpha: 0.7 },
            lighting: { ambient: 0x2a1a30, vignette: 0.2, flicker: null },
            gravityScale: 0.9,
        },
        biomeWarden: {
            id: 'TEMPEST_MONK',
            name: 'TEMPEST MONK',
            base: 'phantom',
            hp: 20, hpPerCycle: 8, tint: 0xffb3c8,
            attackPattern: [
                { move: 'teleportBehind', telegraphMs: 300, offset: 160 },
                { move: 'windSlash', telegraphMs: 450, speed: 520, width: 24, damage: 20 },
                { move: 'gustPush', telegraphMs: 500, force: 320, durationMs: 900 },
            ],
        },
    },
    ORBITAL_SPIRE: {
        id: 'ORBITAL_SPIRE',
        name: 'ORBITAL SPIRE',
        description: 'Starfield, zero-G pockets and teleporters that wrap the arena edges.',
        palette: { bg: 0x05060f, accent: 0x8f86ff, particle: 0xdfe6ff },
        bgLayers: [
            { id: 'void', shape: 'gradient', colors: [0x05060f, 0x120f2e], scrollFactor: 0 },
            { id: 'starfield-far', shape: 'stars', color: 0xdfe6ff, alpha: 0.6, count: 160, scrollFactor: 0.05 },
            { id: 'planet', shape: 'disc', color: 0x3a2f7a, alpha: 0.7, x: 1700, y: 220, radius: 140, scrollFactor: 0.1 },
            { id: 'spire-struts', shape: 'struts', color: 0x1a1838, alpha: 1, count: 8, scrollFactor: 0.5 },
        ],
        platforms: [
            { x: 260, y: 570, w: 200, kind: 'panel' }, { x: 520, y: 450, w: 180, kind: 'panel' },
            { x: 780, y: 570, w: 200, kind: 'panel' }, { x: 660, y: 330, w: 160, kind: 'panel' },
            { x: 1000, y: 570, w: 180, kind: 'panel' }, { x: 1200, y: 450, w: 240, kind: 'panel' },
            { x: 1440, y: 570, w: 200, kind: 'panel' }, { x: 1680, y: 450, w: 200, kind: 'panel' },
            { x: 1920, y: 570, w: 200, kind: 'panel' }, { x: 1860, y: 330, w: 160, kind: 'panel' },
            { x: 2160, y: 450, w: 180, kind: 'panel' }, { x: 2260, y: 330, w: 160, kind: 'panel' },
        ],
        hazards: [
            { type: 'zeroG', zones: [{ x0: 1000, x1: 1400, y0: 200, y1: 680 }], gravityScale: 0.2, color: 0x8f86ff },
            // Stepping on one pad moves the hero to its partner (and back), with a cooldown.
            { type: 'teleporter', pairs: [[60, 2340]], y: 668, width: 50, cooldownMs: 800, color: 0x66e0ff },
        ],
        atmosphere: {
            particles: { type: 'stardust', color: 0xdfe6ff, count: 60, speed: 20, angle: 0, alpha: 0.5 },
            lighting: { ambient: 0x141238, vignette: 0.3, flicker: null },
            gravityScale: 0.85,
        },
        // More elites here than elsewhere (added to the wave's elite chance).
        spawnRules: { eliteChanceBonus: 0.15 },
        biomeWarden: {
            id: 'VOID_ARCHON',
            name: 'VOID ARCHON',
            base: 'guardian',
            hp: 24, hpPerCycle: 10, tint: 0x8f86ff,
            attackPattern: [
                { move: 'orbitShots', telegraphMs: 500, shots: 6, radius: 60, speed: 260 },
                { move: 'singularityPull', telegraphMs: 600, radius: 300, pullSpeed: 160, durationMs: 1500 },
                { move: 'aimedShot', telegraphMs: 350, shots: 1, speed: 340 },
            ],
        },
    },
    SKYRAIL_ROOFTOP: {
        id: 'SKYRAIL_ROOFTOP',
        name: 'SKYRAIL ROOFTOP',
        description: 'Rain-slicked rails above the skyline. Billboards surge; wet stretches send dashes sliding.',
        palette: { bg: 0x120a22, accent: 0xff4fa3, particle: 0x9fd8ff },
        bgLayers: [
            { id: 'skyrail-sky', shape: 'image', key: 'nk-skyrail-sky', scrollFactor: 0.08 },
            { id: 'skyrail-mid', shape: 'image', key: 'nk-skyrail-mid', scrollFactor: 0.25 },
            { id: 'skyrail-fg', shape: 'image', key: 'nk-skyrail-fg', scrollFactor: 0.5 },
        ],
        art: {
            layers: [
                { key: 'nk-skyrail-sky', file: 'assets/arenas/skyrail_sky.png', scale: 4, scrollFactor: 0.08 },
                { key: 'nk-skyrail-mid', file: 'assets/arenas/skyrail_mid.png', scale: 4, scrollFactor: 0.25 },
                { key: 'nk-skyrail-fg', file: 'assets/arenas/skyrail_fg.png', scale: 4, scrollFactor: 0.5 },
            ],
            tiles: { key: 'nk-skyrail-tiles', file: 'assets/arenas/skyrail_tiles.png' },
            lighting: { color: 0x2a0f3a, alpha: 0.16, flicker: 'neon' },
        },
        platforms: [
            { x: 300, y: 570, w: 220, kind: 'rail' }, { x: 860, y: 570, w: 240, kind: 'rail' },
            { x: 1400, y: 570, w: 220, kind: 'rail' }, { x: 1940, y: 570, w: 240, kind: 'rail' },
            { x: 580, y: 450, w: 180, kind: 'billboard' }, { x: 1130, y: 450, w: 200, kind: 'billboard' },
            { x: 1660, y: 450, w: 180, kind: 'billboard' }, { x: 2200, y: 450, w: 160, kind: 'billboard' },
            { x: 820, y: 330, w: 160, kind: 'rail' }, { x: 1400, y: 330, w: 180, kind: 'rail' },
            { x: 1950, y: 330, w: 160, kind: 'rail' },
        ],
        hazards: [
            // The 450-row billboards electrify: the air just above them hurts while live.
            { type: 'billboardSurge', boards: [{ x: 580, w: 180, y: 450 }, { x: 1130, w: 200, y: 450 }, { x: 1660, w: 180, y: 450 }], height: 80, warnMs: 900, activeMs: 900, offMs: 3600, damage: 12, color: 0xff4fa3 },
            { type: 'slickZone', segments: [[700, 1000], [1500, 1800]], traction: 0.2, color: 0x9fd8ff },
        ],
        atmosphere: {
            particles: { type: 'rain', color: 0x9fd8ff, count: 110, speed: 950, angle: 14, alpha: 0.35 },
            lighting: { ambient: 0x2a0f3a, vignette: 0.25, flicker: 'neon' },
            gravityScale: 1,
        },
        biomeWarden: {
            id: 'RAIL_SHRIKE',
            name: 'RAIL SHRIKE',
            base: 'phantom',
            hp: 20, hpPerCycle: 8, tint: 0xff4fa3,
            attackPattern: [
                { move: 'dash', telegraphMs: 420, speed: 700, damage: 20 },
                { move: 'shotSpread', telegraphMs: 400, shots: 3, spread: 0.2, speed: 330 },
                { move: 'teleportBehind', telegraphMs: 300, offset: 150 },
            ],
        },
    },
    REACTOR_CORE: {
        id: 'REACTOR_CORE',
        name: 'REACTOR CORE',
        description: 'A cyber-forge in tiers. Energy beams sweep the ledges on a timer.',
        palette: { bg: 0x140604, accent: 0xff7a2e, particle: 0xffc27a },
        bgLayers: [
            { id: 'reactor-sky', shape: 'image', key: 'nk-reactor-sky', scrollFactor: 0.08 },
            { id: 'reactor-mid', shape: 'image', key: 'nk-reactor-mid', scrollFactor: 0.25 },
            { id: 'reactor-fg', shape: 'image', key: 'nk-reactor-fg', scrollFactor: 0.5 },
        ],
        art: {
            layers: [
                { key: 'nk-reactor-sky', file: 'assets/arenas/reactor_sky.png', scale: 3, scrollFactor: 0.08 },
                { key: 'nk-reactor-mid', file: 'assets/arenas/reactor_mid.png', scale: 3, scrollFactor: 0.25 },
                { key: 'nk-reactor-fg', file: 'assets/arenas/reactor_fg.png', scale: 3, scrollFactor: 0.5 },
            ],
            tiles: { key: 'nk-reactor-tiles', file: 'assets/arenas/reactor_tiles.png' },
            lighting: { color: 0x3a1206, alpha: 0.18, flicker: 'pulse' },
        },
        platforms: [
            { x: 320, y: 570, w: 220, kind: 'grate' }, { x: 760, y: 570, w: 200, kind: 'grate' },
            { x: 1200, y: 570, w: 260, kind: 'grate' }, { x: 1640, y: 570, w: 200, kind: 'grate' },
            { x: 2080, y: 570, w: 220, kind: 'grate' },
            { x: 540, y: 450, w: 160, kind: 'grate' }, { x: 980, y: 450, w: 180, kind: 'grate' },
            { x: 1420, y: 450, w: 180, kind: 'grate' }, { x: 1860, y: 450, w: 160, kind: 'grate' },
            { x: 760, y: 330, w: 160, kind: 'grate' }, { x: 1200, y: 330, w: 200, kind: 'grate' },
            { x: 1640, y: 330, w: 160, kind: 'grate' },
        ],
        hazards: [
            // Horizontal beams across a stretch at height y; each starts offsetMs into the cycle.
            { type: 'energyBeam', beams: [{ y: 510, x0: 460, x1: 1100, offsetMs: 0 }, { y: 390, x0: 1300, x1: 2000, offsetMs: 1100 }, { y: 640, x0: 1500, x1: 2300, offsetMs: 2200 }], thickness: 10, warnMs: 900, activeMs: 700, offMs: 2800, damage: 14, color: 0xff5a1e },
        ],
        atmosphere: {
            particles: { type: 'embers', color: 0xffc27a, count: 60, speed: 70, angle: -90, alpha: 0.6 },
            lighting: { ambient: 0x3a1206, vignette: 0.35, flicker: 'pulse' },
            gravityScale: 1,
        },
        biomeWarden: {
            id: 'FORGE_COLOSSUS',
            name: 'FORGE COLOSSUS',
            base: 'guardian',
            hp: 22, hpPerCycle: 9, tint: 0xff7a2e,
            attackPattern: [
                { move: 'laserSweep', telegraphMs: 700, durationMs: 1200, speed: 440, damage: 15, width: 12 },
                { move: 'aimedShot', telegraphMs: 350, shots: 2, speed: 330 },
                { move: 'orbitShots', telegraphMs: 500, shots: 6, radius: 60, speed: 260 },
            ],
        },
    },
    DATA_SPIRE: {
        id: 'DATA_SPIRE',
        name: 'DATA SPIRE',
        description: 'Inside a server tower. Green scanlines, and EMP pulses that jam abilities.',
        palette: { bg: 0x010805, accent: 0x39ff88, particle: 0xb8ffd8 },
        bgLayers: [
            { id: 'dataspire-sky', shape: 'image', key: 'nk-dataspire-sky', scrollFactor: 0.08 },
            { id: 'dataspire-mid', shape: 'image', key: 'nk-dataspire-mid', scrollFactor: 0.25 },
            { id: 'dataspire-fg', shape: 'image', key: 'nk-dataspire-fg', scrollFactor: 0.5 },
        ],
        art: {
            layers: [
                { key: 'nk-dataspire-sky', file: 'assets/arenas/dataspire_sky.png', scale: 3, scrollFactor: 0.08 },
                { key: 'nk-dataspire-mid', file: 'assets/arenas/dataspire_mid.png', scale: 3, scrollFactor: 0.25 },
                { key: 'nk-dataspire-fg', file: 'assets/arenas/dataspire_fg.png', scale: 3, scrollFactor: 0.5 },
            ],
            tiles: { key: 'nk-dataspire-tiles', file: 'assets/arenas/dataspire_tiles.png' },
            lighting: { color: 0x06261a, alpha: 0.14, flicker: null, scanlines: 0x39ff88 },
        },
        platforms: [
            { x: 300, y: 570, w: 200, kind: 'rack' }, { x: 720, y: 570, w: 180, kind: 'rack' },
            { x: 1200, y: 570, w: 240, kind: 'rack' }, { x: 1680, y: 570, w: 180, kind: 'rack' },
            { x: 2100, y: 570, w: 200, kind: 'rack' },
            { x: 510, y: 450, w: 150, kind: 'rack' }, { x: 960, y: 450, w: 160, kind: 'rack' },
            { x: 1440, y: 450, w: 160, kind: 'rack' }, { x: 1890, y: 450, w: 150, kind: 'rack' },
            { x: 720, y: 330, w: 160, kind: 'rack' }, { x: 1200, y: 330, w: 200, kind: 'rack' },
            { x: 1680, y: 330, w: 160, kind: 'rack' },
            { x: 2290, y: 570, w: 100, kind: 'lift', move: { axis: 'y', range: 240, periodMs: 4000 } },
        ],
        hazards: [
            // Every periodMs: a warnMs build-up, then active abilities are jammed for jamMs.
            { type: 'empPulse', periodMs: 9000, warnMs: 1200, jamMs: 2500, color: 0x39ff88 },
        ],
        atmosphere: {
            particles: { type: 'code', color: 0xb8ffd8, count: 50, speed: 120, angle: 90, alpha: 0.4 },
            lighting: { ambient: 0x06261a, vignette: 0.3, flicker: null },
            gravityScale: 0.95,
        },
        biomeWarden: {
            id: 'SYSADMIN_PRIME',
            name: 'SYSADMIN PRIME',
            base: 'guardian',
            hp: 22, hpPerCycle: 9, tint: 0x39ff88,
            attackPattern: [
                { move: 'orbitShots', telegraphMs: 500, shots: 8, radius: 60, speed: 250 },
                { move: 'singularityPull', telegraphMs: 600, radius: 280, pullSpeed: 150, durationMs: 1400 },
                { move: 'aimedShot', telegraphMs: 350, shots: 1, speed: 360 },
            ],
        },
    },
    JUNKYARD_SLUMS: {
        id: 'JUNKYARD_SLUMS',
        name: 'JUNKYARD SLUMS',
        description: 'Scrap heaps under magenta and amber hazmat lights. Toxic puddles; cover that breaks.',
        palette: { bg: 0x14061a, accent: 0xff3fa4, particle: 0xffb347 },
        bgLayers: [
            { id: 'junkyard-sky', shape: 'image', key: 'nk-junkyard-sky', scrollFactor: 0.08 },
            { id: 'junkyard-mid', shape: 'image', key: 'nk-junkyard-mid', scrollFactor: 0.25 },
            { id: 'junkyard-fg', shape: 'image', key: 'nk-junkyard-fg', scrollFactor: 0.5 },
        ],
        art: {
            layers: [
                { key: 'nk-junkyard-sky', file: 'assets/arenas/junkyard_sky.png', scale: 3, scrollFactor: 0.08 },
                { key: 'nk-junkyard-mid', file: 'assets/arenas/junkyard_mid.png', scale: 3, scrollFactor: 0.25 },
                { key: 'nk-junkyard-fg', file: 'assets/arenas/junkyard_fg.png', scale: 3, scrollFactor: 0.5 },
            ],
            tiles: { key: 'nk-junkyard-tiles', file: 'assets/arenas/junkyard_tiles.png' },
            props: { scrap: { key: 'nk-junkyard-scrap', file: 'assets/arenas/junkyard_scrap.png' } },
            lighting: { color: 0x3a1830, alpha: 0.16, flicker: 'hazmat' },
        },
        platforms: [
            { x: 300, y: 570, w: 220, kind: 'scrap' }, { x: 800, y: 570, w: 200, kind: 'scrap' },
            { x: 1300, y: 570, w: 220, kind: 'scrap' }, { x: 1800, y: 570, w: 200, kind: 'scrap' },
            { x: 2200, y: 570, w: 180, kind: 'scrap' },
            { x: 540, y: 450, w: 150, kind: 'scrap' }, { x: 1050, y: 450, w: 170, kind: 'scrap' },
            { x: 1550, y: 450, w: 170, kind: 'scrap' }, { x: 2000, y: 450, w: 150, kind: 'scrap' },
            { x: 800, y: 330, w: 160, kind: 'scrap' }, { x: 1300, y: 330, w: 170, kind: 'scrap' },
            { x: 1800, y: 330, w: 160, kind: 'scrap' },
        ],
        hazards: [
            { type: 'toxicPuddle', segments: [[560, 760], [1400, 1580], [1960, 2120]], damage: 4, tickMs: 500, lingerMs: 1500, color: 0x9dff3a },
            // Floor piles: enemy shots stop on them; hp slashes break one (rebuilt with the biome).
            { type: 'scrapCover', xs: [660, 1180, 1700, 2140], hp: 3, width: 44, height: 40 },
        ],
        atmosphere: {
            particles: { type: 'smog', color: 0xffb347, count: 40, speed: 30, angle: 0, alpha: 0.4 },
            lighting: { ambient: 0x3a1830, vignette: 0.3, flicker: 'hazmat' },
            gravityScale: 1,
        },
        biomeWarden: {
            id: 'SCRAP_TYRANT',
            name: 'SCRAP TYRANT',
            base: 'guardian',
            hp: 24, hpPerCycle: 10, tint: 0xff3fa4,
            attackPattern: [
                { move: 'billboardDrop', telegraphMs: 600, count: 3, width: 110, damage: 18, spacing: 200 },
                { move: 'aimedShot', telegraphMs: 350, shots: 2, speed: 320 },
                { move: 'laserSweep', telegraphMs: 700, durationMs: 1100, speed: 400, damage: 14, width: 12 },
            ],
        },
    },
};
