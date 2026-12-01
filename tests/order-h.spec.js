// Order H: difficulty and balance. Pure checks in Node (no browser).
import { test, expect } from '@playwright/test';
import { POST_BOSS_HEAL_FRACTION } from '../src/waves.js';
import { CONFIG } from '../src/config.js';

const hitsToKill = (hp, hit) => Math.ceil(hp / hit);

test('a. POST_BOSS_HEAL_FRACTION is the single shared 0.25', () => {
    expect(POST_BOSS_HEAL_FRACTION).toBe(0.25);
});

test('survivability: a fresh hero dies in 3-4 standard hits and 2 boss hits; a max-HP-upgraded hero lasts longer', () => {
    const fresh = CONFIG.PLAYER_MAX_HP;
    expect(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE)).toBeGreaterThanOrEqual(3);
    expect(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE)).toBeLessThanOrEqual(4);
    expect(hitsToKill(fresh, CONFIG.BOSS_SHOT_DAMAGE)).toBe(2);
    expect(hitsToKill(fresh, CONFIG.PHANTOM_DASH_DAMAGE)).toBe(2);
    expect(hitsToKill(fresh, CONFIG.VANCE_LUNGE_DAMAGE)).toBe(2);
    const upgraded = fresh + CONFIG.UPGRADE_MAX_LEVEL * CONFIG.UPGRADE_HP_PER_LEVEL;
    expect(hitsToKill(upgraded, CONFIG.RUSHER_DAMAGE)).toBeGreaterThan(hitsToKill(fresh, CONFIG.RUSHER_DAMAGE));
});
