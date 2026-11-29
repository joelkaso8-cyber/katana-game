// Neon Sovereign Phase 5 (POLISH): __perftest (restart leaks + 100-enemy burst), settings,
// touch controls, the synthwave scheduler, HUD layout without overlaps, and a production
// build that contains none of the dev hooks.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

async function boot(page, mode = 'feeltest', url = '/') {
    await page.goto(url);
    await page.waitForFunction(() => !!window.__sov);
    await page.evaluate((m) => window.__sov.start(m), mode);
}

test('__perftest: 10 restarts leak nothing; a 100-enemy burst fits the frame budget', async ({ page }) => {
    test.setTimeout(60_000);
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('/');
    await page.waitForFunction(() => typeof window.__perftest === 'function');
    const verdict = await page.evaluate(() => window.__perftest());
    const info = await page.evaluate(() => window.__perf);
    test.info().annotations.push({ type: 'perf', description: JSON.stringify(info.perf) });
    expect(verdict, JSON.stringify(info)).toBe('PASS');
    expect(errors).toEqual([]);
});

test('settings persist under neon_sovereign_v1_settings and drive shake, hitstop and slow-mo', async ({ page }) => {
    await boot(page);
    const r = await page.evaluate(() => {
        const s = window.__NEON.registry.get('sovSettings');
        s.set('shake', 'Off');
        s.set('hitstop', 'Off');
        s.set('slowmo', 'Deep');
        const g = window.__sov.game();
        const hs = g.juice.hitstop(45, 'x');
        g.juice.shake(1, 0, 10);
        g.juice.energy = 1;
        g.events.emit('input:slowmoDown');
        return { hs, kick: g.juice.kick.x, scale: g.fsm.timeScale, saved: JSON.parse(localStorage.getItem('neon_sovereign_v1_settings')), bad: s.set('shake', 'Ultra') };
    });
    expect(r.hs).toBe(false);
    expect(r.kick).toBe(0);
    expect(r.scale).toBe(0.25);
    expect(r.saved).toMatchObject({ shake: 'Off', hitstop: 'Off', slowmo: 'Deep', touch: 'Auto', flashing: 'On' });
    expect(r.bad).toBe(false);
});

test('Sovereign menu settings panel cycles a value with a key', async ({ page }) => {
    await boot(page);
    await page.evaluate(() => {
        for (const s of window.__NEON.scene.getScenes(true)) window.__NEON.scene.stop(s.scene.key);
        window.__NEON.scene.start('SovMenu');
    });
    await page.waitForFunction(() => window.__NEON.scene.isActive('SovMenu'));
    await page.keyboard.press('s');
    await page.keyboard.press('1');
    const v = await page.evaluate(() => window.__NEON.registry.get('sovSettings').get('shake'));
    expect(v).toBe('High');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__NEON.scene.getScene('SovMenu').panel)).toBeNull();
});

test('touch: ?touch=1 shows the stick and buttons; the stick moves the player, SLASH slashes', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await boot(page, 'feeltest', '/?touch=1');
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const hud = window.__NEON.scene.getScene('SovHud');
        const tc = hud.touch;
        const x0 = g.player.x;
        tc.onDown({ id: 1, x: 200, y: 500 });
        tc.onMove({ id: 1, x: 280, y: 500 });
        await new Promise((res) => setTimeout(res, 300));
        const moved = g.player.x - x0;
        tc.onUp({ id: 1 });
        const ready = g.player.slashReadyAt;
        const slash = tc.buttons.find((b) => b.id === 'attack');
        tc.onDown({ id: 2, x: slash.x, y: slash.y });
        tc.onUp({ id: 2 });
        await new Promise((res) => setTimeout(res, 50));
        return { active: !!g.input_.touch && g.input_.touch.active, moved, slashed: g.player.slashReadyAt > ready, hint: hud.hint.visible, buttons: tc.buttons.map((b) => b.id) };
    });
    expect(r.active).toBe(true);
    expect(r.moved).toBeGreaterThan(30);
    expect(r.slashed).toBe(true);
    expect(r.hint).toBe(false);
    expect(r.buttons).toEqual(expect.arrayContaining(['attack', 'dash', 'parry', 'slowmo']));
});

test('desktop keeps touch controls off', async ({ page }) => {
    await boot(page);
    expect(await page.evaluate(() => !!window.__NEON.scene.getScene('SovHud').touch)).toBe(false);
});

test('music: starts after a gesture, low-pass + heartbeat in slow-mo, intensity follows rank', async ({ page }) => {
    await boot(page);
    await page.keyboard.press('m'); // a gesture: unlocks Web Audio
    await page.keyboard.press('m');
    await page.waitForFunction(() => !!window.__sov.game().audioSys.music, null, { timeout: 5000 });
    const r = await page.evaluate(async () => {
        const g = window.__sov.game();
        const a = g.audioSys;
        const stepsBefore = a.music.step;
        await new Promise((res) => setTimeout(res, 400));
        g.juice.energy = 1;
        g.events.emit('input:slowmoDown');
        const slow = a.music.slow;
        await new Promise((res) => setTimeout(res, 300));
        const cutoff = a.music.lp.frequency.value;
        const beat = a.music.beatAt > 0;
        for (let i = 0; i < 40; i++) g.combo.addKill(g.simNow);
        g.combo.update(g.simNow, 0.016);
        await new Promise((res) => setTimeout(res, 50));
        return { advanced: a.music.step !== stepsBefore, slow, cutoff, beat, intensity: a.music.intensity };
    });
    expect(r.advanced).toBe(true);
    expect(r.slow).toBe(true);
    expect(r.cutoff).toBeLessThan(5000);
    expect(r.beat).toBe(true);
    expect(r.intensity).toBeGreaterThanOrEqual(3);
});

test('HUD clarity: no two HUD elements overlap, boss bar and curse timer included (desktop and touch)', async ({ page }) => {
    for (const url of ['/', '/?touch=1']) {
        await boot(page, 'bosstest', url);
        await page.waitForFunction(() => window.__sov.game().state === 'BOSS_INTRO');
        await page.waitForTimeout(2600);
        const boxes = await page.evaluate(async () => {
            const { PERKS } = await import('/src/data/perks.js');
            const g = window.__sov.game();
            g.player.godMode = true;
            for (const p of PERKS.slice(0, 12)) g.perks.take({ kind: 'perk', perk: p });
            for (let i = 0; i < 40; i++) g.combo.addKill(g.simNow);
            g.shrines.curse = { id: 'haste', name: 'HASTE HEX', left: 20000 };
            await new Promise((res) => setTimeout(res, 300));
            const hud = window.__NEON.scene.getScene('SovHud');
            hud.closeOverlay();
            const out = [];
            for (const [k, t] of Object.entries(hud.t)) {
                if (!t.text) continue;
                const b = t.getBounds();
                out.push({ k, x: b.x, y: b.y, w: b.width, h: b.height });
            }
            out.push({ k: 'hpbar', x: 16, y: 16, w: 260, h: 16 }, { k: 'slowbar', x: 16, y: 38, w: 260, h: 10 },
                { k: 'dash', x: 16, y: 54, w: 60, h: 16 }, { k: 'bossbar', x: 360, y: 80, w: 560, h: 18 },
                { k: 'ability', x: 288, y: 16, w: 36, h: 36 });
            if (hud.touch) for (const b of hud.touch.buttons) out.push({ k: `btn-${b.id}`, x: b.x - b.r, y: b.y - b.r, w: b.r * 2, h: b.r * 2 });
            return out;
        });
        const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        const overlaps = [];
        for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (hit(boxes[i], boxes[j]) && !['hp/hpbar', 'abil/ability'].includes(`${boxes[i].k}/${boxes[j].k}`)) overlaps.push(`${boxes[i].k}/${boxes[j].k}`);
        expect(overlaps, url).toEqual([]);
        for (const b of boxes) {
            expect(b.x, b.k).toBeGreaterThanOrEqual(0);
            expect(b.x + b.w, b.k).toBeLessThanOrEqual(1280);
            expect(b.y + b.h, b.k).toBeLessThanOrEqual(720);
        }
    }
});

test('production build: no dev hooks, no console.log, relative base', () => {
    const out = path.join(ROOT, 'test-results', 'sov-build');
    rmSync(out, { recursive: true, force: true });
    const r = spawnSync(process.execPath, [path.join(ROOT, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', out, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, encoding: 'utf8' });
    expect(r.status, r.stderr).toBe(0);
    const js = readdirSync(path.join(out, 'assets')).filter((f) => f.endsWith('.js') && !f.startsWith('phaser'))
        .map((f) => readFileSync(path.join(out, 'assets', f), 'utf8')).join('\n');
    for (const hook of ['__feeltest', '__bosstest', '__perftest', '__sov', 'DevTests']) expect(js.includes(hook), hook).toBe(false);
    expect(/console\.log\(/.test(js)).toBe(false);
    expect(js).toContain('neon_sovereign_v1_meta');
    rmSync(out, { recursive: true, force: true });
});
