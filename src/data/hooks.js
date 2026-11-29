// Passive / weapon-trait hooks (Phase 1 registry, pure data).
// Every `hooks` entry in characters.js and every `special.hook` in weapons.js must
// name a key here. `event` is the GameScene event the hook listens to; `status`
// says whether the emitter already exists ('exists') or Phase 2 adds it ('phase2').
//
// onDamaged is not in the original four: Titan-09's Kinetic Armor counts hits
// TAKEN, and the game already emits 'player-damaged' for that.
export const HOOK_ORDER = ['onHit', 'onDash', 'onParry', 'onComboDecay', 'onDamaged'];

export const HOOKS = {
    onHit: {
        event: 'player-hit-enemy',
        payload: '(player, enemy, { damage, source, comboStep })',
        emitter: 'src/scenes/game.js: wherever a blade, trail or thrown dagger damages an enemy',
        status: 'phase2',
    },
    onDash: {
        event: 'player-dash',
        payload: '(player)',
        emitter: 'src/player.js startDash()',
        status: 'exists',
    },
    onParry: {
        event: 'player-parry',
        payload: '(player, { kind: "bullet" | "melee", bullet?, enemy? })',
        emitter: 'src/scenes/game.js: bullet deflect and rusher/boss wind-up parry',
        status: 'phase2',
    },
    onComboDecay: {
        event: 'combo-decay',
        payload: '({ combo, rank })',
        emitter: 'src/scenes/game.js: combo timer runs out',
        status: 'phase2',
    },
    onDamaged: {
        event: 'player-damaged',
        payload: '(amount)',
        emitter: 'src/player.js takeDamage()',
        status: 'exists',
    },
};
