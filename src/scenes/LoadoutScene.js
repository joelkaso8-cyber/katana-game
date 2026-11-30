// Loadout Select (Phase 2): four columns (CHARACTER / WEAPON / ABILITY / BIOME)
// between the menu's START MISSION and the run. Every option, name, stat bar and
// trait line is read from the src/data registries, so the screen can't drift from
// the data. DEPLOY saves the picks (src/loadout.js) and starts the Game with the
// resolved RunConfig.
//
// Controls  keyboard: ← → cycle the focused column, ↑ ↓ / TAB / 1-4 pick a column,
//                     R randomize, SPACE / ENTER deploy, ESC back to the menu, M mute
//           controller: D-pad ← → cycle, ↑ ↓ column, A deploy, X randomize, B back
//           mouse / touch: ◀ ▶ arrows, a column to focus it, RANDOMIZE, DEPLOY, BACK
import Phaser from 'phaser';
import { CONFIG } from '../config.js';
import { audio } from '../audio.js';
import { addBackdrop, preloadSprites, createAnimations } from '../sprites.js';
import { pads } from '../gamepad.js';
import { firstKeyEvent } from '../keyonce.js';
import { CHARACTERS as CHARACTER_DATA } from '../data/characters.js';
import { WEAPONS } from '../data/weapons.js';
import { ABILITIES } from '../data/abilities.js';
import { MAPS, BIOME_OPTIONS, WARDEN_EVERY_WAVES } from '../data/maps.js';
import { unlockText } from '../characters.js';
import {
    LOADOUT_SLOTS, loadoutOptions, availability, getLoadout, saveLoadout, randomLoadout, resolveRunConfig,
} from '../loadout.js';

const MONO = { fontFamily: CONFIG.UI_FONT };
const CX = CONFIG.ARENA_WIDTH / 2;
const COL_W = 286;
const COL_GAP = 14;
const COL_TOP = 96;
const COL_H = 468;
const BAR_W = 128;
const BAR_H = 8;
const MAX_BARS = 6;
const ACCENT = 0x66e0ff;
const LOCKED = 0x5a6272;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const colX = (i) => CX + (i - (LOADOUT_SLOTS.length - 1) / 2) * (COL_W + COL_GAP);

const TITLES = { character: 'CHARACTER', weapon: 'WEAPON', ability: 'ABILITY', biome: 'BIOME' };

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
            `Warden every ${WARDEN_EVERY_WAVES} waves`],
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

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        addBackdrop(this);
        this.add.rectangle(CX, CONFIG.ARENA_HEIGHT / 2, CONFIG.ARENA_WIDTH, CONFIG.ARENA_HEIGHT, 0x0a0c11, 0.6);
        this.add.text(CX, 50, 'LOADOUT', { ...MONO, fontSize: '36px', fontStyle: 'bold', color: hex(ACCENT) }).setOrigin(0.5);

        this.columns = LOADOUT_SLOTS.map((slot, i) => this.buildColumn(slot, i));
        this.buildPreviews();
        this.message = this.add.text(CX, COL_TOP + COL_H + 22, '', { ...MONO, fontSize: '15px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5);
        this.randomBtn = this.button(CX - 170, 640, 230, 'RANDOMIZE  [R]', 0xffdd66, () => this.randomize());
        this.deployBtn = this.button(CX + 170, 640, 230, 'DEPLOY  [ENTER]', 0x66ffaa, () => this.deploy());
        this.backBtn = this.button(110, 640, 150, 'BACK  [ESC]', 0x8899aa, () => this.back());
        this.add.text(CX, 694, '← → change   ·   ↑ ↓ / TAB column   ·   controller: D-pad, A deploy, X randomize, B back', {
            ...MONO, fontSize: '12px', color: '#7a8496',
        }).setOrigin(0.5);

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

    buildColumn(slot, i) {
        const x = colX(i);
        const left = x - COL_W / 2;
        const bg = this.add.rectangle(x, COL_TOP + COL_H / 2, COL_W, COL_H, 0x0d1118, 0.92)
            .setStrokeStyle(2, 0x2a3242).setInteractive();
        bg.on('pointerdown', (p) => { if (this.pointerOk(p)) this.setFocus(i); });
        const title = this.add.text(x, COL_TOP + 22, TITLES[slot], { ...MONO, fontSize: '14px', fontStyle: 'bold', color: '#8899aa' }).setOrigin(0.5);
        const name = this.add.text(x, COL_TOP + 62, '', { ...MONO, fontSize: '19px', fontStyle: 'bold', color: '#e0e6f0' }).setOrigin(0.5);
        const subtitle = this.add.text(x, COL_TOP + 88, '', { ...MONO, fontSize: '12px', color: '#aab0bf' }).setOrigin(0.5);
        const lock = this.add.text(x, COL_TOP + 110, '', { ...MONO, fontSize: '12px', fontStyle: 'bold', color: '#ff6677', align: 'center', wordWrap: { width: COL_W - 24 } }).setOrigin(0.5, 0);
        const arrow = (dx, dir, label) => {
            const t = this.add.text(x + dx, COL_TOP + 62, label, { ...MONO, fontSize: '22px', fontStyle: 'bold', color: hex(ACCENT) })
                .setOrigin(0.5).setInteractive({ useHandCursor: true });
            t.on('pointerdown', (p) => {
                if (!this.pointerOk(p)) return;
                this.setFocus(i);
                this.cycle(slot, dir);
            });
            return t;
        };
        const prev = arrow(-COL_W / 2 + 22, -1, '◀');
        const next = arrow(COL_W / 2 - 22, 1, '▶');
        const bars = [];
        for (let b = 0; b < MAX_BARS; b++) {
            const y = COL_TOP + 150 + b * 26;
            bars.push({
                label: this.add.text(left + 14, y, '', { ...MONO, fontSize: '11px', color: '#8899aa' }).setOrigin(0, 0.5),
                track: this.add.rectangle(left + 76, y, BAR_W, BAR_H, 0x1d2430).setOrigin(0, 0.5),
                fill: this.add.rectangle(left + 76, y, BAR_W, BAR_H, ACCENT).setOrigin(0, 0.5),
                text: this.add.text(left + COL_W - 12, y, '', { ...MONO, fontSize: '10px', color: '#c8d0de' }).setOrigin(1, 0.5),
            });
        }
        const lines = this.add.text(left + 14, COL_TOP + 312, '', {
            ...MONO, fontSize: '12px', color: '#c8d0de', lineSpacing: 2, wordWrap: { width: COL_W - 28, useAdvancedWrap: true },
        });
        const index = this.add.text(x, COL_TOP + COL_H - 16, '', { ...MONO, fontSize: '12px', color: '#5a6272' }).setOrigin(0.5);
        return { slot, bg, title, name, subtitle, lock, prev, next, bars, lines, index };
    }

    /**
     * Visual previews: a hero with its own sheet plays its idle loop in the character
     * column; an arena with art shows its layers as a small live parallax strip in the
     * biome column. Entries without art show none (text and bars as before).
     */
    buildPreviews() {
        const ch = this.columns.find((c) => c.slot === 'character');
        const bi = this.columns.find((c) => c.slot === 'biome');
        this.heroPreview = ch
            ? this.add.sprite(colX(this.columns.indexOf(ch)) + COL_W / 2 - 40, COL_TOP + 140, 'player').setOrigin(0.5, 1).setScale(2).setVisible(false)
            : null;
        this.arenaPreview = { col: bi, layers: [], mapId: null, frame: null, t: 0 };
    }

    refreshPreviews() {
        const hp = this.heroPreview;
        if (hp) {
            const art = CHARACTER_DATA[this.selection.character] && CHARACTER_DATA[this.selection.character].art;
            const key = art ? `${art.anim}-idle` : null;
            const show = !!(key && this.anims.exists(key));
            hp.setVisible(show);
            if (show) {
                if (!hp.anims.currentAnim || hp.anims.currentAnim.key !== key) hp.play(key);
                hp.setAlpha(this.avail.character[this.selection.character] ? 1 : 0.35);
            }
        }
        const ap = this.arenaPreview;
        if (!ap || !ap.col) return;
        const o = BIOME_OPTIONS.find((x) => x.id === this.selection.biome);
        const map = o && o.mapId ? MAPS[o.mapId] : null;
        const mapId = map && map.art ? map.id : null;
        if (mapId === ap.mapId) return;
        for (const l of ap.layers) l.img.destroy();
        if (ap.frame) ap.frame.destroy();
        ap.layers = [];
        ap.frame = null;
        ap.mapId = mapId;
        if (!mapId) return;
        const W = COL_W - 28;
        const H = 112;
        const x0 = colX(this.columns.indexOf(ap.col)) - W / 2;
        const y0 = COL_TOP + 180;
        for (const l of map.art.layers) {
            if (!this.textures.exists(l.key)) continue;
            const src = this.textures.get(l.key).getSourceImage();
            const k = W / src.width;
            const img = this.add.tileSprite(x0, y0, W, H, l.key).setOrigin(0, 0).setTileScale(k);
            img.tilePositionY = Math.max(0, src.height - H / k);
            ap.layers.push({ img, scrollFactor: l.scrollFactor, k });
        }
        ap.frame = this.add.rectangle(x0, y0, W, H).setOrigin(0, 0).setStrokeStyle(1, map.palette.accent, 0.8);
    }

    button(x, y, w, label, color, act) {
        const bg = this.add.rectangle(x, y, w, 46, 0x0d1118, 0.95).setStrokeStyle(2, color).setInteractive({ useHandCursor: true });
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
            col.bg.setStrokeStyle(focused ? 3 : 2, focused ? ACCENT : 0x2a3242);
            col.title.setColor(focused ? hex(ACCENT) : '#8899aa');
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
        if (slot === 'character') return `LOCKED · ${unlockText(id)}`;
        if (slot === 'weapon') return `LOCKED · unlock in the Armory (◆ ${WEAPONS[id].cost})`;
        return 'LOCKED';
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
        this.scene.start('Game', { runConfig });
        return true;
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
        else if (pads.anyPressed('b') >= 0) this.back();
    }
}
