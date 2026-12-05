import { WEAPONS, WEAPON_ORDER, DEFAULT_WEAPON_ID } from './data/weapons.js';
import { buildStageWaves, CAMPAIGN_STAGE_ID } from './waves.js';

// One-way platform layouts (centre x, centre y, width). Rows sit 120 px apart (a
// jump reaches 137 px); each ledge overlaps or sits a short hop from one below it,
// and the outermost top ledges are reached by wall-jump. Stages 4-6 reuse them.
const LAYOUT_SLUMS = [
    { x: 320, y: 570, w: 220 }, { x: 960, y: 570, w: 220 }, { x: 640, y: 450, w: 240 },
    { x: 240, y: 330, w: 180 }, { x: 1040, y: 330, w: 180 }, { x: 1240, y: 450, w: 200 },
    { x: 1500, y: 570, w: 220 }, { x: 1760, y: 450, w: 240 }, { x: 1620, y: 330, w: 180 },
    { x: 2080, y: 570, w: 220 }, { x: 2240, y: 330, w: 180 },
];
const LAYOUT_FOUNDRY = [
    { x: 300, y: 570, w: 220 }, { x: 560, y: 450, w: 200 }, { x: 420, y: 330, w: 180 },
    { x: 900, y: 570, w: 240 }, { x: 1180, y: 450, w: 220 }, { x: 1320, y: 330, w: 180 },
    { x: 1500, y: 570, w: 220 }, { x: 1780, y: 450, w: 220 }, { x: 1920, y: 330, w: 200 },
    { x: 2120, y: 570, w: 240 },
];
const LAYOUT_SPIRE = [
    { x: 240, y: 570, w: 200 }, { x: 480, y: 450, w: 200 }, { x: 600, y: 330, w: 180 },
    { x: 760, y: 570, w: 200 }, { x: 960, y: 450, w: 200 }, { x: 1200, y: 570, w: 240 },
    { x: 1440, y: 450, w: 200 }, { x: 1320, y: 330, w: 200 }, { x: 1680, y: 570, w: 200 },
    { x: 1920, y: 450, w: 200 }, { x: 2040, y: 330, w: 200 }, { x: 2160, y: 570, w: 200 },
];

export const CONFIG = {
    // Viewport (the canvas) and the scrolling world behind it. The camera follows
    // the player across WORLD_WIDTH; the height and ground level are unchanged.
    ARENA_WIDTH: 1280,
    ARENA_HEIGHT: 720,
    WORLD_WIDTH: 2400,
    WORLD_HEIGHT: 720,
    GROUND_TOP: 680,             // top of the floor (ground rect is 40 tall at the bottom)
    CAMERA_LERP: 0.08,
    BG_COLOR: 0x0d0f14,
    PLATFORM_COLOR: 0x2a2f3a,
    ONEWAY_COLOR: 0x3b4456,
    WALL_COLOR: 0x1a1f2a,

    // Physics
    WORLD_GRAVITY_Y: 1400,

    // Movement
    MOVE_SPEED: 260,
    ACCEL: 2600,
    DECEL_GROUND: 3200,
    DECEL_AIR: 1600,

    // Jump
    JUMP_VELOCITY: -620,
    JUMP_CUT_VELOCITY: -280,
    COYOTE_TIME: 100,
    JUMP_BUFFER: 110,
    INPUT_BUFFER_MS: 120,        // a slash or dash pressed this early (cooldown, swing, hit-stop) still fires

    // Double jump and aerial slash (Phase R). MAX_JUMPS counts the ground jump; walking
    // off a ledge (coyote time over) or a wall-jump leaves MAX_JUMPS - 1 air jumps.
    MAX_JUMPS: 2,
    DOUBLE_JUMP_VELOCITY: -580,
    AERIAL_SLASH_RANGE_MULT: 1.25,   // slash width while airborne
    AERIAL_SLASH_DAMAGE_MULT: 1.2,   // blade damage while airborne (there is no crit system)
    LAND_SHOCK_RADIUS: 90,           // landing after an aerial slash pushes enemies away
    LAND_SHOCK_KNOCKBACK: 180,
    LAND_SHOCK_LIFT: -120,
    LAND_SHOCK_COOLDOWN_MS: 600,

    // Wall Movement
    WALL_SLIDE_SPEED: 90,
    WALL_JUMP_X: 380,
    WALL_JUMP_Y: -560,

    // Dash
    DASH_SPEED: 520,
    DASH_DURATION: 140,
    DASH_COOLDOWN: 500,
    IFRAMES_DURATION: 180,
    AIR_DASH_MAX: 1,
    AFTERIMAGE_INTERVAL: 25,
    AFTERIMAGE_ALPHA: 0.6,
    AFTERIMAGE_LIFETIME: 250,

    // Slash
    SLASH_WINDUP: 40,
    SLASH_ACTIVE: 80,
    SLASH_RANGE: 48,
    SLASH_COOLDOWN: 220,
    SLASH_KNOCKBACK: 280,
    HITSTOP: 45,
    // Micro-hitstop (Order C): a melee kill and every successful parry freeze 40 ms.
    MICRO_HITSTOP: 40,
    DEFLECT_HITSTOP: 40, // a deflected shot is a parry: the same 40 ms
    EXPLOSION_HITSTOP: 45,
    // Perfect Parry (every successful parry): the dash is ready at once and the next
    // slash deals PARRY_EMPOWER_MULT damage.
    PARRY_EMPOWER_MULT: 1.5,
    // Off-screen threat arrows: these ranged enemy types, and live boss shots, outside the
    // camera view grown by THREAT_OFFSCREEN_MARGIN px on every side.
    THREAT_TYPES: ['sniper', 'drone', 'gunner', 'turret'],
    THREAT_OFFSCREEN_MARGIN: 50,
    THREAT_ARROW_MAX: 10,
    SHAKE_DURATION: 60,
    SHAKE_INTENSITY: 0.005,


    // Player
    PLAYER_MAX_HP: 70,           // 3.5 rusher hits (20), 2 boss hits (36); +10 per MAX HP level
    PLAYER_HIT_INVULN: 900,
    PLAYER_HIT_KNOCKBACK: 280,
    PLAYER_HIT_KNOCKBACK_Y: -240,
    PLAYER_COLOR: 0x66e0ff,
    PLAYER_WIDTH: 28,
    PLAYER_HEIGHT: 44,

    // Melee Rusher
    RUSHER_COLOR: 0xff5566,
    RUSHER_WIDTH: 32,
    RUSHER_HEIGHT: 48,
    RUSHER_SPEED: 130,
    RUSHER_CHASE_SPEED: 205,
    RUSHER_HP: 2,
    RUSHER_DETECT_RANGE: 440,
    RUSHER_ATTACK_RANGE: 75,
    RUSHER_TELEGRAPH_MS: 450,
    RUSHER_LUNGE_SPEED: 490,
    RUSHER_LUNGE_DURATION: 180,
    RUSHER_RECOVER_MS: 500,
    RUSHER_DAMAGE: 20,

    // Ranged Gunner
    GUNNER_COLOR: 0xb46aff,
    GUNNER_WIDTH: 32,
    GUNNER_HEIGHT: 48,
    GUNNER_SPEED: 95,
    GUNNER_HP: 2,                // rebalance: no more one-hit gunners
    GUNNER_PREFERRED_DIST: 340,
    GUNNER_DETECT_RANGE: 750,
    GUNNER_TELEGRAPH_MS: 650,
    GUNNER_RECOVER_MS: 950,

    // Bullet
    BULLET_SPEED: 420,
    BULLET_DEFLECT_SPEED: 740,
    BULLET_LIFETIME: 3000,
    BULLET_SIZE: 8,
    BULLET_COLOR: 0xff3344,
    BULLET_DEFLECT_COLOR: 0x66ffaa,
    BULLET_DAMAGE: 15,

    // Drone (flyer): hovers above the top platforms, sways around the player's X
    // on a sine wave, and now and then flashes orange and dives at the player.
    // It flies through platforms (no colliders) and never sinks below DRONE_FLOOR_Y.
    DRONE_TINT: 0x55f2ff,
    DRONE_WIDTH: 30,
    DRONE_HEIGHT: 40,
    DRONE_HP: 2,
    DRONE_SPEED: 300,            // max horizontal tracking speed
    DRONE_HOVER_Y: 215,          // hover altitude (reachable with a jump from the top platforms)
    DRONE_SWAY_X: 150,           // sine-wave amplitude around the player's X
    DRONE_SWAY_RATE: 1.7,        // radians per second
    DRONE_MIN_X: 70,
    DRONE_MAX_X: 2330,           // WORLD_WIDTH - 70
    DRONE_FLOOR_Y: 640,          // lowest centre Y: bottom stays above the ground top (680)
    DRONE_DIVE_COOLDOWN_MIN: 2200,
    DRONE_DIVE_COOLDOWN_MAX: 3800,
    DRONE_TELEGRAPH_MS: 380,
    DRONE_DIVE_SPEED: 560,
    DRONE_DIVE_MAX_MS: 1100,
    DRONE_RISE_SPEED: 260,
    DRONE_DAMAGE: 15,

    // Turret (tank): slow, armoured, grounded. Every TURRET_FIRE_INTERVAL_MS it
    // winds up (orange) and fires a 2x, half-speed bullet that can be deflected.
    TURRET_TINT: 0xa8323a,
    TURRET_WIDTH: 48,
    TURRET_HEIGHT: 72,
    TURRET_SPRITE_SCALE: 3,
    TURRET_HP: 6,
    TURRET_SPEED: 32,
    TURRET_KEEP_DIST: 220,       // stops creeping forward inside this range
    TURRET_KNOCKBACK: 50,        // armour: barely moves when cut
    TURRET_FIRE_INTERVAL_MS: 3000,
    TURRET_CHARGE_MS: 500,
    TURRET_SHOT_SIZE_MULT: 2,
    TURRET_SHOT_SPEED_MULT: 0.5,
    TURRET_SHOT_COLOR: 0xc0202a,
    TURRET_SHOT_DAMAGE: 25,

    // Boss (final wave): hovers along the top-platform level, fires aimed shots.
    // Its shots are parryable and deflect straight back at it.
    BOSS_NAME: 'VAULT GUARDIAN',
    BOSS_HP: 20,                 // 10x a rusher
    BOSS_WIDTH: 48,              // 1.5x enemy hitbox
    BOSS_HEIGHT: 72,
    BOSS_SPRITE_SCALE: 3,        // 1.5x the normal 2x sprite scale, still a whole number
    BOSS_TINT: 0xff5a5a,
    BOSS_SPEED: 60,
    BOSS_HOVER_Y: 285,           // feet level with the top platforms (y 330)
    BOSS_MIN_X: 190,
    BOSS_MAX_X: 2210,            // WORLD_WIDTH - 190
    BOSS_BAND: 380,              // patrols within this distance of the player's X
    BOSS_CATCHUP_SPEED: 210,     // glide speed while outside that band
    BOSS_FIRE_INTERVAL_MS: 2000,
    BOSS_CHARGE_MS: 350,         // orange wind-up before each shot
    BOSS_SHOT_SPEED: 300,
    BOSS_SHOT_SIZE: 14,
    BOSS_SHOT_COLOR: 0xff3366,
    BOSS_SHOT_DAMAGE: 36,        // heavy: two boss hits kill a fresh 70 HP hero
    // Phase 2 (campaign bosses W5/15/20/25, once, at <= BOSS_PHASE2_PCT of max HP; Dr. Vance
    // has his own enrage below): attack cooldowns x0.78, recoveries x0.75, plus a longer
    // chain (hover bosses: every 2nd shot is a 3-shot fan; the Phantom: a 5-step cycle, 5-shot spread).
    BOSS_PHASE2_PCT: 0.5,
    BOSS_P2_COOLDOWN_MULT: 0.78,
    BOSS_P2_RECOVER_MULT: 0.75,
    BOSS_P2_FAN_ANGLE: 0.2,      // radians between the shots of a phase-2 fan
    BOSS_P2_TINT: 0xff4d6d,
    // Phase 3 (hover bosses only, rebalance): at <= 25% HP fire 20% sooner again, every shot a fan.
    BOSS_P3_PCT: 0.25,
    BOSS_P3_COOLDOWN_MULT: 0.8,
    BOSS_P3_TINT: 0xff2a2a,

    // Chronos Phantom (wave 20): a grounded boss that cycles dash -> 3-shot spread ->
    // teleport behind the player. HP = PHANTOM_BASE_HP * (wave number / 10).
    // Its timers run on world time (frozen in hit-stop).
    PHANTOM_NAME: 'CHRONOS PHANTOM',
    PHANTOM_BASE_HP: 35,
    PHANTOM_SCALE: 1.3,          // hitbox and sprite, relative to the hover bosses
    PHANTOM_TINT: 0xa066ff,
    PHANTOM_STALK_SPEED: 150,
    PHANTOM_STALK_MS: 1100,
    PHANTOM_TELEGRAPH_MS: 420,
    PHANTOM_RECOVER_MS: 600,
    PHANTOM_DASH_SPEED: 720,
    PHANTOM_DASH_MS: 380,
    PHANTOM_DASH_DAMAGE: 36,
    PHANTOM_GHOST_INTERVAL_MS: 40,
    PHANTOM_GHOST_MS: 300,
    PHANTOM_GHOST_TINT: 0x66e0ff,
    PHANTOM_SPREAD_ANGLE: 0.22,  // radians between the three shots
    PHANTOM_SHOT_SPEED: 320,
    PHANTOM_SHOT_COLOR: 0xc080ff,
    PHANTOM_TELEPORT_OFFSET: 180,
    PHANTOM_TELEPORT_MARGIN: 100, // teleport x stays in [margin, WORLD_WIDTH - margin]

    // Dr. Vance (wave 30, the final boss): grounded like the Phantom, 1.2x the hover
    // bosses. Phase 1 cycles lunge -> volley; at VANCE_ENRAGE_PCT HP he enrages once
    // (an invulnerable roar, red tint, faster timers) and then cycles lunge -> volley
    // -> teleport. Cutting him mid-lunge parries it and staggers him.
    VANCE_NAME: 'DR. VANCE',
    VANCE_HP: 80,
    VANCE_SCALE: 1.2,
    VANCE_TINT: 0x66e0ff,          // his dialogue colour; also the boss bar
    VANCE_ENRAGE_TINT: 0xff4d6d,
    VANCE_MARGIN: 100,             // x stays in [margin, WORLD_WIDTH - margin]
    VANCE_STALK_SPEED: 170,
    VANCE_STALK_MS: 1000,
    VANCE_TELEGRAPH_MS: 480,
    VANCE_RECOVER_MS: 650,
    VANCE_STAGGER_MS: 1000,        // after a parried lunge
    VANCE_LUNGE_SPEED: 760,
    VANCE_LUNGE_MS: 360,
    VANCE_LUNGE_DAMAGE: 36,
    VANCE_VOLLEY_SHOTS: 5,
    VANCE_VOLLEY_SHOTS_ENRAGED: 7,
    VANCE_VOLLEY_SPREAD: 0.16,     // radians between neighbouring shots
    VANCE_SHOT_SPEED: 330,
    VANCE_SHOT_COLOR: 0x66e0ff,
    VANCE_TELEPORT_OFFSET: 200,
    VANCE_ENRAGE_PCT: 0.5,
    VANCE_ENRAGE_MS: 900,
    VANCE_ENRAGE_SPEED_MULT: 1.3,
    VANCE_ENRAGE_TIME_MULT: 0.7,   // telegraph, recover and stalk timers once enraged

    // Waves: 30 floors in six stages of five. The 24 fight waves are authored here;
    // src/waves.js (buildStageWaves) fills the boss waves (5/15/20/25/30, from
    // bossCadence) and the wave-10 Warden milestone (NEON SENTINEL). Only the last
    // boss (Dr. Vance, wave 30) ends the run. `boss` entries override the BOSS_*
    // defaults; `elite` overrides ELITE_CHANCE for that wave (see eliteChanceFor).
    WAVES: buildStageWaves(CAMPAIGN_STAGE_ID, [
        // Stage 1 · Neon Slums (waves 1-4 onboarding; wave 5 SLUM ENFORCER)
        { rushers: 2, gunners: 0, drones: 0, turrets: 0 },
        { rushers: 2, gunners: 1, drones: 0, turrets: 0 },
        { rushers: 1, gunners: 0, drones: 2, turrets: 0 },
        { rushers: 0, gunners: 1, drones: 0, turrets: 1 },
        // Stage 2 · Cyber Foundry (wave 10: the NEON SENTINEL Warden)
        { rushers: 3, gunners: 1, drones: 1, turrets: 0 },
        { rushers: 2, gunners: 2, drones: 1, turrets: 0 },
        { rushers: 2, gunners: 0, drones: 2, turrets: 1 },
        { rushers: 2, gunners: 2, drones: 1, turrets: 1 },
        // Stage 3 · Orbital Spire (wave 15: VAULT GUARDIAN)
        { rushers: 3, gunners: 2, drones: 2, turrets: 0 },
        { rushers: 3, gunners: 2, drones: 1, turrets: 1 },
        { rushers: 2, gunners: 2, drones: 3, turrets: 1 },
        { rushers: 3, gunners: 3, drones: 2, turrets: 2 },
        // Stage 4 · Data Vault (waves 16-20; wave 20: CHRONOS PHANTOM, HP 35 x 2)
        { rushers: 3, gunners: 2, drones: 2, turrets: 1, elite: 0.22 },
        { rushers: 4, gunners: 2, drones: 2, turrets: 1, elite: 0.22 },
        { rushers: 3, gunners: 3, drones: 3, turrets: 1, elite: 0.24 },
        { rushers: 4, gunners: 3, drones: 2, turrets: 2, elite: 0.24 },
        // Stage 5 · Chronos Core (waves 21-25; wave 25: WARDEN PRIME)
        { rushers: 4, gunners: 3, drones: 3, turrets: 1, elite: 0.26 },
        { rushers: 4, gunners: 3, drones: 3, turrets: 2, elite: 0.27 },
        { rushers: 5, gunners: 3, drones: 3, turrets: 2, elite: 0.28 },
        { rushers: 5, gunners: 4, drones: 3, turrets: 2, elite: 0.29 },
        // Stage 6 · Control Room (waves 26-30; wave 30: DR. VANCE)
        { rushers: 5, gunners: 4, drones: 4, turrets: 2, elite: 0.31 },
        { rushers: 6, gunners: 4, drones: 4, turrets: 2, elite: 0.32 },
        { rushers: 6, gunners: 4, drones: 4, turrets: 3, elite: 0.33 },
        { rushers: 6, gunners: 5, drones: 4, turrets: 3, elite: 0.35 },
    ]),
    // Wave 1 spawns stay inside the first screen (the camera starts at x 0).
    WAVE1_SPAWNS: [
        { x: 640, y: 630 },
        { x: 860, y: 630 },
        { x: 520, y: 520 },
        { x: 760, y: 400 },
    ],
    SPAWN_MIN_X: 100,            // later waves spawn anywhere in [100, WORLD_WIDTH - 100]
    SPAWN_MIN_PLAYER_DIST: 260,  // ...but never right on top of the player
    WAVE_SPAWN_TELEGRAPH_MS: 450,
    WAVE_INTERMISSION_MS: 1200,

    // Stage themes: one per five waves. Tints apply to the backdrop and platforms.
    THEMES: [
        { name: 'NEON SLUMS',    bg: 0x0d0f14, backdropTint: null,     platformTint: null,     fallback: 0x161b26 },
        { name: 'CYBER FOUNDRY', bg: 0x150c09, backdropTint: 0xffa070, platformTint: 0xffb488, fallback: 0x2a140c },
        { name: 'ORBITAL SPIRE', bg: 0x0a0a1a, backdropTint: 0x8f86ff, platformTint: 0xa9a4ff, fallback: 0x14123a },
        { name: 'DATA VAULT',    bg: 0x07120f, backdropTint: 0x66ffcc, platformTint: 0x8fffdc, fallback: 0x0c2a22 },
        { name: 'CHRONOS CORE',  bg: 0x140a14, backdropTint: 0xff66d2, platformTint: 0xff99e0, fallback: 0x2a0c26 },
        { name: 'CONTROL ROOM',  bg: 0x0a1014, backdropTint: 0x66e0ff, platformTint: 0x99ecff, fallback: 0x0c2030 },
    ],
    WAVES_PER_THEME: 5,
    // One layout per theme (see the LAYOUT_* constants above CONFIG).
    PLATFORM_LAYOUTS: [LAYOUT_SLUMS, LAYOUT_FOUNDRY, LAYOUT_SPIRE, LAYOUT_FOUNDRY, LAYOUT_SPIRE, LAYOUT_SLUMS],
    PLATFORM_HEIGHT: 18,

    // Loot and hazards, respawned at the start of every wave.
    SHARD_PICKUPS_MIN: 6,
    SHARD_PICKUPS_MAX: 10,
    SHARD_PICKUP_VALUE: 1,
    SHARD_PICKUP_VALUE_LATE: 2,  // from wave 6
    SHARD_PICKUP_RADIUS: 26,
    SHARD_COLOR: 0x66e0ff,
    CHEST_CHANCE: 0.6,           // 100% on boss waves
    CHEST_SHARDS_MIN: 5,
    CHEST_SHARDS_MAX: 15,
    CHEST_HEAL: 20,
    OVERDRIVE_MS: 10000,
    OVERDRIVE_DAMAGE_MULT: 1.5,
    BARRELS_MIN: 2,
    BARRELS_MAX: 3,
    BARREL_RADIUS: 150,          // enemies inside take EXPLOSION_DAMAGE
    BARREL_PLAYER_RADIUS: 110,   // the player inside is knocked back (no damage)
    EXPLOSION_DAMAGE: 4,
    EXPLOSION_KNOCKBACK: 420,
    EXPLOSION_LIFT: -300,
    BARREL_CHAIN_MS: 110,
    SHARDS_BOSS_KILL: 10,

    // Weapons, unlocked with Chronos Shards in the menu's Armory (upgrades.js).
    // The single source is src/data/weapons.js (combo chains, traits and the flat
    // multipliers: damage, reach, cooldown, knockback, comboGain, moveSpeed).
    WEAPON_ORDER,
    DEFAULT_WEAPON: DEFAULT_WEAPON_ID,
    WEAPONS,

    // Combo and style rank. Kills and parries add one; nothing for COMBO_DECAY_MS
    // or taking damage resets it. Ranks raise kill-shard drops and attack speed.
    COMBO_DECAY_MS: 4000,
    COMBO_RANKS: [
        { rank: 'D', min: 1,  shardMult: 1.0,  slashCooldownMult: 1.0,  color: 0x8899aa },
        { rank: 'C', min: 3,  shardMult: 1.1,  slashCooldownMult: 0.96, color: 0x66e0ff },
        { rank: 'B', min: 6,  shardMult: 1.2,  slashCooldownMult: 0.92, color: 0x66ff88 },
        { rank: 'A', min: 10, shardMult: 1.35, slashCooldownMult: 0.88, color: 0xffdd66 },
        { rank: 'S', min: 15, shardMult: 1.5,  slashCooldownMult: 0.85, color: 0xff5ad2 },
    ],

    // In-wave bounties: from wave 2 on, one random side goal per wave. Completing it
    // pays BOUNTY_REWARD shards into the run total. Progress never carries over.
    BOUNTY_FROM_WAVE_INDEX: 1,
    BOUNTY_REWARD: 25,
    BOUNTY_COMPLETE_MS: 1200,
    BOUNTIES: [
        { id: 'untouched',    title: 'UNTOUCHED',     desc: 'Take no damage this wave', goal: 1 },
        { id: 'deflector',    title: 'DEFLECTOR',     desc: 'Land 2 parries',           goal: 2 },
        { id: 'comboKing',    title: 'COMBO KING',    desc: 'Reach combo rank B',       goal: 1 },
    ],
    BOUNTY_COMBO_RANK: 'B',

    // Off-screen edge radar (ui.js): markers for enemies and unopened chests.
    RADAR_EDGE_X: 16,
    RADAR_EDGE_Y: 40,
    RADAR_DEPTH: 950,
    RADAR_ENEMY_COLOR: 0xff3344,
    RADAR_CHEST_COLOR: 0xffd966,

    // Elite enemies (wave 4+, never bosses). Waves 16+ raise the chance per wave
    // through their own `elite` field (eliteChanceFor), capped at ELITE_CHANCE_MAX.
    ELITE_FROM_WAVE_INDEX: 3,
    ELITE_CHANCE: 0.18,
    ELITE_CHANCE_MAX: 0.5,
    ELITE_SCALE: 1.25,
    ELITE_HP_MULT: 2,
    ELITE_SPEED_MULT: 1.25,
    ELITE_SHARD_MULT: 3,
    ELITE_TINT: 0xffd966,
    ELITE_AURA: 0xb46aff,
    // Each Elite also rolls one modifier: swift (+30% speed), armored (+50% HP, -20%
    // speed) or shielded (a 30%-of-HP shield, stripped by EMP, refilled after 5 s unhurt).
    ELITE_MODIFIERS: ['swift', 'armored', 'shielded'],
    ELITE_SHIELD_FRAC: 0.3,
    ELITE_SHIELD_REGEN_MS: 5000,

    // Per-wave scaling of regular enemies (HP, damage, speed, attack cooldowns, caps)
    // lives in src/waves.js WAVE_TIERS; bosses and Wardens keep their own numbers.

    // Splitter mini-boss (campaign waves 4, 7, 10, ...; biome waves that list it): a
    // heavy rusher that splits into two clones on death. Clones never split again.
    SPLITTER: {
        fromWaveIndex: 3, every: 3, hp: 6, scale: 1.6, tint: 0xff4fa8, shards: 20,
        clone: { hpFrac: 0.4, scale: 0.75, damageMult: 0.5, immuneMs: 200, shards: 2 },
    },
    MINIBOSS_HEAL_BELOW: 0.3, // a mini-boss drops CHEST_HEAL only when its killer is under 30% HP

    // Run-only perks (perks.js)
    ARCANE_WAVE_SPEED: 720,
    ARCANE_WAVE_RANGE: 280,
    ARCANE_WAVE_DAMAGE_MULT: 0.6,
    VAMPIRIC_PARRY_HEAL: 5,
    SERVOS_SPEED_MULT: 1.2,
    SERVOS_DASH_COOLDOWN_MULT: 0.75,
    HEAVY_BLADE_DAMAGE_MULT: 1.25,
    HEAVY_BLADE_KNOCKBACK_MULT: 1.6,
    MAGNET_RADIUS_MULT: 2,
    MAGNET_SHARD_MULT: 1.25,

    // XP and level-ups: kill-only XP by tier and the level cost curve live in src/xp.js.
    SKILL_CHOICES: 3,
    SKILL_ARM_MS: 350,           // cards ignore input this long, so a held slash click can't pick one

    // Skill effects
    SHARPENED_STEEL_RANGE_MULT: 1.2,
    VAMPIRIC_EDGE_HEAL_PCT: 0.1,
    DASH_MASTER_COOLDOWN_MULT: 0.5,

    // VFX
    VFX_SLASH_LIFETIME: 140,
    VFX_SPARK_LIFETIME: 250,
    VFX_BURST_LIFETIME: 420,
    VFX_DUST_LIFETIME: 300,

    // UI
    UI_FONT: '"Courier New", monospace',
    ARMORY_CLOSE_LOCK_MS: 150,   // menu clicks and slash input ignored this long after the Armory closes

    // Dialogue
    DIALOGUE: {
        TYPEWRITER_MS: 26,
        BOX_HEIGHT: 196,
        BOX_MARGIN_BOTTOM: 32,
        ADVANCE_DEBOUNCE_MS: 90,
        BLIP_VOLUME: 0.06,
    },

    // Persistent records (localStorage keys)
    STORAGE_KEYS: {
        BEST_TIME: 'neon_katana_best_time',
        MAX_COMBO: 'neon_katana_max_combo',
        INTRO_SEEN: 'neon_katana_intro_seen',
        SHARDS: 'neon_katana_shards',
        UPG_MAX_HP: 'neon_katana_upg_max_hp',
        UPG_DAMAGE: 'neon_katana_upg_damage',
        SOUND_MUTED: 'neon_katana_sound_muted',   // 1 = muted (M key)
        WEAPON_HEAVY_CLAYMORE: 'neon_katana_weapon_heavy_claymore', // 1 = unlocked
        WEAPON_TWIN_DAGGERS: 'neon_katana_weapon_twin_daggers',     // 1 = unlocked
        WEAPON_RAIL_SPEAR: 'neon_katana_weapon_rail_spear',         // 1 = unlocked
        EQUIPPED_WEAPON: 'neon_katana_equipped_weapon',             // a WEAPONS id
        // Save schema v2 (save.js): the version number and one JSON record with
        // achievements, the True Ending flag and lifetime stats.
        SCHEMA_VERSION: 'neon_katana_schema_version',
        SAVE_V2: 'neon_katana_save_v2',
    },

    // Heat (Phase K, heat.js): 0-5, picked in the menu's Heat panel. Each level adds
    // its modifier on top of every level below it, and pays HEAT_SHARD_BONUS more
    // shards per level. Clearing the run (Dr. Vance on wave 30) at Heat N unlocks N + 1.
    HEAT_MAX: 5,
    HEAT_SHARD_BONUS: 0.15,
    HEAT_COLOR: 0xff8a3a,
    HEAT_LEVELS: [
        { level: 1, id: 'armored',   name: 'ARMORED',   desc: 'Enemies and bosses have +25% HP',  enemyHpMult: 1.25 },
        { level: 2, id: 'lethal',    name: 'LETHAL',    desc: 'Enemy hits deal +25% damage',      enemyDamageMult: 1.25 },
        { level: 3, id: 'swarm',     name: 'SWARM',     desc: '+10% Elite chance from wave 4',    eliteBonus: 0.1 },
        { level: 4, id: 'overclock', name: 'OVERCLOCK', desc: 'Enemies move 15% faster',          enemySpeedMult: 1.15 },
        { level: 5, id: 'fragile',   name: 'FRAGILE',   desc: 'Your max HP is cut by 25%',        playerHpMult: 0.75 },
    ],

    // Local co-op (Phase O): Player 2 on a controller. The heroes share one camera and
    // can't drift more than COOP_LEASH apart; a downed hero returns next wave.
    COOP_P2_TINT: 0xffb050,
    COOP_LEASH: 1080,            // max x gap (the view is 1280 wide)
    COOP_REVIVE_PCT: 0.5,
    COOP_REVIVE_MS: 10000,       // a fallen hero can be revived for this long, then is out for the run
    COOP_REVIVE_HOLD: 1500,      // a standing hero must stay this long within COOP_REVIVE_RANGE
    COOP_REVIVE_RANGE: 90,
    COOP_ENEMY_HP_MULT: 2.25,     // two heroes: tougher and faster enemies than solo
    COOP_ENEMY_SPEED_MULT: 1.4,
    COOP_DAMAGE_MULT: 1.5,       // damage heroes take from enemies in co-op
    COOP_REVIVE_IFRAMES: 1500,

    // Enemy archetypes (Phase T, archetypes.js). From wave 11 (index 10) a share of each
    // normal wave's spawns become archetypes; wave sizes never change. Which ones can
    // appear grows with the waves. HP and damage are on this game's scale (a rusher
    // has 2 HP, a slash deals about 1), so the spec's 60 HP shield is 6 here.
    ARCHETYPE_FROM_WAVE_INDEX: 10,
    ARCHETYPE_SHARE: 0.25,
    ARCHETYPE_TIERS: [
        { from: 10, types: ['stalker', 'swarm'] },
        { from: 15, types: ['stalker', 'swarm', 'aegis', 'sniper'] },
        { from: 20, types: ['stalker', 'swarm', 'aegis', 'sniper', 'brute'] },
    ],
    ARCHETYPES: {
        stalker: { hp: 3, w: 32, h: 48, color: 0x9a4dff, tint: 0xd08cff, speed: 150, intervalMs: 1600, shimmerMs: 600, behind: 40,
            strikeMs: 180, strikeSpeed: 420, damage: 20, recoverMs: 900 },
        aegis: { hp: 4, shieldHp: 6, w: 36, h: 52, color: 0x3a8fd0, tint: 0x8fd8ff, speed: 70, arcDeg: 120, reach: 80,
            telegraphMs: 500, bashMs: 220, bashSpeed: 320, damage: 15, recoverMs: 800 },
        brute: { hp: 8, w: 48, h: 68, color: 0xd0602a, tint: 0xff9a5a, speed: 60, range: 420, windupMs: 900,
            ringSpeed: 220, ringThickness: 24, ringRange: 520, damage: 20, recoverMs: 1500 },
        sniper: { hp: 2, w: 30, h: 46, color: 0x2aa0c0, tint: 0x9ff0ff, speed: 90, near: 380, far: 620, intervalMs: 2400,
            sightMs: 1100, lockMs: 300, railSpeed: 900, damage: 22, recoverMs: 900 },
        swarm: { hp: 1, w: 24, h: 20, color: 0x2ad0a0, tint: 0xa0ffd0, speed: 260, above: 90, orbit: 120, diveEveryMinMs: 2200,
            diveEveryMaxMs: 3400, telegraphMs: 500, diveSpeed: 520, diveMs: 700, damage: 12 },
    },

    // District hazards (Phase T, hazards.js), normal waves from wave 11; boss waves stay
    // clean. Ground hazards miss airborne heroes (GameScene.hitWithGroundHazard).
    HAZARDS_FROM_WAVE_INDEX: 10,
    HAZARD_BY_THEME: { 'ORBITAL SPIRE': 'pads', 'DATA VAULT': 'barriers', 'CHRONOS CORE': 'vents', 'CONTROL ROOM': 'vents' },
    HAZARD_LABELS: { pads: 'JUMP PADS', barriers: 'SHIFTING BARRIERS', vents: 'PLASMA VENTS' },
    PAD_LAUNCH_VELOCITY: -900,
    PAD_X: [300, 2100],
    BARRIER_X: [800, 1600],
    BARRIER_W: 22,
    BARRIER_H: 120,             // a single jump clears it
    BARRIER_SPEED: 70,
    BARRIER_SWING: 180,
    VENT_COUNT: 3,
    VENT_W: 60,
    VENT_IDLE_MS: 2000,
    VENT_TELEGRAPH_MS: 1200,
    VENT_ACTIVE_MS: 800,
    VENT_DAMAGE: 15,
    VENT_SAFE_RADIUS: 220,      // never right under the hero when the wave starts

    // Run Archive and weapon Mastery (Phase L, save.js). The archive keeps the newest
    // ARCHIVE_MAX finished runs; Mastery ranks I-V need these lifetime kills per weapon.
    ARCHIVE_MAX: 10,
    MASTERY_RANKS: [25, 100, 250, 500, 1000],

    // Meta-progression: Chronos Shards earned per run, spent in the menu (upgrades.js).
    SHARDS_PER_KILL: 1,
    SHARDS_VICTORY_BONUS: 20,
    UPGRADE_MAX_LEVEL: 5,
    UPGRADE_HP_PER_LEVEL: 10,
    UPGRADE_DAMAGE_PER_LEVEL: 1,
};

/** Chance that a normal enemy in wave `waveIndex` (0-based) spawns as an Elite. */
export function eliteChanceFor(waveIndex) {
    if (waveIndex < CONFIG.ELITE_FROM_WAVE_INDEX) return 0;
    const wave = CONFIG.WAVES[waveIndex];
    const chance = wave && typeof wave.elite === 'number' ? wave.elite : CONFIG.ELITE_CHANCE;
    return Math.min(CONFIG.ELITE_CHANCE_MAX, Math.max(0, chance));
}

export const Storage = {
    getNumber(key) {
        try {
            const raw = window.localStorage.getItem(key);
            if (raw === null) return null;
            const n = Number(raw);
            return Number.isFinite(n) ? n : null;
        } catch (_) {
            return null;
        }
    },
    setNumber(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
            return true;
        } catch (_) {
            return false;
        }
    },
    getString(key) {
        try {
            return window.localStorage.getItem(key);
        } catch (_) {
            return null;
        }
    },
    setString(key, value) {
        try {
            window.localStorage.setItem(key, String(value));
            return true;
        } catch (_) {
            return false;
        }
    },
};