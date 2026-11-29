// XP shards (pool 'shards'): kills drop 1 (elite 3, boss 15). Shards inside the magnet radius
// (120 px base) fly to the player. Each pickup chimes one semitone higher when it lands within
// 400 ms of the last (capped +12). Level N needs 5 + N*3 shards; every level-up queues a
// PERK_DRAFT overlay (no scene change), where Tab spends a reroll charge.
import { SOV, xpForLevel } from '../data/sovereign.js';
import { STATE } from './GameStateMachine.js';

export class XpSystem {
    constructor(scene, pools) {
        this.scene = scene;
        this.pools = pools;
        this.list = [];
        this.xp = 0;
        this.level = 1;
        this.rerolls = scene.playerStats.rerolls;
        this.collected = 0;
        this.lastSemitone = 0;
        this.pullAll = false;
        scene.events.on('enemy:killed', this.onKill, this);
        scene.events.once('shutdown', () => scene.events.off('enemy:killed', this.onKill, this));
    }

    onKill({ x, y, type, isBoss, isMiniBoss }) {
        const n = isBoss ? SOV.XP_DROP.boss : isMiniBoss ? SOV.XP_DROP.miniBoss : type === 'elite' ? SOV.XP_DROP.elite : type === 'dummy' ? 0 : SOV.XP_DROP.normal;
        for (let i = 0; i < n; i++) this.drop(x, y, n > 1 ? 18 + n * 4 : 0);
    }

    drop(x, y, spread = 0) {
        const a = this.scene.rng() * Math.PI * 2;
        const d = spread * this.scene.rng();
        const s = this.pools.get('shards', 'sov_shard', x + Math.cos(a) * d, y + Math.sin(a) * d);
        if (!s) return;
        s.pulled = false;
        s.speed = 0;
        s.setDepth(8);
        this.list.push(s);
    }

    /** dt: sim seconds. */
    update(dt) {
        const p = this.scene.player;
        const magnet = p.stats.magnet;
        let w = 0;
        for (const s of this.list) {
            const dx = p.x - s.x;
            const dy = p.y - s.y;
            const d = Math.hypot(dx, dy);
            if (d < p.r + 6) {
                this.pools.release('shards', s);
                this.collect();
                continue;
            }
            if (!s.pulled && (d <= magnet || this.pullAll)) s.pulled = true;
            if (s.pulled) {
                s.speed = Math.min(1400, s.speed + 2400 * dt);
                s.x += (dx / d) * s.speed * dt;
                s.y += (dy / d) * s.speed * dt;
            }
            this.list[w++] = s;
        }
        this.list.length = w;
        this.pullAll = false;
    }

    collect() {
        this.collected++;
        this.lastSemitone = this.scene.audioSys.chime(performance.now(), SOV.CHIME_WINDOW_MS, SOV.CHIME_MAX_SEMITONES);
        this.xp++;
        while (this.xp >= xpForLevel(this.level)) {
            this.xp -= xpForLevel(this.level);
            this.level++;
            this.scene.stats.level = this.level;
            this.scene.audioSys.levelUp();
            this.requestDraft(false);
        }
    }

    clear() {
        for (const s of this.list) this.pools.release('shards', s);
        this.list.length = 0;
    }

    /** Queues a perk draft overlay. highTier: Tier-3 perks or an available Mythic. */
    requestDraft(highTier) {
        const scene = this.scene;
        return scene.fsm.requestOverlay(STATE.PERK_DRAFT, () => this.openDraft(highTier), null);
    }

    openDraft(highTier, cards = null) {
        const scene = this.scene;
        const hud = scene.scene.get('SovHud');
        const offer = cards || scene.perks.roll(3, highTier);
        this.currentDraft = { highTier, offer };
        if (!offer.length) {
            scene.fsm.closeOverlay();
            return;
        }
        hud.showCards({
            kind: 'draft',
            title: highTier ? 'HIGH-TIER DRAFT' : `LEVEL ${this.level}`,
            subtitle: highTier ? 'Boss reward: Tier 3 or Mythic' : 'Choose a perk  ·  1 / 2 / 3 or click',
            accent: highTier ? 0xffb84d : 0x6dffb0,
            cards: offer.map((o) => scene.perks.card(o)),
            footer: `Rerolls left: ${this.rerolls}`,
            onReroll: this.rerolls > 0 ? () => this.reroll() : null,
            onPick: (i) => {
                scene.perks.take(offer[i]);
                this.currentDraft = null;
                scene.fsm.closeOverlay(offer[i]);
            },
        });
    }

    reroll() {
        if (this.rerolls <= 0 || !this.currentDraft || !this.scene.fsm.is(STATE.PERK_DRAFT)) return false;
        this.rerolls--;
        this.scene.audioSys.ui();
        this.openDraft(this.currentDraft.highTier);
        return true;
    }
}
