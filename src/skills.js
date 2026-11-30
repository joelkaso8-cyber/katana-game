import { rand } from './systems/Rng.js';
// In-run skills offered on level-up. `id` is the key in player.skills; the
// effect itself lives where the stat is used (player.js, timeController.js,
// GameScene.registerKill), each reading CONFIG for its number.
export const SKILLS = [
    {
        id: 'chronosOverflow',
        name: 'CHRONOS OVERFLOW',
        description: 'Slow-mo drains 50% slower.',
        color: 0x66ff88,
    },
    {
        id: 'sharpenedSteel',
        name: 'SHARPENED STEEL',
        description: 'Slash range +20%.',
        color: 0x66e0ff,
    },
    {
        id: 'vampiricEdge',
        name: 'VAMPIRIC EDGE',
        description: 'Each kill restores 10% HP.',
        color: 0xff5566,
    },
    {
        id: 'dashMaster',
        name: 'DASH MASTER',
        description: 'Dash cooldown -50%.',
        color: 0xffdd66,
    },
];

export function createSkillState() {
    return Object.fromEntries(SKILLS.map((s) => [s.id, false]));
}

/** Up to `count` random skills the player doesn't have yet. */
export function rollSkillOffers(owned, count) {
    const pool = SKILLS.filter((s) => !owned[s.id]);
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
}
