// Phase I: Dr. Vance, the wave 30 final boss (VanceBoss).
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

// Clears the current wave silently and spawns wave 30 (index 29) directly.
async function forceVance(page) {
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        for (const e of g.enemies) {
            e.dead = true;
            e.cleanup();
            if (e.skin) {
                e.skin.destroy();
                g.skins = g.skins.filter((s) => s !== e.skin);
            }
            if (e.aura) e.aura.destroy();
        }
        g.enemies = [];
        g.boss = null;
        for (const b of g.bullets) b.destroy();
        g.bullets = [];
        g.currentWave = 29;
        g.spawnWave(29);
    });
    await page.waitForFunction(
        () => { const g = window.__NEON.scene.getScene('Game'); return !!g.boss && g.waveState === 'active'; },
        null,
        { timeout: 5_000 }
    );
    // W30 brings boss minions (src/waves.js BOSS_MINION_CAPS); a gunner's shot would land in
    // the volley count. These tests are about Vance alone.
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').minionCap = 0; });
}

test('wave 30 spawns a grounded VanceBoss labelled DR. VANCE with a cyan boss bar', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await forceVance(page);
    await page.waitForTimeout(300); // let it land
    const s = await page.evaluate(async () => {
        const { VanceBoss, BossEnemy, PhantomEnemy } = await import('/src/enemy.js');
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const ui = window.__NEON.scene.getScene('UI');
        const b = g.boss;
        return {
            vance: b instanceof VanceBoss,
            boss: b instanceof BossEnemy,
            phantom: b instanceof PhantomEnemy,
            kind: b.kind, name: b.name, hp: b.maxHp, hovers: b.hovers,
            bar: ui.bossName.text, barVisible: ui.bossBarFill.visible, barColor: ui.bossBarFill.fillColor,
            tint: CONFIG.VANCE_TINT,
            bottom: b.sprite.y + b.height / 2, ground: CONFIG.GROUND_TOP,
            theme: g.arena.theme.name,
        };
    });
    expect(s).toMatchObject({
        vance: true, boss: true, phantom: false, kind: 'vance', name: 'DR. VANCE', hp: 140, hovers: false,
        bar: 'DR. VANCE', barVisible: true, theme: 'CONTROL ROOM',
    });
    expect(s.barColor).toBe(s.tint);
    expect(s.bottom).toBeLessThanOrEqual(s.ground + 0.5);
    expect(errors).toEqual([]);
});

test('Vance cycles lunge -> volley, enrages once below 50% HP, then lunge -> volley -> teleport', async ({ page }) => {
    test.setTimeout(45_000);
    const errors = trackErrors(page);
    await startGameplay(page);
    await forceVance(page);
    await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        window.__shots = [];
        const push = g.bullets.push.bind(g.bullets);
        g.bullets.push = (...b) => { window.__shots.push(...b.map((x) => x.fromBoss)); return push(...b); };
    });

    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss.actionLog.length >= 2, null, { timeout: 15_000 });
    const p1 = await page.evaluate(() => ({
        log: window.__NEON.scene.getScene('Game').boss.actionLog.slice(0, 2),
        shots: window.__shots.slice(),
    }));
    expect(p1.log).toEqual(['lunge', 'volley']);
    expect(p1.shots.length).toBe(5);
    expect(p1.shots.every(Boolean)).toBe(true); // parryable boss shots

    // Drop him to half HP: he enrages (invulnerable roar), the bar turns red.
    const enrage = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const b = window.__NEON.scene.getScene('Game').boss;
        b.invincibleUntil = 0;
        const res = b.takeHit(b.sprite.x, 1, b.maxHp / 2);
        b.invincibleUntil = 0;
        const during = b.takeHit(b.sprite.x, 1, 5);
        return {
            res, during, state: b.state, enraged: b.enraged, hp: b.hp,
            bar: window.__NEON.scene.getScene('UI').bossBarFill.fillColor, red: CONFIG.VANCE_ENRAGE_TINT,
            logLen: b.actionLog.length,
        };
    });
    expect(enrage).toMatchObject({ res: 'hit', during: null, state: 'enrage', enraged: true, hp: 70 });
    expect(enrage.bar).toBe(enrage.red);

    await page.waitForFunction(
        (n) => window.__NEON.scene.getScene('Game').boss.actionLog.length >= n + 3,
        enrage.logLen,
        { timeout: 20_000 }
    );
    const p2 = await page.evaluate((n) => window.__NEON.scene.getScene('Game').boss.actionLog.slice(n - 1, n + 3), enrage.logLen);
    expect(p2).toEqual(['enrage', 'lunge', 'volley', 'teleport']);
    expect(errors).toEqual([]);
});

test('a cut during the lunge parries it: Vance staggers', async ({ page }) => {
    await startGameplay(page);
    await forceVance(page);
    const s = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const b = g.boss;
        b.performAction(g.player); // first action of the cycle is the lunge
        const lunging = b.state;
        b.invincibleUntil = 0;
        const res = b.takeHit(g.player.sprite.x, 1, 1);
        return { lunging, res, state: b.state, vx: b.sprite.body.velocity.x };
    });
    expect(s).toEqual({ lunging: 'lunge', res: 'hit', state: 'stagger', vx: 0 });
});

test('Vance stays inside [100, WORLD_WIDTH - 100] and never sinks below the floor', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await forceVance(page);

    const tp = await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        const b = g.boss;
        const out = [];
        for (const c of [{ x: 60, facing: 1 }, { x: 2340, facing: -1 }, { x: 1200, facing: 1 }, { x: 1200, facing: -1 }]) {
            p.sprite.body.reset(c.x, CONFIG.GROUND_TOP - CONFIG.PLAYER_HEIGHT / 2);
            p.facing = c.facing;
            const r = b.teleportBehind(p);
            out.push({ x: r.x, bottom: b.sprite.y + b.height / 2 });
        }
        // Dragged outside the arena and under the floor: the clamp pulls him back.
        b.sprite.body.reset(10, CONFIG.GROUND_TOP + 200);
        b.clampToArena();
        const clamped = { x: b.sprite.x, bottom: b.sprite.y + b.height / 2 };
        return { out, clamped, max: CONFIG.WORLD_WIDTH - 100, ground: CONFIG.GROUND_TOP };
    });
    for (const r of tp.out) {
        expect(r.x).toBeGreaterThanOrEqual(100);
        expect(r.x).toBeLessThanOrEqual(tp.max);
        expect(r.bottom).toBeLessThanOrEqual(tp.ground);
    }
    expect(tp.out[0].x).toBe(100);
    expect(tp.out[1].x).toBe(tp.max);
    expect(tp.clamped.x).toBe(100);
    expect(tp.clamped.bottom).toBeLessThanOrEqual(tp.ground + 0.5);

    // A lunge toward the left wall stops at the margin.
    await page.evaluate(async () => {
        const { CONFIG } = await import('/src/config.js');
        const g = window.__NEON.scene.getScene('Game');
        const b = g.boss;
        g.player.sprite.body.reset(140, CONFIG.GROUND_TOP - CONFIG.PLAYER_HEIGHT / 2);
        b.sprite.body.reset(420, CONFIG.GROUND_TOP - b.height / 2 - 1);
        b.state = 'lunge';
        b.stateTimer = 2000;
        b.lungeDir = -1;
        window.__minX = Infinity;
        window.__maxBottom = 0;
        const tick = () => {
            if (b.dead) return;
            window.__minX = Math.min(window.__minX, b.sprite.x);
            window.__maxBottom = Math.max(window.__maxBottom, b.sprite.y + b.height / 2);
            requestAnimationFrame(tick);
        };
        tick();
    });
    await page.waitForFunction(() => window.__NEON.scene.getScene('Game').boss.state !== 'lunge', null, { timeout: 5_000 });
    await page.waitForTimeout(200);
    const lunge = await page.evaluate(() => ({ minX: window.__minX, maxBottom: window.__maxBottom }));
    expect(lunge.minX).toBeGreaterThanOrEqual(100 - 0.5);
    expect(lunge.maxBottom).toBeLessThanOrEqual(tp.ground + 0.5);
    expect(errors).toEqual([]);
});

test('defeating Vance on wave 30 dispatches boss:defeated, marks the True Ending hook and ends the run', async ({ page }) => {
    const errors = trackErrors(page);
    await startGameplay(page);
    await forceVance(page);

    const s = await page.evaluate(async () => {
        const { CONFIG, Storage } = await import('/src/config.js');
        const { VANCE_DEFEAT } = await import('/src/story.js');
        const g = window.__NEON.scene.getScene('Game');
        const keysBefore = Object.keys(localStorage);
        const calls = [];
        const hadHelper = typeof Storage.setTrueEnding === 'function';
        const original = Storage.setTrueEnding;
        Storage.setTrueEnding = (v) => { calls.push(v); return original ? original.call(Storage, v) : true; };
        let windowDetail = null;
        let sceneDetail = null;
        window.addEventListener('boss:defeated', (e) => { windowDetail = e.detail; }, { once: true });
        g.events.once('boss:defeated', (d) => { sceneDetail = d; });

        const b = g.boss;
        b.invincibleUntil = 0;
        const res = b.takeHit(b.sprite.x, 1, b.hp);
        if (res === 'kill') g.registerKill(b);
        await new Promise((r) => setTimeout(r, 150));
        const ui = window.__NEON.scene.getScene('UI');
        return {
            res, windowDetail, sceneDetail, calls, hadHelper,
            victory: g.victory, vanceDefeated: g.vanceDefeated,
            dialogue: ui.dialogueVisible, firstLine: VANCE_DEFEAT.lines[0].text,
            line: ui.fullText ?? ui.currentText ?? null,
            newKeys: Object.keys(localStorage).filter((k) => !keysBefore.includes(k)),
            allowed: Object.values(CONFIG.STORAGE_KEYS),
        };
    });
    expect(s.res).toBe('kill');
    expect(s.windowDetail).toEqual({ boss: 'vance', wave: 30, heat: 0 });
    expect(s.sceneDetail).toEqual(s.windowDetail);
    expect(s.calls).toEqual([true]);
    expect(s.victory).toBe(true);
    expect(s.vanceDefeated).toBe(true);
    expect(s.dialogue).toBe(true);
    for (const k of s.newKeys) expect(s.allowed).toContain(k);

    // Advance the defeat lines and the vault twist; the end card follows.
    for (let i = 0; i < 60; i++) {
        const visible = await page.evaluate(() => window.__NEON.scene.getScene('UI').dialogueVisible);
        if (!visible) break;
        await page.keyboard.press('Space');
        await page.waitForTimeout(110);
    }
    await page.waitForTimeout(250);
    const end = await page.evaluate(() => ({
        dialogue: window.__NEON.scene.getScene('UI').dialogueVisible,
        victory: window.__NEON.scene.getScene('Game').victory,
    }));
    expect(end).toEqual({ dialogue: false, victory: true });
    expect(errors).toEqual([]);
});
