// Combat coverage: slash hits, bullet parries, death to an enemy, and the radio comms
// between waves. Each test plays a real run up to wave 1, then stops Phaser's RAF loop
// and drives the game itself with a fixed 1/60 s step (game.step). performance.now is
// replaced by a clock that moves only with those steps, so hitstop, i-frames and the
// rusher's telegraph all run on simulated time: no wall-clock timing in the checks.
// Input is real: keyboard events go through Phaser's keyboard plugin.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

/** Real start (intro skipped with TAB) until wave 1 is live, then the fixed-step clock takes over. */
async function startFixedStep(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true, null, { timeout: 10_000 });
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.waveState === 'active' && g.enemies.length > 0;
    }, null, { timeout: 10_000 });
    await page.evaluate(() => {
        const game = window.__NEON;
        game.loop.sleep();
        const DT = 1000 / 60;
        let now = performance.now();
        Object.defineProperty(performance, 'now', { value: () => now, configurable: true });
        let t = game.loop.time;
        // One fixed frame; the await lets promise chains (wave comms) advance between frames.
        window.__step = async (n = 1) => {
            for (let i = 0; i < n; i++) {
                now += DT;
                t += DT;
                game.step(t, DT);
                await Promise.resolve();
            }
        };
        // Steps until `src` (an expression over g = Game, ui = UI) is true; returns the frames used, or -1.
        window.__stepUntil = async (src, max = 300) => {
            const test = new Function('g', 'ui', `return (${src});`);
            for (let i = 1; i <= max; i++) {
                await window.__step(1);
                if (test(game.scene.getScene('Game'), game.scene.getScene('UI'))) return i;
            }
            return -1;
        };
    });
}

const step = (page, n = 1) => page.evaluate((k) => window.__step(k), n);
const stepUntil = (page, src, max) => page.evaluate(({ s, m }) => window.__stepUntil(s, m), { s: src, m: max });

/**
 * Wave 1 has two rushers. Both are parked (recover state with a huge timer, so the AI
 * leaves them where they are put), the player faces right, and stray bullets are cleared.
 */
async function parkRushers(page) {
    await step(page, 10);
    await recordHooks(page);
    return page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.state = 'recover';
            e.stateTimer = 1e9;
        }
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        g.props.clear(); // barrels, chests and shards spawn at random spots: none in these checks
        g.player.facing = 1;
        return { rushers: g.enemies.filter((e) => e.type === 'rusher').length, airborne: g.player.isAirborne() };
    });
}

/**
 * Records every onHit / onParry / onDamaged payload (primitives only) into window.__hooks.
 * A listener, not HookBus.log: that log is a 64-entry ring and can drop entries on long runs.
 */
async function recordHooks(page) {
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__hooks = [];
        for (const name of ['onHit', 'onParry', 'onDamaged']) {
            g.hooks.on(name, (p) => {
                const rec = { name };
                for (const [k, v] of Object.entries(p)) if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) rec[k] = v;
                window.__hooks.push(rec);
            });
        }
    });
}

/** Holds J for one fixed frame: the press edge reaches Player.update, which starts the slash. */
async function pressSlash(page) {
    await page.keyboard.down('KeyJ');
    await step(page, 1);
    await page.keyboard.up('KeyJ');
}

test('a slash damages the enemy inside its hitbox once, and not the one behind the player', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    expect(await parkRushers(page)).toEqual({ rushers: 2, airborne: false });

    const before = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const [front, back] = g.enemies;
        const sr = pl.getSlashRect();
        // Front: centred in the slash box, feet on the player's floor. Back: 120 px behind.
        const y = pl.sprite.y + (pl.sprite.height - front.height) / 2;
        front.sprite.body.reset(sr.x + sr.w / 2, y);
        back.sprite.body.reset(pl.sprite.x - 120, y);
        front.hp = 10;
        back.hp = 10;
        window.__front = front;
        window.__back = back;
        return { frontX: front.sprite.x, kills: g.kills };
    });

    await pressSlash(page);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.slashState)).toBe('windup');
    expect(await stepUntil(page, "g.player.slashState === 'active'", 30)).toBeGreaterThan(0);
    // Every frame of the active window checks the hitbox; the swing ends back at idle.
    expect(await stepUntil(page, "g.player.slashState !== 'active'", 60)).toBeGreaterThan(0);

    const after = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const hits = window.__hooks.filter((h) => h.name === 'onHit');
        return {
            frontHp: window.__front.hp,
            backHp: window.__back.hp,
            frontX: window.__front.sprite.x,
            frontDead: window.__front.dead,
            hits: hits.map((h) => ({ source: h.source, result: h.result, damage: h.damage })),
            kills: g.kills,
        };
    });
    expect(after.hits).toHaveLength(1); // one swing, one hit, even across several active frames
    expect(after.hits[0]).toMatchObject({ source: 'slash', result: 'hit' });
    expect(after.hits[0].damage).toBeGreaterThan(0);
    expect(after.frontHp).toBeCloseTo(10 - after.hits[0].damage, 6);
    expect(after.frontDead).toBe(false);
    expect(after.frontX).toBeGreaterThan(before.frontX); // knocked back, away from the player
    expect(after.backHp).toBe(10);
    expect(after.kills).toBe(before.kills);
    expect(errors).toEqual([]);
});

test('a slash kills a rusher with 1 HP left and counts the kill', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    await parkRushers(page);
    const kills = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const [front, back] = g.enemies;
        const sr = pl.getSlashRect();
        front.sprite.body.reset(sr.x + sr.w / 2, pl.sprite.y + (pl.sprite.height - front.height) / 2);
        back.sprite.body.reset(pl.sprite.x + 900, back.sprite.y);
        front.hp = 1;
        window.__front = front;
        return g.kills;
    });
    await pressSlash(page);
    await stepUntil(page, "g.player.slashState === 'active'", 30);
    expect(await stepUntil(page, 'window.__front.dead === true', 30)).toBeGreaterThan(0);
    await step(page, 1);
    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { kills: g.kills, inList: g.enemies.includes(window.__front), left: g.enemies.length };
    });
    expect(s).toEqual({ kills: kills + 1, inList: false, left: 1 });
    expect(errors).toEqual([]);
});

/** A gunner-style bullet (the real Bullet class) flying left at the player from `dx` px ahead. */
async function fireAtPlayer(page, dx) {
    return page.evaluate(async (offset) => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const b = new Bullet(g, pl.sprite.x + offset, pl.sprite.y, -CONFIG.BULLET_SPEED, 0);
        g.bullets.push(b);
        window.__bullet = b;
        return { damage: b.damage, hp: pl.hp };
    }, dx);
}

test('control: an unparried bullet hits the player for its damage', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    await parkRushers(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) e.sprite.body.reset(g.player.sprite.x + 900, e.sprite.y);
        g.player.invincibleUntil = 0;
    });
    const shot = await fireAtPlayer(page, 120);
    expect(await stepUntil(page, '!g.bullets.includes(window.__bullet)', 60)).toBeGreaterThan(0);
    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hp: g.player.hp, mult: g.player.damageTakenMult, wave: g.waveDamageMult, deflected: window.__bullet.deflected };
    });
    expect(s.deflected).toBe(false);
    expect(s.hp).toBeCloseTo(shot.hp - Math.round(shot.damage * s.wave) * s.mult, 6);
    expect(errors).toEqual([]);
});

test('a slash parries a bullet: it flies back, hits an enemy, and never hurts the player', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    await parkRushers(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const [target, other] = g.enemies;
        // The parried shot flies toward the nearest enemy: put one 320 px ahead on the same floor.
        target.sprite.body.reset(pl.sprite.x + 320, pl.sprite.y + (pl.sprite.height - target.height) / 2);
        other.sprite.body.reset(pl.sprite.x + 1200, other.sprite.y);
        target.hp = 10;
        window.__target = target;
        pl.invincibleUntil = 0;
    });

    await pressSlash(page);
    expect(await stepUntil(page, "g.player.slashState === 'active'", 30)).toBeGreaterThan(0);
    // The shot appears inside the live slash box, heading at the player.
    const shot = await page.evaluate(async () => {
        const { Bullet } = await import('/src/bullet.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const sr = g.player.getSlashRect();
        const b = new Bullet(g, sr.x + sr.w / 2, g.player.sprite.y, -CONFIG.BULLET_SPEED, 0);
        g.bullets.push(b);
        window.__bullet = b;
        return { hp: g.player.hp, damage: b.damage };
    });
    await step(page, 1);

    const parried = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const b = window.__bullet;
        return {
            deflected: b.deflected,
            by: b.deflectedBy === g.player,
            vx: b.sprite.body.velocity.x,
            speed: CONFIG.BULLET_DEFLECT_SPEED,
            parries: window.__hooks.filter((h) => h.name === 'onParry').map((h) => ({ kind: h.kind, amount: h.amount })),
            blocked: window.__hooks.filter((h) => h.name === 'onDamaged').map((h) => ({ blocked: h.blocked, source: h.source })),
        };
    });
    expect(parried.deflected).toBe(true);
    expect(parried.by).toBe(true);
    expect(parried.vx).toBeCloseTo(parried.speed, 6); // reversed: now flying right, at deflect speed
    expect(parried.parries).toEqual([{ kind: 'bullet', amount: shot.damage }]);
    expect(parried.blocked).toEqual([{ blocked: true, source: 'bullet' }]);

    // Let it fly: it reaches the enemy, deals damage there and is removed. The player is untouched.
    expect(await stepUntil(page, '!g.bullets.includes(window.__bullet)', 90)).toBeGreaterThan(0);
    const end = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return {
            playerHp: g.player.hp,
            targetHp: window.__target.hp,
            deflectHits: window.__hooks.filter((h) => h.name === 'onHit' && h.source === 'deflect').length,
            playerHurt: window.__hooks.filter((h) => h.name === 'onDamaged' && !h.blocked).length,
        };
    });
    expect(end.playerHp).toBe(shot.hp);
    expect(end.playerHurt).toBe(0);
    expect(end.targetHp).toBeLessThan(10);
    expect(end.deflectHits).toBe(1);
    expect(errors).toEqual([]);
});

test('a rusher lunge kills the player: hp 0, game over, freeze, end card', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    await parkRushers(page);
    const setup = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const pl = g.player;
        const [rusher, other] = g.enemies;
        other.sprite.body.reset(pl.sprite.x + 1200, other.sprite.y);
        // The rusher stands 60 px to the right on the player's floor, chasing (the real AI from here).
        rusher.sprite.body.reset(pl.sprite.x + 60, pl.sprite.y + (pl.sprite.height - rusher.height) / 2);
        rusher.state = 'chase';
        rusher.stateTimer = 0;
        window.__rusher = rusher;
        // Exactly one lunge's worth of HP left.
        pl.invincibleUntil = 0;
        pl.hp = CONFIG.RUSHER_DAMAGE * pl.damageTakenMult;
        return { telegraphMs: CONFIG.RUSHER_TELEGRAPH_MS, damage: CONFIG.RUSHER_DAMAGE };
    });

    // chase -> telegraph (the "!" wind-up) -> lunge, all on the fixed clock.
    expect(await stepUntil(page, "window.__rusher.state === 'telegraph'", 30)).toBeGreaterThan(0);
    const telegraphFrames = await stepUntil(page, "window.__rusher.state === 'lunge'", 60);
    expect(telegraphFrames).toBeGreaterThanOrEqual(Math.floor(setup.telegraphMs / (1000 / 60)) - 1);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('Game').player.hp)).toBeGreaterThan(0);
    expect(await stepUntil(page, 'g.gameOver === true', 30)).toBeGreaterThan(0);

    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return {
            hp: g.player.hp,
            gameOver: g.gameOver,
            timeScale: g.physics.world.timeScale,
            hurt: window.__hooks.filter((h) => h.name === 'onDamaged' && !h.blocked).map((h) => h.source),
        };
    });
    expect(s).toMatchObject({ hp: 0, gameOver: true, hurt: ['melee'] });
    expect(s.timeScale).not.toBe(1); // triggerGameOver's physics freeze
    // The UI scene's end card follows on the next frames.
    expect(await stepUntil(page, 'ui.endCardShown === true', 120)).toBeGreaterThan(0);
    // Game over is final: more frames change nothing (runTime frozen, no revive).
    const runTime = await page.evaluate(() => window.__NEON.scene.getScene('Game').runTime);
    await step(page, 30);
    expect(await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { hp: g.player.hp, gameOver: g.gameOver, runTime: g.runTime };
    })).toEqual({ hp: 0, gameOver: true, runTime });
    expect(errors).toEqual([]);
});

test('clearing wave 1 plays the wave-2 radio comms before wave 2 spawns', async ({ page }) => {
    const errors = trackErrors(page);
    await startFixedStep(page);
    const comms = await page.evaluate(async () => {
        const { WAVE_COMMS } = await import('/src/story.js');
        const g = window.__NEON.scene.getScene('Game');
        g.levelUp = () => { g.pendingLevelUps = 0; }; // level-up cards aren't under test (kill XP opens them from the first kills)
        // Clear wave 1 through the normal kill path.
        for (const e of [...g.enemies]) {
            e.invincibleUntil = 0;
            if (e.takeHit(e.sprite.x, 1, 999) === 'kill') g.registerKill(e);
        }
        return { id: WAVE_COMMS[2].id, first: WAVE_COMMS[2].lines[0].text, lines: WAVE_COMMS[2].lines.length };
    });

    expect(await stepUntil(page, "g.waveState === 'intermission'", 5)).toBeGreaterThan(0);
    // WAVE_INTERMISSION_MS of quiet, then (perk cards skip under Playwright) the radio.
    expect(await stepUntil(page, 'g.dialogueActive === true', 200)).toBeGreaterThan(0);
    const radio = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        return {
            id: g.dialogueRunner.currentScript && g.dialogueRunner.currentScript.id,
            text: ui.currentText,
            speaker: ui.currentSpeakerId,
            visible: ui.dialogueVisible,
            paused: g.isRunPaused(),
            wave: g.currentWave,
            enemies: g.enemies.length,
        };
    });
    expect(radio).toEqual({
        id: comms.id, text: comms.first, speaker: 'guard', visible: true, paused: true, wave: 0, enemies: 0,
    });

    // The radio holds the next wave back: frames pass, wave 2 does not start.
    await step(page, 120);
    expect(await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { wave: g.currentWave, active: g.dialogueActive };
    })).toEqual({ wave: 0, active: true });

    // TAB skips it (the comms are skippable), then wave 2 spawns.
    await page.keyboard.down('Tab');
    await step(page, 1);
    await page.keyboard.up('Tab');
    expect(await stepUntil(page, 'g.dialogueActive === false', 30)).toBeGreaterThan(0);
    expect(await stepUntil(page, "g.currentWave === 1 && g.waveState === 'active' && g.enemies.length > 0", 300)).toBeGreaterThan(0);
    expect(errors).toEqual([]);
});
