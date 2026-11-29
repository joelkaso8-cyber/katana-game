// Phase 2: AbilitySystem cooldown math and HookBus, in Node (no page, no clock).
import { test, expect } from '@playwright/test';
import { AbilitySystem } from '../src/systems/AbilitySystem.js';
import { HookBus } from '../src/systems/HookBus.js';
import { HOOKS, HOOK_ORDER } from '../src/data/hooks.js';
import { ABILITIES } from '../src/data/abilities.js';

function recorder(sys) {
    const events = [];
    for (const ev of ['activate', 'ready', 'expire']) sys.on(ev, (p) => events.push({ ev, ...p }));
    return events;
}

test.describe('AbilitySystem', () => {
    test('a single-charge slot gates use until its cooldown has ticked away', () => {
        const sys = new AbilitySystem().define('ability', { cooldownMs: 7000 });
        const events = recorder(sys);
        expect(sys.canUse('ability')).toBe(true);
        expect(sys.use('ability')).toBe(true);
        expect(sys.use('ability')).toBe(false);          // gated
        sys.tick(6999);
        expect(sys.canUse('ability')).toBe(false);
        expect(sys.remaining('ability')).toBe(1);
        sys.tick(1);
        expect(sys.canUse('ability')).toBe(true);
        expect(sys.remaining('ability')).toBe(0);
        expect(events.map((e) => e.ev)).toEqual(['activate', 'ready']);
    });

    test('cooldown math is deterministic: the same ticks give the same state', () => {
        const run = (steps) => {
            const sys = new AbilitySystem().define('dash', { cooldownMs: 500 });
            sys.use('dash');
            for (const d of steps) sys.tick(d);
            return [sys.remaining('dash'), sys.canUse('dash'), sys.progress('dash')];
        };
        const steps = [16.7, 16.7, 33.3, 100, 16.7];
        expect(run(steps)).toEqual(run(steps));
        expect(run(steps)[0]).toBeCloseTo(500 - 183.4, 6);
        expect(run([250])[2]).toBeCloseTo(0.5, 9);
        // Non-positive or NaN deltas never move time.
        const sys = new AbilitySystem().define('dash', { cooldownMs: 500 });
        sys.use('dash');
        sys.tick(0); sys.tick(-50); sys.tick(NaN);
        expect(sys.remaining('dash')).toBe(500);
    });

    test('use() can override the cooldown for that use (the dash passes its live value)', () => {
        const sys = new AbilitySystem().define('dash', { cooldownMs: 500 });
        sys.use('dash', { cooldownMs: 300 });
        expect(sys.remaining('dash')).toBe(300);
        sys.tick(300);
        expect(sys.canUse('dash')).toBe(true);
    });

    test('reduce() cuts a running cooldown (Overclock) and overflow does not bank time', () => {
        const sys = new AbilitySystem().define('ability', { cooldownMs: ABILITIES.GRAVITY_WELL.cooldownSec * 1000 });
        sys.use('ability');
        expect(sys.reduce('ability', 1500)).toBe(1500);
        expect(sys.remaining('ability')).toBe(10500);
        sys.tick(10000);
        expect(sys.reduce('ability', 1500)).toBe(500);    // only 500 ms were left
        expect(sys.canUse('ability')).toBe(true);
        expect(sys.remaining('ability')).toBe(0);
        expect(sys.reduce('ability', 1500)).toBe(0);      // ready: nothing to cut, nothing banked
        sys.use('ability');
        expect(sys.remaining('ability')).toBe(12000);
    });

    test('refund() returns a fraction of the last use (Afterimage: 50% of the dash)', () => {
        const sys = new AbilitySystem().define('dash', { cooldownMs: 500 });
        sys.use('dash', { cooldownMs: 300 });
        sys.tick(50);
        expect(sys.refund('dash', 0.5)).toBe(150);
        expect(sys.remaining('dash')).toBe(100);
    });

    test('charges bank, recharge one at a time, and carry overflow into the next charge', () => {
        const sys = new AbilitySystem().define('ability', { cooldownMs: 1000, charges: 2 });
        const events = recorder(sys);
        sys.use('ability');
        sys.use('ability');
        expect(sys.use('ability')).toBe(false);
        expect(sys.charges('ability')).toBe(0);
        sys.tick(1500);                                   // one back, 500 into the next
        expect(sys.charges('ability')).toBe(1);
        expect(sys.remaining('ability')).toBe(500);
        sys.tick(500);
        expect(sys.charges('ability')).toBe(2);
        expect(sys.remaining('ability')).toBe(0);
        expect(events.filter((e) => e.ev === 'ready')).toHaveLength(2);
        // A big tick refills at most maxCharges.
        sys.use('ability'); sys.use('ability');
        sys.tick(99999);
        expect(sys.charges('ability')).toBe(2);
    });

    test('setMaxCharges adds an empty charge that recharges (Twin Charge)', () => {
        const sys = new AbilitySystem().define('ability', { cooldownMs: 8000 });
        sys.setMaxCharges('ability', 2);
        expect(sys.charges('ability')).toBe(1);
        expect(sys.remaining('ability')).toBe(8000);
        sys.tick(8000);
        expect(sys.charges('ability')).toBe(2);
    });

    test('effects started by use() expire after their duration, with an event', () => {
        const sys = new AbilitySystem().define('ability', { cooldownMs: 8000, meta: { abilityId: 'SHADOW_DECOY' } });
        const events = recorder(sys);
        sys.use('ability', { durationMs: 3000, data: 'decoy' });
        expect(events[0]).toMatchObject({ ev: 'activate', slot: 'ability', cooldownMs: 8000, abilityId: 'SHADOW_DECOY' });
        sys.tick(2999);
        expect(sys.activeEffects('ability')).toHaveLength(1);
        sys.tick(1);
        expect(sys.activeEffects('ability')).toHaveLength(0);
        expect(events.at(-1)).toEqual({ ev: 'expire', slot: 'ability', data: 'decoy' });
    });

    test('setRemaining keeps the legacy dashCooldownTimer contract', () => {
        const sys = new AbilitySystem().define('dash', { cooldownMs: 500 });
        sys.setRemaining('dash', 200);
        expect(sys.canUse('dash')).toBe(false);
        sys.setRemaining('dash', 0);
        expect(sys.canUse('dash')).toBe(true);
    });

    test('unknown slots throw instead of failing silently', () => {
        const sys = new AbilitySystem();
        expect(() => sys.use('nope')).toThrow(/unknown slot/);
        expect(sys.canUse('nope')).toBe(false);
    });
});

test.describe('HookBus', () => {
    test('emits each hook on its registry event with one payload object, and logs it', () => {
        const seen = [];
        const emitter = { emit: (ev, p) => seen.push([ev, p]), on() {}, off() {} };
        const bus = new HookBus(emitter);
        const player = { id: 'p' };
        bus.emit('onDamaged', { player, amount: 15, blocked: true, source: 'bullet' });
        expect(seen).toEqual([['hook:onDamaged', { player, amount: 15, blocked: true, source: 'bullet' }]]);
        expect(bus.log).toEqual([{ seq: 1, name: 'onDamaged', amount: 15, blocked: true, source: 'bullet' }]);
    });

    test('every registry hook can be emitted; unknown names throw', () => {
        const emitter = { emit() {}, on() {}, off() {} };
        const bus = new HookBus(emitter);
        for (const name of HOOK_ORDER) expect(() => bus.emit(name, {})).not.toThrow();
        expect(() => bus.emit('onExplode', {})).toThrow(/Unknown hook/);
        expect(Object.keys(HOOKS)).toContain('onAbilityActivate');
    });
});
