// Biome run waves (Phase 3, pure data: no imports, no functions).
// The story campaign keeps CONFIG.WAVES; biome runs read this file instead.
//
// A specific biome is a 30-wave stage (src/waves.js): bosses on 5/15/20/25/30
// (bossCadence), the biome's own Warden on wave 10, fights everywhere else. Each
// biome authors six fight templates in rising order; fight wave w uses template
// floor((w - 1) / 5) (waves 1-4 -> 0, 6-9 -> 1, ... 26-29 -> 5) and grows harder
// through waveDifficulty. The wave-30 boss's portal is the exit; earlier bosses
// and the Warden drop a bonus perk draft. Endless Rotation has no list: the
// generator in src/systems/BiomeWaves.js builds each wave from ENDLESS_WAVES,
// swaps biome through a portal after every Warden and escalates the Wardens per cycle.
//
// A fight template: { enemies: { <type>: count }, elite } where type is one of
// SPAWNABLE (the GameScene spawner's enemy types).
export const SPAWNABLE = ['rusher', 'gunner', 'drone', 'turret', 'stalker', 'aegis', 'brute', 'sniper', 'swarm'];

export const BIOME_WAVES = {
    NEON_ROOFTOPS: {
        fights: [
            { enemies: { rusher: 2, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 2 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, drone: 1 }, elite: 0.1 },
            { enemies: { rusher: 2, gunner: 2, sniper: 1 }, elite: 0.12 },
            { enemies: { rusher: 3, gunner: 2, drone: 2, stalker: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 3, sniper: 1, drone: 1 }, elite: 0.2 },
        ],
    },
    SUBTERRANEAN_REACTOR: {
        fights: [
            { enemies: { rusher: 3, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 1, turret: 1 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, turret: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 1, brute: 1 }, elite: 0.12 },
            { enemies: { rusher: 4, gunner: 2, turret: 1, aegis: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 2, brute: 1, turret: 1 }, elite: 0.2 },
        ],
    },
    SKY_TEMPLE: {
        fights: [
            { enemies: { rusher: 2, drone: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 1, drone: 1 }, elite: 0 },
            { enemies: { rusher: 2, drone: 2, swarm: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 1, stalker: 1 }, elite: 0.12 },
            { enemies: { rusher: 3, drone: 2, swarm: 2 }, elite: 0.16 },
            { enemies: { rusher: 2, gunner: 2, stalker: 1, swarm: 1 }, elite: 0.2 },
        ],
    },
    ORBITAL_SPIRE: {
        fights: [
            { enemies: { rusher: 2, gunner: 1, drone: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 2, drone: 1 }, elite: 0.05 },
            { enemies: { rusher: 3, gunner: 2, sniper: 1 }, elite: 0.12 },
            { enemies: { rusher: 2, gunner: 2, aegis: 1, drone: 1 }, elite: 0.15 },
            { enemies: { rusher: 3, gunner: 2, sniper: 1, stalker: 1 }, elite: 0.2 },
            { enemies: { rusher: 3, gunner: 3, aegis: 1, swarm: 1 }, elite: 0.24 },
        ],
    },
    SKYRAIL_ROOFTOP: {
        fights: [
            { enemies: { rusher: 2, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 1, drone: 1 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, drone: 1 }, elite: 0.1 },
            { enemies: { rusher: 2, gunner: 2, stalker: 1 }, elite: 0.12 },
            { enemies: { rusher: 3, gunner: 2, drone: 2, sniper: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 2, stalker: 1, swarm: 1 }, elite: 0.2 },
        ],
    },
    REACTOR_CORE: {
        fights: [
            { enemies: { rusher: 3, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 2, turret: 1 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, brute: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 1, turret: 1, aegis: 1 }, elite: 0.12 },
            { enemies: { rusher: 4, gunner: 2, brute: 1, turret: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 2, aegis: 1, brute: 1 }, elite: 0.2 },
        ],
    },
    DATA_SPIRE: {
        fights: [
            { enemies: { rusher: 2, drone: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 1, drone: 1 }, elite: 0.05 },
            { enemies: { rusher: 2, gunner: 2, sniper: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, drone: 2, swarm: 1 }, elite: 0.12 },
            { enemies: { rusher: 3, gunner: 2, sniper: 1, stalker: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, drone: 2, sniper: 1, swarm: 1 }, elite: 0.2 },
        ],
    },
    JUNKYARD_SLUMS: {
        fights: [
            { enemies: { rusher: 3, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 2 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, swarm: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 2, brute: 1 }, elite: 0.12 },
            { enemies: { rusher: 4, gunner: 2, swarm: 1, stalker: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 3, brute: 1, sniper: 1 }, elite: 0.2 },
        ],
    },
    CYBER_CITY: {
        fights: [
            { enemies: { rusher: 3, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 2, drone: 1 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, sniper: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 2, stalker: 1 }, elite: 0.12 },
            { enemies: { rusher: 4, gunner: 2, drone: 2, sniper: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 3, stalker: 1, drone: 1 }, elite: 0.2 },
        ],
    },
    NEON_DOJO: {
        fights: [
            { enemies: { rusher: 4 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 1 }, elite: 0 },
            { enemies: { rusher: 3, stalker: 1, gunner: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, aegis: 1, gunner: 1 }, elite: 0.12 },
            { enemies: { rusher: 4, stalker: 2, gunner: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, aegis: 1, stalker: 1, sniper: 1 }, elite: 0.2 },
        ],
    },
    BIO_LAB: {
        fights: [
            { enemies: { rusher: 2, gunner: 2 }, elite: 0 },
            { enemies: { rusher: 2, gunner: 1, turret: 1 }, elite: 0 },
            { enemies: { rusher: 3, gunner: 2, swarm: 1 }, elite: 0.1 },
            { enemies: { rusher: 3, gunner: 1, brute: 1 }, elite: 0.12 },
            { enemies: { rusher: 3, gunner: 2, swarm: 1, turret: 1 }, elite: 0.16 },
            { enemies: { rusher: 3, gunner: 2, brute: 1, sniper: 1 }, elite: 0.2 },
        ],
    },
};

// Endless Rotation: biome k of the rotation holds waves [k*wavesPerBiome, (k+1)*wavesPerBiome);
// its last wave is the Warden, whose portal leads to the next biome. `cycle` = biomes
// already cleared. Fight wave f (0-based within the biome) of cycle c spawns
//   round(base[type] + perCycle[type] * c + perFight[type] * f)  of each type,
// plus archetypesPerCycle * (c - archetypesFromCycle + 1) archetypes (from that cycle on;
// reserved first, at most half the wave), all capped at maxEnemiesPerWave. The Warden of cycle c has hp + hpPerCycle * c (maps.js)
// and its telegraphs scale by max(wardenTelegraphMin, wardenTelegraphPerCycle ** c).
export const ENDLESS_WAVES = {
    wavesPerBiome: 3,
    base: { rusher: 2, gunner: 1 },
    perCycle: { rusher: 0.6, gunner: 0.5, drone: 0.5 },
    perFight: { gunner: 1 },
    archetypesFromCycle: 2,
    archetypesPerCycle: 0.5,
    archetypes: ['stalker', 'aegis', 'sniper', 'swarm', 'brute'],
    maxEnemiesPerWave: 16,
    elite: { base: 0, perCycle: 0.05, max: 0.4 },
    wardenTelegraphPerCycle: 0.92,
    wardenTelegraphMin: 0.6,
};

// Endless Wardens escalate per cycle; a finite run meets its one Warden at cycle 0.
export const WARDEN_RULES = {
    stepGapMs: 900,            // pause between two attack-pattern steps
    bonusPerkDrafts: 1,        // extra perk draft after a Warden or boss that is not the last
};

// The exit / next-biome gate a Warden leaves behind.
export const PORTAL = {
    width: 70,
    height: 120,
    armMs: 700,                // ignores the player this long after it opens
    margin: 200,               // keeps it this far from the arena walls
    color: 0x66ffcc,
    exitColor: 0xffdd66,
};
