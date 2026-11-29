// Passive / weapon-trait hooks (pure data).
// Every `hooks` entry in characters.js and every `special.hook` in weapons.js must
// name a key here. src/systems/HookBus.js emits each hook on the GameScene's
// event emitter under `event`, always with ONE payload object (fields below), so
// listeners never depend on argument order.
//
// The hook events live in their own 'hook:' namespace on purpose: the older game
// events ('player-dash', 'player-damaged') keep their exact signatures for the
// code and tests that already listen to them. HookBus bridges those into hooks.
//
// Emission order inside one frame is fixed (tests/phase2-hooks.spec.js):
//   a parry      -> onParry, then onDamaged { blocked: true }
//   a hit taken  -> onDamaged { blocked: false }
//   a cut        -> onHit (before the kill is registered)
export const HOOK_ORDER = ['onHit', 'onDash', 'onParry', 'onComboDecay', 'onDamaged', 'onAbilityActivate'];

export const HOOKS = {
    onHit: {
        event: 'hook:onHit',
        payload: '{ player, enemy, damage, source: "slash" | "trail" | "kunai" | "deflect" | "ability", comboStep, result: "hit" | "kill" }',
        emitter: 'src/scenes/game.js: every player-caused damage that lands on an enemy',
        status: 'exists',
    },
    onDash: {
        event: 'hook:onDash',
        payload: '{ player }',
        emitter: 'HookBus bridge of player-dash (src/player.js startDash)',
        status: 'exists',
    },
    onParry: {
        event: 'hook:onParry',
        payload: '{ player, kind: "bullet" | "melee", bullet, enemy, amount }',
        emitter: 'src/scenes/game.js: bullet deflect, or a cut that interrupts a wind-up / lunge / dive',
        status: 'exists',
    },
    onComboDecay: {
        event: 'hook:onComboDecay',
        payload: '{ combo, rank, reason: "timeout" | "damage" }',
        emitter: 'src/scenes/game.js: the combo drops to 0',
        status: 'exists',
    },
    onDamaged: {
        // Fires on a hit TAKEN and on a hit BLOCKED (a parry), so Kinetic Armor counts both.
        // amount is the damage dealt, or for a block the damage it would have dealt.
        event: 'hook:onDamaged',
        payload: '{ player, amount, blocked: boolean, source: "melee" | "bullet" | "hazard" | "enemy" }',
        emitter: 'src/player.js takeDamage (blocked: false); src/scenes/game.js parries (blocked: true)',
        status: 'exists',
    },
    onAbilityActivate: {
        event: 'hook:onAbilityActivate',
        payload: '{ player, abilityId, effectType, cooldownMs }',
        emitter: 'HookBus bridge of AbilitySystem "activate" for the ability slot',
        status: 'exists',
    },
};
