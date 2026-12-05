// In-run XP (Order B, Commit 2): kill-only, by tier, and the level-up cost curve.
// Pure: no Phaser, no CONFIG, so scripts/tune-xp.js and the tests import it as is.
//   XP_BY_TIER  grunt (any regular enemy), elite (an Elite modifier), warden (the W10
//               tier: biome Wardens), boss (the campaign bosses)
//   levelCost(L) XP from level L to L + 1 = round(XP_BASE_COST x XP_LEVEL_GROWTH^(L - 1)), at least 1
//   XP_LEVEL_CAP no level-ups past it
// XP_BASE_COST is tuned by `npm run tune-xp` (cumulative W1-20 XP at a beginner's pace
// must land in [0.30, 0.40] x xpToReach(XP_LEVEL_CAP): about level 14 by W20, the cap past W30;
// the roguelike rebalance of 2026-12-05 slowed it from [0.85, 0.90]).

export const XP_BY_TIER = Object.freeze({ grunt: 1, elite: 4, warden: 15, boss: 25 });
export const XP_LEVEL_GROWTH = 1.2;
export const XP_LEVEL_CAP = 20;
export const XP_BASE_COST = 5; // tuned: 259 XP by W20 vs 772 to the cap (ratio 0.335, level 14)

/** 'grunt' | 'elite' | 'warden' | 'boss' for a killed enemy. */
export function xpTier(enemy) {
    if (enemy.isWarden) return 'warden';
    if (enemy.type === 'boss') return 'boss';
    return enemy.elite ? 'elite' : 'grunt';
}

/** XP a kill is worth (the only source of XP). */
export const xpForKill = (enemy) => XP_BY_TIER[xpTier(enemy)];

/** XP to go from level L to L + 1 (never 0: one kill can't skip levels for free). */
export function levelCost(level, base = XP_BASE_COST) {
    return Math.max(1, Math.round(base * Math.pow(XP_LEVEL_GROWTH, level - 1)));
}

/** Total XP at which `level` begins (level 1 = 0). */
export function xpToReach(level, base = XP_BASE_COST) {
    let total = 0;
    for (let l = 1; l < Math.min(level, XP_LEVEL_CAP); l++) total += levelCost(l, base);
    return total;
}

/** The highest level `xp` total reaches (capped). */
export function levelForXp(xp, base = XP_BASE_COST) {
    let level = 1;
    while (level < XP_LEVEL_CAP && xp >= xpToReach(level + 1, base)) level++;
    return level;
}
