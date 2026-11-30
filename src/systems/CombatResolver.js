// Incoming-damage resolution for the heroes (Cyber Arena). Player.takeDamage asks
// gate() first, in a fixed order:
//   1. parrying (the DEFLECT ability's window): the hit is deflected. A shot flies
//      back, a melee attacker is stunned and shoved away. Hazards still hurt.
//   2. invulnerable (dash i-frames, post-hit i-frames, blink): the hit is ignored.
//   3. otherwise the damage lands; GameScene adds shake, a hit spark and, through
//      onPlayerHit(), a short hit-stop and an additive spark burst.
// Every successful deflect goes through the same parry path as a slash parry
// (combo, onParry hook, parry achievements) and is logged in `log` for tests.
import { audio } from '../audio.js';
import { CONFIG } from '../config.js';

const MELEE_REACH = 160;      // px: how far from the hit's fromX the attacker may stand
const PLAYER_HIT_STOP_MS = 60;
const PLAYER_HIT_SPARK = 0xff3a5a;

export class CombatResolver {
    constructor(scene) {
        this.scene = scene;
        this.log = [];          // newest last: { kind, at, enemy?, bullet? }
    }

    /** 'deflected' | 'immune' | 'hit' for an incoming hit on `pl`. */
    gate(pl, { fromX, source, attacker = null } = {}) {
        if (!pl || pl.hp <= 0) return 'immune';
        if (pl.isParrying && pl.isParrying() && (source === 'melee' || source === 'bullet')) {
            if (source === 'melee') this.deflectMelee(pl, fromX, attacker);
            return 'deflected';
        }
        if (pl.isInvincible()) return 'immune';
        return 'hit';
    }

    /**
     * A melee hit landed on a parrying hero: stun the attacker. A live attacker entity is
     * the target; with none (or a hazard's name) the enemy nearest to fromX is.
     */
    deflectMelee(pl, fromX, attacker = null) {
        const s = this.scene;
        const params = this.deflectParams(pl);
        const live = (e) => !!e && typeof e === 'object' && !e.dead && !!e.sprite && e.sprite.active;
        let enemy = live(attacker) ? attacker : null;
        let best = MELEE_REACH;
        for (const e of enemy ? [] : s.enemies || []) {
            if (!live(e)) continue;
            const d = Math.abs(e.sprite.x - (fromX ?? pl.sprite.x)) + Math.abs(e.sprite.y - pl.sprite.y) * 0.5;
            if (d <= best) { best = d; enemy = e; }
        }
        if (enemy) {
            if (enemy.type !== 'boss') enemy.stunnedUntil = s.runTime + params.stunMs;
            const dir = Math.sign(enemy.sprite.x - pl.sprite.x) || pl.facing || 1;
            if (!enemy.hovers && enemy.sprite.body) enemy.sprite.body.setVelocityX(dir * CONFIG.SLASH_KNOCKBACK);
        }
        const at = enemy ? enemy.sprite : { x: fromX ?? pl.sprite.x, y: pl.sprite.y };
        const amount = enemy && s.meleeDamageOf ? s.meleeDamageOf(enemy) : 0;
        this.deflected(pl, at.x, at.y, { kind: 'melee', enemy, amount });
    }

    /**
     * Sends an enemy shot back from a parrying hero (straight back at the boss for
     * boss shots, like a slash parry). Returns true when it turned.
     */
    deflectBullet(pl, b) {
        const s = this.scene;
        if (!b || b.deflected || !b.sprite || !b.sprite.active) return false;
        let aim = null;
        if (b.fromBoss && s.boss && !s.boss.dead) {
            const bs = s.boss.sprite;
            const travel = Math.hypot(bs.x - b.sprite.x, bs.y - b.sprite.y) / CONFIG.BULLET_DEFLECT_SPEED;
            aim = { x: bs.x + bs.body.velocity.x * travel, y: bs.y };
        }
        const facing = Math.sign(b.sprite.x - pl.sprite.x) || pl.facing || 1;
        if (!b.deflect(pl.sprite.x, facing, s.findNearestEnemyX ? s.findNearestEnemyX(pl) : undefined, aim)) return false;
        b.deflectedBy = pl;
        if (s.onProjectileParried) s.onProjectileParried(pl);
        this.deflected(pl, b.sprite.x, b.sprite.y, { kind: 'bullet', bullet: b, amount: b.damage });
        return true;
    }

    deflected(pl, x, y, info) {
        const s = this.scene;
        if (s.vfx && s.vfx.deflect) s.vfx.deflect(x, y, pl.abilityColor || 0xffe600, pl.trailColor || 0x00f0ff);
        audio.playParry();
        if (info.kind === 'melee' && s.bumpCombo) s.bumpCombo();
        if (s.bountyEvent) s.bountyEvent('parry');
        if (s.onParry) s.onParry();
        if (s.reportParry) s.reportParry(pl, info);
        this.log.push({ kind: info.kind, at: s.runTime, enemy: info.enemy || null, bullet: info.bullet || null });
        if (this.log.length > 32) this.log.shift();
    }

    deflectParams(pl) {
        const ctl = pl.abilityCtl;
        const p = ctl && ctl.def && ctl.def.effectType === 'deflect' ? ctl.def.params : null;
        return { stunMs: p ? p.stunMs : 900 };
    }

    /** Damage landed on a hero: freeze frames and a red spark burst (shake comes from GameScene). */
    onPlayerHit(pl) {
        const v = this.scene.vfx;
        if (!v) return;
        v.hitStop(PLAYER_HIT_STOP_MS);
        v.sparkBurst(pl.sprite.x, pl.sprite.y, PLAYER_HIT_SPARK, 10);
    }
}
