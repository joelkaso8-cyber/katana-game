// Paired upgrade synergies (Order C, Commit 3). Owning both members of a pair (shard
// shop, perk draft or level-up skill, in any order) activates it at once for the rest
// of the run: a permanent +10% damage to its named mechanic. GameScene.checkSynergies
// runs after every purchase and pick; the activation toast fires once per run.
//
//   slash    GameScene.slashDamage (every blade cut)
//   deflect  a parried shot's damage when it hits an enemy (GameScene.checkBulletHits)
//   arcane   Arcane Slash energy waves (GameScene.updateArcaneWaves)
import { SHOP_UPGRADES } from './data/shop.js';
import { PERKS } from './perks.js';
import { SKILLS } from './skills.js';

export const SYNERGY_BONUS = 0.10;

export const SYNERGIES = Object.freeze([
    { id: 'razorCraft', name: 'RAZOR CRAFT', pair: ['edge', 'heavyBlade'], mechanic: 'slash', desc: 'Slash damage +10%' },
    { id: 'bloodMirror', name: 'BLOOD MIRROR', pair: ['vampiricParry', 'vampiricEdge'], mechanic: 'deflect', desc: 'Deflected shot damage +10%' },
    { id: 'arcLength', name: 'ARC LENGTH', pair: ['arcaneSlash', 'sharpenedSteel'], mechanic: 'arcane', desc: 'Arcane wave damage +10%' },
]);

/** Where each upgrade id is bought or picked: 'shop' | 'perk' | 'skill' (null if unknown). */
export function upgradeSource(id) {
    if (SHOP_UPGRADES.some((u) => u.id === id)) return 'shop';
    if (PERKS.some((p) => p.id === id)) return 'perk';
    if (SKILLS.some((s) => s.id === id)) return 'skill';
    return null;
}

/** Synergies whose pair `owns(id)` holds and that are not in `active` yet. */
export function newSynergies(owns, active) {
    return SYNERGIES.filter((s) => !active.has(s.id) && s.pair.every((id) => owns(id)));
}

/** The damage multiplier for one mechanic from the active synergy ids. */
export function synergyMult(active, mechanic) {
    let m = 1;
    for (const s of SYNERGIES) if (s.mechanic === mechanic && active.has(s.id)) m += SYNERGY_BONUS;
    return m;
}
