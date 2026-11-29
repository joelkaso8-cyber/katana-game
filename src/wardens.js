// Biome Wardens (Phase 3): the boss that closes every third biome wave. Its data
// is the biome's `biomeWarden` in src/data/maps.js, escalated per cycle by
// src/systems/BiomeWaves.js wardenFor(). base 'guardian' hovers like the stage
// bosses, base 'phantom' walks like the Chronos Phantom.
import { BossEnemy, PhantomEnemy } from './enemy.js';

/** Builds the Warden for opts.warden (a wardenFor() result). */
export function createWarden(scene, x, y, onShot, opts) {
    const def = opts.warden;
    const Cls = def.base === 'phantom' ? PhantomEnemy : BossEnemy;
    const w = new Cls(scene, x, y, onShot, { name: def.name, hp: def.hp, tint: def.tint });
    w.isWarden = true;
    w.wardenId = def.id;
    w.cycle = def.cycle;
    return w;
}
