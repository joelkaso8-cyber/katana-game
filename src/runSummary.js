// Run Summary (Order C, Commit 5): the Game Over / Victory card's run panel and its
// Shard progress bar.
//
// Shard target: the lowest-cost LOCKED item whose non-currency unlock condition is
// satisfied. Under the v3 unlock rules (src/save.js) an item opens EITHER by completing
// its gating stage (then it is free and checkUnlocks adds it) OR with Shards; there is
// no other condition. So every locked item with a Shard price qualifies; ties keep the
// stages -> characters -> weapons list order. Bar = Math.min(1, currentShards / cost).
import { CONFIG } from './config.js';
import { CHARACTERS, CHARACTER_ORDER } from './characters.js';
import { BIOME_OPTIONS } from './data/maps.js';
import { STAGE_ORDER, isItemUnlocked, unlockPrice, loadSave } from './save.js';
import { SHOP_UPGRADES } from './data/shop.js';
import { PERKS } from './perks.js';
import { SKILLS } from './skills.js';
import { SYNERGIES } from './synergies.js';

const KINDS = [
    ['stages', () => STAGE_ORDER, (id) => BIOME_OPTIONS.find((o) => o.id === id)?.name ?? id],
    ['characters', () => CHARACTER_ORDER, (id) => CHARACTERS[id]?.name ?? id],
    ['weapons', () => CONFIG.WEAPON_ORDER, (id) => CONFIG.WEAPONS[id]?.name ?? id],
];

/** { kind, id, name, cost } of the cheapest locked item a Shard purchase opens, or null. */
export function shardTarget(save = loadSave()) {
    let best = null;
    for (const [kind, list, nameOf] of KINDS) {
        for (const id of list()) {
            if (isItemUnlocked(kind, id, save)) continue;
            const cost = unlockPrice(kind, id);
            if (!cost) continue;
            if (!best || cost < best.cost) best = { kind, id, name: nameOf(id), cost };
        }
    }
    return best;
}

/** The progress bar: { target, shards, frac } (frac 1 and target null when nothing is left). */
export function shardProgress(shards, save = loadSave()) {
    const target = shardTarget(save);
    return { target, shards, frac: target ? Math.min(1, shards / target.cost) : 1 };
}

/**
 * Upgrade icons for the run: shard shop buys (with counts), perks, skills, active
 * synergies and accepted pacts, each { id, label (2 letters), name, color, count }.
 */
export function upgradeIcons({ shopBought = {}, perks = {}, skills = {}, synergies = new Set(), pacts = [] }) {
    const icon = (id, name, color, count = 1) => ({
        id, name, color, count,
        label: name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).padEnd(2, name[1] ?? ''),
    });
    const out = [];
    for (const u of SHOP_UPGRADES) if (shopBought[u.id] > 0) out.push(icon(u.id, u.name, 0x66e0ff, shopBought[u.id]));
    for (const p of PERKS) if (perks[p.id] === true) out.push(icon(p.id, p.name, p.color));
    for (const s of SKILLS) if (skills[s.id] === true) out.push(icon(s.id, s.name, s.color));
    for (const s of SYNERGIES) if (synergies.has(s.id)) out.push(icon(s.id, s.name, 0xff5ad2));
    for (const p of pacts) out.push(icon(p.id, `PACT W${p.offeredAtWave}`, 0xff2a6a));
    return out;
}
