// Playable characters: the game-facing view of src/data/characters.js (Phase 2).
// The data file is the single source; this module only reshapes it for the
// menu, the save layer and the GameScene. Save IDs stay KAZE / VEX / TITAN_X / NYX.
//   speed  -> run speed            maxHp -> max HP (after upgrades and Heat)
//   reach  -> slash width          cdr   -> dash cooldown reduction (1 - dashCooldown)
//   airDashes -> dashes in the air before landing (AIR_DASH_MAX + airDashBonus)
//   jumpPower / gravity / airControl -> jump velocity, gravity scale, air accel
// Unlocks: lifetime kills or best completed wave, or buy with Chronos Shards.
import { CONFIG } from './config.js';
import {
    CHARACTERS as CHARACTER_DATA, CHARACTER_ORDER as DATA_ORDER, DEFAULT_CHARACTER_ID,
} from './data/characters.js';

export const DEFAULT_CHARACTER = DEFAULT_CHARACTER_ID;
export const CHARACTER_ORDER = DATA_ORDER.slice();

/** Menu-facing entries built from the registry (name, colours, blurb, passive text, unlock). */
export const CHARACTERS = Object.fromEntries(CHARACTER_ORDER.map((id) => {
    const d = CHARACTER_DATA[id];
    return [id, {
        id,
        name: d.name,
        subtitle: d.subtitle,
        tint: d.silhouette.tint,
        color: d.silhouette.colors[0],
        accentHex: d.silhouette.accentHex,
        blurb: d.blurb,
        passive: d.passive.id,
        passiveName: d.passive.name,
        passiveText: `${d.passive.name}: ${d.passive.description}`,
        stats: d.stats,
        startingWeaponId: d.startingWeaponId,
        startingAbilityId: d.startingAbilityId,
        unlock: d.unlock,
    }];
}));

/** Passive parameters by passive id (FLOW_STATE, AFTERIMAGE, KINETIC_ARMOR, OVERCLOCK). */
export const PASSIVES = Object.fromEntries(CHARACTER_ORDER.map((id) => {
    const p = CHARACTER_DATA[id].passive;
    return [p.id, p.params];
}));

/** A character's resolved stat block for the Player (unknown ids resolve to KAZE). */
export function resolveCharacter(id) {
    const d = CHARACTER_DATA[id] || CHARACTER_DATA[DEFAULT_CHARACTER];
    const s = d.stats;
    return {
        id: d.id,
        speed: s.speed,
        maxHp: s.hp,
        reach: s.reach,
        cdr: Math.round((1 - s.dashCooldown) * 1000) / 1000,
        airDashes: CONFIG.AIR_DASH_MAX + s.airDashBonus,
        jumpPower: s.jumpPower,
        gravity: s.gravity,
        airControl: s.airControl,
        passive: d.passive.id,
    };
}

/** Max HP after the character multiplier; never below 1. */
export function characterMaxHp(baseMaxHp, id) {
    const d = CHARACTER_DATA[id] || CHARACTER_DATA[DEFAULT_CHARACTER];
    return Math.max(1, Math.round(baseMaxHp * d.stats.hp));
}

const pct = (m) => `${m > 1 ? '+' : '-'}${Math.round(Math.abs(m - 1) * 100)}%`;

/** Menu stat lines, built from the registry (never hardcoded). */
export function characterStatLines(id) {
    const s = CHARACTER_DATA[id].stats;
    const lines = [];
    if (s.speed !== 1) lines.push(`SPEED     ${pct(s.speed)}`);
    if (s.hp !== 1) lines.push(`MAX HP    ${pct(s.hp)}`);
    if (s.reach !== 1) lines.push(`REACH     ${pct(s.reach)}`);
    if (s.dashCooldown !== 1) lines.push(`DASH CD   ${pct(s.dashCooldown)}`);
    if (s.jumpPower !== 1) lines.push(`JUMP      ${pct(s.jumpPower)}`);
    if (s.gravity !== 1) lines.push(`GRAVITY   ${pct(s.gravity)}`);
    if (s.airControl !== 1) lines.push(`AIR CTRL  ${pct(s.airControl)}`);
    if (s.airDashBonus) lines.push(`AIR DASH  +${s.airDashBonus}`);
    return lines.length ? lines : ['No stat changes'];
}

/** How a locked character is earned, for the menu. */
export function unlockText(id) {
    const u = CHARACTER_DATA[id].unlock;
    if (!u || u.starter) return 'Always available';
    const how = u.kills ? `${u.kills} lifetime kills` : `clear wave ${u.wave}`;
    return `${how}  ·  or ◆ ${u.shards}`;
}
