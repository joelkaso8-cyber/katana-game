// 'SovMenu': Neon Sovereign hub. Loadout row (HERO / WEAPON / ABILITY), the character details
// and the MAP picker with its preview (key 4), then PLAY, ARMORY,
// SETTINGS, HIGH SCORE, BACK (to the campaign menu).
// Keyboard: up/down + Enter, or the hotkeys shown on each button; 1 / 2 / 3 cycle the loadout
// (left / right half of a box cycles back / forward with the mouse). Each pick saves at once.
// SETTINGS and HIGH SCORE open a panel on top (ESC closes; settings rows cycle with 1-5 or a tap).
import Phaser from 'phaser';
import { firstKeyEvent } from '../keyonce.js';
import { SOV } from '../data/sovereign.js';
import { audio } from '../audio.js';
import { SETTING_OPTIONS, SETTING_LABELS } from '../systems/SettingsSystem.js';
import { HEROES, HERO_ORDER, getCharacter } from '../data/sovereignHeroes.js';
import { PlayerStats } from '../systems/PlayerStats.js';
import { SOV_MAPS, SOV_MAP_ORDER, DEFAULT_SOV_MAP, SOV_BOSS_IDS } from '../data/sovereignMaps.js';
import { KATANA_STYLES, STYLE_ORDER } from '../data/katanaStyles.js';
import { ABILITIES, unlockedAbilities } from '../data/sovereignAbilities.js';

const W = SOV.VIEW_W;
const F = SOV.FONT;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export class MainMenuScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovMenu' });
    }

    create() {
        this.panel = null;
        this.cameras.main.setBackgroundColor(SOV.COLORS.bg);
        this.add.tileSprite(0, SOV.VIEW_H - 256, W, 256, 'bg-skyline').setOrigin(0).setTileScale(2).setAlpha(0.55);
        this.add.text(W / 2, 64, 'NEON SOVEREIGN', { fontFamily: F, fontSize: '64px', fontStyle: 'bold', color: '#ff2bd6' }).setOrigin(0.5);
        this.add.text(W / 2, 108, 'Endless top-down bullet-heaven. One life. Every run feeds the next.', {
            fontFamily: F, fontSize: '16px', color: SOV.COLORS.dim,
        }).setOrigin(0.5);
        this.info = this.add.text(W / 2, 136, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(0.5);
        this.items = [
            { label: 'PLAY', key: 'SPACE', run: () => this.play() },
            { label: 'ARMORY', key: 'A', run: () => this.scene.start('SovArmory', { from: 'SovMenu' }) },
            { label: 'SETTINGS', key: 'S', run: () => this.openSettings() },
            { label: 'HIGH SCORE', key: 'H', run: () => this.openScores() },
            { label: 'BACK TO CAMPAIGN', key: 'ESC', run: () => this.back() },
        ];
        this.buildLoadout();
        this.buildButtons();
        this.refreshInfo();
        this.input.keyboard.on('keydown', this.onKey, this);
        this.events.once('shutdown', () => this.input.keyboard.off('keydown', this.onKey, this));
    }

    buildButtons() {
        this.focus = 0;
        this.buttons = this.items.map((it, i) => {
            const y = 420 + i * 52;
            const r = this.add.rectangle(W / 2, y, 380, 42, 0x11151d).setStrokeStyle(2, 0x66e0ff).setInteractive({ useHandCursor: true });
            this.add.text(W / 2, y, it.label, { fontFamily: F, fontSize: '22px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5);
            this.add.text(W / 2 + 175, y, it.key, { fontFamily: F, fontSize: '11px', color: SOV.COLORS.dim }).setOrigin(1, 0.5);
            r.on('pointerover', () => this.setFocus(i));
            r.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.panel) it.run(); });
            return r;
        });
        this.setFocus(0);
    }

    // ----- Loadout -----

    /** Options per slot: every hero, owned weapons only, unlocked abilities. */
    loadoutOptions(slot) {
        const meta = this.registry.get('sovMeta');
        if (slot === 'hero') return HERO_ORDER;
        if (slot === 'style') return STYLE_ORDER.filter((id) => !meta || meta.data.unlockedStyles.includes(id));
        return unlockedAbilities();
    }

    selected(slot) {
        const d = this.registry.get('sovMeta')?.data;
        if (slot === 'hero') return d?.selectedHero || HERO_ORDER[0];
        if (slot === 'style') return d?.selectedStyle || STYLE_ORDER[0];
        return d?.selectedAbility || unlockedAbilities()[0];
    }

    buildLoadout() {
        this.slots = ['hero', 'style', 'ability'].map((slot, i) => {
            const x = W / 2 + (i - 1) * 360;
            const y = 192;
            const box = this.add.rectangle(x, y, 340, 64, 0x0d111b).setStrokeStyle(1, 0x2f3f7a).setInteractive({ useHandCursor: true });
            box.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.panel) this.cycle(slot, p.x < x ? -1 : 1); });
            const label = this.add.text(x - 160, y - 26, `${i + 1}  ${slot === 'style' ? 'WEAPON' : slot.toUpperCase()}`, { fontFamily: F, fontSize: '11px', color: SOV.COLORS.dim });
            this.add.text(x - 160, y + 2, '<', { fontFamily: F, fontSize: '18px', color: SOV.COLORS.dim }).setOrigin(0, 0.5);
            this.add.text(x + 160, y + 2, '>', { fontFamily: F, fontSize: '18px', color: SOV.COLORS.dim }).setOrigin(1, 0.5);
            const name = this.add.text(x, y - 4, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5);
            const sub = this.add.text(x, y + 18, '', { fontFamily: F, fontSize: '11px', color: '#9aa3b5', align: 'center', wordWrap: { width: 300 } }).setOrigin(0.5);
            return { slot, box, label, name, sub };
        });
        // Character details under the loadout row: stats, signature ability, passive, look.
        this.heroDetail = this.add.text(110, 238, '', { fontFamily: F, fontSize: '12px', color: '#c8d0e0', lineSpacing: 6, wordWrap: { width: 520 } });
        this.buildMapPicker();
        this.refreshLoadout();
    }

    // ----- Map -----

    selectedMap() {
        const id = this.registry.get('sovMeta')?.data?.selectedMap;
        return SOV_MAPS[id] ? id : DEFAULT_SOV_MAP;
    }

    buildMapPicker() {
        const x = W / 2 + 360;
        const y = 254;
        const box = this.add.rectangle(x, y, 340, 40, 0x0d111b).setStrokeStyle(1, 0x2f3f7a).setInteractive({ useHandCursor: true });
        box.on('pointerdown', (p) => { if (!p.rightButtonDown() && !this.panel) this.cycleMap(p.x < x ? -1 : 1); });
        this.add.text(x - 160, y - 16, '4  MAP', { fontFamily: F, fontSize: '11px', color: SOV.COLORS.dim });
        this.add.text(x - 160, y + 4, '<', { fontFamily: F, fontSize: '18px', color: SOV.COLORS.dim }).setOrigin(0, 0.5);
        this.add.text(x + 160, y + 4, '>', { fontFamily: F, fontSize: '18px', color: SOV.COLORS.dim }).setOrigin(1, 0.5);
        const name = this.add.text(x, y + 4, '', { fontFamily: F, fontSize: '17px', fontStyle: 'bold', color: '#ffffff' }).setOrigin(0.5);
        const preview = this.add.text(x - 170, y + 26, '', { fontFamily: F, fontSize: '12px', color: '#c8d0e0', lineSpacing: 5, wordWrap: { width: 340 } });
        this.mapSlot = { box, name, preview };
    }

    /** Menu preview of a map: theme, hazards, the wave 5 boss, mini-bosses and this save's clear status. */
    mapPreviewText(id) {
        const m = SOV_MAPS[id];
        const meta = this.registry.get('sovMeta');
        const best = meta ? meta.mapBest(id) : 0;
        const cleared = meta ? meta.isMapCleared(id) : false;
        const boss = SOV.BOSS_NAMES[SOV_BOSS_IDS.indexOf(m.mapBoss)];
        return [
            m.theme,
            `HAZARD  ${m.hazardRules.map((h) => h.label).join(', ')} (telegraphed)`,
            `WAVE ${SOV.BOSS_EVERY} BOSS  ${boss.toUpperCase()}  ·  MINI  ${m.miniBosses.map((b) => b.toUpperCase()).join(' / ')}`,
            `BEST  ${best ? `wave ${best}` : 'no waves yet'}  ·  ${cleared ? 'CLEARED' : 'NOT CLEARED'}`,
        ].join('\n');
    }

    refreshMap() {
        const id = this.selectedMap();
        const m = SOV_MAPS[id];
        this.mapSlot.name.setText(m.name).setColor(hex(m.atmosphere.border[1]));
        this.mapSlot.preview.setText(this.mapPreviewText(id));
    }

    /** Steps the map pick by `dir` and saves it. */
    cycleMap(dir = 1) {
        const meta = this.registry.get('sovMeta');
        const i = SOV_MAP_ORDER.indexOf(this.selectedMap());
        const next = SOV_MAP_ORDER[(i + dir + SOV_MAP_ORDER.length) % SOV_MAP_ORDER.length];
        if (meta) meta.selectMap(next);
        audio.playBlip(660, 'triangle');
        this.refreshMap();
        return next;
    }

    /** Menu text for a character: role, resolved stats (with this save's Armory), kit and look. */
    heroDetailText(id) {
        const c = getCharacter(id);
        const meta = this.registry.get('sovMeta');
        const st = new PlayerStats().applyMeta({ ...(meta ? meta.data : {}), selectedHero: id }).resolved();
        const a = ABILITIES[c.signatureAbility];
        const t = c.silhouetteTraits;
        return [
            `${c.role.toUpperCase()}   HP ${st.hp}  ·  SPEED ${Math.round(st.moveSpeed)}  ·  DASH ${(st.dashCooldown / 1000).toFixed(2)}s x${st.dashCharges}  ·  ARMOR ${Math.round(st.armor * 100)}%`,
            `SIGNATURE  ${a.name} (${a.cooldownMs / 1000}s)   ·   STARTING WEAPON  ${KATANA_STYLES[c.startingWeaponId].name}`,
            `PASSIVE  ${c.passive.description}`,
            `LOOK  ${t.headwear} · ${t.body} · ${t.trim}${t.trailPiece !== 'none' ? ` · ${t.trailPiece}` : ''}`,
        ].join('\n');
    }

    refreshLoadout() {
        if (this.mapSlot) this.refreshMap();
        for (const s of this.slots) {
            const id = this.selected(s.slot);
            if (s.slot === 'hero') {
                const h = HEROES[id];
                s.name.setText(h.name).setColor(hex(h.accent));
                s.sub.setText(`${h.archetype} · ${getCharacter(id).role}`);
                this.heroDetail.setText(this.heroDetailText(id));
            } else if (s.slot === 'style') {
                const k = KATANA_STYLES[id];
                s.name.setText(k.name).setColor(hex(k.color));
                s.sub.setText(`${this.loadoutOptions('style').length} owned · buy more in the ARMORY`);
            } else {
                const a = ABILITIES[id];
                s.name.setText(`${a.name}  ${a.cooldownMs / 1000}s`).setColor(hex(a.color));
                s.sub.setText('F / pad Y / touch ABILITY');
            }
        }
    }

    /** Steps a loadout slot by `dir` through its options and saves it. */
    cycle(slot, dir = 1) {
        const meta = this.registry.get('sovMeta');
        const opts = this.loadoutOptions(slot);
        const i = opts.indexOf(this.selected(slot));
        const next = opts[(i + dir + opts.length) % opts.length];
        if (meta) {
            if (slot === 'hero') meta.selectHero(next);
            else if (slot === 'style') meta.selectStyle(next);
            else meta.selectAbility(next);
        }
        audio.playBlip(660, 'triangle');
        this.refreshLoadout();
        return next;
    }

    setFocus(i) {
        this.focus = (i + this.buttons.length) % this.buttons.length;
        this.buttons.forEach((b, k) => b.setFillStyle(k === this.focus ? 0x1a2a40 : 0x11151d));
    }

    refreshInfo() {
        const meta = this.registry.get('sovMeta');
        this.info.setText(meta ? `HIGH SCORE ${meta.data.highScore}   ·   CYBER CORES ${meta.data.cores}` : '');
    }

    closePanel() {
        if (this.panel) this.panel.container.destroy();
        this.panel = null;
    }

    makePanel(title) {
        this.closePanel();
        const c = this.add.container(0, 0).setDepth(50);
        c.add(this.add.rectangle(0, 0, W, SOV.VIEW_H, 0x05070b, 0.85).setOrigin(0).setInteractive());
        c.add(this.add.rectangle(W / 2, 380, 720, 440, 0x0d111b).setStrokeStyle(2, 0x66e0ff));
        c.add(this.add.text(W / 2, 196, title, { fontFamily: F, fontSize: '30px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5));
        c.add(this.add.text(W / 2, 574, 'ESC close', { fontFamily: F, fontSize: '13px', color: SOV.COLORS.dim }).setOrigin(0.5));
        const close = this.add.text(W / 2 + 340, 176, 'X', { fontFamily: F, fontSize: '22px', fontStyle: 'bold', color: '#ff6677' }).setOrigin(0.5).setInteractive({ useHandCursor: true });
        close.on('pointerdown', () => this.closePanel());
        c.add(close);
        return c;
    }

    openSettings() {
        const settings = this.registry.get('sovSettings');
        const c = this.makePanel('SETTINGS');
        const keys = Object.keys(SETTING_OPTIONS);
        const rows = keys.map((k, i) => {
            const y = 260 + i * 56;
            const r = this.add.rectangle(W / 2, y, 620, 46, 0x11151d).setStrokeStyle(1, 0x2f3f7a).setInteractive({ useHandCursor: true });
            const v = this.add.text(W / 2 + 290, y, '', { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#ffb84d' }).setOrigin(1, 0.5);
            r.on('pointerdown', () => this.cycleSetting(k));
            c.add([r, this.add.text(W / 2 - 290, y, `${i + 1}  ${SETTING_LABELS[k]}`, { fontFamily: F, fontSize: '18px', color: '#ffffff' }).setOrigin(0, 0.5), v]);
            return { k, v };
        });
        this.panel = { kind: 'settings', container: c, rows, keys, settings };
        this.refreshSettings();
    }

    cycleSetting(k) {
        if (!this.panel || this.panel.kind !== 'settings') return;
        this.panel.settings.cycle(k);
        audio.playBlip(660, 'triangle');
        this.refreshSettings();
    }

    refreshSettings() {
        for (const r of this.panel.rows) r.v.setText(this.panel.settings.get(r.k));
    }

    openScores() {
        const meta = this.registry.get('sovMeta');
        const c = this.makePanel('HIGH SCORE');
        const d = meta ? meta.data : { highScore: 0, lastRunSummary: null, clearedWaves: [] };
        const last = d.lastRunSummary;
        const lines = [
            `BEST SCORE        ${d.highScore}`,
            `WAVES CLEARED     ${d.clearedWaves.length ? Math.max(...d.clearedWaves) : 0}`,
            '',
            'LAST RUN',
            last ? `  score ${last.score}  ·  wave ${last.waveReached}  ·  kills ${last.kills}` : '  none yet',
            last ? `  bosses ${last.bossesKilled}  ·  chain ${last.maxComboKills}  ·  cores ${last.cores}` : '',
        ];
        c.add(this.add.text(W / 2 - 300, 250, lines.join('\n'), { fontFamily: F, fontSize: '19px', color: '#ffffff', lineSpacing: 10 }));
        this.panel = { kind: 'scores', container: c };
    }

    onKey(event) {
        if (!firstKeyEvent(event, 'sovmenu')) return; // Phaser replayed this press in a slow frame
        const K = Phaser.Input.Keyboard.KeyCodes;
        audio.unlock();
        if (this.panel) {
            if (event.keyCode === K.ESC) this.closePanel();
            else if (this.panel.kind === 'settings') {
                const n = event.keyCode - K.ONE;
                if (n >= 0 && n < this.panel.keys.length) this.cycleSetting(this.panel.keys[n]);
            }
            return;
        }
        const slot = event.keyCode - K.ONE;
        if (slot >= 0 && slot < 3) { this.cycle(['hero', 'style', 'ability'][slot], 1); return; }
        if (slot === 3) { this.cycleMap(1); return; }
        if (event.keyCode === K.UP) this.setFocus(this.focus - 1);
        else if (event.keyCode === K.DOWN) this.setFocus(this.focus + 1);
        else if (event.keyCode === K.ENTER) this.items[this.focus].run();
        else {
            const it = this.items.find((x) => K[x.key] === event.keyCode);
            if (it) it.run();
        }
    }

    /** Starts a run with the three loadout picks (also already saved in MetaSave). */
    play() {
        this.scene.start('SovGame', {
            mode: 'run', characterId: this.selected('hero'), mapId: this.selectedMap(),
            loadout: { hero: this.selected('hero'), style: this.selected('style'), ability: this.selected('ability') },
        });
    }

    back() {
        this.scene.start('MenuScene');
    }
}
