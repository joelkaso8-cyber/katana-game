// The player's numbers for one run: base values (data/sovereign.js), then the Armory, the
// Katana style and the hero (applyMeta at run start), then perks and shrine blessings during the run.
import { SOV } from '../data/sovereign.js';
import { KATANA_STYLES } from '../data/katanaStyles.js';
import { ARMORY_UPGRADES } from '../data/armory.js';
import { HEROES, HERO_KITS, DEFAULT_HERO } from '../data/sovereignHeroes.js';
import { ABILITIES, DEFAULT_ABILITY } from '../data/sovereignAbilities.js';

export class PlayerStats {
    constructor() {
        this.maxHp = SOV.PLAYER_HP;
        this.moveSpeed = SOV.MOVE_SPEED;
        this.slashDamage = SOV.SLASH_DAMAGE;
        this.dashDamage = SOV.DASH_DAMAGE;
        this.damageMult = 1;
        this.slashCooldown = SOV.SLASH_COOLDOWN_MS;
        this.slashRange = SOV.SLASH_RANGE;
        this.knockback = SOV.KNOCKBACK;
        this.critChance = SOV.CRIT_CHANCE;
        this.critMult = SOV.CRIT_MULT;
        this.dashCharges = 1;
        this.dashCooldown = SOV.DASH_COOLDOWN_MS;
        this.armor = 0;               // fraction of each hit absorbed (character kit)
        this.dashWidthMult = SOV.DASH_WIDTH_MULT;
        this.parryWindow = SOV.PARRY_WINDOW_MS;
        this.magnet = SOV.XP_MAGNET;
        this.rerolls = SOV.START_REROLLS;
        this.slowDrainMult = 1;
        this.armorBreak = 1;
        this.splatter = 1;
        this.style = 'neon_katana';
        this.hero = DEFAULT_HERO;
        this.ability = DEFAULT_ABILITY;
        this.slowMoGainMult = 1;      // kill / parry slow-mo energy
        this.rankCrit = null;         // { rankGate, critDmgMult }: hero passive, CombatSystem checks the rank
    }

    /** Armory levels + selected Katana style (MetaSave data). */
    applyMeta(meta) {
        const up = (meta && meta.upgrades) || {};
        const lvl = (id) => Math.max(0, Math.min(5, Math.floor(up[id] || 0)));
        const per = (id) => ARMORY_UPGRADES.find((u) => u.id === id).per;
        this.maxHp += lvl('maxHp') * per('maxHp');
        this.magnet += lvl('magnetRadius') * per('magnetRadius');
        this.critChance += lvl('critChance') * per('critChance');
        this.dashCharges += Math.ceil(lvl('extraDash') / 2);
        this.rerolls += lvl('startingRerolls');
        this.slowDrainMult *= 1 - lvl('slowMoMax') * per('slowMoMax');
        this.splatter += lvl('splatterDensity') * per('splatterDensity');
        const style = KATANA_STYLES[meta && meta.selectedStyle] ? meta.selectedStyle : 'neon_katana';
        const s = KATANA_STYLES[style];
        this.style = style;
        this.parryWindow += s.parryMs;
        this.dashWidthMult = s.widthMult * (1 + lvl('dashSlashWidth') * per('dashSlashWidth'));
        this.knockback = s.knockback;
        this.damageMult *= s.damageMult;
        this.slashCooldown *= s.cooldownMult;
        this.armorBreak = s.armorBreak;
        this.slashRange *= s.rangeMult || 1;
        // Hero: multipliers on top of the Armory and style.
        const hero = HEROES[meta && meta.selectedHero] || HEROES[DEFAULT_HERO];
        const h = hero.stats;
        this.hero = hero.id;
        this.maxHp = Math.round(this.maxHp * h.hpMult);
        this.moveSpeed *= h.speedMult;
        this.critMult *= h.critDmgMult;
        this.dashCharges += h.dashCharges;
        this.knockback *= h.knockbackMult;
        this.armorBreak *= h.armorBreakMult;
        this.parryWindow += h.parryWindowMs;
        this.slowMoGainMult = h.slowMoGainMult;
        this.rankCrit = hero.passives.find((x) => x.rankGate) || null;
        const kit = HERO_KITS[hero.id].combat;
        this.dashCooldown *= kit.dashCooldownMult;
        this.armor = kit.armor;
        this.ability = ABILITIES[meta && meta.selectedAbility] ? meta.selectedAbility : DEFAULT_ABILITY;
        return this;
    }

    /** The 5 stats characters differ on (CHARACTER_STAT_KEYS), as the debug hook shows them. */
    resolved() {
        return { hp: this.maxHp, moveSpeed: this.moveSpeed, dashCooldown: this.dashCooldown, dashCharges: this.dashCharges, armor: this.armor };
    }
}
