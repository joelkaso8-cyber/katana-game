// Loadout Select (Phase 2): four panels (CHARACTER / WEAPON / ABILITY / BIOME)
// between the menu's START MISSION and the run. Cyber Arena layout: the four sit in
// neon quadrants like the reference board: MAPS top left, CHARACTERS top right,
// SPELLS & ABILITIES bottom left, WEAPONS bottom right. `columns` and the focus
// order stay in LOADOUT_SLOTS order (1 character, 2 weapon, 3 ability, 4 biome). Every option, name, stat bar and
// trait line is read from the src/data registries, so the screen can't drift from
// the data. DEPLOY saves the picks (src/loadout.js) and starts the Game with the
// resolved RunConfig.
//
// Controls  keyboard: ← → cycle the focused column, ↑ ↓ / TAB / 1-4 pick a column,
//                     R randomize, U buy a locked pick with Shards, C Chip Lab, SPACE / ENTER deploy,
//                     ESC back to the menu, M mute
//           controller: D-pad ← → cycle, ↑ ↓ column, A deploy, X randomize, Y Chip Lab, B back
//           mouse / touch: ◀ ▶ arrows, a column to focus it, RANDOMIZE, DEPLOY, BACK
import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { addBackdrop, preloadSprites, createAnimations, heroPreview } from '../sprites.js';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { CHARACTERS as CHARACTER_DATA } from '../data/characters.js';
import { WEAPONS } from '../data/weapons.js';
import { ABILITIES } from '../data/abilities.js';
import { MAPS, BIOME_OPTIONS } from '../data/maps.js';
import { WAVE_COUNT, W10_WARDEN_WAVE, BOSS_WAVES } from '../waves.js';
import { unlockLabel, buyUnlock, getShards } from '../save.js';
import { drawAbilityIcon } from './ui.js';
import { addBloom, addGlow } from '../vfx/glow.js';
import { startNewRun } from '../runState.js';
import {
    LOADOUT_SLOTS, loadoutOptions, availability, getLoadout, saveLoadout, randomLoadout, resolveRunConfig,
} from '../loadout.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const CX = CONFIG.ARENA_WIDTH / 2;
const BAR_W = 150;
const BAR_H = 7;
const MAX_BARS = 6;
const ACCENT = 0x00f0ff;
const PINK = 0xff007f;
const FRAME = 0xff9a3c;          // the orange tech frame round the board
const BASE = 0x0a0b14;           // base dark
const LOCKED = 0x5a6272;
// Loadout slot -> save v3 unlock kind (abilities are never locked).
const UNLOCK_KIND = { character: 'characters', weapon: 'weapons', biome: 'stages' };
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
// Touch targets: 88 game px = 46 CSS px on the smallest phone in landscape (667 px
// wide, FIT scale 0.52), so arrows and buttons meet the 44 px minimum. Only the hit
// area grows; what is drawn stays the same size.
const TOUCH = 88;
/** A w x h hit rectangle centred on an object of size objW x objH (local coordinates). */
const touchBox = (objW, objH, w, h) => new Phaser.Geom.Rectangle((objW - w) / 2, (objH - h) / 2, w, h);

// Quadrants: 2 x 2 between the title row and the buttons.
const Q_MARGIN = 24;
const Q_GAP = 16;
const Q_TOP = 56;
const Q_W = (CONFIG.ARENA_WIDTH - Q_MARGIN * 2 - Q_GAP) / 2;   // 608
const Q_H = 270;
const PREVIEW = { x: 324, y: 40, w: 268, h: 104 };              // inside a quadrant
// slot -> [column, row] and its neon colour (MAPS / CHARACTERS / ABILITIES / WEAPONS).
const QUADRANT = { biome: [0, 0], character: [1, 0], ability: [0, 1], weapon: [1, 1] };
const NEON = { biome: ACCENT, character: PINK, ability: ACCENT, weapon: PINK };
const quadRect = (slot) => {
    const [c, r] = QUADRANT[slot];
    return { x: Q_MARGIN + c * (Q_W + Q_GAP), y: Q_TOP + r * (Q_H + Q_GAP), w: Q_W, h: Q_H };
};

const TITLES = { character: 'CHARACTER', weapon: 'WEAPON', ability: 'ABILITY', biome: 'BIOME' };
const HEADINGS = { character: 'CHARACTERS', weapon: 'WEAPONS', ability: 'SPELLS & ABILITIES', biome: 'MAPS' };

// ---------------------------------------------------------------- registry views
// Each slot's preview: name, subtitle, accent colour, stat bars [{ label, value, text }],
// and trait lines. Bars are normalised against the largest value of that stat in its
// registry, so adding an entry rescales them automatically.

const maxOf = (list, fn) => Math.max(...list.map(fn));

function characterView(id) {
    const c = CHARACTER_DATA[id];
    const all = Object.values(CHARACTER_DATA);
    const s = c.stats;
    const bar = (label, fn, text) => ({ label, value: fn(c) / maxOf(all, fn), text });
    return {
        name: c.name, subtitle: c.subtitle, color: c.silhouette.colors[0],
        bars: [
            bar('HP', (x) => x.stats.hp, `x${s.hp}`),
            bar('SPEED', (x) => x.stats.speed, `x${s.speed}`),
            bar('DASH', (x) => 1 / x.stats.dashCooldown, `CD x${s.dashCooldown}`),
            // Jump height ~ jumpPower² / gravity; the text shows the gravity (heavy or floaty).
            bar('JUMP', (x) => (x.stats.jumpPower ** 2) / x.stats.gravity, `g x${s.gravity}`),
            bar('AIR', (x) => x.stats.airControl, `x${s.airControl}`),
            bar('REACH', (x) => x.stats.reach, `x${s.reach}`),
        ],
        lines: [`${c.passive.name}`, c.passive.description, '', c.blurb],
    };
}

function weaponView(id) {
    const w = WEAPONS[id];
    const all = Object.values(WEAPONS);
    const parry = (x) => Math.max(...x.comboChain.map((st) => st.parryWindowMs));
    const bar = (label, fn, text) => ({ label, value: fn(w) / maxOf(all, fn), text });
    return {
        name: w.name, subtitle: `${w.comboChain.length}-HIT CHAIN`, color: w.trail.color,
        bars: [
            bar('DAMAGE', (x) => x.damage, `x${x2(w.damage)}`),
            bar('REACH', (x) => Math.max(...x.comboChain.map((st) => st.hitbox.w)), `${Math.max(...w.comboChain.map((st) => st.hitbox.w))} px`),
            bar('SPEED', (x) => x.swingSpeed / x.cooldown, `x${x2(w.swingSpeed / w.cooldown)}`),
            bar('KNOCK', (x) => Math.max(...x.comboChain.map((st) => st.knockback)), `${Math.max(...w.comboChain.map((st) => st.knockback))}`),
            bar('PARRY', parry, `${parry(w)} ms`),
        ],
        lines: [w.special.trait.replace(/([A-Z])/g, ' $1').toUpperCase(), w.special.description, '', w.blurb],
    };
}

function abilityView(id) {
    const a = ABILITIES[id];
    const all = Object.values(ABILITIES);
    const p = a.params;
    const bars = [{ label: 'RECHARGE', value: (1 / a.cooldownSec) / maxOf(all, (x) => 1 / x.cooldownSec), text: `${a.cooldownSec} s` }];
    // Parameters this ability has become bars, scaled against the others that have them.
    for (const [key, label] of [['durationMs', 'DURATION'], ['radius', 'RADIUS'], ['maxRadius', 'RADIUS'], ['searchRange', 'RANGE']]) {
        if (typeof p[key] !== 'number') continue;
        const peers = all.map((x) => x.params[key]).filter((v) => typeof v === 'number');
        bars.push({ label, value: p[key] / Math.max(...peers), text: key.endsWith('Ms') ? `${p[key] / 1000} s` : `${p[key]} px` });
    }
    return {
        name: a.name, subtitle: a.effectType.toUpperCase(), color: a.icon.color,
        bars,
        lines: [a.description, '', 'Q  ·  controller Y  ·  touch ABILITY'],
    };
}

function biomeView(id) {
    const o = BIOME_OPTIONS.find((x) => x.id === id);
    if (o.mode === 'campaign') {
        return { name: o.name, subtitle: 'STORY RUN', color: ACCENT, bars: [], lines: [o.description, '', `${CONFIG.WAVES.length} waves  ·  six districts`] };
    }
    if (o.mode === 'endless') {
        return {
            name: o.name, subtitle: 'ROTATION', color: 0xffdd66, bars: [],
            lines: [o.description, '', ...o.rotation.map((m, i) => `${i + 1}. ${MAPS[m].name}`), '', `Swap every ${o.swapEveryWaves} waves`],
        };
    }
    const m = MAPS[o.mapId];
    const all = Object.values(MAPS);
    return {
        name: m.name, subtitle: `WARDEN: ${m.biomeWarden.name}`, color: m.palette.accent,
        bars: [{ label: 'GRAVITY', value: m.atmosphere.gravityScale / maxOf(all, (x) => x.atmosphere.gravityScale), text: `x${m.atmosphere.gravityScale}` }],
        lines: [m.description, '', `Hazards: ${m.hazards.map((h) => h.type.replace(/([A-Z])/g, ' $1').toLowerCase()).join(', ')}`,
            `${WAVE_COUNT} waves  ·  Warden on ${W10_WARDEN_WAVE}  ·  bosses on ${BOSS_WAVES.join('/')}`],
    };
}

const x2 = (n) => Math.round(n * 100) / 100;
const VIEWS = { character: characterView, weapon: weaponView, ability: abilityView, biome: biomeView };

export class LoadoutScene extends Phaser.Scene {
    constructor() {
        super({ key: 'Loadout' });
    }

    preload() {
        // Same keys as the menu and the Game (already-loaded ones are skipped).
        preloadSprites(this);
    }

    create() {
        createAnimations(this);
        this.options = loadoutOptions();
        this.avail = availability();
        this.selection = getLoadout();
        this.focus = 0;
        this.deploying = false;
        // The press that opened this screen (and a Phaser key replay) must not act here.
        this.armedAt = performance.now() + CONFIG.ARMORY_CLOSE_LOCK_MS;
        const ptr = this.input.activePointer;
        this.pointerHeld = !!(ptr && ptr.isDown);

        this.cameras.main.setBackgroundColor(BASE);
        addBackdrop(this);
        this.add.rectangle(CX, CONFIG.ARENA_HEIGHT / 2, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, BASE, 0.82);
        this.drawBoardFrame();
        // Text gets its glow from the camera bloom only: a preFX glow on top smears it.
        this.titleText = this.add.text(CX, 28, 'LOADOUT', { ...MONO, fontSize: '26px', fontStyle: 'bold', color: hex(ACCENT) }).setOrigin(0.5);

        this.columns = LOADOUT_SLOTS.map((slot, i) => this.buildColumn(slot, i));
        this.buildPreviews();
        this.message = this.add.text(CX, Q_TOP + Q_H * 2 + Q_GAP + 14, '', { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5);
        this.randomBtn = this.button(CX - 170, 660, 230, 'RANDOMIZE  [R]', 0xffe600, () => this.randomize());
        this.deployBtn = this.button(CX + 170, 660, 230, 'DEPLOY  [ENTER]', 0x00ff66, () => this.deploy());
        this.backBtn = this.button(110, 660, 150, 'BACK  [ESC]', 0x8899aa, () => this.back());
        this.chipLabBtn = this.button(CONFIG.ARENA_WIDTH - 110, 660, 170, 'CHIP LAB  [C]', 0x7df9ff, () => this.openChipLab());
        this.add.text(CX, 702, '← → change   ·   ↑ ↓ / TAB / 1-4 panel   ·   U buy locked   ·   C chip lab   ·   pad: A deploy, X random, Y chips, B back', {
            ...MONO, fontSize: '12px', color: '#7a8496',
        }).setOrigin(0.5);
        // Neon bloom over the board (WebGL only; the G choice from a run applies here too).
        this.bloomFX = addBloom(this);

        // TAB moves between columns; captured so the browser doesn't move focus.
        this.input.keyboard.addCapture('TAB');
        this.input.keyboard.on('keydown', this.onKey, this);
        this.input.on('pointerup', this.onPointerUp, this);
        this.events.once('shutdown', () => {
            this.input.keyboard.off('keydown', this.onKey, this);
            this.input.off('pointerup', this.onPointerUp, this);
        });
        this.refresh();
    }

    // ---------------------------------------------------------------- layout

    /** Thin orange tech frame round the view and a faint pink grid in the top-left corner. */
    drawBoardFrame() {
        const g = this.add.graphics();
        const W = CONFIG.ARENA_WIDTH;
        const H = CONFIG.ARENA_HEIGHT;
        g.lineStyle(1, PINK, 0.12);
        for (let x = 0; x <= 160; x += 20) g.lineBetween(x, 0, x, 160 - x * 0.6);
        for (let y = 0; y <= 100; y += 20) g.lineBetween(0, y, 160 - y * 1.2, y);
        g.lineStyle(2, FRAME, 0.7);
        const c = 26;
        for (const [x, y, dx, dy] of [[8, 8, 1, 1], [W - 8, 8, -1, 1], [8, H - 8, 1, -1], [W - 8, H - 8, -1, -1]]) {
            g.lineBetween(x, y, x + dx * c, y);
            g.lineBetween(x, y, x, y + dy * c);
        }
        g.lineStyle(1, FRAME, 0.35);
        g.lineBetween(8 + c + 8, 8, W / 2 - 120, 8);
        g.lineBetween(W / 2 + 120, H - 8, W - 8 - c - 8, H - 8);
    }

    /** One quadrant (kept as a "column" object so tests and input stay the same). */
    buildColumn(slot, i) {
        const q = quadRect(slot);
        const neon = NEON[slot];
        const left = q.x + 16;
        const bg = this.add.rectangle(q.x + q.w / 2, q.y + q.h / 2, q.w, q.h, 0x0d0f1a, 0.92)
            .setStrokeStyle(2, neon, 0.45).setInteractive();
        bg.on('pointerdown', (p) => { if (this.pointerOk(p)) this.setFocus(i); });
        const title = this.add.text(left, q.y + 20, HEADINGS[slot], { ...MONO, fontSize: '20px', fontStyle: 'bold', color: hex(neon) }).setOrigin(0, 0.5);
        const key = this.add.text(q.x + q.w - 14, q.y + 20, `[${i + 1}]`, { ...MONO, fontSize: '12px', color: '#5a6272' }).setOrigin(1, 0.5);
        const nameX = left + 150;
        const name = this.add.text(nameX, q.y + 62, '', { ...MONO, fontSize: '18px', fontStyle: 'bold', color: '#e0e6f0' }).setOrigin(0.5);
        const subtitle = this.add.text(nameX, q.y + 86, '', { ...MONO, fontSize: '12px', color: '#aab0bf' }).setOrigin(0.5);
        const lock = this.add.text(nameX, q.y + 100, '', { ...MONO, fontSize: '11px', fontStyle: 'bold', color: '#ff6677', align: 'center', wordWrap: { width: 290 } }).setOrigin(0.5, 0);
        lock.setInteractive({ useHandCursor: true });
        lock.on('pointerdown', (p) => { if (this.pointerOk(p)) { this.setFocus(i); this.buyFocused(); } });
        const arrow = (x, dir, label) => {
            const t = this.add.text(x, q.y + 62, label, { ...MONO, fontSize: '22px', fontStyle: 'bold', color: hex(neon) })
                .setOrigin(0.5);
            t.setInteractive({ hitArea: touchBox(t.width, t.height, TOUCH, TOUCH), hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
            t.on('pointerdown', (p) => {
                if (!this.pointerOk(p)) return;
                this.setFocus(i);
                this.cycle(slot, dir);
            });
            return t;
        };
        const prev = arrow(left + 8, -1, '◀');
        const next = arrow(left + 292, 1, '▶');
        const bars = [];
        const bx = q.x + PREVIEW.x;
        for (let b = 0; b < MAX_BARS; b++) {
            const y = q.y + PREVIEW.y + PREVIEW.h + 16 + b * 17;
            bars.push({
                label: this.add.text(bx, y, '', { ...MONO, fontSize: '10px', color: '#8899aa' }).setOrigin(0, 0.5),
                track: this.add.rectangle(bx + 62, y, BAR_W, BAR_H, 0x1a1e2c).setOrigin(0, 0.5),
                fill: this.add.rectangle(bx + 62, y, BAR_W, BAR_H, neon).setOrigin(0, 0.5),
                text: this.add.text(q.x + q.w - 14, y, '', { ...MONO, fontSize: '10px', color: '#c8d0de' }).setOrigin(1, 0.5),
            });
        }
        const lines = this.add.text(left, q.y + 128, '', {
            ...MONO, fontSize: '12px', color: '#c8d0de', lineSpacing: 2, wordWrap: { width: 292, useAdvancedWrap: true },
        });
        const index = this.add.text(q.x + q.w - 50, q.y + 20, '', { ...MONO, fontSize: '11px', color: '#7a8496' }).setOrigin(1, 0.5);
        // The preview box every quadrant shows on its right side.
        const frame = this.add.rectangle(bx, q.y + PREVIEW.y, PREVIEW.w, PREVIEW.h, 0x07080f, 0.9).setOrigin(0, 0)
            .setStrokeStyle(1, neon, 0.55);
        return { slot, bg, title, key, name, subtitle, lock, prev, next, bars, lines, index, frame, neon, rect: q };
    }

    /**
     * Visual previews in each quadrant's box: a hero with its own sheet plays its idle
     * loop; an arena with art shows its layers as a small live parallax strip; the
     * weapon is drawn as a glowing blade; the ability shows its HUD icon. Entries
     * without art show no hero or arena preview (text and bars as before).
     */
    buildPreviews() {
        const box = (slot) => {
            const col = this.columns.find((c) => c.slot === slot);
            return col ? { col, x: col.rect.x + PREVIEW.x, y: col.rect.y + PREVIEW.y } : null;
        };
        const ch = box('character');
        this.heroPreview = ch
            ? this.add.sprite(ch.x + PREVIEW.w / 2, ch.y + PREVIEW.h - 4, 'player').setOrigin(0.5, 1).setScale(3).setVisible(false)
            : null;
        const bi = box('biome');
        this.arenaPreview = { col: bi ? bi.col : null, layers: [], mapId: null, optionId: null, frame: null, bg: null, t: 0 };
        const we = box('weapon');
        this.weaponPreview = we ? { x: we.x + PREVIEW.w / 2, y: we.y + PREVIEW.h / 2, img: null, glow: null, id: null } : null;
        const ab = box('ability');
        this.abilityPreview = ab ? { g: this.add.graphics(), x: ab.x + PREVIEW.w / 2, y: ab.y + PREVIEW.h / 2, id: null } : null;
    }

    refreshPreviews() {
        const hp = this.heroPreview;
        if (hp) {
            // Own sheet, or the kit idle strip tinted like in a run (KAIRO, VEX, TITAN-09, NYX).
            const look = heroPreview(this.selection.character);
            const show = !!(look && this.anims.exists(look.anim));
            hp.setVisible(show);
            if (show) {
                if (!hp.anims.currentAnim || hp.anims.currentAnim.key !== look.anim) hp.play(look.anim);
                if (look.tint !== null) hp.setTint(look.tint);
                else hp.clearTint();
                hp.setAlpha(this.avail.character[this.selection.character] ? 1 : 0.35);
            }
        }
        this.refreshWeaponPreview();
        this.refreshAbilityPreview();
        const ap = this.arenaPreview;
        if (!ap || !ap.col) return;
        const o = BIOME_OPTIONS.find((x) => x.id === this.selection.biome);
        if (!o || o.id === ap.optionId) return;
        // Endless previews its first biome; the campaign has no map (its first stage's kit look).
        const mapId = o.mapId || (o.rotation && o.rotation[0]) || null;
        const map = mapId ? MAPS[mapId] : null;
        for (const l of ap.layers) l.img.destroy();
        if (ap.frame) ap.frame.destroy();
        if (ap.bg) ap.bg.destroy();
        ap.layers = [];
        ap.optionId = o.id;
        ap.mapId = map ? map.id : null;
        const W = PREVIEW.w - 2;
        const H = PREVIEW.h - 2;
        const x0 = ap.col.rect.x + PREVIEW.x + 1;
        const y0 = ap.col.rect.y + PREVIEW.y + 1;
        const theme = CONFIG.THEMES[0];
        ap.bg = this.add.rectangle(x0, y0, W, H, map ? map.palette.bg : theme.bg).setOrigin(0, 0);
        // Art maps: their image layers. The others: the kit backdrop the arena draws for
        // them (bg-far + bg-towers), tinted with the map's accent like in a run.
        const tint = map ? map.palette.accent : theme.backdropTint;
        const layers = map && map.art
            ? map.art.layers.map((l) => ({ key: l.key, scrollFactor: l.scrollFactor, tint: null, alpha: 1 }))
            : [{ key: 'bg-far', scrollFactor: 0.1, tint, alpha: 0.9 }, { key: 'bg-towers', scrollFactor: 0.3, tint, alpha: 0.7 }];
        for (const l of layers) {
            if (!this.textures.exists(l.key)) continue;
            const src = this.textures.get(l.key).getSourceImage();
            const k = W / src.width;
            const img = this.add.tileSprite(x0, y0, W, H, l.key).setOrigin(0, 0).setTileScale(k).setAlpha(l.alpha);
            if (typeof l.tint === 'number') img.setTint(l.tint);
            img.tilePositionY = Math.max(0, src.height - H / k);
            ap.layers.push({ img, scrollFactor: l.scrollFactor, k });
        }
        ap.frame = this.add.rectangle(x0, y0, W, H).setOrigin(0, 0).setStrokeStyle(1, map ? map.palette.accent : ACCENT, 0.9);
    }

    /** The equipped blade drawn once per weapon into a texture, then shown with a neon glow. */
    refreshWeaponPreview() {
        const wp = this.weaponPreview;
        if (!wp || wp.id === this.selection.weapon) return;
        wp.id = this.selection.weapon;
        const w = WEAPONS[wp.id];
        const key = `lo-weapon-${wp.id}`;
        if (!this.textures.exists(key)) drawWeaponTexture(this, key, w);
        if (wp.img) wp.img.destroy();
        wp.img = this.add.image(wp.x, wp.y, key).setAlpha(this.avail.weapon[wp.id] ? 1 : 0.35);
        wp.glow = addGlow(wp.img, w.trail.color, 3);
    }

    refreshAbilityPreview() {
        const ab = this.abilityPreview;
        if (!ab) return;
        const a = ABILITIES[this.selection.ability];
        ab.g.clear();
        ab.g.fillStyle(a.icon.color, 0.12).fillCircle(ab.x, ab.y, 40);
        ab.g.lineStyle(2, a.icon.color, 0.6).strokeCircle(ab.x, ab.y, 40);
        drawAbilityIcon(ab.g, a.icon.shape, ab.x, ab.y, 24, a.icon.color);
        ab.id = a.id;
    }

    button(x, y, w, label, color, act) {
        const bg = this.add.rectangle(x, y, w, 46, 0x0d1118, 0.95).setStrokeStyle(2, color);
        bg.setInteractive({ hitArea: touchBox(w, 46, w, TOUCH), hitAreaCallback: Phaser.Geom.Rectangle.Contains, useHandCursor: true });
        const text = this.add.text(x, y, label, { ...MONO, fontSize: '16px', fontStyle: 'bold', color: hex(color) }).setOrigin(0.5);
        bg.on('pointerdown', (p) => { if (this.pointerOk(p)) act(); });
        return { bg, text };
    }

    refresh() {
        this.avail = availability();
        this.columns.forEach((col, i) => {
            const id = this.selection[col.slot];
            const view = VIEWS[col.slot](id);
            const open = this.avail[col.slot][id];
            const focused = i === this.focus;
            col.bg.setStrokeStyle(focused ? 3 : 2, col.neon, focused ? 1 : 0.4);
            col.title.setAlpha(focused ? 1 : 0.6);
            col.frame.setStrokeStyle(1, col.neon, focused ? 0.9 : 0.45);
            col.name.setText(view.name).setColor(open ? hex(view.color) : hex(LOCKED));
            col.subtitle.setText(view.subtitle);
            col.lock.setText(open ? '' : this.lockText(col.slot, id));
            col.bars.forEach((b, k) => {
                const bar = view.bars[k];
                const on = !!bar;
                for (const o of [b.label, b.track, b.fill, b.text]) o.setVisible(on);
                if (!on) return;
                b.label.setText(bar.label);
                b.fill.width = Math.max(2, BAR_W * Math.min(1, bar.value));
                b.fill.setFillStyle(open ? view.color : LOCKED);
                b.text.setText(bar.text);
            });
            col.lines.setText(view.lines.join('\n'));
            const list = this.options[col.slot];
            col.index.setText(`${list.indexOf(id) + 1} / ${list.length}`);
        });
        this.refreshPreviews();
        const ok = this.lockedSlots().length === 0;
        this.deployBtn.bg.setAlpha(ok ? 1 : 0.45);
        this.deployBtn.text.setAlpha(ok ? 1 : 0.45);
    }

    lockText(slot, id) {
        return UNLOCK_KIND[slot] ? `LOCKED · ${unlockLabel(UNLOCK_KIND[slot], id)}  ·  [U] buy` : 'LOCKED';
    }

    /** The explicit Shard purchase (U, or a click on the lock line) of the focused locked pick. */
    buyFocused() {
        if (this.deploying) return;
        const slot = LOADOUT_SLOTS[this.focus];
        const id = this.selection[slot];
        if (!UNLOCK_KIND[slot] || this.avail[slot][id]) return;
        const result = buyUnlock(UNLOCK_KIND[slot], id);
        const name = VIEWS[slot](id).name;
        if (result === 'bought' || result === 'earned') {
            this.message.setColor('#66ff88').setText(`${name} unlocked.  ◆ ${getShards()} left`);
            audio.playChest();
        } else {
            this.message.setColor('#ff6677').setText(`${name}: ${unlockLabel(UNLOCK_KIND[slot], id)}  (◆ ${getShards()})`);
            audio.playHurt();
        }
        this.refresh();
    }

    // ---------------------------------------------------------------- actions

    /** Moves a slot's pick by dir (+1 / -1), wrapping. Locked options can be viewed. */
    cycle(slot, dir) {
        if (this.deploying) return;
        const list = this.options[slot];
        const i = list.indexOf(this.selection[slot]);
        this.selection[slot] = list[(i + dir + list.length) % list.length];
        this.message.setText('');
        audio.playBlip(dir > 0 ? 620 : 520);
        this.refresh();
    }

    setFocus(i) {
        const n = LOADOUT_SLOTS.length;
        this.focus = ((i % n) + n) % n;
        audio.playBlip(440);
        this.refresh();
    }

    /** Slots whose current pick can't be played (locked character or weapon). */
    lockedSlots() {
        return LOADOUT_SLOTS.filter((slot) => !this.avail[slot][this.selection[slot]]);
    }

    randomize() {
        if (this.deploying) return;
        this.selection = randomLoadout();
        this.message.setColor('#ffdd66').setText('Randomized.');
        audio.playChest();
        this.refresh();
    }

    /** Saves the picks and starts the run. Refuses (with a message) while a pick is locked. */
    deploy() {
        if (this.deploying) return false;
        const locked = this.lockedSlots();
        if (locked.length) {
            const slot = locked[0];
            this.setFocus(LOADOUT_SLOTS.indexOf(slot));
            this.message.setColor('#ff6677').setText(`${VIEWS[slot](this.selection[slot]).name} is locked. Pick another ${TITLES[slot].toLowerCase()}.`);
            audio.playHurt();
            return false;
        }
        this.deploying = true;
        const saved = saveLoadout(this.selection);
        const runConfig = resolveRunConfig(saved);
        this.registry.set('runConfig', runConfig);
        audio.playSpawn();
        startNewRun();
        this.scene.start('Game', { runConfig });
        return true;
    }

    /** The Chip Lab (M4): banked Shards open prototype and legendary chips. Keeps the picks made so far. */
    openChipLab() {
        if (this.deploying) return;
        this.deploying = true;
        saveLoadout(this.selection);
        this.scene.start('ChipLab');
    }

    back() {
        if (this.deploying) return;
        this.deploying = true;
        // Keeps the picks made so far without starting anything.
        saveLoadout(this.selection);
        this.scene.start('MenuScene');
    }

    // ---------------------------------------------------------------- input

    armed() {
        return performance.now() >= this.armedAt;
    }

    pointerOk(p) {
        return this.armed() && !this.pointerHeld && !(p && p.rightButtonDown && p.rightButtonDown());
    }

    onPointerUp() {
        this.pointerHeld = false;
    }

    onKey(event) {
        if (!event || event.repeat || !this.armed() || this.deploying) return;
        if (!firstKeyEvent(event, 'loadout')) return;
        if (!this.scene.isActive()) return;
        audio.unlock();
        const K = Phaser.Input.Keyboard.KeyCodes;
        const slot = LOADOUT_SLOTS[this.focus];
        const col = { [K.ONE]: 0, [K.TWO]: 1, [K.THREE]: 2, [K.FOUR]: 3 }[event.keyCode];
        if (col !== undefined) this.setFocus(col);
        else if (event.keyCode === K.LEFT || event.keyCode === K.A) this.cycle(slot, -1);
        else if (event.keyCode === K.RIGHT || event.keyCode === K.D) this.cycle(slot, 1);
        else if (event.keyCode === K.UP || event.keyCode === K.W) this.setFocus(this.focus - 1);
        else if (event.keyCode === K.DOWN || event.keyCode === K.S || event.keyCode === K.TAB) this.setFocus(this.focus + 1);
        else if (event.keyCode === K.R) this.randomize();
        else if (event.keyCode === K.U) this.buyFocused();
        else if (event.keyCode === K.C) this.openChipLab();
        else if (event.keyCode === K.SPACE || event.keyCode === K.ENTER) this.deploy();
        else if (event.keyCode === K.ESC) this.back();
        else if (event.keyCode === K.M) audio.toggleMute();
    }

    update(_time, delta) {
        // Arena preview: each layer drifts at its own scroll factor (parallax).
        const ap = this.arenaPreview;
        if (ap && ap.layers.length) {
            ap.t += delta || 0;
            for (const l of ap.layers) l.img.tilePositionX = (ap.t * 0.12 * l.scrollFactor) / l.k;
        }
        if (!pads.count() || this.deploying || !this.armed()) return;
        const slot = LOADOUT_SLOTS[this.focus];
        if (pads.navPressed('left')) this.cycle(slot, -1);
        else if (pads.navPressed('right')) this.cycle(slot, 1);
        else if (pads.navPressed('up')) this.setFocus(this.focus - 1);
        else if (pads.navPressed('down')) this.setFocus(this.focus + 1);
        else if (pads.anyPressed('a') >= 0 || pads.anyPressed('start') >= 0) this.deploy();
        else if (pads.anyPressed('x') >= 0) this.randomize();
        else if (pads.anyPressed('y') >= 0) this.openChipLab();
        else if (pads.anyPressed('b') >= 0) this.back();
    }
}

/**
 * A side-on blade for the loadout preview: grip, guard, then the edge in the
 * weapon's trail colour. Length follows the longest swing of its chain (reach),
 * width its style (wide arcs heavier, twin streaks doubled, a line for spears).
 */
function drawWeaponTexture(scene, key, w) {
    const reach = Math.max(...w.comboChain.map((st) => st.hitbox.w));
    const len = Math.round(Math.min(230, 70 + reach * 1.45));
    const style = w.trail.style;
    const thick = style === 'wide-arc' ? 12 : style === 'line' ? 5 : style === 'twin-streak' ? 6 : 8;
    const W = len + 24;
    const H = 44;
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    const blade = (y, l) => {
        const x0 = 46;
        g.fillStyle(0x2a1e24, 1).fillRect(6, y - 3, 34, 6);                        // grip
        for (let k = 0; k < 5; k++) g.fillStyle(0x4a3a44, 1).fillRect(10 + k * 6, y - 3, 2, 6);
        g.fillStyle(w.accent ?? 0xc8d0de, 1).fillRect(40, y - thick / 2 - 4, 5, thick + 8); // guard
        g.fillStyle(w.trail.color, 1);
        g.fillPoints([
            { x: x0, y: y - thick / 2 }, { x: x0 + l - 18, y: y - thick / 2 - 1 },
            { x: x0 + l, y: y + thick / 2 }, { x: x0, y: y + thick / 2 },
        ], true);
        g.fillStyle(0xffffff, 0.75).fillRect(x0 + 2, y - thick / 2 + 1, l - 22, 1);    // edge highlight
    };
    if (style === 'twin-streak') {
        blade(H / 2 - 8, Math.round(len * 0.55));
        blade(H / 2 + 9, Math.round(len * 0.55));
    } else {
        blade(H / 2, len - 46);
    }
    g.generateTexture(key, W, H);
    g.destroy();
}
