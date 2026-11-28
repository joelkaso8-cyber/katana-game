// Tuning values for every system. Times in ms, speeds in px/s, gravity in px/s².
export const CONFIG = {
    // Arena
    ARENA_WIDTH: 1280,
    ARENA_HEIGHT: 720,
    BG_COLOR: '#15171c',
    PLATFORM_COLOR: 0x3a3f4a,

    // World
    WORLD_GRAVITY_Y: 1800,

    // Player body
    PLAYER_WIDTH: 28,
    PLAYER_HEIGHT: 48,
    PLAYER_COLOR: 0xd9d4c7,
    PLAYER_MAX_HP: 5,

    // Run
    MOVE_SPEED: 320,
    ACCEL: 3000,
    DECEL_GROUND: 3500,
    DECEL_AIR: 1200,

    // Jump
    JUMP_VELOCITY: -760,
    JUMP_CUT_VELOCITY: -260,
    COYOTE_TIME: 100,
    JUMP_BUFFER: 120,

    // Dash
    DASH_SPEED: 900,
    DASH_DURATION: 150,
    DASH_COOLDOWN: 450,
    AIR_DASH_MAX: 1,
    IFRAMES_DURATION: 200,
    AFTERIMAGE_INTERVAL: 25,
    AFTERIMAGE_ALPHA: 0.4,
    AFTERIMAGE_LIFETIME: 200,

    // Slash
    SLASH_RANGE: 70,
    SLASH_WINDUP: 60,
    SLASH_ACTIVE: 100,
    SLASH_COOLDOWN: 300,

    // Impact feel
    HITSTOP: 80,
    SHAKE_DURATION: 100,
    SHAKE_INTENSITY: 0.006,

    // Slow-mo
    WORLD_TIMESCALE: 0.35,       // world runs at 0.35x
    PLAYER_SLOWMO_FACTOR: 0.85,  // player runs at 0.85x
    SLOWMO_DRAIN: 40,            // energy per second while active
    SLOWMO_RECHARGE: 20,         // energy per second while released
    SLOWMO_MIN_ACTIVATE: 20,     // energy needed to start slow-mo

    // Enemy (training dummy)
    ENEMY_WIDTH: 36,
    ENEMY_HEIGHT: 56,
    ENEMY_COLOR: 0xb5483a,
    ENEMY_HIT_COLOR: 0xffffff,
    ENEMY_MAX_HP: 3,
    ENEMY_KNOCKBACK_X: 380,
    ENEMY_KNOCKBACK_Y: -260,
    ENEMY_HIT_IFRAMES: 150,
    ENEMY_FLASH_TIME: 80,
    ENEMY_RESPAWN_DELAY: 1200,
    ENEMY_RETURN_DELAY: 800,
    ENEMY_RETURN_DURATION: 500,
};
