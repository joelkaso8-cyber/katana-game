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
    DEFLECT_HITSTOP: 45,
    EXPLOSION_HITSTOP: 45,
    SHAKE_DURATION: 60,
    SHAKE_INTENSITY: 0.005,

    // Slow-Mo
    WORLD_TIMESCALE: 0.35,
    PLAYER_SLOWMO_FACTOR: 0.85,
    SLOWMO_DRAIN: 40,
    SLOWMO_RECHARGE: 22,
    SLOWMO_MIN_ACTIVATE: 10,
    BOOST_BLEND_MS: 60,

    // Player
    PLAYER_MAX_HP: 100,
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
    GUNNER_HP: 1,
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

    // Waves: 15 floors in three stages of five, a boss closing each stage.
    // Only the last boss ends the run. `boss` entries override the BOSS_* defaults.
    WAVES: [
        { rushers: 2, gunners: 0, drones: 0, turrets: 0 },
        { rushers: 2, gunners: 1, drones: 0, turrets: 0 },
        { rushers: 1, gunners: 0, drones: 2, turrets: 0 },
        { rushers: 0, gunners: 1, drones: 0, turrets: 1 },
        { boss: { name: 'SLUM ENFORCER', hp: 20, fireMs: 2000, tint: 0xff8a5a } },
        { rushers: 3, gunners: 1, drones: 1, turrets: 0 },
        { rushers: 2, gunners: 2, drones: 1, turrets: 0 },
        { rushers: 2, gunners: 0, drones: 2, turrets: 1 },
        { rushers: 2, gunners: 2, drones: 1, turrets: 1 },
        { boss: { name: 'FOUNDRY WARDEN', hp: 30, fireMs: 1700, tint: 0xffb347 } },
        { rushers: 3, gunners: 2, drones: 2, turrets: 0 },
        { rushers: 3, gunners: 2, drones: 1, turrets: 1 },
        { rushers: 2, gunners: 2, drones: 3, turrets: 1 },
        { rushers: 3, gunners: 3, drones: 2, turrets: 2 },
        { boss: { name: 'VAULT GUARDIAN', hp: 40, fireMs: 1400, tint: 0xff5a5a } },
    ],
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
    ],
    WAVES_PER_THEME: 5,
    // One-way platform layouts (centre x, centre y, width), one per theme. Rows sit
    // 120 px apart (a jump reaches 137 px); each ledge overlaps or sits a short hop
    // from one below it, and the outermost top ledges are reached by wall-jump.
    PLATFORM_LAYOUTS: [
        [
            { x: 320, y: 570, w: 220 }, { x: 960, y: 570, w: 220 }, { x: 640, y: 450, w: 240 },
            { x: 240, y: 330, w: 180 }, { x: 1040, y: 330, w: 180 }, { x: 1240, y: 450, w: 200 },
            { x: 1500, y: 570, w: 220 }, { x: 1760, y: 450, w: 240 }, { x: 1620, y: 330, w: 180 },
            { x: 2080, y: 570, w: 220 }, { x: 2240, y: 330, w: 180 },
        ],
        [
            { x: 300, y: 570, w: 220 }, { x: 560, y: 450, w: 200 }, { x: 420, y: 330, w: 180 },
            { x: 900, y: 570, w: 240 }, { x: 1180, y: 450, w: 220 }, { x: 1320, y: 330, w: 180 },
            { x: 1500, y: 570, w: 220 }, { x: 1780, y: 450, w: 220 }, { x: 1920, y: 330, w: 200 },
            { x: 2120, y: 570, w: 240 },
        ],
        [
            { x: 240, y: 570, w: 200 }, { x: 480, y: 450, w: 200 }, { x: 600, y: 330, w: 180 },
            { x: 760, y: 570, w: 200 }, { x: 960, y: 450, w: 200 }, { x: 1200, y: 570, w: 240 },
            { x: 1440, y: 450, w: 200 }, { x: 1320, y: 330, w: 200 }, { x: 1680, y: 570, w: 200 },
            { x: 1920, y: 450, w: 200 }, { x: 2040, y: 330, w: 200 }, { x: 2160, y: 570, w: 200 },
        ],
    ],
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
        { id: 'chronoMaster', title: 'CHRONO MASTER', desc: '3 kills in slow-mo',       goal: 3 },
        { id: 'comboKing',    title: 'COMBO KING',    desc: 'Reach combo rank B',       goal: 1 },
    ],
    BOUNTY_COMBO_RANK: 'B',

    // Off-screen edge radar (ui.js): markers for enemies and unopened chests.
    RADAR_EDGE_X: 16,
    RADAR_EDGE_Y: 40,
    RADAR_DEPTH: 950,
    RADAR_ENEMY_COLOR: 0xff3344,
    RADAR_CHEST_COLOR: 0xffd966,

    // Elite enemies (wave 4+, never bosses)
    ELITE_FROM_WAVE_INDEX: 3,
    ELITE_CHANCE: 0.18,
    ELITE_SCALE: 1.25,
    ELITE_HP_MULT: 2,
    ELITE_SPEED_MULT: 1.25,
    ELITE_SHARD_MULT: 3,
    ELITE_XP_MULT: 2,
    ELITE_TINT: 0xffd966,
    ELITE_AURA: 0xb46aff,

    // Run-only perks (perks.js)
    ARCANE_WAVE_SPEED: 720,
    ARCANE_WAVE_RANGE: 280,
    ARCANE_WAVE_DAMAGE_MULT: 0.6,
    VAMPIRIC_PARRY_HEAL: 5,
    VAMPIRIC_PARRY_FOCUS_PCT: 0.25,
    CHRONOS_SIPHON_FOCUS_PCT: 0.15,
    SERVOS_SPEED_MULT: 1.2,
    SERVOS_DASH_COOLDOWN_MULT: 0.75,
    HEAVY_BLADE_DAMAGE_MULT: 1.25,
    HEAVY_BLADE_KNOCKBACK_MULT: 1.6,
    MAGNET_RADIUS_MULT: 2,
    MAGNET_SHARD_MULT: 1.25,
    SLOWMO_GHOST_INTERVAL: 70,
    SLOWMO_GHOST_ALPHA: 0.35,

    // XP and level-ups. Kills give XP; level L ends at XP_PER_LEVEL * L total XP
    // (50, 100, 150...), so a full run earns two skills before the boss.
    XP_REWARDS: { rusher: 10, gunner: 15, drone: 15, turret: 30, boss: 100 },
    XP_PER_LEVEL: 50,
    SKILL_CHOICES: 3,
    SKILL_ARM_MS: 350,           // cards ignore input this long, so a held slash click can't pick one

    // Skill effects
    CHRONOS_OVERFLOW_DRAIN_MULT: 0.5,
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
        UPG_SLOWMO: 'neon_katana_upg_slowmo',
        SOUND_MUTED: 'neon_katana_sound_muted',   // 1 = muted (M key)
    },

    // Meta-progression: Chronos Shards earned per run, spent in the menu (upgrades.js).
    SHARDS_PER_KILL: 1,
    SHARDS_VICTORY_BONUS: 20,
    UPGRADE_MAX_LEVEL: 5,
    UPGRADE_HP_PER_LEVEL: 10,
    UPGRADE_DAMAGE_PER_LEVEL: 1,
    UPGRADE_SLOWMO_PER_LEVEL: 0.2,
};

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
};