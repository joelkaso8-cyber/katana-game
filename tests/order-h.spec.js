// Order H: difficulty and balance. Pure checks in Node (no browser).
import { test, expect } from '@playwright/test';
import {
    POST_BOSS_HEAL_FRACTION, WAVE_COUNT, waveDifficulty, waveDamageMult, waveCooldownMult, waveProjectileMult,
    ATTACK_COOLDOWN_FLOOR_MS, AGGRESSION_BANDS,
} from '../src/waves.js';
import { CONFIG } from '../src/config.js';
import { CHARACTERS } from '../src/data/characters.js';

const hitsToKill = (hp, hit) => Math.ceil(hp / hit);

test('a. POST_BOSS_HEAL_FRACTION is the single shared 0.15', () => {
    expect(POST_BOSS_HEAL_FRACTION).toBe(0.15);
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

test('b. waveDifficulty is strictly monotonic W1 < W10 < W20 < W30 < W31 < W35 < W40, with sane bounds', () => {
    const w = [1, 10, 20, 30, 31, 35, 40].map(waveDifficulty);
    for (let i = 1; i < w.length; i++) expect(w[i], `step ${i}`).toBeGreaterThan(w[i - 1]);
    expect(w[0]).toBe(1);
    expect(w[3]).toBeCloseTo(2.71, 9);
    expect(w[6]).toBeLessThan(3.2);                   // no cliff or spike past W30
    expect(w[4] - w[3]).toBeLessThan(0.1);
    for (let n = 2; n <= 45; n++) expect(waveDifficulty(n) / waveDifficulty(n - 1) - 1, `W${n}`).toBeLessThanOrEqual(0.15); // HP growth <= 15%/wave
});

test('aggression bands: onboarding is gentle, cooldowns shrink 2-3% per wave on W6-15 and reach ~30% by W25', () => {
    for (let n = 2; n <= 5; n++) {
        expect(waveDamageMult(n) / waveDamageMult(n - 1) - 1, `W${n}`).toBeLessThanOrEqual(0.1);
        expect(waveCooldownMult(n), `W${n}`).toBe(1);
    }
    for (let n = 6; n <= 15; n++) {
        const step = waveCooldownMult(n - 1) - waveCooldownMult(n);
        expect(step, `W${n}`).toBeGreaterThanOrEqual(0.02);
        expect(step, `W${n}`).toBeLessThanOrEqual(0.03);
    }
    expect(waveCooldownMult(25)).toBeCloseTo(0.7, 9);
    for (let n = 2; n <= 45; n++) {
        expect(waveCooldownMult(n)).toBeLessThanOrEqual(waveCooldownMult(n - 1));
        expect(waveProjectileMult(n)).toBeGreaterThanOrEqual(waveProjectileMult(n - 1));
        expect(waveDamageMult(n)).toBeGreaterThanOrEqual(waveDamageMult(n - 1));
    }
    expect(AGGRESSION_BANDS.map((b) => b.lastWave)).toEqual([5, 15, 30]);
    expect(ATTACK_COOLDOWN_FLOOR_MS).toBe(400);
});

test('d. no non-boss enemy hits for 100% of a fresh hero, on any wave, for any character', () => {
    const hits = [
        CONFIG.RUSHER_DAMAGE, CONFIG.BULLET_DAMAGE, CONFIG.DRONE_DAMAGE, CONFIG.TURRET_SHOT_DAMAGE,
        ...Object.values(CONFIG.ARCHETYPES).map((d) => d.damage),
    ];
    const heroes = Object.values(CHARACTERS).map((c) => Math.round(CONFIG.PLAYER_MAX_HP * c.stats.hp) / (c.stats.damageTaken ?? 1));
    const fresh = Math.min(...heroes);
    for (let n = 1; n <= WAVE_COUNT + 15; n++) {
        for (const base of hits) {
            const hit = Math.round(base * waveDamageMult(n));
            expect(hit, `W${n} base ${base}`).toBeLessThan(fresh * 0.7); // rebalance: every regular hit stays under 70%
        }
    }
});

test('W10+ compositions pair rushdown with ranged threats, so corner camping is punished', () => {
    for (let n = 11; n <= WAVE_COUNT; n++) {
        const w = CONFIG.WAVES[n - 1];
        if (w.boss) continue;
        expect(w.rushers, `W${n} rushers`).toBeGreaterThan(0);
        expect(w.gunners + w.turrets, `W${n} ranged`).toBeGreaterThan(0);
    }
});

// ---------------------------------------------------------------- live: boss phase 2

const INTRO_SEEN = 'neon_katana_intro_seen';

async function startGameplay(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0 && g.waveState === 'active';
    }, null, { timeout: 10_000 });
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });
}

async function forceWave(page, waveIndex) {
    await page.evaluate((idx) => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.dead = true;
            e.cleanup();
            if (e.skin) { e.skin.destroy(); g.skins = g.skins.filter((s) => s !== e.skin); }
            if (e.aura) e.aura.destroy();
        }
        g.enemies = [];
        g.boss = null;
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        g.currentWave = idx;
        g.spawnWave(idx);
    }, waveIndex);
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.waveState === 'active'; },
        null, { timeout: 5_000 }
    );
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').minionCap = 0; });
}

// [wave index, boss name, base fire interval or null]
const CAMPAIGN_BOSS_WAVES = [
    [4, 'SLUM ENFORCER', 2000], [14, 'VAULT GUARDIAN', 1400], [19, 'CHRONOS PHANTOM', null],
    [24, 'WARDEN PRIME', 1100], [29, 'DR. VANCE', null],
];

for (const [idx, name, fireMs] of CAMPAIGN_BOSS_WAVES) {
    test(`c. ${name}: phase 2 starts exactly once at <= 50% HP and tightens its attacks`, async ({ page }) => {
        await startGameplay(page);
        await forceWave(page, idx);
        const r = await page.evaluate(async () => {
            const { CONFIG } = await import('/src/config.js');
            const g = window.__NEON.scene.getScene('Game');
            const b = g.boss;
            let cues = 0;
            g.events.on('boss-enrage', () => { cues++; });
            const hit = (d) => { b.invincibleUntil = 0; return b.takeHit(b.sprite.x, 1, d); };
            const before = { name: b.name, phase2: b.phase2, fireInterval: b.fireInterval };
            hit(b.maxHp * 2 / 5);                       // 60% left: no phase 2
            const at60 = b.phase2;
            hit(b.maxHp / 10);                          // exactly 50%: phase 2
            const at50 = { phase2: b.phase2, fireInterval: b.fireInterval, cues, hp: b.hp, maxHp: b.maxHp };
            if (b.state === 'enrage') b.stateTimer = 0; // let Vance's roar end
            hit(1); hit(1);                             // more hits never retrigger it
            // Phantom spread / hover fan sizes after phase 2.
            let shots = 0;
            const push = g.bullets.push.bind(g.bullets);
            g.bullets.push = (...x) => { shots += x.length; return push(...x); };
            let spread = null;
            if (b.kind === 'phantom') { b.fireSpread(g.player); spread = shots; }
            let fan = null;
            if (b.kind === 'guardian') { shots = 0; b.fireChain = 0; b.fire(g.player); const first = shots; shots = 0; b.fire(g.player); fan = [first, shots]; }
            return { before, at60, at50, cuesAfter: cues, spread, fan, floor: CONFIG.BOSS_P2_COOLDOWN_MULT };
        });
        expect(r.before.name).toBe(name);
        expect(r.before.phase2).toBe(false);
        expect(r.at60).toBe(false);
        expect(r.at50.phase2).toBe(true);
        expect(r.at50.hp).toBe(r.at50.maxHp / 2);
        expect(r.at50.cues).toBe(1);
        expect(r.cuesAfter).toBe(1); // exactly once
        if (fireMs) {
            expect(r.before.fireInterval).toBe(fireMs);
            expect(r.at50.fireInterval).toBe(Math.max(400, fireMs * r.floor)); // the cooldown cut: 20-25%
            expect(r.at50.fireInterval).toBeLessThanOrEqual(fireMs * 0.8);
            expect(r.at50.fireInterval).toBeGreaterThanOrEqual(fireMs * 0.75);
            expect(r.fan).toEqual([1, 3]); // a single shot, then a 3-shot fan
        }
        if (name === 'CHRONOS PHANTOM') expect(r.spread).toBe(5);
    });
}

test('c. Wardens keep their own moves: no phase 2 at 10% HP', async ({ page }) => {
    await startGameplay(page);
    await forceWave(page, 9); // wave 10: the Neon Sentinel Warden
    const r = await page.evaluate(() => {
        const b = window.__NEON.scene.getScene('Game').boss;
        b.invincibleUntil = 0;
        b.takeHit(b.sprite.x, 1, b.maxHp * 0.9);
        return { canPhase2: b.canPhase2, phase2: b.phase2 };
    });
    expect(r).toEqual({ canPhase2: false, phase2: false });
});
