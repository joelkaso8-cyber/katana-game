// Glitch Market (M3): the shop beat after the chip draft on waves 5/10/15/20/25. Pure data
// and logic, no engine imports. It spends this run's Shards (GameScene.runShards, not yet
// banked), so a purchase lowers what the run banks and the banked balance is never touched.
// Offers: one rare chip, a field repair, selling a chip, always a free "walk away".
import { CHIPS, CHIP_ORDER } from './data/chips.js';

export const MARKET_HEAL_COST = 30;
export const MARKET_HEAL_FRAC = 0.35;
export const MARKET_BUY_COST = Object.freeze({ prototype: 60, legendary: 100 });
export const MARKET_SELL_VALUE = Object.freeze({ common: 10, prototype: 20, legendary: 35 });
const MARKET_COLOR = 0xffb050;

/** A chip with a max-HP risk (Glass Ronin) can't be sold back: its HP penalty was applied on install. */
export const isSellable = (id) => !CHIPS[id].risk || CHIPS[id].risk.maxHpMult === undefined;

/**
 * The market's cards as plain data ({ id, kind, name, description, color, tag, cost }), at
 * most 2 deals plus 'market:leave'. `chips` is a ChipManager, `unlocked` the save's draft
 * pool (the market never sells a chip the player hasn't unlocked), `rng` a seeded stream.
 */
export function marketOffers({ runShards = 0, hpFrac = 1, chips, unlocked = [], rng }) {
    const deals = [];
    const pool = CHIP_ORDER.filter((id) => CHIPS[id].rarity !== 'common' && unlocked.includes(id)
        && chips.canTake(id) && runShards >= MARKET_BUY_COST[CHIPS[id].rarity]);
    if (pool.length) {
        const id = pool[Math.floor(rng() * pool.length)];
        const c = CHIPS[id];
        deals.push({
            id: `market:buy:${id}`, kind: 'buy', chip: id, cost: MARKET_BUY_COST[c.rarity],
            name: `BUY ${c.name.toUpperCase()}`, description: c.description, color: MARKET_COLOR,
            tag: `${c.rarity.toUpperCase()} · ${MARKET_BUY_COST[c.rarity]} SHARDS`,
        });
    }
    if (hpFrac < 1 && runShards >= MARKET_HEAL_COST) {
        deals.push({
            id: 'market:heal', kind: 'heal', cost: MARKET_HEAL_COST, name: 'FIELD REPAIR',
            description: `Restore ${Math.round(MARKET_HEAL_FRAC * 100)}% of your max HP.`, color: 0x66ff88,
            tag: `${MARKET_HEAL_COST} SHARDS`,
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
