// 'SovHud': the HUD and every overlay of a Neon Sovereign run, unzoomed above 'SovGame'.
// Minimal cyberpunk HUD: thin monospace text, white with neon accents, angled bars, a soft
// screen vignette. Layout (1280 x 720, no overlaps):
//   top-left    angled HP · SLOW · DASH diamonds · LV/XP text (x 16-300,  y 14-92), ability icon (x 288-324, y 14-54)
//   top-centre  WAVE / enemies, boss name + HP/armor bar (x 360-920, y 12-100), curse timer y 112
//   top-right   SCORE · CORES · combo rank             (x 980-1264, y 14-120)
//   left column perk badges + names                     (x 16-260,  y 110-560)
//   bottom      controls hint (fades), touch controls when on
// Overlays: pause, card drafts (perks, mythics, shrines), boss warning banner.
import Phaser from 'phaser';
import { SOV, xpForLevel } from '../data/sovereign.js';
import { PERKS, MYTHICS, ARCHETYPES } from '../data/perks.js';
import { STATE } from '../systems/GameStateMachine.js';
import { TouchControls, touchWanted } from '../systems/TouchControls.js';

const W = SOV.VIEW_W;
const H = SOV.VIEW_H;
const F = SOV.FONT;
const HF = 'Consolas, "Lucida Console", "Courier New", monospace'; // thin HUD face
const CYAN = 0x00f0ff;
const MAGENTA = 0xff2a6d;
const ABIL = { x: 306, y: 34, r: 18 }; // ability icon centre and sweep-ring radius
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

export class SovereignHudScene extends Phaser.Scene {
    constructor() {
        super({ key: 'SovHud' });
    }

    create() {
        this.makeVignette();
        this.add.image(0, 0, 'sov-vignette').setOrigin(0);
        this.vignette = this.add.rectangle(0, 0, W, H, CYAN, 0.05).setOrigin(0).setVisible(false);
        this.g = this.add.graphics();
        const txt = (x, y, size, color, ox = 0) => this.add.text(x, y, '', { fontFamily: HF, fontSize: `${size}px`, color }).setOrigin(ox, 0);
        this.t = {
            hp: txt(30, 18, 11, '#ffffff'),
            lv: txt(16, 76, 11, '#9aa3b5'),
            wave: txt(W / 2, 12, 20, '#ffffff', 0.5),
            sub: txt(W / 2, 40, 12, '#7a8496', 0.5),
            boss: txt(W / 2, 60, 13, '#ff8fa8', 0.5),
            curse: txt(W / 2, 112, 13, '#d97bff', 0.5),
            score: txt(W - 16, 14, 16, '#ffffff', 1),
            cores: txt(W - 16, 38, 12, '#ffc979', 1),
            rank: txt(W - 16, 58, 38, '#ffffff', 1),
            kpm: txt(W - 16, 104, 11, '#7a8496', 1),
            abil: txt(ABIL.x, ABIL.y - 7, 12, '#ffffff', 0.5),
            perks: this.add.text(36, 112, '', { fontFamily: HF, fontSize: '11px', color: '#c8d0de', lineSpacing: 8 }),
        };
        this.abilIcon = this.add.image(ABIL.x, ABIL.y, '__DEFAULT').setVisible(false);
        this.hint = this.add.text(W / 2, H - 10, 'WASD move  ·  SPACE / click slash  ·  SHIFT / right click Dash-Slash  ·  E parry  ·  Q slow-mo  ·  TAB reroll  ·  ESC pause  ·  R restart', {
            fontFamily: HF, fontSize: '11px', color: SOV.COLORS.dim,
        }).setOrigin(0.5, 1);
        this.tweens.add({ targets: this.hint, alpha: 0, delay: 9000, duration: 1200 });
        this.cache = {};
        this.overlay = null;
        this.banner = null;
        this.events.once('shutdown', () => this.unbind());
        this.bind(this.scene.get('SovGame'));
    }

    /** Soft dark edge vignette over the zoomed game view, baked once. */
    makeVignette() {
        if (this.textures.exists('sov-vignette')) return;
        const tex = this.textures.createCanvas('sov-vignette', W, H);
        const ctx = tex.getContext();
        const g = ctx.createRadialGradient(W / 2, H / 2, H * 0.32, W / 2, H / 2, W * 0.62);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.6, 'rgba(2,2,8,0.35)');
        g.addColorStop(1, 'rgba(2,2,8,0.85)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
        tex.refresh();
    }

    /** Perk lines ("Overload x2") and their badge colours (-1: mythic); capped at 20. */
    perkLines(perks) {
        const lines = [];
        const cols = [];
        for (const [id, n] of Object.entries(perks.stacks)) {
            const p = PERKS.find((x) => x.id === id);
            lines.push(`${p.name}${n > 1 ? ` x${n}` : ''}`);
            cols.push(ARCHETYPES[p.arch].color);
        }
        for (const id of perks.mythics) {
            lines.push(MYTHICS.find((m) => m.id === id).name);
            cols.push(-1);
        }
        return { lines: lines.slice(0, 20), cols: cols.slice(0, 20) };
    }

    /** Attaches to a (re)started game scene. */
    bind(game) {
        this.unbind();
        this.game_ = game;
        this.closeOverlay();
        if (touchWanted(game.settings)) {
            this.touch = new TouchControls(this, game);
            game.input_.touch = this.touch;
        }
        if (this.hint) this.hint.setVisible(!this.touch);
        const ev = game.events;
        this.handlers = {
            'input:pick1': () => this.pick(0),
            'input:pick2': () => this.pick(1),
            'input:pick3': () => this.pick(2),
            'input:confirm': () => this.pick(this.overlay && this.overlay.cards.length === 1 ? 0 : -1),
            'input:reroll': () => this.overlay && this.overlay.onReroll && this.overlay.onReroll(),
            'state:change': (next) => this.onState(next),
            // Red the instant a cast is denied, not on the next HUD frame (drawAbility keeps it 200 ms).
            'ability:denied': () => this.abilIcon.setVisible(true).setTint(0xff2244).setAlpha(1),
        };
        for (const [k, fn] of Object.entries(this.handlers)) ev.on(k, fn);
        game.events.once('shutdown', () => this.unbind());
    }

    unbind() {
        if (this.game_ && this.handlers) for (const [k, fn] of Object.entries(this.handlers)) this.game_.events.off(k, fn);
        this.handlers = null;
        if (this.touch) this.touch.destroy();
        this.touch = null;
    }

    onState(next) {
        if (next === STATE.PAUSED) this.showPause();
        else if (this.overlay && this.overlay.kind === 'pause') this.closeOverlay();
    }

    set(key, value) {
        if (this.cache[key] === value) return;
        this.cache[key] = value;
        this.t[key].setText(value);
    }

    // ----- Frame -----

    update() {
        const game = this.game_;
        if (!game || !game.player || !game.sys.isActive()) return;
        const p = game.player;
        const g = this.g;
        g.clear();
        // Angled bar: a parallelogram leaning right, dark track, coloured fill, thin bright edge.
        const bar = (x, y, w, h, frac, color, edge = color) => {
            const k = h * 0.6;
            const f = Math.max(0, Math.min(1, frac));
            const quad = (x0, x1) => [{ x: x0 + k, y }, { x: x1 + k, y }, { x: x1, y: y + h }, { x: x0, y: y + h }];
            g.fillStyle(0x0a0c14, 0.75).fillPoints(quad(x, x + w - k), true);
            if (f > 0) g.fillStyle(color, 0.9).fillPoints(quad(x, x + (w - k) * f), true);
            g.lineStyle(1, edge, 0.55).strokePoints(quad(x, x + w - k), true);
        };
        // HP / SLOW / DASH
        const hpFrac = p.hp / p.stats.maxHp;
        const hpLow = hpFrac <= 0.3;
        bar(16, 16, 260, 16, hpFrac, hpLow ? MAGENTA : 0xe8ecf5, CYAN);
        g.fillStyle(MAGENTA, 1).fillRect(16, 34, 40, 1);
        this.set('hp', `${Math.ceil(p.hp)} / ${p.stats.maxHp}`);
        if (this.cache.hpLow !== hpLow) { this.cache.hpLow = hpLow; this.t.hp.setColor(hpLow ? '#ffffff' : '#0a0c14'); }
        bar(16, 40, 200, 6, game.juice.energy, game.juice.canStartSlowmo() ? CYAN : 0x2a4a5a, 0x2f6f80);
        for (let i = 0; i < p.stats.dashCharges; i++) {
            const ready = i < p.charges;
            const cx = 22 + i * 18;
            const d = [{ x: cx, y: 56 }, { x: cx + 6, y: 62 }, { x: cx, y: 68 }, { x: cx - 6, y: 62 }];
            if (ready) g.fillStyle(MAGENTA, 0.95).fillPoints(d, true);
            g.lineStyle(1, ready ? 0xffffff : 0x5a4060, ready ? 0.8 : 1).strokePoints(d, true);
            if (!ready && i === p.charges) {
                g.lineStyle(1, MAGENTA, 1).beginPath();
                g.arc(cx, 62, 9, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * p.dashReadyFraction()).strokePath();
            }
        }
        this.drawAbility(game);
        const xp = game.xp;
        this.set('lv', xp ? `LV ${xp.level}  ${xp.xp}/${xpForLevel(xp.level)}  ·  REROLL ${xp.rerolls}` : '');
        // Wave: white title between two short neon rules
        const wd = game.waves;
        this.set('wave', wd ? `WAVE ${String(wd.wave).padStart(2, '0')}` : game.mode.toUpperCase());
        this.set('sub', wd ? wd.statusText() : `${game.enemies.count} targets`);
        const ww = this.t.wave.width / 2 + 14;
        g.fillStyle(CYAN, 0.8).fillRect(W / 2 - ww - 40, 24, 40, 1);
        g.fillStyle(MAGENTA, 0.8).fillRect(W / 2 + ww, 24, 40, 1);
        // Boss
        const boss = game.bosses && game.bosses.boss;
        if (boss && boss.alive) {
            this.set('boss', boss.bossName.toUpperCase());
            bar(W / 2 - 280, 80, 560, 10, boss.hp / boss.maxHp, MAGENTA, 0xff8fa8);
            if (boss.maxShield) bar(W / 2 - 280, 93, 560, 4, boss.shield / boss.maxShield, 0xffc94d);
        } else this.set('boss', '');
        // Curse
        const curse = game.shrines && game.shrines.curse;
        this.set('curse', curse ? `CURSE · ${curse.name} · ${Math.ceil(curse.left / 1000)}s` : '');
        // Score / cores / combo rank (rank letter in its colour, thin rule under it)
        this.set('score', `SCORE ${game.score ? game.score() : 0}`);
        this.set('cores', `CORES ${game.stats.cores}`);
        const r = game.combo.rank();
        this.set('rank', r ? r.rank : '');
        if (r) {
            this.t.rank.setColor(hex(r.color));
            g.fillStyle(r.color, 0.7).fillRect(W - 16 - this.t.rank.width, 101, this.t.rank.width, 1);
        }
        this.set('kpm', r ? `${Math.round(game.combo.rating)} KPM` : '');
        // Perks: one thin-bordered diamond badge per line in the archetype colour (mythics: white hex)
        if (game.perks) {
            const { lines, cols } = this.perkLines(game.perks);
            this.set('perks', lines.join('\n'));
            const lh = lines.length ? this.t.perks.height / lines.length : 0;
            cols.forEach((c, i) => {
                const cy = 112 + lh * (i + 0.5) - 3;
                const cx = 24;
                if (c < 0) {
                    const hx = [0, 1, 2, 3, 4, 5].map((k) => ({ x: cx + Math.cos((k * Math.PI) / 3) * 6, y: cy + Math.sin((k * Math.PI) / 3) * 6 }));
                    g.fillStyle(0xffffff, 0.15).fillPoints(hx, true);
                    g.lineStyle(1, 0xffffff, 0.9).strokePoints(hx, true);
                } else {
                    const d = [{ x: cx, y: cy - 6 }, { x: cx + 6, y: cy }, { x: cx, y: cy + 6 }, { x: cx - 6, y: cy }];
                    g.fillStyle(0x0a0c14, 0.8).fillPoints(d, true);
                    g.lineStyle(1, c, 1).strokePoints(d, true);
                    g.fillStyle(c, 1).fillRect(cx - 1, cy - 1, 2, 2);
                }
            });
        }
        this.vignette.setVisible(game.fsm.is(STATE.SLOWMO));
        if (this.touch) this.touch.draw();
    }

    /** Ability icon: full colour + pulse when ready; dimmed with a depleting sweep ring and seconds on cooldown; red for 200 ms after a denied cast. */
    drawAbility(game) {
        const a = game.abilities;
        const icon = this.abilIcon;
        if (!a) { icon.setVisible(false); this.set('abil', ''); return; }
        if (icon.texture.key !== a.def.icon) icon.setTexture(a.def.icon);
        const g = this.g;
        const left = a.remaining();
        const ready = left <= 0;
        const denied = a.denying();          // 200 ms red flash after a denied cast
        const c = denied ? 0xff2244 : a.def.color;
        icon.setVisible(true).setTint(ready || denied ? c : 0x5a6070).setAlpha(ready || denied ? 1 : 0.45);
        g.fillStyle(0x0a0c14, 0.8).fillCircle(ABIL.x, ABIL.y, ABIL.r - 1);
        if (ready) {
            const pulse = 0.55 + 0.45 * Math.sin(performance.now() / 160);
            g.lineStyle(2, c, pulse).strokeCircle(ABIL.x, ABIL.y, ABIL.r);
        } else {
            g.lineStyle(1, denied ? c : 0x3a4050, 1).strokeCircle(ABIL.x, ABIL.y, ABIL.r);
            g.lineStyle(2, c, 0.9).beginPath();
            g.arc(ABIL.x, ABIL.y, ABIL.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (left / a.cooldownMs), false).strokePath();
        }
        this.set('abil', ready ? '' : `${Math.ceil(left / 1000)}`);
    }

    // ----- Overlays -----

    closeOverlay() {
        if (this.overlay) this.overlay.container.destroy();
        this.overlay = null;
    }

    showPause() {
        this.closeOverlay();
        const c = this.add.container(0, 0).setDepth(100);
        c.add(this.add.rectangle(0, 0, W, H, 0x05070b, 0.78).setOrigin(0));
        c.add(this.add.text(W / 2, H / 2 - 40, 'PAUSED', { fontFamily: F, fontSize: '48px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5));
        c.add(this.add.text(W / 2, H / 2 + 20, 'ESC resume  ·  R restart', { fontFamily: F, fontSize: '16px', color: SOV.COLORS.dim }).setOrigin(0.5));
        const btn = (y, label, fn) => {
            const b = this.add.rectangle(W / 2, y, 260, 44, 0x11151d).setStrokeStyle(2, 0x66e0ff).setInteractive({ useHandCursor: true });
            b.on('pointerdown', fn);
            c.add([b, this.add.text(W / 2, y, label, { fontFamily: F, fontSize: '18px', fontStyle: 'bold', color: '#66e0ff' }).setOrigin(0.5)]);
        };
        btn(H / 2 + 80, 'RESUME', () => this.game_.onPause());
        btn(H / 2 + 134, 'QUIT TO MENU', () => {
            this.game_.scene.stop('SovHud');
            this.game_.scene.start('SovMenu');
        });
        this.overlay = { kind: 'pause', container: c, cards: [] };
    }

    /**
     * Card draft. cards: [{ title, desc, tag, color }]. onPick(i) closes it; onReroll (optional)
     * redraws via the caller, who calls showCards again.
     */
    showCards({ kind = 'draft', title, subtitle = '', cards, footer = '', onPick, onReroll = null, accent = 0x66e0ff }) {
        this.closeOverlay();
        const c = this.add.container(0, 0).setDepth(100);
        c.add(this.add.rectangle(0, 0, W, H, 0x05070b, 0.8).setOrigin(0).setInteractive());
        c.add(this.add.text(W / 2, 120, title, { fontFamily: F, fontSize: '34px', fontStyle: 'bold', color: hex(accent) }).setOrigin(0.5));
        if (subtitle) c.add(this.add.text(W / 2, 162, subtitle, { fontFamily: F, fontSize: '15px', color: SOV.COLORS.dim }).setOrigin(0.5));
        const cw = 300;
        const gap = 28;
        const x0 = W / 2 - ((cards.length - 1) * (cw + gap)) / 2;
        cards.forEach((card, i) => {
            const x = x0 + i * (cw + gap);
            const y = 370;
            const col = card.color ?? accent;
            const rect = this.add.rectangle(x, y, cw, 300, 0x0d111b).setStrokeStyle(card.mythic ? 4 : 2, col).setInteractive({ useHandCursor: true });
            rect.on('pointerover', () => rect.setFillStyle(0x161d2c));
            rect.on('pointerout', () => rect.setFillStyle(0x0d111b));
            rect.on('pointerdown', () => this.pick(i));
            c.add(rect);
            c.add(this.add.text(x, y - 124, `${i + 1}`, { fontFamily: F, fontSize: '14px', color: SOV.COLORS.dim }).setOrigin(0.5));
            if (card.tag) c.add(this.add.text(x, y - 100, card.tag, { fontFamily: F, fontSize: '13px', fontStyle: 'bold', color: hex(col) }).setOrigin(0.5));
            c.add(this.add.text(x, y - 66, card.title, {
                fontFamily: F, fontSize: '20px', fontStyle: 'bold', color: '#ffffff', align: 'center', wordWrap: { width: cw - 30 },
            }).setOrigin(0.5, 0));
            c.add(this.add.text(x, y - 6, card.desc, {
                fontFamily: F, fontSize: '14px', color: '#c8d0de', align: 'center', wordWrap: { width: cw - 36 }, lineSpacing: 4,
            }).setOrigin(0.5, 0));
        });
        if (footer) c.add(this.add.text(W / 2, 560, footer, { fontFamily: F, fontSize: '14px', color: SOV.COLORS.dim }).setOrigin(0.5));
        if (onReroll) {
            const b = this.add.rectangle(W / 2, 600, 220, 38, 0x11151d).setStrokeStyle(1, accent).setInteractive({ useHandCursor: true });
            b.on('pointerdown', () => onReroll());
            c.add([b, this.add.text(W / 2, 600, 'REROLL (TAB)', { fontFamily: F, fontSize: '15px', fontStyle: 'bold', color: hex(accent) }).setOrigin(0.5)]);
        }
        this.overlay = { kind, container: c, cards, onPick, onReroll, openedAt: performance.now() };
    }

    pick(i) {
        const o = this.overlay;
        if (!o || !o.onPick || i < 0 || i >= o.cards.length) return;
        if (performance.now() - o.openedAt < 150) return; // a held key from the fight can't pick by accident
        const fn = o.onPick;
        this.closeOverlay();
        fn(i);
    }

    /** Boss warning banner; resolves after `ms`. */
    showBanner(title, sub, ms, color = 0xff3355) {
        if (this.banner) this.banner.destroy();
        const c = this.add.container(0, 0).setDepth(90);
        c.add(this.add.rectangle(0, H / 2 - 60, W, 120, 0x000000, 0.7).setOrigin(0));
        c.add(this.add.rectangle(0, H / 2 - 60, W, 4, color).setOrigin(0));
        c.add(this.add.rectangle(0, H / 2 + 56, W, 4, color).setOrigin(0));
        const t = this.add.text(W / 2, H / 2 - 18, title, { fontFamily: F, fontSize: '44px', fontStyle: 'bold', color: hex(color) }).setOrigin(0.5);
        c.add([t, this.add.text(W / 2, H / 2 + 28, sub, { fontFamily: F, fontSize: '18px', color: '#ffffff' }).setOrigin(0.5)]);
        const settings = this.game_ && this.game_.settings;
        if (!settings || settings.get('flashing') !== 'Off') this.tweens.add({ targets: t, alpha: 0.35, yoyo: true, repeat: -1, duration: 220 });
        this.banner = c;
        this.time.delayedCall(ms, () => {
            if (this.banner === c) { c.destroy(); this.banner = null; }
        });
        return c;
    }

    /** Short centre toast (level up, cores, shrine). */
    toast(text, color = 0xffffff) {
        const t = this.add.text(W / 2, H - 120, text, { fontFamily: F, fontSize: '20px', fontStyle: 'bold', color: hex(color) }).setOrigin(0.5).setDepth(80);
        this.tweens.add({ targets: t, y: H - 160, alpha: 0, duration: 1400, onComplete: () => t.destroy() });
    }
}
