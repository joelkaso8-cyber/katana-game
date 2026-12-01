// Campaign Risk Pacts (Order C, Commit 4). After clearing the W10 Warden and the W20
// boss the run offers one pact per gate, once: accept all three modifiers or decline.
// Accepted pacts last for the rest of the run, Endless (W31+) included; Endless never
// offers a NEW one (offers are gated by RunState.mode === 'campaign').
//   shards      x1.35 on multiplied Shard grants (economy bonus source = the pact id)
//   damage      x1.20 player damage (GameScene.playerDamage)
//   enemySpeed  x1.15 regular enemy speed, on enemies spawned after accepting
import { BOSS_WAVES, W10_WARDEN_WAVE, WAVE_COUNT } from './waves.js';

const W20_BOSS_WAVE = 20;
/** The gates: the W10 Warden wave and the W20 boss wave (checked against waves.js). */
export const PACT_GATES = Object.freeze(
    [W10_WARDEN_WAVE, W20_BOSS_WAVE].filter((w) => w === W10_WARDEN_WAVE || BOSS_WAVES.includes(w)),
);

export const PACT_MODIFIERS = Object.freeze([
    Object.freeze({ stat: 'shards', mult: 1.35, label: '+35% Shards' }),
    Object.freeze({ stat: 'damage', mult: 1.20, label: '+20% damage' }),
    Object.freeze({ stat: 'enemySpeed', mult: 1.15, label: 'Enemies +15% speed' }),
]);

/** The pact offered after clearing `wave`: { id, modifiers[], offeredAtWave }. */
export function makePact(wave) {
    return { id: `pact_w${wave}`, modifiers: PACT_MODIFIERS.map((m) => ({ ...m })), offeredAtWave: wave };
}

/**
 * True when clearing `wave` offers a pact: a campaign-mode run (not the Endless
 * Rotation biome mode), a gate wave within the 30 waves, not offered before.
 */
export function pactOffered(wave, { runMode, configMode, offered = [] }) {
    return runMode === 'campaign' && configMode !== 'endless'
        && PACT_GATES.includes(wave) && wave <= WAVE_COUNT && !offered.includes(wave);
}

/** The product of one stat's multiplier over the accepted pacts (1 with none). */
export function pactMult(accepted, stat) {
    let m = 1;
    for (const p of accepted) for (const mod of p.modifiers) if (mod.stat === stat) m *= mod.mult;
    return m;
}

/** The two cards: accept (id = the pact id) or decline. */
export function pactCards(pact) {
    return [
        { id: pact.id, name: 'ACCEPT PACT', description: `${pact.modifiers.map((m) => m.label).join('. ')}.`, color: 0xff5ad2 },
        { id: 'decline', name: 'DECLINE', description: 'Keep the run as it is.', color: 0x8899aa },
    ];
}
