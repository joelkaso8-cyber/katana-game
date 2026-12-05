// Order B, Commit 2: checks the kill-only XP curve against a beginner's run of campaign
// waves 1-20 and exits non-zero when cumulative XP is outside [0.30, 0.40] of the XP
// needed to reach the level cap. `npm run tune-xp` (also run by `npm test` as pretest).
//
// Beginner pace (documented assumptions):
//   - 1 kill every 3 s; 25% of kills come off a parry (kills only: XP is kill-only, so the
//     parry share changes the time, never the XP).
//   - Every enemy of a wave is killed. Fight waves use the authored CONFIG.WAVES counts
//     after fitQueue (onboarding budget), a Splitter's two clones where one appears, and
//     the expected number of Elites (count x eliteChanceFor, capped by the wave's maxElites).
//   - Boss waves (bossCadence): the boss plus its minion cap killed once (BOSS_MINION_CAPS);
//     W10: the stage's Warden (warden tier).
import { CONFIG, eliteChanceFor } from '../src/config.js';
import { waveKind, waveParams, fitQueue, bossCadence, BOSS_MINION_CAPS } from '../src/waves.js';
import { XP_BY_TIER, XP_BASE_COST, XP_LEVEL_CAP, XP_LEVEL_GROWTH, xpToReach, levelForXp } from '../src/xp.js';

const LAST_WAVE = 20;
const SECONDS_PER_KILL = 3;
const PARRY_SHARE = 0.25;
const WINDOW = [0.3, 0.4]; // rebalance: slow leveling (about level 14 by W20)

function fightKills(wave) {
    const def = CONFIG.WAVES[wave - 1];
    const queue = [];
    for (const [key, type] of [['rushers', 'rusher'], ['gunners', 'gunner'], ['drones', 'drone'], ['turrets', 'turret']]) {
        for (let i = 0; i < (def[key] ?? 0); i++) queue.push(type);
    }
    fitQueue(queue, wave);
    const n = queue.length;
    const S = CONFIG.SPLITTER;
    const idx = wave - 1;
    const splitter = queue.includes('rusher') && idx >= S.fromWaveIndex && (idx - S.fromWaveIndex) % S.every === 0;
    const elites = Math.min(n * eliteChanceFor(idx), waveParams(wave).maxElites ?? Infinity);
    return { kills: n + (splitter ? 2 : 0), xp: (n - elites) * XP_BY_TIER.grunt + elites * XP_BY_TIER.elite + (splitter ? 2 * XP_BY_TIER.grunt : 0) };
}

const rows = [];
for (let wave = 1; wave <= LAST_WAVE; wave++) {
    const kind = waveKind(wave);
    let r;
    if (kind === 'boss') {
        const minions = BOSS_MINION_CAPS[wave] ?? 0;
        r = { kills: 1 + minions, xp: XP_BY_TIER.boss + minions * XP_BY_TIER.grunt, note: bossCadence.CAMPAIGN[wave] };
    } else if (kind === 'warden') {
        r = { kills: 1, xp: XP_BY_TIER.warden, note: bossCadence.CAMPAIGN[wave] };
    } else {
        r = { ...fightKills(wave), note: 'fight' };
    }
    rows.push({ wave, kind, ...r });
}

const kills = rows.reduce((s, r) => s + r.kills, 0);
const xp = rows.reduce((s, r) => s + r.xp, 0);
const total = xpToReach(XP_LEVEL_CAP);
const ratio = xp / total;
const ok = ratio >= WINDOW[0] && ratio <= WINDOW[1];

console.log(`tune-xp: campaign W1-${LAST_WAVE} at a beginner's pace (1 kill / ${SECONDS_PER_KILL} s, ${PARRY_SHARE * 100}% parry kills)`);
console.log(`  kills ${kills} (${Math.round(kills * PARRY_SHARE)} by parry), ~${Math.round((kills * SECONDS_PER_KILL) / 60)} min of fighting`);
console.log(`  XP earned ${xp.toFixed(1)}  ·  XP to reach level ${XP_LEVEL_CAP}: ${total}  (base ${XP_BASE_COST}, x${XP_LEVEL_GROWTH} per level)`);
console.log(`  level reached by W${LAST_WAVE}: ${levelForXp(xp)} / ${XP_LEVEL_CAP}`);
console.log(`  ratio ${ratio.toFixed(3)}  window [${WINDOW[0]}, ${WINDOW[1]}]  ${ok ? 'OK' : 'OUT OF WINDOW'}`);
if (!ok) process.exit(1);
