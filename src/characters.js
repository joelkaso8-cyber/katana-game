// Playable characters (Phase S). Every stat is a multiplier (or offset) over the
// hero as shipped before this phase. KAZE is that hero: all neutral, so a KAZE run
// plays exactly as before. Stats map onto this game's systems:
//   speed  -> run speed            maxHp -> max HP (after upgrades and Heat)
//   reach  -> slash width          cdr   -> dash cooldown reduction (0.35 = 35% shorter)
//   airDashes -> dashes in the air before landing (the base game has 1)
// Unlocks: lifetime kills or best completed wave, or buy with Chronos Shards.
import { CONFIG } from './config.js';

export const DEFAULT_CHARACTER = 'KAZE';
export const CHARACTER_ORDER = ['KAZE', 'VEX', 'TITAN_X', 'NYX'];

export const CHARACTERS = {
    KAZE: {
        id: 'KAZE', name: 'KAZE', tint: null, color: 0x66e0ff,
        blurb: 'Subject Zero as you know him. Balanced in every way.',
        speed: 1, maxHp: 1, reach: 1, cdr: 0, airDashes: CONFIG.AIR_DASH_MAX,
        passive: null, passiveText: 'No passive. Pure fundamentals.',
        unlock: null,
    },
    VEX: {
        id: 'VEX', name: 'VEX', tint: 0xc9a0ff, color: 0xb46aff,
        blurb: 'Fast and fragile. Lives in the air.',
        speed: 1.25, maxHp: 0.85, reach: 1, cdr: 0, airDashes: CONFIG.AIR_DASH_MAX + 1,
        passive: 'shadowTrail', passiveText: 'SHADOW TRAIL: dashes leave a 2 s trail that cuts each enemy once.',
        unlock: { kills: 150, shards: 300 },
    },
    TITAN_X: {
        id: 'TITAN_X', name: 'TITAN-X', tint: 0xffb488, color: 0xff8a5a,
        blurb: 'Slow, heavy and wide. Hits the ground hard.',
        speed: 0.9, maxHp: 1.4, reach: 1.3, cdr: 0, airDashes: CONFIG.AIR_DASH_MAX,
        passive: 'landStun', passiveText: 'QUAKE: landing after a double jump stuns enemies nearby for 0.6 s.',
        unlock: { wave: 15, shards: 500 },
    },
    NYX: {
        id: 'NYX', name: 'NYX', tint: 0x9fffe0, color: 0x66ffcc,
        blurb: 'Quick on the recovery. Every fourth cut arcs.',
        speed: 1, maxHp: 1, reach: 1, cdr: 0.35, airDashes: CONFIG.AIR_DASH_MAX,
        passive: 'chainLightning', passiveText: 'ARC: every 4th slash chains lightning to 3 more enemies.',
        unlock: { wave: 30, shards: 800 },
    },
};

// Passive numbers (kept here so the menu can describe them from data).
export const PASSIVES = {
    shadowTrail: { lifeMs: 2000, radius: 28, dropMs: 30, damageMult: 0.5 },
    landStun: { radius: 70, stunMs: 600 },
    chainLightning: { every: 4, range: 140, falloff: [0.6, 0.4, 0.25] },
};

/** A character's resolved stat block (KAZE resolves to all-neutral values). */
export function resolveCharacter(id) {
    const c = CHARACTERS[id] || CHARACTERS[DEFAULT_CHARACTER];
    return { id: c.id, speed: c.speed, maxHp: c.maxHp, reach: c.reach, cdr: c.cdr, airDashes: c.airDashes, passive: c.passive };
}

/** Max HP after the character multiplier; never below 1. */
export function characterMaxHp(baseMaxHp, id) {
    const c = CHARACTERS[id] || CHARACTERS[DEFAULT_CHARACTER];
    return Math.max(1, Math.round(baseMaxHp * c.maxHp));
}

const pct = (m) => `${m > 1 ? '+' : '-'}${Math.round(Math.abs(m - 1) * 100)}%`;

/** Menu stat lines, built from the data above (never hardcoded). */
export function characterStatLines(id) {
    const c = CHARACTERS[id];
    const lines = [];
    if (c.speed !== 1) lines.push(`SPEED     ${pct(c.speed)}`);
    if (c.maxHp !== 1) lines.push(`MAX HP    ${pct(c.maxHp)}`);
    if (c.reach !== 1) lines.push(`REACH     ${pct(c.reach)}`);
    if (c.cdr) lines.push(`DASH CD   -${Math.round(c.cdr * 100)}%`);
    if (c.airDashes !== CONFIG.AIR_DASH_MAX) lines.push(`AIR DASH  ${c.airDashes > CONFIG.AIR_DASH_MAX ? '+' : ''}${c.airDashes - CONFIG.AIR_DASH_MAX}`);
    return lines.length ? lines : ['No stat changes'];
}

/** How a locked character is earned, for the menu. */
export function unlockText(id) {
    const u = CHARACTERS[id].unlock;
    if (!u) return 'Always available';
    const how = u.kills ? `${u.kills} lifetime kills` : `clear wave ${u.wave}`;
    return `${how}  ·  or ◆ ${u.shards}`;
}
