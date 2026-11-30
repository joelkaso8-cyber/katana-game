// Between-wave shard shop (pure data: no imports, no functions). Run-only upgrades
// bought with this run's shards; each purchase raises that upgrade's price by 50%.
// The GameScene applies them (buyShopUpgrade) to every hero in co-op.
//   vitality   +10 max HP and 10 HP healed
//   quickstep  dash cooldown x0.9
//   edge       +15% to slash, deflect and ability damage (playerDamage)
//   focus      slow-mo energy recharges x1.2 faster
export const SHOP_UPGRADES = [
    { id: 'vitality', name: 'VITALITY', desc: '+10 max HP, heal 10', cost: 25 },
    { id: 'quickstep', name: 'QUICKSTEP', desc: 'Dash cooldown -10%', cost: 20 },
    { id: 'edge', name: 'EDGE', desc: '+15% slash and ability damage', cost: 30 },
    { id: 'focus', name: 'FOCUS', desc: 'Slow-mo recharges 20% faster', cost: 20 },
];
