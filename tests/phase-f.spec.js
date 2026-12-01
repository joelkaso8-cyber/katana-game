// Phase F: procedural audio + mute, off-screen edge radar, in-wave bounties.
import { test, expect } from '@playwright/test';

const INTRO_SEEN = 'neon_katana_intro_seen';
const SOUND_MUTED = 'neon_katana_sound_muted';

function trackErrors(page) {
    const errors = [];
    page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
    return errors;
}

// Seeds intro_seen, loads the game, skips the intro with TAB and waits for live gameplay.
async function startGameplay(page) {
    await page.addInitScript((key) => localStorage.setItem(key, '1'), INTRO_SEEN);
    await page.goto('/');
    await skipIntro(page);
}

async function skipIntro(page) {
    await page.waitForFunction(
        () => window.__NEON?.scene?.getScene('UI')?.dialogueVisible === true,
        null,
        { timeout: 10_000 }
    );
    await page.keyboard.press('Tab');
    await page.waitForFunction(() => {
        const g = window.__NEON.scene.getScene('Game');
        return g.dialogueActive === false && g.runTime > 0;
    });
}

const waitWaveActive = (page) =>
    page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'active', null, { timeout: 5_000 });

// Kills every living enemy through the real hit + kill path.
const killAll = (page) =>
    page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of [...g.enemies]) {
            e.invincibleUntil = 0;
            if (e.takeHit(e.sprite.x, 1, 999) === 'kill') g.registerKill(e);
        }
    });

const nextFrame = (page) =>
    page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));

test('SoundFX builds and plays every effect without throwing in headless Chromium', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/');
    await page.waitForFunction(() => !!window.__NEON);

    const result = await page.evaluate(async () => {
        const { SoundFX, audio } = await import('/src/audio.js');
        const s = new SoundFX();
        s.unlock();
        const names = ['playSlash', 'playParry', 'playHit', 'playExplosion', 'playShard'];
        for (const n of names) s[n]();
        return {
            methods: names.every((n) => typeof s[n] === 'function'),
            singleton: audio instanceof SoundFX,
        };
    });
    expect(result.methods).toBe(true);
    expect(result.singleton).toBe(true);
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
});

test('M mutes, and the mute survives a scene restart and a reload', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);

    const isMuted = () => page.evaluate(async () => (await import('/src/audio.js')).audio.muted);
    expect(await isMuted()).toBe(false);

    await page.keyboard.press('m');
    await nextFrame(page);
    expect(await isMuted()).toBe(true);
    expect(await page.evaluate((k) => localStorage.getItem(k), SOUND_MUTED)).toBe('1');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').muteSlash.visible)).toBe(true);

    // R mid-run restarts the Game scene (and relaunches the UI scene).
    const runId = await page.evaluate(() => window.__NEON.scene.getScene('Game').runId);
    await page.keyboard.press('r');
    await page.waitForFunction(
        (id) => window.__NEON.scene.getScene('Game').runId === id + 1
            && window.__NEON.scene.getScene('UI').muteSlash?.active === true,
        runId
    );
    expect(await isMuted()).toBe(true);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').muteSlash.visible)).toBe(true);

    // A fresh page load reads the saved flag.
    await page.reload();
    await page.waitForFunction(() => !!window.__NEON?.scene?.getScene('UI')?.muteSlash);
    expect(await isMuted()).toBe(true);

    // The icon never takes input.
    expect(await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        return [ui.muteBg, ui.muteGlyph, ui.muteSlash].every((o) => !o.input);
    })).toBe(true);
    expect(errors).toEqual([]);
});

test('edge radar marks off-screen enemies and clears the markers when the wave ends', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await waitWaveActive(page);
    // Level-up cards aren't under test here (kill XP opens them from the first kills).
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.levelUp = () => { g.pendingLevelUps = 0; }; });

    // Throw one enemy to the far end of the arena (the camera starts at x 0).
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const e = g.enemies[0];
        e.sprite.body.reset(2300, 630);
        window.__farEnemy = e;
    });
    await page.waitForFunction(() => {
        const ui = window.__NEON.scene.getScene('UI');
        return ui.radarMarkers.has(window.__farEnemy);
    });

    const marker = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        const m = ui.radarMarkers.get(window.__farEnemy);
        window.__markers = [...ui.radarMarkers.values()];
        return { x: m.x, y: m.y, sf: m.scrollFactorX, depth: m.depth, type: m.type, angle: m.angle };
    });
    expect(marker.x).toBe(1280 - 16);
    expect(marker.y).toBeGreaterThanOrEqual(40);
    expect(marker.y).toBeLessThanOrEqual(720 - 40);
    expect(marker.sf).toBe(0);
    expect(marker.depth).toBe(950);
    expect(marker.type).toBe('Triangle');

    // The radar never touches the enemy list the wave logic counts.
    const enemyCount = await page.evaluate(() => window.__NEON.scene.getScene('Game').enemies.length);
    expect(enemyCount).toBe(2);

    await killAll(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').waveState === 'intermission');
    await nextFrame(page);
    await nextFrame(page);

    const after = await page.evaluate(() => ({
        size: window.__NEON.scene.getScene('UI').radarMarkers.size,
        allDestroyed: window.__markers.every((m) => m.scene === undefined || m.active === false),
    }));
    expect(after.size).toBe(0);
    expect(after.allDestroyed).toBe(true);
    expect(errors).toEqual([]);
});

test('wave 1 has no bounty; wave 2 shows one and completing it pays 25 shards', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await waitWaveActive(page);
    // Level-up cards aren't under test here (kill XP opens them from the first kills).
    await page.evaluate(() => { const g = window.__NEON.scene.getScene('Game'); g.levelUp = () => { g.pendingLevelUps = 0; }; });

    const wave1 = await page.evaluate(() => ({
        bounty: window.__NEON.scene.getScene('Game').bounty,
        text: window.__NEON.scene.getScene('UI').bountyText,
    }));
    expect(wave1.bounty).toBeNull();
    expect(wave1.text).toBeNull();

    // Clear wave 1, skip the wave-2 radio comms, and wave 2 starts.
    await killAll(page);
    await skipIntro(page);
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').currentWave === 1);

    const wave2 = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const t = window.__NEON.scene.getScene('UI').bountyText;
        return {
            titles: CONFIG.BOUNTIES.map((b) => b.title),
            title: g.bounty && g.bounty.title,
            text: t && t.active ? t.text : null,
            depth: t && t.depth,
            sf: t && t.scrollFactorX,
            interactive: !!(t && t.input),
            paused: g.isRunPaused(),
        };
    });
    expect(wave2.titles).toContain(wave2.title);
    expect(wave2.text).toBe(`BOUNTY: ${wave2.title}`);
    expect(wave2.depth).toBe(940);
    expect(wave2.sf).toBe(0);
    expect(wave2.interactive).toBe(false);
    expect(wave2.paused).toBe(false);

    // Force DEFLECTOR and land two parries: +25 run shards, banner swaps.
    const paid = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        g.startBounty(1);
        g.bounty = { ...g.bounty, id: 'deflector', title: 'DEFLECTOR', goal: 2, progress: 0 };
        const before = g.runShards;
        g.bountyEvent('parry');
        g.bountyEvent('parry');
        return { gained: g.runShards - before, done: g.bounty.done };
    });
    expect(paid.gained).toBe(25);
    expect(paid.done).toBe(true);
    await nextFrame(page);
    expect(await page.evaluate(() => window.__NEON.scene.getScene('UI').bountyText.text)).toBe('BOUNTY COMPLETE!');
    // Gone again after 1.2 s.
    await page.waitForFunction(() => window.__NEON.scene.getScene('UI').bountyText === null, null, { timeout: 3_000 });
    expect(errors).toEqual([]);
});
