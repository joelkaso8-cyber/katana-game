// Heat (Phase K): an opt-in difficulty from 0 to 5. Level N stacks the modifiers of
// levels 1..N (CONFIG.HEAT_LEVELS) and pays CONFIG.HEAT_SHARD_BONUS more shards per
// level. The run reads its Heat once, at the start; nothing here touches storage.
import { CONFIG } from './config.js';

export const HEAT_MAX = CONFIG.HEAT_MAX;

/** Any value -> a whole Heat level in [0, HEAT_MAX] (junk becomes 0). */
export function clampHeat(n) {
    const v = Number(n);
    if (!Number.isFinite(v)) return 0;
    return Math.max(0, Math.min(HEAT_MAX, Math.floor(v)));
}

/** The combined modifiers for a Heat level; Heat 0 is all neutral. */
export function heatModifiers(heat) {
    const h = clampHeat(heat);
    const mods = {
        heat: h,
        enemyHpMult: 1,
        enemyDamageMult: 1,
        eliteBonus: 0,
        enemySpeedMult: 1,
        playerHpMult: 1,
        shardMult: Math.round((1 + CONFIG.HEAT_SHARD_BONUS * h) * 100) / 100,
        active: [],
    };
    for (const l of CONFIG.HEAT_LEVELS) {
        if (l.level > h) continue;
        if (l.enemyHpMult) mods.enemyHpMult *= l.enemyHpMult;
        if (l.enemyDamageMult) mods.enemyDamageMult *= l.enemyDamageMult;
        if (l.eliteBonus) mods.eliteBonus += l.eliteBonus;
        if (l.enemySpeedMult) mods.enemySpeedMult *= l.enemySpeedMult;
        if (l.playerHpMult) mods.playerHpMult *= l.playerHpMult;
        mods.active.push(l);
    }
    return mods;
}
