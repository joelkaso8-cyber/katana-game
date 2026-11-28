export const CONFIG = {
    // Arena
    ARENA_WIDTH: 1280,
    ARENA_HEIGHT: 720,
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
    DEFLECT_HITSTOP: 35,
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
    DRONE_MAX_X: 1210,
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
    BOSS_MAX_X: 1090,
    BOSS_FIRE_INTERVAL_MS: 2000,
    BOSS_CHARGE_MS: 350,         // orange wind-up before each shot
    BOSS_SHOT_SPEED: 300,
    BOSS_SHOT_SIZE: 14,
    BOSS_SHOT_COLOR: 0xff3366,

    // Waves
    WAVES: [
        { rushers: 2, gunners: 0, drones: 0, turrets: 0 },
        { rushers: 2, gunners: 1, drones: 0, turrets: 0 },
        { rushers: 1, gunners: 0, drones: 2, turrets: 0 },
        { rushers: 0, gunners: 1, drones: 0, turrets: 1 },
        { rushers: 0, gunners: 0, drones: 0, turrets: 0, boss: true },
    ],
    WAVE_SPAWN_TELEGRAPH_MS: 450,
    WAVE_INTERMISSION_MS: 1200,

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