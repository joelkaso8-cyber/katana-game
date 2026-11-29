// Neon Sovereign balance constants (MASTER_PROMPT.md). Pure data: every strict number of
// the top-down mode lives here, so systems never hard-code tuning values.
// Values marked "inventory" come from the campaign's config.js (see TASKS.md).

export const SOV = {
    VIEW_W: 1280,
    VIEW_H: 720,
    WORLD_W: 2400,
    WORLD_H: 2400,
    GRID: 80,
    CAMERA_LERP: 0.12,
    CAMERA_ZOOM: 1.8,           // gameplay camera; the HUD scene stays at 1x
    CAMERA_LOOKAHEAD: 90,       // world px the camera leans toward the aim direction

    // States of SovereignGameScene.state
    STATES: ['PLAY', 'HITSTOP', 'SLOWMO', 'PERK_DRAFT', 'BOSS_INTRO', 'SHRINE', 'PAUSED', 'DEAD', 'RESTARTING'],
    INPUT_BUFFER_MS: 120,

    // Player
    PLAYER_HP: 100,
    PLAYER_W: 28,               // inventory PLAYER_WIDTH
    PLAYER_RADIUS: 14,
    MOVE_SPEED: 260,            // inventory
    ACCEL: 2600,                // inventory
    DECEL: 3200,                // inventory DECEL_GROUND
    HURT_GRACE_MS: 600,         // 0.6 s invulnerability after damage

    // Slash
    SLASH_DAMAGE: 35,
    SLASH_COOLDOWN_MS: 220,     // inventory
    SLASH_RANGE: 96,
    SLASH_ARC_DEG: 140,
    KNOCKBACK: 180,

    // Dash-Slash
    DASH_SPEED: 1300,           // 2.5 x inventory 520 (top-down needs reach)
    DASH_DURATION_MS: 140,      // inventory
    DASH_COOLDOWN_MS: 500,      // inventory
    DASH_ACTIVE_MS: 120,        // swept-capsule hit frames
    DASH_IFRAME_TAIL_MS: 60,
    DASH_WIDTH_MULT: 0.8,       // capsule width = player.w * 0.8
    DASH_DAMAGE: 50,
    DASH_REFUND_ONE: 0.5,       // >= 1 kill
    DASH_REFUND_THREE: 1.0,     // >= 3 kills
    AFTERIMAGES: 6,

    // Crits
    CRIT_CHANCE: 0.15,
    CRIT_MULT: 2.0,

    // Parry Riposte
    PARRY_WINDOW_MS: 200,
    PARRY_COOLDOWN_MS: 450,
    PARRY_REFLECT_MULT: 2,
    PARRY_STUN_MS: 800,
    PARRY_ENERGY: 0.25,
    PARRY_CRIT_WINDOW_MS: 1000,
    PARRY_RADIUS: 46,

    // Enemy damage
    CONTACT_DAMAGE: 10,
    PROJECTILE_DAMAGE: 12,

    // Hitstop and juice
    HITSTOP_CRIT: 45,
    HITSTOP_MULTIKILL: 50,
    HITSTOP_PARRY: 45,
    HITSTOP_BOSS_KILL: 80,
    MULTIKILL_COUNT: 3,
    MULTIKILL_WINDOW_MS: 250,
    HITSTOP_BURST_FRAMES: 30,   // max hitstop frames per rolling second
    HITSTOP_BURST_WINDOW_MS: 1000,

    // Slow-mo (energy 0..1)
    SLOWMO_SCALE: 0.35,         // inventory WORLD_TIMESCALE
    SLOWMO_PLAYER: 0.85,        // inventory PLAYER_SLOWMO_FACTOR
    SLOWMO_DRAIN: 1.0,          // per real second
    SLOWMO_KILL: 0.25,
    SLOWMO_PARRY: 0.25,
    SLOWMO_REGEN: 0.08,         // idle, per second
    SLOWMO_MIN: 0.15,
    SLOWMO_HOLD_MS: 250,        // Q held longer than this = hold mode (release ends it)

    // Combo rank: kills per minute from a rolling 15 s window
    COMBO_WINDOW_MS: 15000,
    COMBO_DECAY_DELAY_MS: 2000,
    COMBO_DECAY_PER_S: 0.2,
    COMBO_RANKS: [
        { rank: 'C', min: 10, color: 0x66e0ff },
        { rank: 'B', min: 25, color: 0x9fb2ff },
        { rank: 'A', min: 50, color: 0xffdd66 },
        { rank: 'S', min: 80, color: 0xff8a3d },
        { rank: 'SS', min: 120, color: 0xff5ad2 },
        { rank: 'SSS', min: 160, color: 0xffffff },
    ],

    // Splatter
    SPLATTER_MAX_DRAWS_PER_FRAME: 40,
    SPLATTER_SCALE: 2,          // render texture is half the world size, drawn at 2x

    // Restart
    VHS_MS: 200,
    DEATH_SLOW_MS: 700,

    // Enemies
    BASE_ENEMY_HP: 30,
    ENEMY_TYPES: {
        rusher:  { hpMult: 1.0, speed: 150, radius: 15, color: 0xff4d6d, mix: 0.6 },
        shooter: { hpMult: 0.8, speed: 95,  radius: 14, color: 0xb46aff, mix: 0.3, range: 330, fireMs: 2200, telegraphMs: 550, projSpeed: 260 },
        elite:   { hpMult: 2.5, speed: 85,  radius: 22, color: 0xffc94d, mix: 0.1, shield: 50 },
        dummy:   { hpMult: 1.0, speed: 0,   radius: 15, color: 0x8899aa, mix: 0 },
    },
    // Phase 2 archetypes (authoritative numbers). speedMult is x rusher speed (150). hp is the
    // base before wave scaling (waveHpMult). score / cores are per kill (x1.5 for elites).
    // Mini-bosses (miniBoss) take poolCost 3 enemy slots, never share a wave with a full boss,
    // and take 1 s EMP stuns (bosses are immune).
    ENEMIES: {
        stalker: {
            hp: 60, speedMult: 1.30, damage: 8, radius: 12, color: 0x2bffb0, poolCost: 1,
            telegraphMs: 500, invulnTailMs: 150, blinkDist: 140, attackMs: 200, recoveryMs: 200, cooldownMs: 2500,
            score: 50, cores: 3,
        },
        sniper: {
            hp: 45, speedMult: 0.60, damage: 22, pierce: 1, radius: 12, color: 0xffe14a, poolCost: 1,
            rangeMin: 400, rangeMax: 600, chargeMs: 800, sightlineMinMs: 400, recoveryMs: 1200, strafeMs: 1600, railSpeed: 1100,
            score: 80, cores: 5,
        },
        swarm: {
            hp: 15, speedMult: 1.60, damage: 6, radius: 8, color: 0xff7a3d, poolCost: 1,
            packMin: 4, packMax: 6, telegraphMs: 250, lungeDist: 100, lungeMs: 110, recoveryMs: 150, cooldownMs: 700, triggerRange: 130,
            score: 15, cores: 1,
        },
        brute: {
            hp: 400, speedMult: 0.70, radius: 26, color: 0xff3355, miniBoss: true, poolCost: 3, kbMult: 0.25,
            windupMs: 900, slamRadius: 280, slamExpandMs: 400, damage: 18, knockback: 220, shakeMs: 200, recoveryMs: 800, cooldownMs: 4000, triggerRange: 230,
            score: 500, cores: 25,
        },
        splitter: {
            hp: 300, speedMult: 1.10, damage: 12, radius: 22, color: 0x9900ff, miniBoss: true, poolCost: 3, kbMult: 0.25,
            recoveryMs: 300,
            clone: { count: 2, hp: 120, scale: 0.75, dmgMult: 0.5, immuneMs: 200 },
            score: 400, cores: 20,
        },
        // Named wave 3 mini-bosses (Part 2), one per map (sovereignMaps.js namedMiniBoss). Own
        // textures (MapArt 'sov-mb-<id>', frame 0 move / 1 attack), 3 pool slots, a recovery pickup
        // on death (PickupSystem).
        overclocked_enforcer: {
            name: 'OVERCLOCKED ENFORCER', named: true, hp: 360, speedMult: 1.25, damage: 16, radius: 20, color: 0x5ef2ff,
            miniBoss: true, poolCost: 3, kbMult: 0.35,
            telegraphMs: 600, dashDist: 460, dashMs: 260, recoveryMs: 700, cooldownMs: 2600, triggerRange: 420,
            trailMs: 2600, trailDamage: 8, trailWidth: 14, ventLinkRange: 360,
            score: 450, cores: 22,
        },
        lantern_warden: {
            name: 'LANTERN WARDEN', named: true, hp: 420, speedMult: 0.7, damage: 12, radius: 20, color: 0xffb347,
            miniBoss: true, poolCost: 3, kbMult: 0.3,
            keepRange: 320, channelMs: 1600, channelRange: 900, interruptDamage: 40, staggerMs: 900, recoveryMs: 900, cooldownMs: 5200,
            orbMs: 1800, orbWarnMs: 250, orbSpeed: 240,
            score: 450, cores: 22,
        },
        rootbound_tengu: {
            name: 'ROOTBOUND TENGU', named: true, hp: 380, speedMult: 1.1, damage: 14, radius: 20, color: 0xd4ff8a,
            miniBoss: true, poolCost: 3, kbMult: 0.3,
            markMs: 750, diveMs: 300, impactRadius: 80, recoveryMs: 1000, cooldownMs: 3200, triggerRange: 520,
            eruptions: 3, eruptionRing: 95, eruptionRadius: 60, eruptionTelegraphMs: 600, eruptionActiveMs: 700, eruptionDamage: 6, slow: 0.4, slowMs: 1200,
            score: 450, cores: 22,
        },
    },
    /** Recovery pickup a named mini-boss drops: heal a share of max HP and slow-mo energy. */
    RECOVERY: { heal: 0.3, energy: 0.5, magnet: 180, collect: 30 },
    // Elite modifiers on normal enemies (never mini-bosses or bosses): rolled per spawn with the
    // wave's seeded RNG at getEliteChance(wave) = wave < 5 ? 0 : min(0.30, 0.10 + (wave - 5) * 0.03).
    ELITES: {
        swift: { speedMult: 1.30, color: 0x00f0ff },
        armored: { hpMult: 1.50, speedMult: 0.80, color: 0xffaa00 },
        shielded: { shieldFrac: 0.30, regenMs: 5000, color: 0x66e0ff },
    },
    ELITE_REWARD_MULT: 1.5,
    ELITE_START_WAVE: 5,
    ELITE_BASE_CHANCE: 0.10,
    ELITE_STEP: 0.03,
    ELITE_CAP: 0.30,
    MINIBOSS_PROGRESS: 0.6,     // mini-boss joins once 60% of the wave quota is killed
    SHIELD_BLOCK: 0.5,          // shield armor blocks 50% damage until broken
    WAVE_HP_STEP: 0.15,         // HP mult = 1 + N * 0.15
    WAVE_SPEED_STEP: 0.05,      // speed mult = 1 + N * 0.05, capped
    WAVE_SPEED_CAP: 1.6,
    MAX_ACTIVE_ENEMIES: 100,

    // Pools (hard caps)
    POOL_CAPS: { enemies: 150, projectiles: 300, particles: 500, shards: 400 },

    // Waves
    BOSS_EVERY: 5,
    WAVE_BREAK_MS: 1600,

    // Boss: HP = 15 * baseEnemyHP * (1 + i * 0.4); armor = 150 * (1 + i * 0.3)
    BOSS_HP_MULT: 15,
    BOSS_HP_STEP: 0.4,
    BOSS_ARMOR: 150,
    BOSS_ARMOR_STEP: 0.3,
    BOSS_NAMES: ['Chrono Enforcer', 'Volt Behemoth', 'Crimson Samurai'],

    // XP
    XP_MAGNET: 120,
    XP_DROP: { normal: 1, elite: 3, miniBoss: 8, boss: 15 },
    CHIME_WINDOW_MS: 400,
    CHIME_MAX_SEMITONES: 12,
    START_REROLLS: 1,

    // Score and Cyber Cores
    SCORE: { kill: 10, elite: 50, boss: 500, wave: 100, combo: 5 },
    CORES: { elite: 3, boss: 25, waveClear: 2 },
    FIRST_CLEAR_MULT: 2,

    // Shrines
    SHRINE_CHANCE: 0.25,
    CURSE_MS: 20000,

    // Meta
    UPGRADE_COSTS: [15, 30, 60, 110, 180],
    STYLE_COSTS: { neon_katana: 0, twin_daggers: 75, heavy_odachi: 120, rail_spear: 150 },

    FONT: '"Courier New", monospace',
    COLORS: {
        bg: 0x07080d,
        grid: 0x1b2340,
        gridBright: 0x2f3f7a,
        wall: 0xff2bd6,
        player: 0x66e0ff,
        slash: 0xbff6ff,
        crit: 0xffdd66,
        enemyShot: 0xff3355,
        reflected: 0x66e0ff,
        shard: 0x6dffb0,
        core: 0xffb84d,
        hp: 0xff4d6d,
        slowmo: 0x66ff88,
        dash: 0xb46aff,
        text: '#d6e2ff',
        dim: '#7a8496',
    },
};

/** Definition of any enemy type: Phase 2 archetypes (ENEMIES) or the originals (ENEMY_TYPES). */
export const enemyDef = (type) => SOV.ENEMIES[type] || SOV.ENEMY_TYPES[type] || SOV.ENEMY_TYPES.rusher;
/** Move speed (px/s, before wave scaling) of a type: ENEMIES use speedMult x rusher speed. */
export const enemyBaseSpeed = (type) => {
    const d = SOV.ENEMIES[type];
    return d ? d.speedMult * SOV.ENEMY_TYPES.rusher.speed : (SOV.ENEMY_TYPES[type] || SOV.ENEMY_TYPES.rusher).speed;
};
/** Wave N enemy HP multiplier. */
export const waveHpMult = (n) => 1 + n * SOV.WAVE_HP_STEP;
/** Wave N enemy speed multiplier (capped). */
export const waveSpeedMult = (n) => Math.min(SOV.WAVE_SPEED_CAP, 1 + n * SOV.WAVE_SPEED_STEP);
/** XP shards needed to go from level N to N + 1. */
export const xpForLevel = (n) => 5 + n * 3;
/** Boss index of wave N (wave 5 -> 0). */
export const bossIndexFor = (n) => Math.floor(n / SOV.BOSS_EVERY) - 1;
/** Boss HP and armor for wave N. */
export function bossStatsFor(n) {
    const i = Math.max(0, bossIndexFor(n));
    return {
        index: i,
        hp: SOV.BOSS_HP_MULT * SOV.BASE_ENEMY_HP * (1 + i * SOV.BOSS_HP_STEP),
        armor: SOV.BOSS_ARMOR * (1 + i * SOV.BOSS_ARMOR_STEP),
    };
}
/** Run score from the run stats (bonusScore: Phase 2 archetypes and elites above the flat kill score). */
export function runScore(s) {
    return (s.kills * SOV.SCORE.kill) + (s.elitesKilled * SOV.SCORE.elite) + (s.bossesKilled * SOV.SCORE.boss)
        + (s.waveReached * SOV.SCORE.wave) + (s.maxComboKills * SOV.SCORE.combo) + (s.bonusScore || 0);
}
