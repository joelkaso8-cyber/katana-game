import { rand } from './systems/Rng.js';
// Run-only perks offered on cards after each cleared wave. They live on the
// GameScene (scene.perks) and reset with every new run; each effect reads its
// number from CONFIG where the stat is used (game.js, player.js).
export const PERKS = [
    {
        id: 'arcaneSlash',
        name: 'ARCANE SLASH',
        description: 'Slashes fire a short piercing energy wave.',
        color: 0x66e0ff,
    },
    {
        id: 'vampiricParry',
        name: 'VAMPIRIC PARRY',
        description: 'Parrying a shot heals 5 HP and refunds 25% focus.',
        color: 0xff5566,
    },
    {
        id: 'chronosSiphon',
        name: 'CHRONOS SIPHON',
        description: 'Kills restore 15% focus.',
        color: 0x66ff88,
    },
    {
        id: 'overclockedServos',
        name: 'OVERCLOCKED SERVOS',
        description: '+20% move speed, dash cooldown -25%.',
        color: 0xffdd66,
    },
    {
        id: 'heavyBlade',
        name: 'HEAVY BLADE',
        description: '+25% melee damage and harder knockback.',
        color: 0xff8a5a,
    },
    {
        id: 'shardMagnet',
        name: 'SHARD MAGNET',
        description: 'Double pickup radius, +25% shards from kills.',
        color: 0xb46aff,
    },
];

export function createPerkState() {
    return Object.fromEntries(PERKS.map((p) => [p.id, false]));
}

/** Up to `count` random perks the run doesn't have yet. */
export function rollPerkOffers(owned, count) {
    const pool = PERKS.filter((p) => !owned[p.id]);
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
}
