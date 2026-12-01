// Order S guards: slow-mo and the FOCUS meter are gone for good. E is unbound,
// no input slows time, no FOCUS element is drawn or in the DOM, and the removed
// perks exist only in the v3 refund manifest.
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { ABILITIES, ABILITY_ORDER } from '../src/data/abilities.js';
import { CHARACTERS } from '../src/data/characters.js';
import { SHOP_UPGRADES } from '../src/data/shop.js';
import { PERKS } from '../src/perks.js';
import { SKILLS } from '../src/skills.js';
import { UPGRADES } from '../src/upgrades.js';
import { TOUCH_BUTTONS, emptyTouchState } from '../src/touch.js';
import { emptyPadState } from '../src/gamepad.js';
import { CONFIG } from '../src/config.js';

const MANIFEST = JSON.parse(readFileSync(new URL('../data/migrations/removed-perks-for-v3.json', import.meta.url), 'utf8'));

test('registries: no slow-mo ability, perk, skill, shop item, upgrade, input or bounty is left', () => {
    expect(ABILITY_ORDER).not.toContain('CHRONO_SHIFT');
    expect(Object.values(ABILITIES).map((a) => a.effectType)).not.toContain('chronoShift');
    for (const c of Object.values(CHARACTERS)) expect(ABILITIES[c.startingAbilityId], c.id).toBeTruthy();
    expect(CHARACTERS.CYBER_NINJA.startingAbilityId).toBe('DEFLECT');
    expect(TOUCH_BUTTONS.map((b) => b.id)).not.toContain('slowmo');
    expect(emptyTouchState()).not.toHaveProperty('slowmo');
    expect(emptyPadState()).not.toHaveProperty('slowmo');
    expect(CONFIG.BOUNTIES.map((b) => b.id)).not.toContain('chronoMaster');
    for (const key of ['WORLD_TIMESCALE', 'PLAYER_SLOWMO_FACTOR', 'SLOWMO_DRAIN', 'SLOWMO_RECHARGE', 'UPGRADE_SLOWMO_PER_LEVEL']) {
        expect(CONFIG, key).not.toHaveProperty(key);
    }
    // Every removed item is in the manifest and nowhere else.
    const live = new Set([...PERKS, ...SKILLS, ...SHOP_UPGRADES, ...UPGRADES].map((x) => x.id));
    expect(MANIFEST.perks).toEqual(['slowmoCapacity', 'chronosSiphon', 'chronosOverflow', 'focus']);
    for (const id of MANIFEST.perks) {
        expect(live.has(id), id).toBe(false);
        expect(MANIFEST.refundPerPerk[id], id).toBeTruthy();
    }
});

test('refund manifest: SLOW-MO CAPACITY refunds 75 per owned level; run-only items refund nothing', () => {
    const cap = MANIFEST.refundPerPerk.slowmoCapacity;
    expect(cap).toMatchObject({ persisted: true, storageKey: 'neon_katana_upg_slowmo', currency: 'shards', maxLevel: 5 });
    expect(cap.costPerLevel).toEqual([75, 75, 75, 75, 75]);
    for (let lv = 0; lv <= 5; lv++) expect(cap.refundByOwned[String(lv)]).toBe(75 * lv);
    for (const id of ['chronosSiphon', 'chronosOverflow']) {
        expect(MANIFEST.refundPerPerk[id]).toMatchObject({ persisted: false, binary: true, refundByOwned: { 0: 0, 1: 0 } });
    }
    expect(MANIFEST.refundPerPerk.focus.persisted).toBe(false);
});

const SAVE = JSON.stringify({
    schemaVersion: 2, trueEndingUnlocked: false,
    achievements: {
        parryMaster: { unlocked: false, progress: 0 }, chronosGod: { unlocked: false },
        shardHoarder: { unlocked: false, progress: 0 }, trueEnding: { unlocked: false },
    },
    lifetime: { totalParries: 0, peakShards: 0 },
    selectedBiome: 'NEON_ROOFTOPS',
});

test('in a run: E is unbound and holding it changes nothing; no FOCUS bar, no FOCUS in the DOM', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.addInitScript((v) => {
        if (sessionStorage.getItem('__seeded')) return;
        sessionStorage.setItem('__seeded', '1');
        for (const [k, val] of Object.entries(v)) localStorage.setItem(k, val);
    }, { neon_katana_intro_seen: '1', neon_katana_schema_version: '2', neon_katana_save_v2: SAVE });
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.getScene('Game')?.waveState === 'active', null, { timeout: 15_000 });
    await page.evaluate(() => { window.__NEON.scene.getScene('Game').player.invincibleUntil = Infinity; });

    const bound = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        const p = g.player;
        return {
            playerE: 'E' in p.keys,
            sceneE: Object.keys(g.input.keyboard.keys.filter(Boolean).reduce((o, k) => ({ ...o, [k.keyCode]: 1 }), {})).includes('69'),
            slowmoHeld: typeof p.slowmoHeld,
            tc: ['slowmoActive', 'slowmoEnergy', 'maxEnergy', 'getPlayerVelocityBoost'].filter((k) => k in g.timeController),
            chrono: 'chrono' in g,
        };
    });
    expect(bound).toEqual({ playerE: false, sceneE: false, slowmoHeld: 'undefined', tc: [], chrono: false });

    await page.keyboard.down('e');
    await page.waitForTimeout(400);
    const held = await page.evaluate(() => {
        const g = window.__NEON.scene.getScene('Game');
        return { world: g.physics.world.timeScale, tweens: g.tweens.timeScale, anims: g.player.skin.sprite.anims.timeScale };
    });
    await page.keyboard.up('e');
    expect(held).toEqual({ world: 1, tweens: 1, anims: 1 });

    const focus = await page.evaluate(() => {
        const ui = window.__NEON.scene.getScene('UI');
        const texts = ui.children.list.filter((o) => typeof o.text === 'string').map((o) => o.text);
        return {
            label: texts.filter((t) => /\bFOCUS\b/.test(t)),
            hint: texts.filter((t) => /slow-?mo/i.test(t)),
            fill: 'focusFill' in ui,
            dom: document.querySelectorAll('[id*="focus" i], [class*="focus" i]').length,
            domText: /\bFOCUS\b|slow-?mo/i.test(document.body.innerText),
        };
    });
    expect(focus).toEqual({ label: [], hint: [], fill: false, dom: 0, domText: false });
    expect(errors).toEqual([]);
});

test('menu and Guide: no slow-mo control or SLOW-MO CAPACITY row', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false, configurable: true }));
    await page.addInitScript(() => localStorage.setItem('neon_katana_intro_seen', '1'));
    await page.goto('/');
    await page.waitForFunction(() => window.__NEON?.scene?.isActive('MenuScene') && !!window.__NEON.scene.getScene('MenuScene').startBtn);
    const texts = await page.evaluate(() => {
        const m = window.__NEON.scene.getScene('MenuScene');
        m.openGuide?.();
        const all = [];
        const walk = (list) => { for (const o of list) { if (typeof o.text === 'string') all.push(o.text); if (o.list) walk(o.list); } };
        walk(m.children.list);
        return all;
    });
    expect(texts).toContain('Slash · parry'); // the Guide's controls list was built and walked
    expect(texts).toContain('MAX HP');
    expect(texts.filter((t) => /slow-?mo|focus/i.test(t))).toEqual([]);
});
