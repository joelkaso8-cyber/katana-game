// Glitch Market (M3): the shop beat after the chip draft on waves 5/10/15/20/25. Pure data
// and logic, no engine imports. It spends this run's Shards (GameScene.runShards, not yet
// banked), so a purchase lowers what the run banks and the banked balance is never touched.
// Offers: a chip to buy (a rare one when an unlocked one is affordable, else a common), a field repair,
// selling a chip, always a free "walk away".
import { CHIPS, CHIP_ORDER } from './data/chips.js';

// Prices follow a measured run (scripted playthrough, kills only): about 50 Shards at the wave-5 market and
// about 290 at wave 10. So wave 5 is a knife-edge (a repair or a common, not a prototype) and wave 10 is flush.
export const MARKET_HEAL_FRAC = 0.25; // rebalance: tight healing
/** Field repair price: grows with the wave, like the Shards a run holds by then. */
export const marketHealCost = (wave) => 20 + 4 * Math.max(1, wave); // W5 40, W10 60, W25 120
export const MARKET_BUY_COST = Object.freeze({ common: 25, prototype: 70, legendary: 130 });
export const MARKET_SELL_VALUE = Object.freeze({ common: 10, prototype: 20, legendary: 35 });
const MARKET_COLOR = 0xffb050;

/** A chip with a max-HP risk (Glass Ronin) can't be sold back: its HP penalty was applied on install. */
export const isSellable = (id) => !CHIPS[id].risk || CHIPS[id].risk.maxHpMult === undefined;

/**
 * The market's cards as plain data ({ id, kind, name, description, color, tag, cost }), at
 * most 2 deals plus 'market:leave'. `chips` is a ChipManager, `unlocked` the save's draft
 * pool (the market never sells a chip the player hasn't unlocked), `rng` a seeded stream.
 */
export function marketOffers({ wave = 1, runShards = 0, hpFrac = 1, chips, unlocked = [], rng }) {
    const deals = [];
    const buyable = CHIP_ORDER.filter((id) => unlocked.includes(id) && chips.canTake(id) && runShards >= MARKET_BUY_COST[CHIPS[id].rarity]);
    const rare = buyable.filter((id) => CHIPS[id].rarity !== 'common');
    const pool = rare.length ? rare : buyable;
    if (pool.length) {
        const id = pool[Math.floor(rng() * pool.length)];
        const c = CHIPS[id];
        deals.push({
            id: `market:buy:${id}`, kind: 'buy', chip: id, cost: MARKET_BUY_COST[c.rarity],
            name: `BUY ${c.name.toUpperCase()}`, description: c.description, color: MARKET_COLOR,
            tag: `${c.rarity.toUpperCase()} · ${MARKET_BUY_COST[c.rarity]} SHARDS`,
        });
    }
    const healCost = marketHealCost(wave);
    if (hpFrac < 1 && runShards >= healCost) {
        deals.push({
            id: 'market:heal', kind: 'heal', cost: healCost, name: 'FIELD REPAIR',
            description: `Restore ${Math.round(MARKET_HEAL_FRAC * 100)}% of your max HP.`, color: 0x66ff88,
            tag: `${healCost} SHARDS`,
        });
    }
    const sellable = chips.ids().filter(isSellable).sort((a, b) => MARKET_SELL_VALUE[CHIPS[a].rarity] - MARKET_SELL_VALUE[CHIPS[b].rarity]);
    if (sellable.length) {
        const id = sellable[0];
        const v = MARKET_SELL_VALUE[CHIPS[id].rarity];
        deals.push({
            id: `market:sell:${id}`, kind: 'sell', chip: id, cost: -v, name: `SELL ${CHIPS[id].name.toUpperCase()}`,
            description: 'Give up one stack for Shards.', color: 0xff5566, tag: `+${v} SHARDS`,
        });
    }
    return [...deals.slice(0, 2), {
        id: 'market:leave', kind: 'leave', cost: 0, name: 'WALK AWAY',
        description: 'Keep your Shards and your build.', color: 0x8899aa, tag: 'FREE',
    }];
}
