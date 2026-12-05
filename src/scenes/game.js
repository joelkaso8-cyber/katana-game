import Phaser from 'phaser';
import { CONFIG, Storage, eliteChanceFor } from '../config.js';
import { Player } from '../player.js';
import {
    RusherEnemy, GunnerEnemy, BossEnemy, PhantomEnemy, VanceBoss, DroneEnemy, TurretEnemy, applyElite,
    applyEliteModifier, tickEliteShield, scaleForWave, resizeEnemy,
} from '../enemy.js';
import { TimeController } from '../timeController.js';
import { VFXManager } from '../vfx.js';
import { audio, MUSIC_PHASE2_RATE } from '../audio.js';
import { DialogueRunner, INTRO_DIALOGUE, WAVE_COMMS, OUTRO_TWIST, VANCE_DEFEAT, TRUE_ENDING } from '../dialogue.js';
import { rollSkillOffers } from '../skills.js';
import { xpForKill, xpToReach, XP_LEVEL_CAP } from '../xp.js';
import { createPerkState, rollPerkOffers } from '../perks.js';
import {
    ACHIEVEMENTS, recordParry, recordShards, unlockChain, getHeatState, recordHeatClear, finishRun, getCharacterState,
    getFlags, setVanceHitless, getAssist, loadSave, markDayPlayed, recordRetention,
    recordWaveClear, recordEncounter, recordKill, recordChipsSeen, recordChipPick, recordSigil, flush as flushSave,
} from '../save.js';
import { heatModifiers } from '../heat.js';
import { touchControlsEnabled } from '../touch.js';
import { pads, padsForPlayer, emptyPadState } from '../gamepad.js';
import { coopNet } from '../net/coopNet.js';
import { firstKeyEvent } from '../keyonce.js';
import { CHARACTERS, PASSIVES, resolveCharacter, characterMaxHp } from '../characters.js';
import { CHARACTERS as CHARACTER_DATA } from '../data/characters.js';
import { settings } from '../settings.js';
import { HookBus } from '../systems/HookBus.js';
import { AbilityController } from '../systems/AbilitySystem.js';
import { rand, shuffle, seedGameRng, createRng } from '../systems/Rng.js';
import { RunState, ensureRunSeed, discardRun } from '../runState.js';
import {
    assistActive, parryWindowBonus, dayId, rollCacheTier, CACHE_REVEAL_MS, buildRecapLines, buildRetentionLine, deflectAccuracy,
} from '../retention.js';
import { CombatResolver } from '../systems/CombatResolver.js';
import { addBloom, glowEnabled, setGlowEnabled } from '../vfx/glow.js';
import { getLoadout, resolveRunConfig } from '../loadout.js';
import { MAPS } from '../data/maps.js';
import { WARDEN_RULES } from '../data/biomeWaves.js';
import { isBiomeRun, waveAt, wardenFor } from '../systems/BiomeWaves.js';
import {
    waveParams, fitQueue, wardenMapOf, POST_BOSS_HEAL_WAVES, POST_BOSS_HEAL_FRACTION,
    BOSS_MINION_STAGGER_MS, BOSS_MINION_TYPES, isWaveComplete, waveProgressLabel, isMarketWave, waveLengthBudget, BOSS_HP_MULT,
} from '../waves.js';
import { marketOffers, MARKET_HEAL_FRAC } from '../market.js';
import { createWarden, walkingWardenHeight } from '../wardens.js';
import { Portal } from '../portal.js';
import { BiomeHazards } from '../biomeHazards.js';
import { ARCHETYPE_CLASSES } from '../archetypes.js';
import { Hazards } from '../hazards.js';
import { Arena } from '../arena.js';
import * as economy from '../economy.js';
import { MiniEvents } from '../miniEvents.js';
import { newSynergies, synergyMult } from '../synergies.js';
import { makePact, pactOffered, pactMult, pactCards } from '../pacts.js';
import { upgradeIcons, shardProgress } from '../runSummary.js';
import { Props } from '../props.js';
import {
    loadUpgrades, effectiveStats, addShards, getShards, isAutomatedBrowser, shouldAutoSkip, getEquippedWeapon,
    UPGRADES, isWeaponUnlocked,
} from '../upgrades.js';
import {
    preloadSprites, createAnimations, CharacterSkin, SPRITE_SCALE,
} from '../sprites.js';
import { enemyArtKey } from '../art/enemySprites.js';
import { ChipManager, chipDraftRng } from '../systems/ChipManager.js';
import { ChipEffects, drawChipMarks } from '../chipEffects.js';
import {
    CHIPS, CHIP_ORDER, PERFECT_PARRY_MS, encodeBuildCode, dailyChip, chipMasteryRank, CHIP_MASTERY_BOUNTY,
    CHIP_MILESTONE_WAVE,
} from '../data/chips.js';

// Spawn data per wave key: marker colour/size, art (its own pixel-art sheet in
// src/art/enemySprites.js, drawn at scale 1) and constructor.
// Phase T archetypes: same spawn data shape, built from CONFIG.ARCHETYPES.
const archetypeType = (type) => {
    const d = CONFIG.ARCHETYPES[type];
    return {
        color: d.color, markerW: d.w, markerH: d.h, art: type,
        create: (scene, x, y, onShot) => new ARCHETYPE_CLASSES[type](scene, x, y, onShot),
    };
};

// Mini-boss / clone sheets: drawn at native size with no Elite tint or scale.
const MINI_BOSS_ART = new Set(['brute', 'splitter', 'splitter_clone']);
// Biome Wardens by base: the walking duelist and the hovering pylon construct.
const WARDEN_ART = { phantom: 'cyber_samurai', guardian: 'tesla_warden' };
// Campaign bosses by name: a _p1 sheet, swapped to _p2 in phase 2 (Dr. Vance: his enrage;
// the others: at or under BOSS_PHASE2_PCT of max HP).
const BOSS_ART = {
    'VAULT GUARDIAN': 'vault_guardian', 'CHRONOS PHANTOM': 'chronos_phantom', 'WARDEN PRIME': 'warden_prime', 'DR. VANCE': 'dr_vance',
};
const SAVE_FLUSH_EVERY_MS = 30_000; // save v3 persistence policy: flush at least every 30 s of a run
const BOSS_PHASE2_PCT = CONFIG.BOSS_PHASE2_PCT;
const inPhase2 = (boss) => (boss.kind === 'vance' ? boss.enraged : boss.hp <= boss.maxHp * BOSS_PHASE2_PCT);

const ENEMY_TYPES = {
    stalker: archetypeType('stalker'),
    aegis: archetypeType('aegis'),
    brute: archetypeType('brute'),
    sniper: archetypeType('sniper'),
    swarm: archetypeType('swarm'),
    rusher: {
        color: CONFIG.RUSHER_COLOR, markerW: 28, markerH: 44, art: 'rusher',
        create: (scene, x, y) => new RusherEnemy(scene, x, y),
    },
    gunner: {
        color: CONFIG.GUNNER_COLOR, markerW: 28, markerH: 44, art: 'gunner',
        create: (scene, x, y, onShot) => new GunnerEnemy(scene, x, y, onShot),
    },
    drone: {
        color: CONFIG.DRONE_TINT, markerW: CONFIG.DRONE_WIDTH, markerH: CONFIG.DRONE_HEIGHT, art: 'drone',
        create: (scene, x, y) => new DroneEnemy(scene, x, y),
    },
    turret: {
        color: CONFIG.TURRET_TINT, markerW: CONFIG.TURRET_WIDTH, markerH: CONFIG.TURRET_HEIGHT, art: 'turret',
        create: (scene, x, y, onShot) => new TurretEnemy(scene, x, y, onShot),
    },
    // Splitter mini-boss (CONFIG.SPLITTER): a big rusher; spawnEnemy's opts.clone makes its clones,
    // which wear the single-core pod sheet (cloneArt).
    splitter: {
        color: CONFIG.SPLITTER.tint, markerW: 52, markerH: 76, art: 'splitter', cloneArt: 'splitter_clone',
        create: (scene, x, y) => new RusherEnemy(scene, x, y),
        setup(enemy, { clone }) {
            const S = CONFIG.SPLITTER;
            enemy.kind = 'splitter';
            enemy.canSplit = !clone;
            enemy.miniBoss = !clone;
            enemy.shardValue = clone ? S.clone.shards : S.shards;
            const size = clone ? S.scale * S.clone.scale : S.scale;
            enemy.hp = clone ? Math.max(1, Math.round(S.hp * S.clone.hpFrac)) : S.hp;
            if (clone) {
                enemy.damageMult = S.clone.damageMult;
                enemy.invincibleUntil = performance.now() + S.clone.immuneMs;
            }
            resizeEnemy(enemy, size);
            return size;
        },
    },
};

/** A damage number over an enemy (centre, raised by half its height). */
const damageNumberAt = (vfx, e, dmg, opts) => vfx.damageNumber(e.sprite.x, e.sprite.y - e.height / 2, dmg, opts);

// Endless Rotation: the pick offered after each Warden, before the next biome's portal.
const TACTICAL_OFFERS = [
    { id: 'heal', name: 'REPAIR SYSTEMS', description: 'Restore 40% of Max HP.', color: 0x66ff88 },
    { id: 'shards', name: 'SHARD CACHE', description: '+40 Run Shards immediately.', color: 0x66e0ff },
    { id: 'draft', name: 'EXTRA BOON', description: '+1 Extra Perk Draft before the next biome.', color: 0xffe600 },
];

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

const randInt = (min, max) => min + Math.floor(rand() * (max - min + 1));

function enemyRect(e) {
    return { x: e.sprite.x - e.width / 2, y: e.sprite.y - e.height / 2, w: e.width, h: e.height };
}

// VFXManager effects the Host forwards to the Guest (all take plain numbers and colors).
const VFX_MIRRORED = [
    'slashArc', 'slashBurst', 'parryImpact', 'hitSpark', 'defeatBurst', 'damageNumber', 'floatText', 'shardBurst',
    'explosion', 'shockwave', 'jumpRing', 'landShock', 'dustPuff', 'dash', 'deflect', 'sparkBurst',
    'chipGhost', 'chipLine', 'chipCue', // Protocol Chips (M6): ghosts, arcs, sounds, shake and flash
];

const RERUN_ARM_MS = 600;  // the end card shows this long before a held attack can rerun
const RERUN_HOLD_MS = 350; // how long the attack key is held to rerun
const CHIP_OFFER_PREFIX = 'chip:';
const CHIP_RARITY_COLORS = { common: 0x7df9ff, prototype: 0xffb050, legendary: 0xb967ff };

/** A chip as a level-up card: plain data, so it crosses the co-op link as JSON. */
function chipCard(mgr, id) {
    const c = CHIPS[id];
    const owned = mgr.stacks(id);
    const completes = mgr.synergiesCompletedBy(id).map((s) => s.name.toUpperCase());
    return {
        id: CHIP_OFFER_PREFIX + id,
        chip: id,
        name: c.name.toUpperCase(),
        description: c.description,
        color: CHIP_RARITY_COLORS[c.rarity],
        tag: `${c.rarity.toUpperCase()} · ${owned ? `STACK ${owned + 1}/${c.maxStacks}` : 'NEW'}`,
        synergy: completes.length ? `SYNERGY: ${completes.join(', ')}` : null,
    };
}

// M4: when the unlocked pool has fewer chips left than the draft shows (every chip maxed or
// the 6-chip cap reached), Salvage cards fill the gap, so a draft is never empty or forced.
const SALVAGE_PREFIX = 'salvage:';
export const SALVAGE_PATCH_FRAC = 0.15;
/** Run Shards a Salvage Data card pays after the cleared wave `wave` (1-based): W12 46, W20 70. */
export const salvageShards = (wave) => 10 + 3 * Math.max(1, wave);
function salvageCards(wave) {
    return [
        {
            id: `${SALVAGE_PREFIX}shards`, salvage: true, name: 'SALVAGE DATA',
            description: `No chip fits. Strip it for ${salvageShards(wave)} Shards to spend at the Glitch Market.`,
            color: 0xffb050, tag: `+${salvageShards(wave)} SHARDS`, synergy: null,
        },
        {
            id: `${SALVAGE_PREFIX}patch`, salvage: true, name: 'FIELD PATCH',
            description: `No chip fits. Burn it to restore ${Math.round(SALVAGE_PATCH_FRAC * 100)}% of your max HP.`,
            color: 0x66ff88, tag: `+${Math.round(SALVAGE_PATCH_FRAC * 100)}% HP`, synergy: null,
        },
    ];
}

export class GameScene extends Phaser.Scene {
    constructor() {
        super({ key: 'Game' });
    }

    preload() {
        // Already-loaded keys are skipped, so restarts don't reload anything.
        preloadSprites(this);
    }

    create(data) {
        // RunConfig (Phase 2): from LoadoutScene (start data, kept in the registry so
        // R-restarts reuse it), else the saved loadout. Locked picks fall back to defaults.
        // 2-phone co-op (net/coopNet.js): the Host simulates, the Guest only renders snapshots.
        const net = this.registry.get('coop');
        this.netRole = net && net.remote ? net.remote : null;
        this.snap = null;
        const fromStart = (data && data.runConfig) || (this.netRole === 'guest' && net.runConfig) || null;
        if (fromStart) this.registry.set('runConfig', fromStart);
        // A Daily Run (menu DAILY RUN) stays daily through R-restarts; a normal start clears it.
        if (fromStart) this.registry.set('dailyRun', data.daily === true);
        const picked = fromStart || this.registry.get('runConfig');
        this.runConfig = resolveRunConfig(picked ? {
            character: picked.characterId, weapon: picked.weaponId, ability: picked.abilityId, biome: picked.biomeId,
        } : getLoadout());
        // The Guest runs the Host's resolved run as is: its own save may not own that stage or hero.
        if (this.netRole === 'guest' && net.runConfig) this.runConfig = net.runConfig;
        this.biomeMap = this.runConfig.mapId ? MAPS[this.runConfig.mapId] : null;
        // Biome runs read their waves from data/biomeWaves.js (systems/BiomeWaves.js).
        this.biomeRun = isBiomeRun(this.runConfig);
        this.biomeWave = null;   // the current biome wave (waveAt result)
        this.portal = null;      // an open Portal (exit / next biome), see openPortal()
        this.portalEnter = null;
        this.lastWardenX = null;
        // Hooks (src/data/hooks.js) go out on this scene's emitter as 'hook:<name>'.
        this.hooks = new HookBus(this.events);
        this.decoys = [];        // live Shadow Decoys (nearestPlayer prefers them)
        this.kunais = [];        // Twin Kunai throwing daggers in flight
        this.worldWidth = CONFIG.WORLD_WIDTH;
        this.worldMargin = CONFIG.PLAYER_WIDTH;
        if (this.physics.world.isPaused) this.physics.world.resume();
        this.time.paused = false; // the clock keeps its paused flag across restarts
        this.skins = [];
        createAnimations(this); // skips keys that already exist, so R-restarts are safe
        // Bumped every run: async chains (perk cards, comms) from an older run stop.
        this.runId = (this.runId || 0) + 1;

        this.cameras.main.setBackgroundColor(CONFIG.BG_COLOR);
        // Camera shake follows the pause-menu setting: the one gate for every shake call.
        const mainCam = this.cameras.main;
        if (!mainCam.shakeUngated) {
            mainCam.shakeUngated = mainCam.shake;
            mainCam.shake = function gatedShake(...args) {
                return settings.get('shake') ? this.shakeUngated(...args) : this;
            };
        }
        this.physics.world.setBounds(0, 0, CONFIG.WORLD_WIDTH, CONFIG.WORLD_HEIGHT);
        this.input.mouse.disableContextMenu();

        this.input.once('pointerdown', () => audio.unlock());
        this.input.keyboard.once('keydown', () => audio.unlock());

        this.gameOver = false;
        this.victory = false;
        this.vanceDefeated = false;  // set by onVanceDefeated (wave 30 final boss)
        this.lastBossDefeat = null;
        this.vanceDamageTaken = false; // any hit taken while Dr. Vance is up (chronosGod)
        this.trueEnding = false;       // Vance fell on wave 30: True Ending plays after the outro
        this.vanceHitlessTracked = false; // PHANTOM BLADE: only the wave-30 Vance fight counts
        this.runTime = 0;
        this.kills = 0;
        this.combo = 0;
        this.maxCombo = 0;
        this.perfectParries = 0; // every successful parry this run (Run Summary)
        audio.setMusicRate(1);   // no boss Phase 2 tempo carried in from a previous run
        this.currentWave = 0;
        this.waveState = 'spawning'; // src/waves.js "wave state": spawning, active, intermission, portal, complete
        this.waveBacklog = [];      // scheduled enemies over the wave's maxConcurrent cap
        this.scheduledCount = 0;    // enemies this wave has planned (see beginWave)
        this.spawnedCount = 0;      // ...of which have spawned
        this.waveBossId = null;     // the boss or Warden of this wave (save v3 progress)
        this.saveFlushMs = 0;       // run time since the last save flush
        this.waveElites = 0;       // Elites rolled this wave (onboarding caps them)
        this.waveEliteCap = null;
        this.minionCap = 0;         // boss-wave minions alive at once (src/waves.js BOSS_MINION_CAPS)
        this.minionTimer = 0;

        // XP and level-ups. Skills live on the (new) Player, so they start off every run.
        this.xp = 0;
        this.level = 1;
        this.pendingLevelUps = 0;
        this.skillSelectActive = false;
        this.skillOffers = null;

        this.dialogueTone = 'cold';
        this.dialogueActive = false;
        this.dialogueRunner = new DialogueRunner(this);

        this.records = this.loadRecords();

        // Permanent upgrades -> this run's stats. Computed locally; CONFIG is never changed.
        this.upgrades = loadUpgrades();
        this.stats = effectiveStats(this.upgrades);
        // Heat (Phase K): fixed for the whole run, read once from the save.
        this.heat = getHeatState().selected;
        this.heatMods = heatModifiers(this.heat);
        this.heatUnlocked = null;    // set on a full clear that unlocks the next Heat
        this.runFinalized = false;   // finalizeRun banks the run once (archive, Mastery)
        // Retention: Assist (flags the run), the run seed (a Daily Run uses the day, so the
        // same day replays the same rolls), Data-Cache state and the recap's counters.
        this.assist = getAssist();
        this.assistUsed = assistActive(this.assist);
        this.dailyDay = this.registry.get('dailyRun') ? dayId() : null;
        // A normal run keeps RunState.runSeed through R-restarts (src/runState.js).
        this.runMode = RunState.mode;
        this.runSeed = this.dailyDay ?? ensureRunSeed();
        seedGameRng(this.runSeed);
        this.cacheCount = 0;
        this.cacheReveal = null;
        this.runStats = { parries: 0, hitsTaken: 0, damageDealt: 0, minHpFrac: 1, damageBySource: {} };
        this.waveCombatMs = 0;   // combat time of the current wave (draft, market and pauses excluded)
        this.waveLog = [];       // { wave, ms, min, max, over } per cleared wave: the pacing telemetry (src/waves.js waveLengthBudget)
        this.retention = null;
        this.bestWaveBefore = getCharacterState().bestWave;
        this.runSummary = null;
        // Loadout weapon (weapons.js via CONFIG.WEAPONS). A fresh save has KATANA.
        this.weapon = CONFIG.WEAPONS[this.runConfig.weaponId];
        this.shards = getShards();
        this.shardsEarned = 0;
        this.shardsAwarded = false;
        this.runShards = 0;          // shards picked up / dropped this run, banked at the end
        // Every in-run grant goes through economy.awardShards (src/economy.js) into this total.
        this.shardSink = (n) => {
            this.runShards += n;
            // shardHoarder tracks the peak balance: banked shards plus this run's haul.
            this.announceAchievements(recordShards(this.shards + this.runShards));
        };
        economy.bindShardSink(this.shardSink);
        this.shopBought = {};        // upgrade id -> times bought this run
        this.shopDamageMult = 1;     // shard shop EDGE
        this.shardFraction = 0;      // remainder from multiplied kill drops
        this.synergies = new Set();  // active synergy ids (src/synergies.js), for the run
        this.pacts = { accepted: [], offered: [] }; // Risk Pacts (src/pacts.js): pacts, gate waves
        this.pactSelectActive = false;
        this.marketActive = false;   // the Glitch Market card is open (offerMarket)
        this.chipResolve = null;     // resolves the post-wave chip draft (offerChips)

        // Combo rank, run-only perks, chest buff, Arcane Slash waves.
        this.comboTimer = 0;
        this.perks = createPerkState();
        this.perkSelectActive = false;
        this.perkOffers = null;
        this.perkResolve = null;
        this.tacticalSelectActive = false; // Endless Rotation's between-biome pick (offerTactical)
        this.overdriveUntil = 0;
        this.arcaneWaves = [];
        this.bounty = null;          // this wave's side goal (wave 2+), see startBounty()
        this.threatGfx = null;       // off-screen threat arrows (updateThreatIndicators)
        this.offscreenThreats = [];

        this.enemies = [];
        this.boss = null;
        this.bullets = [];

        // Floor, walls, backdrop and the first stage's platforms (arena.js).
        this.arena = new Arena(this);
        this.arena.buildStatic();
        if (this.biomeMap) this.arena.applyMap(this.biomeMap);
        else this.arena.applyTheme(0);
        this.solidPlatforms = this.arena.solid;
        this.oneWayPlatforms = this.arena.oneWay;
        this.props = new Props(this);
        this.miniEvents = new MiniEvents(this); // Risk Crate / Neon Surge (src/miniEvents.js)

        this.timeController = new TimeController(this);
        this.vfx = new VFXManager(this);
        this.netFx = [];
        if (this.netRole === 'host') this.mirrorVfx();
        this.cameras.main.resetFX(); // no shake/flash carried over from a previous run
        // Cyber Arena: the parry -> i-frames -> damage order for hits on the heroes,
        // and the neon bloom (WebGL; G toggles it).
        this.combat = new CombatResolver(this);
        this.applyBloom();

        // Local co-op (Phase O): the menu's CO-OP lobby sets registry 'coop' = { p2Pad }.
        // Player 2 plays on that controller; Player 1 keeps keyboard, mouse and other pads.
        const coop = net;
        this.coop = !!(coop && (Number.isInteger(coop.p2Pad) || coop.remote));
        this.p2Pad = this.coop ? coop.p2Pad : null;
        // Character (Phase S): picked in the menu. Co-op: Player 2 runs the same hero
        // unless the lobby gave it its own (registry coop.p2Character).
        this.character = resolveCharacter(this.runConfig.characterId);
        const p2Id = this.coop && coop.p2Character && CHARACTERS[coop.p2Character] ? coop.p2Character : this.character.id;
        this.p2Character = resolveCharacter(p2Id);
        const baseHp = Math.round(this.stats.maxHp * this.heatMods.playerHpMult);
        const maxHp = characterMaxHp(baseHp, this.character.id);
        const p2MaxHp = characterMaxHp(baseHp, this.p2Character.id);

        this.player = new Player(
            this,
            200,
            CONFIG.ARENA_HEIGHT - 120,
            this.timeController,
            this.vfx,
            { maxHp, slot: 1, padIndices: () => padsForPlayer(1, this.p2Pad) }
        );
        this.players = [this.player];
        if (this.coop) {
            this.players.push(new Player(this, 290, CONFIG.ARENA_HEIGHT - 120, this.timeController, this.vfx, {
                maxHp: p2MaxHp, slot: 2, useKeyboard: false, padIndices: () => padsForPlayer(2, this.p2Pad),
            }));
        }
        this.player2 = this.players[1] || null;
        if (this.netRole === 'host') {
            // Phone 2's buttons arrive over the wire in the same shape as a controller.
            this.player2.readPad = () => ({ ...emptyPadState(), ...coopNet.remoteInput });
        }
        // Phones and tablets (or ?touch=1): the UI scene draws on-screen buttons (Player 1).
        this.touchMode = touchControlsEnabled();
        for (const pl of this.players) {
            pl.damageTakenMult = this.heatMods.enemyDamageMult * (this.coop ? CONFIG.COOP_DAMAGE_MULT : 1);
            pl.touchMode = pl.slot === 1 && this.touchMode;
            // The sprite shows facing itself, so the white facing pip is no longer needed.
            pl.facingIndicator.setVisible(false);
            pl.setWeapon(this.weapon);
            const ch = this.characterOf(pl);
            pl.setCharacter(ch);
            // Cyber Arena hero fields (data/characters.js): damage taken, Deflect window, trail colour.
            const cd = CHARACTER_DATA[ch.id];
            pl.damageTakenMult *= cd.stats.damageTaken ?? 1;
            pl.parryWindowMs = cd.parryWindowMs ?? null;
            pl.damageTakenMult *= this.assist.damageTakenMult;
            pl.parryBonusMs = parryWindowBonus(cd.parryWindowBonusMs, this.assist);
            pl.autoAim = this.assist.autoAimStrength;
            pl.trailColor = cd.trailColor ?? cd.silhouette.colors[0];
            if (this.biomeMap) pl.setBiomeGravity(this.biomeMap.atmosphere.gravityScale);
            // Active ability: its own slot in the player's AbilitySystem. A co-op Player 2
            // on a hero of its own brings that hero's signature ability.
            const abilityId = pl.slot === 2 && ch.id !== this.character.id ? CHARACTER_DATA[ch.id].startingAbilityId : this.runConfig.abilityId;
            pl.abilityCtl = new AbilityController(this, pl, abilityId);
            pl.kineticCount = 0; // Kinetic Armor: hits taken + blocked since the last slam
            pl.abilities.on('activate', (e) => {
                if (e.slot !== 'ability') return;
                this.hooks.emit('onAbilityActivate', {
                    player: pl, abilityId: e.abilityId, effectType: e.effectType, cooldownMs: e.cooldownMs,
                });
            });
        }
        // Armory closed moments ago (menu.js): keep its click from turning into a slash.
        // A button held since a menu panel opened must be released before it slashes.
        if (this.registry.get('requireRelease')) this.player.prevLeftClick = true;
        this.registry.remove('requireRelease');
        const lockUntil = this.registry.get('attackLockUntil');
        if (typeof lockUntil === 'number' && lockUntil > performance.now()) this.player.lockAttack(lockUntil);
        this.registry.remove('attackLockUntil');
        for (const pl of this.players) {
            // Heroes with their own sheet keep their colours (the P1 / P2 tags tell them
            // apart); the kit heroes are tinted, Player 2 orange as before.
            const art = CHARACTER_DATA[this.characterOf(pl).id].art;
            const tint = art ? null : pl.slot === 2 ? CONFIG.COOP_P2_TINT : CHARACTERS[this.character.id].tint;
            pl.skin = new CharacterSkin(this, pl, 'player', { baseTint: tint, anim: art && this.anims.exists(`${art.anim}-idle`) ? art.anim : null });
            this.skins.push(pl.skin);
            this.physics.add.collider(pl.sprite, this.solidPlatforms);
            const dropThrough = (playerSprite, platform) => {
                if (pl.downHeld() && playerSprite.body.bottom <= platform.body.top + 6) {
                    return false;
                }
                return true;
            };
            this.physics.add.collider(pl.sprite, this.oneWayPlatforms, null, dropThrough);
            // Biome elevators (Phase 3): one-way like the fixed ledges.
            this.physics.add.collider(pl.sprite, this.arena.moving, null, dropThrough);
        }
        // Co-op name tags over each hero.
        this.playerTags = this.coop
            ? this.players.map((pl) => this.add
                .text(pl.sprite.x, pl.sprite.y - 48, `P${pl.slot}`, {
                    fontFamily: CONFIG.UI_FONT, fontSize: '13px', fontStyle: 'bold',
                    color: pl.slot === 2 ? '#ffb050' : '#66e0ff', backgroundColor: '#0a0c11',
                    padding: { x: 4, y: 1 },
                })
                .setOrigin(0.5, 1)
                .setDepth(12))
            : [];

        // The camera follows the player across the wide arena (it never scrolls vertically).
        // Co-op: it follows the midpoint of the heroes still standing.
        const cam = this.cameras.main;
        cam.setBounds(0, 0, CONFIG.WORLD_WIDTH, CONFIG.WORLD_HEIGHT);
        this.camFocus = null;
        if (this.coop) {
            this.camFocus = this.add.zone(this.focusX(), this.player.sprite.y, 1, 1);
            cam.startFollow(this.camFocus, true, CONFIG.CAMERA_LERP, CONFIG.CAMERA_LERP);
        } else {
            cam.startFollow(this.player.sprite, true, CONFIG.CAMERA_LERP, CONFIG.CAMERA_LERP);
        }

        if (this.scene.isActive('UI')) this.scene.stop('UI');
        this.scene.launch('UI', {
            player: this.player,
            gameScene: this,
        });

        // Biome runs (Phase 3) have no story: no intro, no radio, no outro.
        this.netAcc = 0;
        this.netEndSent = false;
        this.netEnemies = [];
        this.netBullets = [];
        this.netSprites = [];
        this.cardWaitMs = 0;
        this.netWait = this.netRole
            ? this.add.text(CONFIG.ARENA_WIDTH / 2, 110, '', { fontFamily: CONFIG.UI_FONT, fontSize: '22px', fontStyle: 'bold', color: '#ffdd66', backgroundColor: '#0a0c11', padding: { x: 10, y: 4 } })
                .setOrigin(0.5).setScrollFactor(0).setDepth(500).setVisible(false)
            : null;
        this.netHaz = this.netRole === 'guest' ? this.add.graphics().setDepth(8) : null;
        this.netGfx = this.netRole === 'guest' ? this.add.graphics().setDepth(11) : null;
        if (this.netRole === 'guest') {
            // No wave, enemy or physics simulation here: positions come from the Host.
            this.physics.world.pause();
            coopNet.on('snapshot', (d) => {
                this.snap = d;
                for (const [name, ...args] of d.fx || []) if (this.netFx.length < 120) this.netFx.push([name, args]);
            });
            coopNet.on('card', ({ level, offers, wave = 0 }) => {
                this.skillSelectActive = true;
                this.skillOffers = offers;
                this.events.emit('skill-select', { level, offers, owner: 2, wave });
            });
            coopNet.on('rewind', () => { this.scene.stop('UI'); this.scene.restart(); });
            coopNet.on('disconnected', () => { this.scene.stop('UI'); this.scene.start('MenuScene'); });
        } else {
            if (this.netRole === 'host') {
                coopNet.on('pick', (id) => { if (this.skillOwner && this.skillOwner.slot === 2) this.chooseSkill(id); });
                // Phone 2 left mid-card: take the first offer so the run never hangs.
                coopNet.on('disconnected', () => {
                    if (this.skillSelectActive && this.skillOwner && this.skillOwner.slot === 2) this.chooseSkill(this.skillOffers[0].id);
                });
            }
            this.time.delayedCall(0, () => {
                if (this.biomeRun) this.spawnWave(0);
                else this.playIntro().then(() => this.spawnWave(0));
            });
        }

        // Skins follow hitboxes after Arcade's own post-update, so they never lag a frame.
        this.events.on('postupdate', this.syncSkins, this);

        this.input.keyboard.on('keydown-R', this.handleRestart, this);
        this.input.keyboard.on('keydown-M', this.toggleMute, this);
        // Pause menu (ESC, or Start on a controller through the UI scene).
        this.pauseMenuActive = false;
        this.input.keyboard.on('keydown-ESC', this.onPauseKey, this);
        this.input.keyboard.on('keydown-G', this.toggleGlow, this);
        this.input.keyboard.on('keydown', this.skipCacheReveal, this);
        this.input.on('pointerdown', this.skipCacheReveal, this);
        audio.duckMusic(false);
        audio.startMusic();
        this.events.on('skill-chosen', this.chooseSkill, this);
        this.events.on('perk-chosen', this.choosePerk, this);
        this.events.on('player-slash', this.onPlayerSlash, this);
        this.events.on('player-damaged', this.onPlayerDamaged, this);
        this.events.on('player-landed', this.onPlayerLanded, this);
        this.events.on('player-dash', this.onPlayerDash, this);
        this.hooks.on('onDamaged', this.onHookDamaged, this);
        this.hooks.on('onDamaged', this.onHookAutopsy, this);
        this.events.on('market-chosen', this.chooseMarket, this);
        this.hooks.on('onParry', this.onHookParry, this);
        this.hooks.on('onHit', this.onHookHit, this);
        this.hooks.on('onHit', this.onHookHitPassives, this);
        this.hooks.on('onDash', this.onHookDashPassives, this);
        this.emberMines = [];    // RAZE Blast Step mines (world-time fuses, no timers)
        this.lastStaticArc = null;
        this.lastLandShock = null;
        this.lastKineticSlam = null;
        // District hazards (Phase T): pads, barriers or vents, rebuilt every wave.
        this.hazards = new Hazards(this);
        // Biome hazards (Phase 3, biome runs only): built per biome, off on Warden waves.
        this.biomeHazards = new BiomeHazards(this);
        if (this.biomeMap) this.biomeHazards.build(this.biomeMap);
        for (const pl of this.players) this.physics.add.collider(pl.sprite, this.hazards.barrierGroup);
        this.trails = [];        // VEX Afterimage trails
        // Protocol Chips (M2): a build per player, drafted on the level-ups the skills
        // no longer fill. The Host runs every chip; a Guest only shows cards.
        for (const pl of this.players) pl.chips = new ChipManager();
        this.chipRngs = {};
        this.chipDraftWave = {}; // slot -> wave index of its last chip draft: at most one per wave (chipOffers)
        this.lastHit = null;
        this.chipFx = this.netRole === 'guest' ? null : new ChipEffects(this);
        // Chip mastery (M7): lifetime picks at the start of this run + picks this run.
        this.chipMasteryStart = { ...loadSave().chips.mastery };
        this.chipPicksRun = {};
        this.sigilsKnown = new Set(loadSave().chips.sigils); // M8: a synergy's first completion ever earns its sigil
        // Daily Run (M7): every hero starts with the day's chip, free (not a pick).
        if (this.dailyDay !== null && this.chipFx) for (const pl of this.players) this.grantChip(pl, dailyChip(this.dailyDay), { free: true });
        this.events.once('shutdown', () => {
            economy.unbindShardSink(this.shardSink);
            audio.setMusicRate(1); // restart, quit to menu: no Phase 2 tempo leaks out
            this.miniEvents.destroy();
            for (const pl of this.players) if (pl.abilityCtl) pl.abilityCtl.destroy();
            this.hooks.off('onDamaged', this.onHookDamaged, this);
            this.hooks.off('onDamaged', this.onHookAutopsy, this);
            this.events.off('market-chosen', this.chooseMarket, this);
            this.marketActive = false;
            this.marketDeals = null;
            this.marketResolve = null;
            this.chipResolve = null;
            this.hooks.off('onParry', this.onHookParry, this);
            this.hooks.off('onHit', this.onHookHit, this);
            this.hooks.off('onHit', this.onHookHitPassives, this);
            this.hooks.off('onDash', this.onHookDashPassives, this);
            this.clearEmberMines();
            if (this.chipFx) this.chipFx.destroy();
            this.chipFx = null;
            for (const k of this.kunais) k.g.destroy();
            this.kunais = [];
            if (this.portal) this.portal.destroy();
            this.portal = null;
            this.decoys = [];
            for (const ev of ['snapshot', 'card', 'pick', 'disconnected']) coopNet.on(ev, null);
            coopNet.on('rewind', null);
            this.input.keyboard.off('keydown-R', this.handleRestart, this);
            this.input.keyboard.off('keydown-M', this.toggleMute, this);
            this.input.keyboard.off('keydown-ESC', this.onPauseKey, this);
            this.input.keyboard.off('keydown-G', this.toggleGlow, this);
            this.input.keyboard.off('keydown', this.skipCacheReveal, this);
            this.input.off('pointerdown', this.skipCacheReveal, this);
            this.pauseMenuActive = false;
            audio.stopMusic(false); // the next run's create() asks for it again
            this.bounty = null;
            this.events.off('skill-chosen', this.chooseSkill, this);
            this.events.off('perk-chosen', this.choosePerk, this);
            this.events.off('player-slash', this.onPlayerSlash, this);
            this.events.off('player-damaged', this.onPlayerDamaged, this);
            this.events.off('player-landed', this.onPlayerLanded, this);
            this.events.off('player-dash', this.onPlayerDash, this);
            this.hazards.destroy();
            this.biomeHazards.destroy();
            for (const t of this.trails) for (const seg of t.segments) seg.g.destroy();
            this.trails = [];
            this.perkSelectActive = false;
            this.perkOffers = null;
            this.perkResolve = null; // a restart never resolves the old run's card promise
            this.events.off('tactical-chosen');
            this.events.off('pact-chosen');
            this.tacticalSelectActive = false;
            this.skillSelectActive = false;
            this.skillOffers = null;
            this.pendingLevelUps = 0;
            this.time.paused = false;
            this.events.off('postupdate', this.syncSkins, this);
            this.vfx.reset();
            this.dialogueRunner.destroy();
        });
    }

    syncSkins(time) {
        // Arena clamps run after the physics step, so a fast lunge can't overshoot for a frame.
        for (const e of this.enemies) {
            if (!e.dead && e.clampToArena && e.sprite.active) e.clampToArena();
        }
        if (this.coop && this.netRole !== 'guest') this.leashPlayers();
        for (const skin of this.skins) skin.sync(time);
        for (const e of this.enemies) {
            if (e.aura && e.sprite.active) e.aura.setPosition(e.sprite.x, e.sprite.y);
        }
        if (this.coop) {
            for (const pl of this.players) if (pl.skin) pl.skin.sprite.setVisible(!pl.downed); // the Guest never runs reviveOne, so show again here
            this.playerTags.forEach((tag, i) => {
                const pl = this.players[i];
                const secs = Math.ceil((pl.reviveLeft || 0) / 1000);
                tag.setText(!pl.downed ? `P${pl.slot}` : pl.eliminated ? `P${pl.slot} OUT`
                    : `P${pl.slot} DOWN ${secs}s${pl.reviveProg > 0 ? ` ${Math.round(100 * pl.reviveProg / CONFIG.COOP_REVIVE_HOLD)}%` : ' · stand close'}`);
                tag.setVisible(true).setPosition(pl.sprite.x, pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2 - 34);
            });
            if (this.camFocus) this.camFocus.setPosition(this.focusX(), this.player.sprite.y);
        }
    }

    // ----- Phase R: landing shockwave and ground hazards -----

    /** A hero landed. After an aerial slash (and off cooldown) the landing pushes enemies away. */
    onPlayerLanded(pl, info) {
        if (!info || pl.downed || !info.aerialSlash) return;
        const now = performance.now();
        if (now < pl.landShockReadyAt) return; // one landing wave per cooldown, never stacked
        pl.landShockReadyAt = now + CONFIG.LAND_SHOCK_COOLDOWN_MS;
        this.landShockwave(pl);
    }

    landShockwave(pl) {
        const x = pl.sprite.x;
        const y = pl.sprite.y + CONFIG.PLAYER_HEIGHT / 2;
        const R = CONFIG.LAND_SHOCK_RADIUS;
        this.vfx.landShock(x, y, R, pl.slot === 2 ? CONFIG.COOP_P2_TINT : CONFIG.PLAYER_COLOR);
        let hits = 0;
        for (const e of this.enemies) {
            if (e.dead || e.hovers || !e.sprite.body) continue;
            const dx = Math.abs(e.sprite.x - x) - e.width / 2;
            const dy = Math.abs(e.sprite.y - pl.sprite.y);
            if (dx > R || dy > R) continue;
            const dir = Math.sign(e.sprite.x - x) || 1;
            e.sprite.body.setVelocity(dir * CONFIG.LAND_SHOCK_KNOCKBACK, CONFIG.LAND_SHOCK_LIFT);
            hits++;
        }
        this.lastLandShock = { x, y, hits, at: performance.now() };
        this.events.emit('land-shockwave', this.lastLandShock);
    }

    // ----- Phase 2: hooks, character passives and weapon traits -----
    // Every number comes from src/data (PASSIVES = characters.js passive.params,
    // weapon.special.params = weapons.js).

    /**
     * Player-caused damage that landed: emits onHit, then registers a kill. Every
     * source (slash, trail, kunai, deflect, ability) reports through here.
     */
    reportHit(pl, e, res, damage, source, comboStep = null) {
        if (res !== 'hit' && res !== 'kill') return;
        this.lastHit = { pl, e, airborne: !!(pl && pl.sprite && pl.sprite.body && pl.isAirborne()) };
        this.hooks.emit('onHit', { player: pl, enemy: e, damage, source, comboStep, result: res });
    }

    /** Damages an enemy from a player-side effect (trail, kunai, ability): spark, onHit, kill. */
    hitEnemy(pl, e, damage, { source, fromX = pl.sprite.x, dir = pl.facing, combo = true, crit = false } = {}) {
        if (!e || e.dead) return null;
        const res = e.takeHit(fromX, dir, damage);
        if (res !== 'hit' && res !== 'kill') return res;
        this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
        damageNumberAt(this.vfx, e, damage, { crit });
        this.reportHit(pl, e, res, damage, source);
        if (res === 'kill') this.registerKill(e, { combo });
        return res;
    }

    /** What a blocked melee attack would have dealt (for onDamaged { blocked: true }). */
    meleeDamageOf(e) {
        if (e.def && typeof e.def.damage === 'number') return e.def.damage; // archetypes
        if (e.kind === 'vance') return CONFIG.VANCE_LUNGE_DAMAGE;
        if (e.kind === 'phantom') return CONFIG.PHANTOM_DASH_DAMAGE;
        if (e.type === 'drone') return CONFIG.DRONE_DAMAGE;
        return CONFIG.RUSHER_DAMAGE * (e.damageMult ?? 1);
    }

    /** A parry: onParry, then onDamaged { blocked: true } (the fixed order in hooks.js). */
    reportParry(pl, { kind, bullet = null, enemy = null, amount }) {
        this.parryPulse(pl, bullet ? bullet.sprite : enemy ? enemy.sprite : null);
        // Perfect Parry: dash cooldown back to 0, the next slash +50%, 40 ms hitstop.
        this.perfectParries++;
        pl.dashCooldownTimer = 0;
        pl.empowerNextSlash = true;
        this.timeController.triggerHitstop(CONFIG.MICRO_HITSTOP);
        pl.lastParryPerfect = this.parryIsPerfect(pl);
        if (pl.lastParryPerfect) this.runStats.perfectParries = (this.runStats.perfectParries || 0) + 1;
        this.hooks.emit('onParry', { player: pl, kind, bullet, enemy, amount });
        this.hooks.emit('onDamaged', { player: pl, amount, blocked: true, source: kind });
    }

    /**
     * Perfect parry (Protocol Chips): the block landed within PERFECT_PARRY_MS of the blade
     * going live, or of a Deflect window opening. Every parry keeps its usual rewards;
     * only chips (Riposte Cascade, Ion Siphon) read this.
     */
    parryIsPerfect(pl) {
        if (pl.slashState === 'active') {
            const windowMs = pl.currentSwing().parryWindowMs + (pl.parryBonusMs || 0);
            return windowMs - pl.slashTimer <= PERFECT_PARRY_MS;
        }
        if (pl.isParrying() && typeof pl.parryStartedAt === 'number') return this.runTime - pl.parryStartedAt <= PERFECT_PARRY_MS;
        return false;
    }

    /**
     * Parry feedback on top of parryImpact's flash: a white ring that snaps out from the
     * contact point and a short white camera flash. The ring's tween destroys it.
     */
    parryPulse(pl, at) {
        const x = at ? at.x : pl.sprite.x;
        const y = at ? at.y : pl.sprite.y;
        const ring = this.add.circle(x, y, 10).setStrokeStyle(3, 0xffffff, 0.95).setDepth(16);
        this.tweens.add({ targets: ring, scale: 4.5, alpha: 0, duration: 220, ease: 'Cubic.easeOut', onComplete: () => ring.destroy() });
        this.cameras.main.flash(70, 255, 255, 255, false);
    }

    /** KINETIC ARMOR (Titan-09): every Nth hit taken or blocked fires a shockwave slam. */
    /** Autopsy: damage TAKEN by source (a blocked hit is a parry, not damage). */
    onHookAutopsy({ amount, blocked, source }) {
        if (blocked) return;
        const by = this.runStats.damageBySource;
        by[source] = (by[source] || 0) + Math.round(amount || 0);
    }

    onHookDamaged({ player: pl }) {
        if (!pl || pl.passive !== 'KINETIC_ARMOR' || pl.downed) return;
        const P = PASSIVES.KINETIC_ARMOR;
        pl.kineticCount += 1;
        if (pl.kineticCount % P.every === 0) this.kineticSlam(pl, P);
    }

    kineticSlam(pl, P) {
        const x = pl.sprite.x;
        const y = pl.sprite.y;
        this.vfx.landShock(x, y + CONFIG.PLAYER_HEIGHT / 2, P.radius, CHARACTERS[pl.character].color);
        this.cameras.main.shake(CONFIG.SHAKE_DURATION, CONFIG.SHAKE_INTENSITY);
        let hits = 0;
        for (const e of this.enemies.slice()) {
            if (e.dead || Math.hypot(e.sprite.x - x, e.sprite.y - y) > P.radius + e.width / 2) continue;
            const dir = Math.sign(e.sprite.x - x) || 1;
            e.invincibleUntil = 0;
            const res = this.hitEnemy(pl, e, this.playerDamage() * P.damage, { source: 'kinetic_armor', fromX: x, dir, combo: false });
            if (res && !e.dead && !e.hovers && e.sprite.body) e.sprite.body.setVelocity(dir * P.knockback, P.lift);
            if (res) hits++;
        }
        this.lastKineticSlam = { x, y, hits, count: pl.kineticCount, at: this.runTime };
    }

    /** A hero's resolved character: Player 2 may run its own (co-op lobby pick). */
    characterOf(pl) {
        return pl && pl.slot === 2 && this.p2Character ? this.p2Character : this.character;
    }

    /**
     * NIGHTFALL (Phantom): a kill within windowMs of Void Step refunds part of its
     * cooldown (once per step). STATIC CHARGE (Volt): every Nth landed slash arcs to the
     * nearest other enemy in range (the arc is an 'ability' hit, so it never counts itself).
     */
    onHookHitPassives({ player: pl, enemy, source, result }) {
        if (!pl || pl.downed) return;
        if (pl.passive === 'NIGHTFALL' && result === 'kill' && !pl.voidStepRefunded
            && pl.voidStepAt !== undefined && this.runTime - pl.voidStepAt <= PASSIVES.NIGHTFALL.windowMs) {
            pl.voidStepRefunded = true;
            if (pl.abilities.has('ability')) pl.abilities.refund('ability', PASSIVES.NIGHTFALL.refund);
        }
        if (pl.passive === 'STATIC_CHARGE' && source === 'slash') {
            const P = PASSIVES.STATIC_CHARGE;
            pl.staticCount = (pl.staticCount || 0) + 1;
            if (pl.staticCount % P.every !== 0 || !enemy) return;
            let next = null;
            let best = P.range;
            for (const e of this.enemies) {
                if (e.dead || e === enemy || !e.sprite.active) continue;
                const d = Math.hypot(e.sprite.x - enemy.sprite.x, e.sprite.y - enemy.sprite.y);
                if (d <= best) { best = d; next = e; }
            }
            if (!next) return;
            const g = this.add.graphics().setDepth(15);
            g.lineStyle(3, 0x3ef0ff, 1).lineBetween(enemy.sprite.x, enemy.sprite.y, next.sprite.x, next.sprite.y);
            this.tweens.add({ targets: g, alpha: 0, duration: 180, onComplete: () => g.destroy() });
            next.invincibleUntil = 0;
            const dir = Math.sign(next.sprite.x - enemy.sprite.x) || 1;
            this.hitEnemy(pl, next, this.playerDamage() * P.damage, { source: 'ability', fromX: enemy.sprite.x, dir, combo: false });
            this.lastStaticArc = { from: enemy, to: next, at: this.runTime };
        }
    }

    /** BLAST STEP (Raze): every dash drops an ember mine that bursts fuseMs later (world time). */
    onHookDashPassives({ player: pl }) {
        if (!pl || pl.passive !== 'BLAST_STEP' || pl.downed) return;
        const x = pl.sprite.x;
        const y = pl.sprite.y + CONFIG.PLAYER_HEIGHT / 2 - 6;
        const g = this.add.circle(x, y, 6, 0xff5a3c, 1).setStrokeStyle(2, 0xffb347, 1).setDepth(12);
        this.tweens.add({ targets: g, scale: 1.6, duration: 120, yoyo: true, repeat: -1 });
        this.emberMines.push({ pl, x, y, g, left: PASSIVES.BLAST_STEP.fuseMs });
    }

    updateEmberMines(delta) {
        if (!this.emberMines.length) return;
        const world = this.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        const P = PASSIVES.BLAST_STEP;
        for (const m of this.emberMines.slice()) {
            m.left -= dt;
            if (m.left > 0) continue;
            this.emberMines = this.emberMines.filter((x) => x !== m);
            this.vfx.landShock(m.x, m.y, P.radius, 0xff5a3c);
            for (const e of this.enemies.slice()) {
                if (e.dead || Math.hypot(e.sprite.x - m.x, e.sprite.y - m.y) > P.radius + e.width / 2) continue;
                const dir = Math.sign(e.sprite.x - m.x) || 1;
                e.invincibleUntil = 0;
                const res = this.hitEnemy(m.pl, e, this.playerDamage() * P.damage, { source: 'ability', fromX: m.x, dir, combo: false });
                if (res && !e.dead && !e.hovers && e.sprite.body) e.sprite.body.setVelocityX(dir * P.knockback);
            }
            this.tweens.killTweensOf(m.g);
            m.g.destroy();
        }
    }

    clearEmberMines() {
        for (const m of this.emberMines || []) {
            this.tweens.killTweensOf(m.g);
            if (m.g.active) m.g.destroy();
        }
        this.emberMines = [];
    }

    /** OVERCLOCK (Nyx): any parry cuts the ability cooldown. */
    onHookParry({ player: pl, kind, bullet }) {
        this.runStats.parries++;
        // SPECTRAL ECHO (Wraith): the parried shot hits for double.
        if (pl && pl.passive === 'SPECTRAL_ECHO' && kind === 'bullet' && bullet) bullet.damageMult = PASSIVES.SPECTRAL_ECHO.deflectDamageMult;
        if (!pl || pl.passive !== 'OVERCLOCK') return;
        const P = PASSIVES.OVERCLOCK;
        if (pl.abilities.has('ability')) pl.abilities.reduce('ability', P.abilityCooldownCutSec * 1000);
    }

    /** TWIN KUNAI: every Nth landed slash hit throws a piercing kunai forward. */
    onHookHit({ player: pl, enemy, source, damage }) {
        this.runStats.damageDealt += damage || 0;
        if (pl && source === 'slash') this.cyberWeaponTrait(pl, enemy);
        if (!pl || source !== 'slash' || this.weapon.special.trait !== 'thrownKunai') return;
        const K = this.weapon.special.params;
        pl.slashHitCount = (pl.slashHitCount || 0) + 1;
        if (pl.slashHitCount % K.every === 0) this.fireKunai(pl, K);
    }

    fireKunai(pl, K) {
        const dir = pl.facing < 0 ? -1 : 1;
        const x = pl.sprite.x + dir * (CONFIG.PLAYER_WIDTH / 2 + K.size);
        const g = this.add.rectangle(x, pl.sprite.y, K.size * 2, K.size / 2, this.weapon.trail.color).setDepth(15);
        this.kunais.push({ g, dir, pl, travelled: 0, hits: new Set(), K });
    }

    // Kunai move on world time like the Arcane Slash waves (frozen in hit-stop).
    updateKunais(delta) {
        if (this.kunais.length === 0) return;
        const world = this.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        for (let i = this.kunais.length - 1; i >= 0; i--) {
            const k = this.kunais[i];
            const step = (k.K.speed * dt) / 1000;
            k.g.x += k.dir * step;
            k.travelled += step;
            const r = { x: k.g.x - k.K.size, y: k.g.y - k.K.size / 2, w: k.K.size * 2, h: k.K.size };
            let spent = false;
            for (const e of this.enemies) {
                if (e.dead || k.hits.has(e) || !rectsOverlap(r, enemyRect(e))) continue;
                k.hits.add(e);
                e.invincibleUntil = 0;
                this.hitEnemy(k.pl, e, this.bladeDamage() * k.K.damageMult, { source: 'kunai', fromX: k.g.x, dir: k.dir });
                if (!k.K.pierce) { spent = true; break; }
            }
            if (spent || k.travelled >= k.K.range || k.g.x < 0 || k.g.x > CONFIG.WORLD_WIDTH) {
                k.g.destroy();
                this.kunais.splice(i, 1);
            }
        }
    }

    /**
     * Cyber Arena weapon traits on a landed slash: NEON KATANA winds the dash cooldown
     * back, CHRONO BLADE the ability cooldown, GRAVITY DAGGER tugs nearby enemies in.
     */
    cyberWeaponTrait(pl, enemy) {
        const sp = this.weapon.special;
        if (sp.trait === 'neonCharge') pl.abilities.reduce('dash', sp.params.dashRefundMs);
        else if (sp.trait === 'chronoRefund' && pl.abilities.has('ability')) pl.abilities.reduce('ability', sp.params.chronoRefundMs);
        else if (sp.trait === 'gravityPull' && enemy && !enemy.dead) this.gravityPull(enemy, sp.params);
    }

    /**
     * GRAVITY DAGGER: every other grounded enemy within radius (and roughly level with
     * the target) is pulled toward it by pullForce x 0.3 px, stopping short of contact.
     */
    gravityPull(target, P) {
        const tx = target.sprite.x;
        const ty = target.sprite.y;
        const pulled = [];
        const g = this.add.graphics().setDepth(15).setBlendMode(Phaser.BlendModes.ADD);
        g.lineStyle(2, this.weapon.trail.color, 0.9);
        for (const e of this.enemies) {
            if (e === target || e.dead || e.hovers || !e.sprite.body || !e.sprite.active) continue;
            const dx = tx - e.sprite.x;
            if (Math.abs(dx) > P.radius || Math.abs(e.sprite.y - ty) > 80) continue;
            const gap = Math.abs(dx) - (e.width + target.width) / 2 - 4;
            const step = Math.max(0, Math.min(gap, P.pullForce * 0.3));
            if (step <= 0) continue;
            const x = Phaser.Math.Clamp(e.sprite.x + Math.sign(dx) * step, this.worldMargin, this.worldWidth - this.worldMargin);
            g.lineBetween(e.sprite.x, e.sprite.y, tx, ty);
            e.sprite.body.reset(x, e.sprite.y);
            pulled.push({ enemy: e, step });
        }
        this.tweens.add({ targets: g, alpha: 0, duration: 160, onComplete: () => g.destroy() });
        this.lastGravityPull = { target, pulled, at: this.runTime };
    }

    /** The dash direction for its VFX: the dash's own direction, else velocity, else facing. */
    dashAngle(pl) {
        if (pl.dashDirection) return pl.dashDirection < 0 ? Math.PI : 0;
        const v = pl.sprite.body ? pl.sprite.body.velocity : { x: 0, y: 0 };
        if (v.x !== 0 || v.y !== 0) return Math.atan2(v.y, v.x);
        return pl.facing < 0 ? Math.PI : 0;
    }

    /** (Re)builds the camera bloom from the saved glow choice. */
    applyBloom() {
        const cam = this.cameras.main;
        if (this.bloomFX && cam.postFX) cam.postFX.remove(this.bloomFX);
        this.bloomFX = addBloom(this, cam);
    }

    /** G: neon glow on / off (saved). */
    toggleGlow(event) {
        if (event && !firstKeyEvent(event, 'glow')) return;
        setGlowEnabled(!glowEnabled());
        this.applyBloom();
        if (this.arena && this.arena.atmosphere) this.arena.atmosphere.refreshGlow();
    }

    /** onDash bridge, then AFTERIMAGE (Vex): track the dash for a crossing. */
    onPlayerDash(pl) {
        if (pl.sprite && pl.sprite.active) {
            this.vfx.dash(pl.sprite.x, pl.sprite.y, this.dashAngle(pl), pl.trailColor ?? CHARACTERS[pl.character].color);
        }
        this.hooks.emit('onDash', { player: pl });
        if (pl.passive !== 'AFTERIMAGE' || pl.downed) return;
        this.trails.push({ pl, segments: [], hit: new Set(), crossed: false, until: Infinity, lastDrop: -1e9 });
    }

    /**
     * AFTERIMAGE: while a dash lasts, its path is recorded. The first enemy the dash
     * passes through makes the trail live (it cuts each enemy once, never feeds the
     * combo) and refunds part of the dash cooldown. A dash that crosses nobody
     * leaves nothing behind.
     */
    updateTrails() {
        const T = PASSIVES.AFTERIMAGE;
        for (let i = this.trails.length - 1; i >= 0; i--) {
            const t = this.trails[i];
            const color = CHARACTERS[t.pl.character].color;
            const ps = t.pl.sprite;
            const dashing = t.pl.dashActiveTimer > 0;
            if (dashing && this.runTime - t.lastDrop >= CONFIG.AFTERIMAGE_INTERVAL) {
                t.lastDrop = this.runTime;
                const g = this.add.rectangle(ps.x, ps.y, T.trailRadius, CONFIG.PLAYER_HEIGHT - 6, color, 0.35).setDepth(8);
                t.segments.push({ x: ps.x, y: ps.y, g });
            }
            if (dashing && !t.crossed) {
                const pr = { x: ps.x - CONFIG.PLAYER_WIDTH / 2, y: ps.y - CONFIG.PLAYER_HEIGHT / 2, w: CONFIG.PLAYER_WIDTH, h: CONFIG.PLAYER_HEIGHT };
                if (this.enemies.some((e) => !e.dead && rectsOverlap(pr, enemyRect(e)))) {
                    t.crossed = true;
                    t.until = this.runTime + T.trailLifeMs;
                    t.pl.abilities.refund('dash', T.dashCooldownRefund);
                }
            }
            if (!t.crossed) {
                if (!dashing) { // the dash ended without passing through anyone
                    for (const seg of t.segments) seg.g.destroy();
                    this.trails.splice(i, 1);
                }
                continue;
            }
            const life = Math.max(0, (t.until - this.runTime) / T.trailLifeMs);
            for (const seg of t.segments) seg.g.setAlpha(0.35 * life);
            for (const e of this.enemies.slice()) {
                if (e.dead || t.hit.has(e)) continue;
                const touch = t.segments.some((seg) => Math.abs(e.sprite.x - seg.x) <= T.trailRadius + e.width / 2
                    && Math.abs(e.sprite.y - seg.y) <= T.trailRadius + e.height / 2);
                if (!touch) continue;
                t.hit.add(e);
                e.invincibleUntil = 0;
                this.hitEnemy(t.pl, e, this.playerDamage() * T.trailDamageMult, {
                    source: 'trail', fromX: e.sprite.x, dir: Math.sign(e.sprite.x - ps.x) || 1, combo: false,
                });
            }
            if (this.runTime >= t.until && !dashing) {
                for (const seg of t.segments) seg.g.destroy();
                this.trails.splice(i, 1);
            }
        }
    }

    /** FLOW STATE (Kairo): the combo window, stretched by 1 / comboDecayRate. */
    comboWindowMs() {
        const P = this.character.passive === 'FLOW_STATE' ? PASSIVES.FLOW_STATE : null;
        return P ? CONFIG.COMBO_DECAY_MS / P.comboDecayRate : CONFIG.COMBO_DECAY_MS;
    }

    /** FLOW STATE: true while the combo rank is at or above minRank. */
    flowStateActive() {
        if (this.character.passive !== 'FLOW_STATE') return false;
        const rank = this.comboRank();
        if (!rank) return false;
        const ranks = CONFIG.COMBO_RANKS.map((r) => r.rank);
        return ranks.indexOf(rank.rank) >= ranks.indexOf(PASSIVES.FLOW_STATE.minRank);
    }

    /**
     * A ground hazard (shockwave ring, plasma vent; hitsAirborne: false) touching a hero.
     * Airborne heroes are skipped. Returns the damage dealt (0 when it missed).
     */
    hitWithGroundHazard(pl, damage, fromX, { pierceDash = false, attacker = null } = {}) {
        if (!pl || pl.downed || pl.isAirborne()) return 0;
        // A brute's ring isn't dodged by dashing through it: only by being in the air.
        if (pierceDash && pl.invincibleUntil === pl.dashIframesUntil) pl.invincibleUntil = 0;
        return pl.takeDamage(damage, fromX, 'hazard', attacker) ? damage : 0;
    }

    /**
     * Phase T: from wave 11, ARCHETYPE_SHARE of a normal wave's spawns become
     * archetypes allowed at that wave (CONFIG.ARCHETYPE_TIERS). The wave keeps its size.
     * Returns the queue (changed in place).
     */
    mixArchetypes(queue, waveIndex) {
        if (waveIndex < CONFIG.ARCHETYPE_FROM_WAVE_INDEX || !queue.length) return queue;
        let types = [];
        for (const tier of CONFIG.ARCHETYPE_TIERS) if (waveIndex >= tier.from) types = tier.types;
        const n = Math.round(queue.length * CONFIG.ARCHETYPE_SHARE);
        const slots = shuffle(queue.map((_, i) => i)).slice(0, n);
        slots.forEach((slot, k) => { queue[slot] = types[k % types.length]; });
        return queue;
    }

    /** Damage feedback: rumble on that hero's controllers, a buzz on a phone. Off when muted. */
    hapticHit(pl) {
        if (audio.muted) return;
        pads.rumble(pl.padIndices(), 140, 0.7, 0.35);
        if (pl.touchMode) {
            try {
                if (navigator.vibrate) navigator.vibrate(45);
            } catch (_) { /* no vibration */ }
        }
    }

    // ----- Co-op helpers (Phase O); with one player they reduce to the solo behaviour -----

    /** Players still standing (solo: [player] unless the run is lost). */
    livePlayers() {
        return this.players.filter((pl) => !pl.downed);
    }

    /** x the camera and spawns centre on: the midpoint of the standing players. */
    focusX() {
        const live = this.livePlayers();
        const list = live.length ? live : [this.player];
        return list.reduce((sum, pl) => sum + pl.sprite.x, 0) / list.length;
    }

    /**
     * What an enemy at (x, y) targets: a live Shadow Decoy within its aggro radius,
     * else the nearest standing hero. (nearestPlayer stays hero-only for loot and HUD.)
     */
    enemyTarget(x, y) {
        for (const d of this.decoys) {
            if (!d.dead && Math.hypot(d.sprite.x - x, d.sprite.y - y) <= d.aggroRadius) return d;
        }
        return this.nearestPlayer(x, y);
    }

    /** The standing player nearest to (x, y): every enemy chases its closest hero. */
    nearestPlayer(x, y) {
        let best = this.player;
        let bestD = Infinity;
        for (const pl of this.livePlayers()) {
            const d = Math.hypot(pl.sprite.x - x, pl.sprite.y - y);
            if (d < bestD) {
                bestD = d;
                best = pl;
            }
        }
        return best;
    }

    /** Both heroes stay on one screen: past COOP_LEASH apart, each is pulled back in. */
    leashPlayers() {
        const live = this.livePlayers();
        if (live.length < 2) return;
        const [a, b] = live;
        const gap = Math.abs(a.sprite.x - b.sprite.x);
        if (gap <= CONFIG.COOP_LEASH) return;
        const mid = (a.sprite.x + b.sprite.x) / 2;
        const half = CONFIG.COOP_LEASH / 2;
        for (const pl of live) {
            const body = pl.sprite.body;
            const x = Phaser.Math.Clamp(pl.sprite.x, mid - half, mid + half);
            if (x === pl.sprite.x) continue;
            const vy = body.velocity.y;
            body.reset(x, pl.sprite.y);
            body.setVelocityY(vy);
        }
    }

    /** Co-op: a hero at 0 HP is down until the next wave; the run ends when nobody stands. */
    downPlayer(pl) {
        if (pl.downed) return;
        pl.downed = true;
        pl.reviveLeft = CONFIG.COOP_REVIVE_MS; // 10 s for a standing hero to reach and revive
        pl.reviveProg = 0;
        pl.eliminated = false;
        pl.hp = 0;
        pl.justDamaged = false;
        pl.slashState = 'idle';
        pl.sprite.body.setVelocity(0, 0);
        pl.sprite.body.enable = false;
        if (pl.skin) pl.skin.sprite.setVisible(false);
        this.vfx.defeatBurst(pl.sprite.x, pl.sprite.y, pl.slot === 2 ? CONFIG.COOP_P2_TINT : CONFIG.PLAYER_COLOR);
        audio.playDefeat();
        this.events.emit('player-down', pl.slot);
    }

    /** Next wave: downed heroes still inside their revive window come back beside a standing one. */
    revivePlayers() {
        const live = this.livePlayers();
        if (!live.length) return;
        const anchor = live[0];
        for (const pl of this.players) {
            if (!pl.downed || pl.eliminated) continue;
            this.reviveOne(pl, anchor.sprite.y - 20, Phaser.Math.Clamp(anchor.sprite.x + (pl.slot === 2 ? 60 : -60), 60, CONFIG.WORLD_WIDTH - 60));
        }
    }

    reviveOne(pl, y, x) {
        pl.downed = false;
        pl.reviveLeft = pl.reviveProg = 0;
        pl.hp = Math.ceil(pl.maxHp * CONFIG.COOP_REVIVE_PCT);
        pl.sprite.body.enable = true;
        pl.sprite.body.reset(x, y);
        pl.invincibleUntil = performance.now() + CONFIG.COOP_REVIVE_IFRAMES;
        if (pl.skin) pl.skin.sprite.setVisible(true);
        this.vfx.shardBurst(x, y, pl.slot === 2 ? CONFIG.COOP_P2_TINT : CONFIG.PLAYER_COLOR, 16);
        this.events.emit('player-revived', pl.slot);
    }

    /** Runs the 10 s window of each fallen hero: a standing hero staying close revives them. */
    updateRevives(delta) {
        const live = this.livePlayers();
        for (const pl of this.players) {
            if (!pl.downed || pl.eliminated) continue;
            pl.reviveLeft -= delta;
            if (pl.reviveLeft <= 0) {
                pl.eliminated = true; // out for the rest of the run
                pl.reviveLeft = pl.reviveProg = 0;
                continue;
            }
            const helper = live.find((o) => Math.abs(o.sprite.x - pl.sprite.x) <= CONFIG.COOP_REVIVE_RANGE
                && Math.abs(o.sprite.y - pl.sprite.y) <= 120);
            pl.reviveProg = helper ? pl.reviveProg + delta : Math.max(0, pl.reviveProg - delta);
            if (pl.reviveProg >= CONFIG.COOP_REVIVE_HOLD) this.reviveOne(pl, pl.sprite.y - 20, pl.sprite.x);
        }
    }

    // R mid-run restarts at once. On the end screens it goes to the menu to spend
    // shards, except under Playwright, where tests expect a direct restart.
    handleRestart(event) {
        if (!firstKeyEvent(event, 'restart')) return; // Phaser replayed this R press
        if (this.netRole === 'guest') return; // only the Host rewinds; the Guest follows
        const runOver = this.gameOver || this.victory;
        // A run quit midway still banks its kills toward weapon Mastery (not archived).
        if (!runOver && this.kills > 0) this.finalizeRun('abandoned');
        this.flushProgress();
        this.dialogueRunner.destroy();
        this.scene.stop('UI');
        if (this.netRole === 'host' && coopNet.connected) {
            coopNet.sendRewind(); // both phones rewind together, even after death
            this.scene.restart();
            return;
        }
        if (runOver && !isAutomatedBrowser()) {
            this.scene.start('MenuScene');
            return;
        }
        this.scene.restart();
    }

    /**
     * End card: holding the attack key (J or a controller's slash) for RERUN_HOLD_MS restarts the
     * run at once, skipping the menu, so death to the next swing stays well under 3 s.
     * Not in remote co-op (the Host's R rewinds both phones), and only once the card has had
     * RERUN_ARM_MS on screen and the key has been released once since, so an attack held (or mashed)
     * through the death can't skip the recap unseen.
     */
    updateQuickRerun(delta) {
        const ui = this.scene.get('UI');
        if (this.netRole || !ui || !ui.endCardShown) { this.rerunHoldMs = 0; this.rerunReleased = false; return; }
        const held = this.player.keys.J.isDown || this.player.readPad().slash;
        // An attack held through the death can't rerun: the key must be up at some point while the card shows
        // (a press that starts during the grace period still counts once the grace ends).
        if (!held) this.rerunReleased = true;
        if (performance.now() - ui.endCardAt < RERUN_ARM_MS) { this.rerunHoldMs = 0; return; }
        this.rerunHoldMs = held && this.rerunReleased ? (this.rerunHoldMs || 0) + delta : 0;
        if (this.rerunHoldMs < RERUN_HOLD_MS) return;
        this.rerunHoldMs = 0;
        this.flushProgress();
        this.dialogueRunner.destroy();
        this.scene.stop('UI');
        this.scene.restart();
    }

    toggleMute(event) {
        if (event && event.repeat) return;
        if (!firstKeyEvent(event, 'mute')) return;
        audio.toggleMute();
        this.events.emit('mute-changed', audio.muted);
    }

    loadRecords() {
        return {
            bestTime: Storage.getNumber(CONFIG.STORAGE_KEYS.BEST_TIME),
            maxCombo: Storage.getNumber(CONFIG.STORAGE_KEYS.MAX_COMBO),
        };
    }

    // ----- Narrative -----

    // Resolves once the UI scene has run create() (it launches one step after Game).
    whenUIReady() {
        const ui = this.scene.get('UI');
        if (ui.dialogueReady) return Promise.resolve();
        return new Promise((resolve) => ui.events.once('create', resolve));
    }

    // Plays a script and resolves when it finishes or is skipped. A restart
    // destroys the runner without calling onComplete, so stale chains never run.
    playScript(script) {
        return new Promise((resolve) => {
            this.dialogueRunner.play(script, { onComplete: resolve });
        });
    }

    playIntro() {
        const key = CONFIG.STORAGE_KEYS.INTRO_SEEN;
        const seen = Storage.getNumber(key) === 1;
        Storage.setNumber(key, 1);
        const script = seen ? { ...INTRO_DIALOGUE, skippable: true } : INTRO_DIALOGUE;
        // Start synchronously when the UI is up: a promise hop would let one
        // update() tick add a frame to runTime before the intro pauses it.
        if (this.scene.get('UI').dialogueReady) return this.playScript(script);
        return this.whenUIReady().then(() => this.playScript(script));
    }

    // WAVE_COMMS is keyed by the 1-based wave number shown in the HUD.
    playWaveComms(nextWaveIndex) {
        const comms = WAVE_COMMS[nextWaveIndex + 1];
        if (!comms) return Promise.resolve();
        return this.playScript(comms);
    }

    // After Dr. Vance falls, his defeat lines play before the vault twist.
    playOutro() {
        if (!this.vanceDefeated) return this.playScript(OUTRO_TWIST);
        const runId = this.runId;
        return this.playScript(VANCE_DEFEAT).then(() => (runId === this.runId ? this.playScript(OUTRO_TWIST) : null));
    }

    /**
     * Dr. Vance is down. Fires once per run: emits 'boss:defeated' on this scene's
     * emitter and on window (detail carries the run's Heat), marks the True Ending,
     * unlocks its achievements and, on wave 30, the next Heat level.
     */
    onVanceDefeated() {
        if (this.vanceDefeated) return;
        this.vanceDefeated = true;
        const detail = { boss: 'vance', wave: this.currentWave + 1, heat: this.heat };
        this.lastBossDefeat = detail;
        this.events.emit('boss:defeated', detail);
        if (typeof window !== 'undefined' && typeof window.CustomEvent === 'function') {
            window.dispatchEvent(new CustomEvent('boss:defeated', { detail }));
        }
        if (this.biomeRun || detail.wave !== CONFIG.WAVES.length) return; // the story ending is the campaign's
        Storage.setTrueEnding?.(true);
        this.trueEnding = true;
        this.unlock('trueEnding');
        // chronosGod: the win came at Heat 3+, or without a hit taken in the Vance fight.
        if (this.heat >= 3 || !this.vanceDamageTaken) this.unlock('chronosGod');
        // PHANTOM BLADE: no hit at all in the wave-30 fight (a hit earlier in the death frame counts).
        if (this.vanceHitlessTracked && getFlags().vanceHitless) this.unlock('phantomBlade');
        // A full clear unlocks the next Heat level.
        this.heatUnlocked = recordHeatClear(this.heat);
    }

    // ----- Loop -----

    // Dialogue, the skill screen and the perk cards freeze the run the same way.
    isRunPaused() {
        return this.dialogueActive || this.skillSelectActive || this.perkSelectActive || this.tacticalSelectActive
            || this.pactSelectActive || this.marketActive || this.pauseMenuActive;
    }

    // ----- Pause menu -----

    /** A run can pause when nothing else holds it (dialogue, a draft, the shop, the end). */
    canPause() {
        return !this.gameOver && !this.victory && !this.dialogueActive && !this.skillSelectActive
            && !this.perkSelectActive && !this.tacticalSelectActive && !this.pactSelectActive && !this.marketActive;
    }

    onPauseKey(event) {
        if (!firstKeyEvent(event, 'pause')) return;
        this.togglePause();
    }

    /**
     * Opens / closes the pause menu: the world stops like it does for a perk draft
     * (physics paused, scene clock paused) and the music ducks. Returns true if it changed.
     */
    togglePause(on = !this.pauseMenuActive) {
        if (on === this.pauseMenuActive) return false;
        if (on && !this.canPause()) return false;
        this.pauseMenuActive = on;
        if (on) {
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
        } else {
            this.time.paused = false;
            // The key or button that closed the menu must not also jump, slash or dash.
            for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
            if (!this.gameOver && !this.victory && this.physics.world.isPaused) this.physics.world.resume();
        }
        audio.duckMusic(on);
        this.events.emit('pause-menu', on);
        return true;
    }

    /** Pause menu MAIN MENU: banks a quit run like R does, then opens the menu. */
    quitToMenu() {
        if (!this.gameOver && !this.victory && this.kills > 0) this.finalizeRun('abandoned');
        this.flushProgress();
        discardRun();
        this.pauseMenuActive = false;
        this.dialogueRunner.destroy();
        this.scene.stop('UI');
        this.scene.start('MenuScene');
    }

    update(time, delta) {
        delta = Math.min(delta, 50);
        if (this.netRole === 'guest') {
            this.updateGuest(delta);
            return;
        }
        const paused = this.isRunPaused();
        this.timeController.update(delta, paused || this.gameOver || this.victory);
        if (paused) {
            if (this.netRole === 'host') this.holdForGuest(delta);
            return;
        }
        if (this.netWait && this.netRole === 'host' && this.netWait.visible) this.netWait.setVisible(false);
        if (this.gameOver || this.victory) {
            this.updateQuickRerun(delta);
            if (this.netRole === 'host' && !this.netEndSent) { this.netEndSent = true; this.netAcc = 50; this.sendSnapshot(0); }
            if (this.threatGfx) this.threatGfx.clear();
            return;
        }
        this.updateThreatIndicators();
        this.updateBossMusic();

        this.runTime += delta;
        if (this.waveState === 'active') this.waveCombatMs += delta;
        this.saveFlushMs += delta;
        if (this.saveFlushMs >= SAVE_FLUSH_EVERY_MS) this.flushProgress();

        this.updateCombo(delta);
        this.miniEvents.update();
        if (this.cacheReveal && this.runTime >= this.cacheReveal.endsAt) this.settleCacheReveal();
        for (const pl of this.livePlayers()) {
            pl.update(time, delta);
            if (pl.abilityCtl) pl.abilityCtl.update(delta);
        }
        for (const e of this.enemies) {
            tickEliteShield(e, delta);
            if (e.stunnedUntil > this.runTime) { // EMP Shockwave stun: frozen in place
                if (!e.hovers && e.sprite.body) e.sprite.body.setVelocityX(0);
                continue;
            }
            e.update(time, delta, this.enemyTarget(e.sprite.x, e.sprite.y));
            this.keepInArena(e);
        }
        this.updateTrails();
        if (this.chipFx) this.chipFx.update();
        this.hazards.update(delta);
        this.arena.update(delta);
        this.biomeHazards.update(delta);
        this.updateEmberMines(delta);

        this.checkSlashHits();
        this.updateArcaneWaves(delta);
        this.updateKunais(delta);

        for (let i = this.bullets.length - 1; i >= 0; i--) {
            const b = this.bullets[i];
            if (b.isExpired()) {
                b.destroy();
                this.bullets.splice(i, 1);
                continue;
            }
            if (this.checkBulletHits(b)) {
                b.destroy();
                this.bullets.splice(i, 1);
            }
        }

        for (const pl of this.livePlayers()) this.props.update(pl.sprite, this.pickupRadius());

        for (const pl of this.players) {
            if (!pl.justDamaged) continue;
            pl.justDamaged = false;
            if (this.boss && this.boss.kind === 'vance' && !this.boss.dead) this.vanceDamageTaken = true;
            this.bountyEvent('damage');
            this.dropCombo('damage');
            this.cameras.main.shake(CONFIG.SHAKE_DURATION, CONFIG.SHAKE_INTENSITY);
            this.combat.onPlayerHit(pl); // hit-stop + spark burst
            audio.playHurt();
            this.hapticHit(pl);
            this.vfx.hitSpark(
                pl.sprite.x,
                pl.sprite.y,
                pl.sprite.body.velocity.x >= 0 ? 1 : -1
            );
        }

        this.enemies = this.enemies.filter((e) => {
            if (e.dead) {
                e.cleanup();
                if (e.skin) {
                    e.skin.die(); // plays the death animation in place, then fades out
                    this.skins = this.skins.filter((s) => s !== e.skin);
                }
                if (e.aura) {
                    this.tweens.killTweensOf(e.aura);
                    e.aura.destroy();
                    e.aura = null;
                }
                return false;
            }
            return true;
        });

        this.updateBossMinions(delta);
        this.updateWaves();
        this.updatePortal();
        if (!this.coop) {
            if (this.player.hp <= 0) this.triggerGameOver();
            return;
        }
        for (const pl of this.players) if (pl.hp <= 0 && !pl.downed) this.downPlayer(pl);
        this.updateRevives(delta);
        if (this.livePlayers().length === 0) this.triggerGameOver();
        if (this.netRole === 'host') this.sendSnapshot(delta);
    }

    /**
     * Host while a dialogue, card, shop or pause is open: keep the link alive so the Guest sees why
     * the run is still, and never wait forever for Phone 2's level-up pick.
     */
    holdForGuest(delta) {
        const owner = this.skillOwner;
        const waitingOnGuest = this.skillSelectActive && owner && owner.slot === 2;
        if (waitingOnGuest) {
            this.cardWaitMs += delta;
            if (this.cardWaitMs > 12000) this.chooseSkill(this.skillOffers[0].id);
        }
        // The Host sees why the run is still: Phone 2 has to pick on its own window.
        this.netWait.setText(waitingOnGuest ? `WAITING FOR PLAYER 2 TO PICK A LEVEL-UP  ·  auto in ${Math.max(0, Math.ceil((12000 - this.cardWaitMs) / 1000))}s` : '')
            .setVisible(waitingOnGuest);
        this.sendSnapshot(delta, waitingOnGuest ? '' : this.dialogueActive ? 'HOST IS IN A DIALOGUE' : this.pauseMenuActive ? 'HOST PAUSED' : 'HOST IS CHOOSING');
    }

    /** Host: ~20 snapshots a second of everything the Guest needs to draw the same run. */
    sendSnapshot(delta, wait = '') {
        this.netAcc += delta;
        if (this.netAcc < 50) return;
        this.netAcc = 0;
        const pl = (p) => ({
            x: p.sprite.x, y: p.sprite.y, f: p.facing, hp: p.hp, mh: p.maxHp, d: p.downed,
            rl: Math.round(p.reviveLeft || 0), rp: Math.round(p.reviveProg || 0), el: p.eliminated ? 1 : 0,
            ss: p.slashState, dt: p.dashActiveTimer > 0 ? 1 : 0, vx: p.sprite.body.velocity.x, vy: p.sprite.body.velocity.y,
            g: p.sprite.body.blocked.down || p.sprite.body.touching.down ? 1 : 0, // the skin picks its pose from these
            ch: p.chips ? p.chips.ids().map((id) => [id, p.chips.stacks(id)]) : [], // chip build: the Guest's HUD (M6)
        });
        coopNet.sendSnapshot({
            w: this.currentWave, th: this.arena.themeIndex, t: this.runTime, go: this.gameOver || this.victory,
            p: this.players.map(pl),
            e: this.enemies.filter((e) => !e.dead && e.sprite.active).map((e) => {
                const d = { x: e.sprite.x, y: e.sprite.y, w: e.sprite.width, h: e.sprite.height, c: e.sprite.fillColor };
                const k = e.skin && e.skin.sprite;
                if (k && k.active && k.texture.key !== '__MISSING') {
                    // The skin's current frame: the Guest shows the same art without simulating animations.
                    d.s = {
                        x: k.x, y: k.y, k: k.texture.key, f: k.frame.name, fx: k.flipX ? 1 : 0, sc: k.scaleX, a: k.alpha,
                        t: k.tintFill || k.isTinted ? k.tintTopLeft : -1, tf: k.tintFill ? 1 : 0,
                    };
                }
                return d;
            }),
            pz: wait,
            wl: this.waveLabel(), wp: this.waveProgress(),
            z: this.dangerShapes(),
            fx: this.netFx.splice(0),
            mk: this.chipFx ? this.chipFx.markPoints() : [], // Phantom Sheathe marks
            b: this.bullets.filter((b) => b.sprite && b.sprite.active)
                .map((b) => ({ x: b.sprite.x, y: b.sprite.y, r: b.sprite.radius, c: b.sprite.fillColor })),
        });
    }

    /**
     * Host: records each visual effect (slash arcs and bursts, dash, sparks, hits...) so the Guest
     * can replay it. Only the outermost call is kept: the Guest's own call makes the inner ones.
     */
    mirrorVfx() {
        let inside = false;
        for (const name of VFX_MIRRORED) {
            const orig = this.vfx[name];
            if (typeof orig !== 'function') continue;
            this.vfx[name] = (...args) => {
                if (!inside) {
                    inside = true;
                    try {
                        if (this.netFx.length < 80) this.netFx.push([name, ...args]);
                        return orig.apply(this.vfx, args);
                    } finally { inside = false; }
                }
                return orig.apply(this.vfx, args);
            };
        }
    }

    /**
     * Host: every visible hazard, telegraph and danger rectangle / ellipse / aim line, as plain
     * shapes. Their hosts (Hazards, BiomeHazards, enemy fx, Arcane waves) never run on the Guest.
     */
    dangerShapes() {
        const out = [];
        const r = Math.round;
        const add = (o) => {
            if (!o || !o.active || !o.visible || (o.type !== 'Rectangle' && o.type !== 'Ellipse')) return;
            const a = o.fillAlpha * o.alpha;
            const sa = o.isStroked ? o.strokeAlpha * o.alpha : 0;
            if (a < 0.01 && sa < 0.01) return;
            out.push({
                t: o.type === 'Ellipse' ? 1 : 0, x: r(o.x), y: r(o.y), w: r(o.displayWidth), h: r(o.displayHeight),
                c: o.fillColor, a, sc: o.strokeColor, sa, sw: o.lineWidth, d: o.depth,
            });
        };
        const hz = this.hazards;
        for (const p of hz.pads) { add(p.g); add(p.glow); }
        for (const b of hz.barriers) add(b.rect);
        for (const v of hz.vents) { add(v.base); add(v.glow); add(v.plasma); }
        for (const it of this.biomeHazards.items) add(it.g);
        for (const w of this.arcaneWaves) add(w.g);
        for (const k of this.kunais) add(k.g);
        for (const e of this.enemies) {
            if (e.dead) continue;
            for (const o of e.fx || []) add(o);
            if (e.laserLine && e.aimDir) {
                out.push({ l: [r(e.sprite.x), r(e.sprite.y), r(e.sprite.x + e.aimDir.x * 900), r(e.sprite.y + e.aimDir.y * 900)], c: 0xff3344, a: 0.65, sw: 1.5 });
            } else if (e.laser && e.aim && e.laser.commandBuffer.length) {
                const m = e.muzzle();
                out.push({ l: [r(m.x), r(m.y), r(e.aim.x), r(e.aim.y)], c: 0xff3355, a: 0.8, sw: 2 });
            }
        }
        return out;
    }

    /** Guest: send this phone's buttons to the Host, draw the Host's last snapshot. */
    updateGuest(delta) {
        const me = this.player; // its keyboard, touch buttons and pad are this phone's controls
        const k = me.keys;
        const t = me.touch;
        const g = me.readPad();
        coopNet.sendInput({
            left: !!(k.A.isDown || k.LEFT.isDown || t.left || g.left),
            right: !!(k.D.isDown || k.RIGHT.isDown || t.right || g.right),
            down: !!(k.S.isDown || k.DOWN.isDown || t.down || g.down),
            jump: !!(k.SPACE.isDown || k.W.isDown || t.jump || g.jump),
            slash: !!(k.J.isDown || t.slash || g.slash || (me.usesMouse() && this.input.activePointer.leftButtonDown())),
            dash: !!(k.SHIFT.isDown || t.dash || g.dash),
        });
        this.timeController.update(delta, true);
        const s = this.snap;
        if (!s) return;
        this.currentWave = s.w;
        this.waveLabel = () => s.wl; // the Host's own wave text (biome runs count differently)
        this.waveProgress = () => s.wp;
        this.runTime = s.t;
        if (s.th !== undefined && s.th !== this.arena.themeIndex && this.arena.applyTheme(s.th)) {
            this.events.emit('stage-start', { index: s.th, name: this.arena.theme.name }); // HUD banner
        }
        this.players.forEach((pl, i) => {
            const d = s.p[i];
            if (!d) return;
            pl.sprite.setPosition(d.x, d.y);
            pl.facing = d.f;
            pl.hp = d.hp;
            pl.maxHp = d.mh;
            pl.downed = d.d;
            pl.reviveLeft = d.rl;
            pl.reviveProg = d.rp;
            pl.eliminated = !!d.el;
            pl.slashState = d.ss;
            pl.dashActiveTimer = d.dt;
            const body = pl.sprite.body;
            body.velocity.set(d.vx, d.vy);
            body.blocked.down = body.touching.down = !!d.g;
            const build = JSON.stringify(d.ch || []);
            if (build !== pl.chipBuildKey) { // rebuilt only when it changes; cleaned like any untrusted build
                pl.chipBuildKey = build;
                pl.chips = ChipManager.from({ v: 1, runSeed: 0, chips: (d.ch || []).map(([id, stacks]) => ({ id, stacks })) });
            }
        });
        for (const [name, args] of this.netFx.splice(0)) if (this.vfx[name]) this.vfx[name](...args);
        // The skinned hitboxes are invisible on the Host, so the Guest paints them itself.
        this.netEnemies = s.e;
        this.netBullets = s.b;
        const gfx = this.netGfx;
        const low = this.netHaz;
        gfx.clear();
        low.clear();
        for (const z of s.z || []) {
            const g2 = z.d >= 10 ? gfx : low; // under the sprites unless it was drawn over them
            if (z.l) { g2.lineStyle(z.sw, z.c, z.a).lineBetween(z.l[0], z.l[1], z.l[2], z.l[3]); continue; }
            if (z.a >= 0.01) {
                g2.fillStyle(z.c, z.a);
                if (z.t) g2.fillEllipse(z.x, z.y, z.w, z.h); else g2.fillRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
            }
            if (z.sa >= 0.01) {
                g2.lineStyle(z.sw, z.sc, z.sa);
                if (z.t) g2.strokeEllipse(z.x, z.y, z.w, z.h); else g2.strokeRect(z.x - z.w / 2, z.y - z.h / 2, z.w, z.h);
            }
        }
        const pool = this.netSprites;
        let used = 0;
        for (const d of this.netEnemies) {
            if (d.s) {
                const o = pool[used] || (pool[used] = this.add.sprite(0, 0, d.s.k).setOrigin(0.5, 1).setDepth(10));
                used++;
                o.setTexture(d.s.k, d.s.f).setPosition(d.s.x, d.s.y).setFlipX(!!d.s.fx).setScale(d.s.sc).setAlpha(d.s.a).setVisible(true);
                if (d.s.t < 0) o.clearTint();
                else if (d.s.tf) o.setTintFill(d.s.t);
                else o.setTint(d.s.t);
                continue;
            }
            gfx.fillStyle(d.c, 1).fillRect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h);
            gfx.lineStyle(2, 0xffffff, 0.8).strokeRect(d.x - d.w / 2, d.y - d.h / 2, d.w, d.h);
        }
        for (let i = used; i < pool.length; i++) pool[i].setVisible(false);
        for (const d of this.netBullets) gfx.fillStyle(d.c, 1).fillCircle(d.x, d.y, d.r);
        drawChipMarks(gfx, s.mk || []);
        this.netWait.setText(s.pz || '').setVisible(!!s.pz && !this.skillSelectActive);
        this.gameOver = !!s.go; // the Host restarts both phones with R
    }

    checkSlashHits() {
        for (const pl of this.livePlayers()) this.checkSlashHitsFor(pl);
    }

    /**
     * Boss Phase 2 audio: while a live boss or Warden is at or under half HP the music
     * runs MUSIC_PHASE2_RATE faster; anything else (no boss, boss down, next wave) is 1.
     */
    updateBossMusic() {
        const b = this.boss;
        const p2 = !!b && !b.dead && b.maxHp > 0 && b.hp <= b.maxHp * BOSS_PHASE2_PCT;
        const rate = p2 ? MUSIC_PHASE2_RATE : 1;
        if (audio.musicRate !== rate) audio.setMusicRate(rate);
    }

    /** The end card's Run Summary panel (src/runSummary.js). Call after awardShards. */
    runSummaryCard() {
        return {
            wave: this.currentWave + 1,
            timeMs: Math.round(this.runTime),
            perfectParries: this.perfectParries,
            maxCombo: this.maxCombo,
            shardsEarned: this.shardsEarned,
            upgrades: upgradeIcons({
                shopBought: this.shopBought, perks: this.perks, skills: this.player.skills,
                synergies: this.synergies, pacts: this.pacts.accepted,
            }),
            progress: shardProgress(this.shards),
            autopsy: this.autopsyCard(),
        };
    }

    /** The Autopsy panels' data: damage taken by source, parry rate, the chip build and its synergies. */
    autopsyCard() {
        const st = this.runStats;
        const chips = this.player.chips;
        return {
            damageBySource: { ...st.damageBySource },
            parries: st.parries, hitsTaken: st.hitsTaken, perfectParries: st.perfectParries || 0,
            parryRate: deflectAccuracy(st.parries, st.hitsTaken),
            chips: chips ? chips.ids().map((id) => ({ id, name: CHIPS[id].name, stacks: chips.stacks(id) })) : [],
            synergies: chips ? chips.synergies().map((s) => s.name) : [],
            code: chips ? encodeBuildCode(chips.serialize(this.runSeed)) : null, // M7 share code
        };
    }

    /**
     * Off-screen threats, computed once per frame: THREAT_TYPES enemies and live boss
     * shots outside the camera view grown by THREAT_OFFSCREEN_MARGIN. Each gets a
     * pulsing red arrow on the screen edge, pointing at it.
     */
    updateThreatIndicators() {
        const cam = this.cameras.main;
        const wv = cam.worldView;
        const m = CONFIG.THREAT_OFFSCREEN_MARGIN;
        const outside = (x, y) => x < wv.x - m || x > wv.right + m || y < wv.y - m || y > wv.bottom + m;
        const threats = [];
        for (const e of this.enemies) {
            if (e.dead || !e.sprite || !CONFIG.THREAT_TYPES.includes(e.type)) continue;
            if (outside(e.sprite.x, e.sprite.y)) threats.push({ kind: e.type, x: e.sprite.x, y: e.sprite.y });
        }
        for (const b of this.bullets) {
            if (!b.fromBoss || b.deflected || !b.sprite || !b.sprite.active) continue;
            if (outside(b.sprite.x, b.sprite.y)) threats.push({ kind: 'bossShot', x: b.sprite.x, y: b.sprite.y });
        }
        this.offscreenThreats = threats;

        if (!this.threatGfx) this.threatGfx = this.add.graphics().setScrollFactor(0).setDepth(960);
        const g = this.threatGfx;
        g.clear();
        if (!threats.length) return;
        const w = cam.width;
        const h = cam.height;
        const cx = w / 2;
        const cy = h / 2;
        const pad = 22;
        const pulse = 0.55 + 0.45 * Math.sin(this.runTime / 110);
        for (const t of threats.slice(0, CONFIG.THREAT_ARROW_MAX)) {
            const dx = t.x - wv.x - cx;
            const dy = t.y - wv.y - cy;
            // Walk the ray from the screen centre to the inset screen edge.
            const k = Math.min(
                dx ? (cx - pad) / Math.abs(dx) : Infinity,
                dy ? (cy - pad) / Math.abs(dy) : Infinity,
            );
            const ax = cx + dx * k;
            const ay = cy + dy * k;
            const a = Math.atan2(dy, dx);
            const tip = (r, da) => [ax + Math.cos(a + da) * r, ay + Math.sin(a + da) * r];
            const [x1, y1] = tip(14, 0);
            const [x2, y2] = tip(10, 2.4);
            const [x3, y3] = tip(10, -2.4);
            g.fillStyle(0xff2244, pulse);
            g.fillTriangle(x1, y1, x2, y2, x3, y3);
            g.lineStyle(2, 0xffffff, pulse * 0.8);
            g.strokeTriangle(x1, y1, x2, y2, x3, y3);
        }
    }

    checkSlashHitsFor(pl) {
        if (pl.slashState !== 'active') return;
        const sr = pl.getSlashRect();
        const swing = pl.currentSwing();
        const special = this.weapon.special;
        let hitSomething = false;
        let micro = false; // a kill or a parry this frame: the 40 ms micro-hitstop

        for (const e of this.enemies) {
            if (e.dead || pl.slashHits.has(e)) continue;
            const er = {
                x: e.sprite.x - e.width / 2,
                y: e.sprite.y - e.height / 2,
                w: e.width,
                h: e.height,
            };
            if (rectsOverlap(sr, er)) {
                pl.slashHits.add(e);
                // Cutting a rusher or drone mid wind-up or attack interrupts it: a melee parry.
                const parried = e.state === 'telegraph' || e.state === 'lunge' || e.state === 'dive';
                const damage = this.slashDamage(pl, swing);
                // Shields (AEGIS front arc) and immunities (SWARM vs grounded cuts).
                // Rail-Spear (armorPierce) goes straight through shields.
                const pierce = special.trait === 'armorPierce' && special.params.ignoresArmor && typeof e.shieldHp === 'number';
                const guarded = !pierce && e.guard ? e.guard(pl.sprite.x, pl.sprite.y, pl.isAirborne(), damage) : null;
                if (guarded) {
                    if (guarded === 'blocked') {
                        damageNumberAt(this.vfx, e, 0, { blocked: true });
                        // Heavy Nodachi (shieldBreaker): one blocked cut shatters the shield.
                        if (special.trait === 'shieldBreaker' && special.params.shieldHits <= 1) e.shieldHp = 0;
                        this.vfx.hitSpark(e.sprite.x + (e.facing || 1) * e.width / 2, e.sprite.y, -pl.facing);
                    }
                    continue;
                }
                const res = e.takeHit(pl.sprite.x, pl.facing, damage);
                if (res === 'hit' || res === 'kill') {
                    hitSomething = true;
                    this.heavyKnockback(e);
                    this.weaponKnockback(e, swing);
                    this.vfx.hitSpark(e.sprite.x, e.sprite.y, pl.facing);
                    damageNumberAt(this.vfx, e, damage, { crit: pl.slashAerial || this.dashStrikeActive(pl) });
                    // Weapons with an accent (Cyber Arena) throw an additive spark burst.
                    if (this.weapon.accent) this.vfx.sparkBurst(e.sprite.x, e.sprite.y, this.weapon.accent, 8);
                    this.reportHit(pl, e, res, damage, 'slash', pl.chainStep);
                    if (parried) {
                        micro = true;
                        this.vfx.parryImpact(e.sprite.x, e.sprite.y, pl.facing);
                        this.bumpCombo();
                        this.bountyEvent('parry');
                        this.onParry();
                        this.reportParry(pl, { kind: 'melee', enemy: e, amount: this.meleeDamageOf(e) });
                    }
                    audio.playHit();
                    if (res === 'kill') {
                        micro = true;
                        this.registerKill(e);
                    }
                }
            }
        }

        // Chests burst open and barrels go off when cut; scrap cover (Junkyard) breaks.
        this.props.hitRect(sr, pl.slashHits);
        this.miniEvents.hitRect(sr);
        this.biomeHazards.hitRect(sr, pl.slashHits);

        for (const b of this.bullets) {
            if (!b.sprite.active || b.deflected || pl.slashHits.has(b)) continue;
            const br = {
                x: b.sprite.x - b.size,
                y: b.sprite.y - b.size,
                w: b.size * 2,
                h: b.size * 2,
            };
            if (rectsOverlap(sr, br)) {
                pl.slashHits.add(b);
                const targetX = this.findNearestEnemyX(pl);
                // Boss shots fly straight back at the boss (it hovers above the player),
                // leading it by its glide speed so a parry lands while it moves.
                let aim = null;
                if (b.fromBoss && this.boss && !this.boss.dead) {
                    const bs = this.boss.sprite;
                    const travel = Math.hypot(bs.x - b.sprite.x, bs.y - b.sprite.y) / CONFIG.BULLET_DEFLECT_SPEED;
                    aim = { x: bs.x + bs.body.velocity.x * travel, y: bs.y };
                }
                if (b.deflect(pl.sprite.x, pl.facing, targetX, aim)) {
                    b.deflectedBy = pl;
                    // Heavy Nodachi: parried shots fly back faster and bigger.
                    if (special.trait === 'shieldBreaker') {
                        const v = b.sprite.body.velocity;
                        b.sprite.body.setVelocity(v.x * special.params.reflectSpeedMult, v.y * special.params.reflectSpeedMult);
                        b.size *= special.params.reflectSizeMult;
                        b.sprite.setRadius(b.size / 2);
                    }
                    // parryImpact brings its own flash + micro-shake.
                    this.vfx.parryImpact(b.sprite.x, b.sprite.y, pl.facing);
                    audio.playParry();
                    this.timeController.triggerHitstop(CONFIG.DEFLECT_HITSTOP);
                    micro = true;
                    this.onProjectileParried(pl);
                    this.onParry();
                    this.reportParry(pl, { kind: 'bullet', bullet: b, amount: b.damage });
                }
            }
        }

        if (hitSomething) {
            this.timeController.triggerHitstop(micro ? CONFIG.MICRO_HITSTOP : (this.weapon.hitStopMs ?? CONFIG.HITSTOP));
            this.cameras.main.shake(CONFIG.SHAKE_DURATION, CONFIG.SHAKE_INTENSITY);
        }
    }

    /**
     * One cut's damage: blade damage x the swing's dmgMult x aerial bonus, plus the
     * Cyber-Katana dash strike (a cut within windowMs after a dash ends).
     */
    slashDamage(pl, swing) {
        const aerial = pl.slashAerial ? CONFIG.AERIAL_SLASH_DAMAGE_MULT : 1;
        const special = this.weapon.special;
        const mult = this.dashStrikeActive(pl) ? special.params.damageMult : 1;
        const empowered = pl.slashEmpowered ? CONFIG.PARRY_EMPOWER_MULT : 1; // Perfect Parry
        return this.bladeDamage() * swing.dmgMult * aerial * mult * empowered * synergyMult(this.synergies, 'slash');
    }

    /** Cyber-Katana dash strike: a cut within windowMs after a dash ends. */
    dashStrikeActive(pl) {
        const special = this.weapon.special;
        return special.trait === 'dashStrike' && pl.abilities.sinceUse('dash') <= CONFIG.DASH_DURATION + special.params.windowMs;
    }

    checkBulletHits(b) {
        if (!b.sprite.active) return true; // cleared (e.g. by victory): drop it
        const br = {
            x: b.sprite.x - b.size / 2,
            y: b.sprite.y - b.size / 2,
            w: b.size,
            h: b.size,
        };

        if (b.deflected) {
            for (const e of this.enemies) {
                if (e.dead) continue;
                const er = {
                    x: e.sprite.x - e.width / 2,
                    y: e.sprite.y - e.height / 2,
                    w: e.width,
                    h: e.height,
                };
                if (rectsOverlap(br, er)) {
                    const dir = Math.sign(b.sprite.body.velocity.x) || 1;
                    if (e.guard && e.guard(b.sprite.x, b.sprite.y, true, this.playerDamage()) === 'blocked') {
                        damageNumberAt(this.vfx, e, 0, { blocked: true });
                        return true;
                    }
                    const dmg = this.playerDamage() * (b.damageMult || 1) * synergyMult(this.synergies, 'deflect');
                    const res = e.takeHit(b.sprite.x, dir, dmg);
                    if (res === 'hit' || res === 'kill') {
                        this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
                        damageNumberAt(this.vfx, e, dmg, { crit: true });
                        audio.playHit();
                        this.timeController.triggerHitstop(CONFIG.HITSTOP);
                        this.reportHit(b.deflectedBy || this.player, e, res, dmg, 'deflect');
                        if (res === 'kill') this.registerKill(e);
                    }
                    return true;
                }
            }
            if (this.props.hitByBullet(br)) return true;
        } else {
            if (this.biomeHazards.blocksShot(br)) return true; // Junkyard scrap cover
            for (const pl of this.livePlayers()) {
                const pr = {
                    x: pl.sprite.x - CONFIG.PLAYER_WIDTH / 2,
                    y: pl.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
                    w: CONFIG.PLAYER_WIDTH,
                    h: CONFIG.PLAYER_HEIGHT,
                };
                if (rectsOverlap(br, pr)) {
                    // A Deflect parry turns the shot around instead (it stays in play).
                    if (pl.isParrying() && this.combat.deflectBullet(pl, b)) return false;
                    pl.takeDamage(b.damage, b.sprite.x, 'bullet', b.owner || (b.fromBoss ? 'Boss Shot' : 'Enemy Shot'));
                    return true;
                }
            }
        }
        return false;
    }

    findNearestEnemyX(pl = this.player) {
        let bestX;
        let bestDist = Infinity;
        for (const e of this.enemies) {
            if (e.dead) continue;
            const d = Math.hypot(
                e.sprite.x - pl.sprite.x,
                e.sprite.y - pl.sprite.y
            );
            if (d < bestDist) {
                bestDist = d;
                bestX = e.sprite.x;
            }
        }
        return bestX;
    }

    registerKill(enemy, { combo = true } = {}) {
        this.vfx.defeatBurst(enemy.sprite.x, enemy.sprite.y, enemy.color);
        if (enemy.elite) this.vfx.shockwave(enemy.sprite.x, enemy.sprite.y);
        audio.playDefeat();
        this.kills++;
        recordKill(enemy.bestiaryId ?? enemy.type);
        this.bountyEvent('kill');
        if (combo) this.bumpCombo();
        this.dropKillShards(enemy);
        if (enemy.canSplit) this.splitEnemy(enemy);
        if (enemy.miniBoss || enemy.type === 'brute') this.miniBossHeal(enemy);
        // onKill: the killer and airborne come from the hit that just landed (reportHit).
        const by = this.lastHit && this.lastHit.e === enemy ? this.lastHit : null;
        this.hooks.emit('onKill', { player: by ? by.pl : null, enemy, airborne: by ? by.airborne : false, element: null });

        for (const pl of this.livePlayers()) {
            if (!pl.skills.vampiricEdge || pl.hp <= 0) continue;
            pl.hp = Math.min(pl.maxHp, pl.hp + pl.maxHp * CONFIG.VAMPIRIC_EDGE_HEAL_PCT);
        }

        // Stage bosses fall like any enemy; the last one ends the run on the spot.
        if (enemy.type === 'boss') {
            this.events.emit('boss-defeated');
            if (enemy === this.boss) this.boss = null;
            this.lastWardenX = enemy.sprite.x; // a biome portal opens where the boss or Warden fell
            if (enemy.kind === 'vance') this.onVanceDefeated();
            // Campaign only: biome runs end through their exit portal (updateWaves).
            if (!this.biomeRun && this.currentWave >= CONFIG.WAVES.length - 1) this.triggerVictory();
        }

        this.gainXp(xpForKill(enemy)); // kills are the only XP source (src/xp.js)
    }

    // ----- Combo rank -----

    bumpCombo() {
        this.combo += this.weapon ? this.weapon.comboGain : 1; // Twin Kunai count double
        this.maxCombo = Math.max(this.maxCombo, this.combo);
        this.comboTimer = this.comboWindowMs();
        this.bountyEvent('combo');
    }

    // ----- In-wave bounties (wave 2+) -----

    /** Picks this wave's side goal. Wave 1 never has one. */
    startBounty(waveIndex) {
        this.bounty = null;
        if (waveIndex < CONFIG.BOUNTY_FROM_WAVE_INDEX) return;
        const def = CONFIG.BOUNTIES[Math.floor(rand() * CONFIG.BOUNTIES.length)];
        this.bounty = { ...def, wave: waveIndex, progress: 0, done: false, failed: false };
        this.events.emit('bounty-start', this.bounty);
    }

    bountyEvent(kind) {
        const b = this.bounty;
        if (!b || b.done || b.failed || this.gameOver || this.victory) return;
        if (kind === 'damage' && b.id === 'untouched') {
            b.failed = true;
            this.events.emit('bounty-progress', b);
            return;
        }
        let advanced = false;
        if (kind === 'parry' && b.id === 'deflector') advanced = true;
        if (kind === 'combo' && b.id === 'comboKing') {
            const need = CONFIG.COMBO_RANKS.find((r) => r.rank === CONFIG.BOUNTY_COMBO_RANK).min;
            if (this.combo >= need) advanced = true;
        }
        if (!advanced) return;
        b.progress++;
        if (b.progress >= b.goal) this.completeBounty();
        else this.events.emit('bounty-progress', b);
    }

    completeBounty() {
        const b = this.bounty;
        if (!b || b.done) return;
        b.done = true;
        b.progress = b.goal;
        this.addRunShards(CONFIG.BOUNTY_REWARD, { flat: true });
        audio.playShard();
        const ps = this.nearestPlayer(this.focusX(), this.player.sprite.y).sprite;
        this.vfx.floatText(ps.x, ps.y - 56, `+${CONFIG.BOUNTY_REWARD} BOUNTY`, '#66ffaa', 16);
        this.events.emit('bounty-complete', b);
    }

    /** Wave over: UNTOUCHED pays out if it held; an unfinished bounty just disappears. */
    endBounty() {
        const b = this.bounty;
        if (!b) return;
        if (!b.done && b.id === 'untouched' && !b.failed) this.completeBounty();
        else if (!b.done) this.events.emit('bounty-clear');
        this.bounty = null;
    }

    clearBounty() {
        if (this.bounty) this.events.emit('bounty-clear');
        this.bounty = null;
    }

    /** The current style rank entry from CONFIG.COMBO_RANKS, or null at combo 0. */
    comboRank() {
        let best = null;
        for (const r of CONFIG.COMBO_RANKS) if (this.combo >= r.min) best = r;
        return best;
    }

    /** The combo falls to 0 (timeout or damage): emits onComboDecay with what was lost. */
    dropCombo(reason) {
        const combo = this.combo;
        const rank = this.comboRank();
        this.combo = 0;
        this.comboTimer = 0;
        if (combo > 0) this.hooks.emit('onComboDecay', { combo, rank: rank ? rank.rank : null, reason });
    }

    updateCombo(delta) {
        if (this.combo > 0) {
            this.comboTimer -= delta;
            if (this.comboTimer <= 0) this.dropCombo('timeout');
        }
        const rank = this.comboRank();
        for (const pl of this.players) pl.slashCooldownMult = rank ? rank.slashCooldownMult : 1;
    }

    // ----- Shards, chests, barrels -----

    pickupRadius() {
        return CONFIG.SHARD_PICKUP_RADIUS * (this.perks.shardMagnet ? CONFIG.MAGNET_RADIUS_MULT : 1);
    }

    /** One in-run Shard grant through the economy pipeline; returns what was credited. */
    addRunShards(n, opts) {
        return economy.awardShards(n, opts);
    }

    // ----- Achievements (save.js) -----

    /** Every successful parry (a melee interrupt or a deflected shot) counts toward parryMaster. */
    onParry() {
        this.announceAchievements(recordParry());
    }

    /** Ids from save.js come back only on a first unlock, so each toast fires once. */
    announceAchievements(ids) {
        for (const id of ids) {
            if (ACHIEVEMENTS[id]) this.events.emit('achievement-unlocked', ACHIEVEMENTS[id]);
        }
    }

    /** Unlocks one achievement; a completed set also unlocks NEON LEGEND, toasted right after it. */
    unlock(id) {
        const ids = unlockChain(id);
        this.announceAchievements(ids);
        return ids;
    }

    /**
     * Player.takeDamage reports every hit synchronously, so a hit earlier in the
     * frame Dr. Vance dies still counts against his fight.
     */
    onPlayerDamaged() {
        const st = this.runStats;
        st.hitsTaken++;
        if (this.player.hp > 0) st.minHpFrac = Math.min(st.minHpFrac, this.player.hp / this.player.maxHp);
        if (!this.boss || this.boss.kind !== 'vance' || this.boss.dead) return;
        this.vanceDamageTaken = true;
        if (this.vanceHitlessTracked) setVanceHitless(false);
    }

    // Kill drops scale with Elite, combo rank and Shard Magnet. Fractions carry over.
    dropKillShards(enemy) {
        const base = enemy.shardValue ?? (enemy.type === 'boss' ? CONFIG.SHARDS_BOSS_KILL : CONFIG.SHARDS_PER_KILL);
        const rank = this.comboRank();
        const amount = base
            * (enemy.elite ? CONFIG.ELITE_SHARD_MULT : 1)
            * (rank ? rank.shardMult : 1)
            * (this.perks.shardMagnet ? CONFIG.MAGNET_SHARD_MULT : 1)
            + this.shardFraction;
        const whole = Math.floor(amount + 1e-9);
        this.shardFraction = Math.max(0, amount - whole);
        if (whole <= 0) return;
        const got = this.addRunShards(whole);
        if (got > 0) this.vfx.floatText(enemy.sprite.x, enemy.sprite.y - enemy.height / 2 - 8, `+${got}`, '#66e0ff', 15);
    }

    // Called by Props when the player touches a shard pickup.
    collectShard(x, y, value) {
        const got = this.addRunShards(value);
        this.vfx.shardBurst(x, y);
        this.vfx.floatText(x, y - 12, `+${got}`, '#66e0ff', 14);
        audio.playShard();
    }

    // Called by Props when a chest is cut or touched: shards plus a heal or Overdrive.
    openChest(x, y) {
        const shards = randInt(CONFIG.CHEST_SHARDS_MIN, CONFIG.CHEST_SHARDS_MAX);
        const got = this.addRunShards(shards);
        // Data-Cache tier, rolled per cache from the run seed: its bonus shards land after
        // a CACHE_REVEAL_MS beat (Space / Enter / click skips it, see skipCacheReveal).
        this.settleCacheReveal();
        const tier = rollCacheTier(createRng((this.runSeed ^ Math.imul(++this.cacheCount, 0x9e3779b9)) >>> 0));
        this.lastCacheTier = tier.id;
        this.cacheReveal = { endsAt: this.runTime + CACHE_REVEAL_MS, tier, bonus: shards * (tier.shardMult - 1), x, y };
        this.vfx.shardBurst(x, y, 0xffd966, 18);
        this.vfx.floatText(x, y - 16, `+${got} SHARDS`, '#ffd966', 16);
        audio.playChest();

        const p = this.nearestPlayer(x, y); // co-op: the hero who opened it
        if (p.hp < p.maxHp && rand() < 0.5) {
            p.hp = Math.min(p.maxHp, p.hp + CONFIG.CHEST_HEAL);
            this.vfx.floatText(p.sprite.x, p.sprite.y - 48, `+${CONFIG.CHEST_HEAL} HP`, '#66ff88', 18);
        } else {
            this.overdriveUntil = this.runTime + CONFIG.OVERDRIVE_MS;
            this.vfx.floatText(p.sprite.x, p.sprite.y - 48, 'OVERDRIVE! +50% DMG', '#ffaa22', 18);
        }
    }

    /** Pays and shows a pending Data-Cache reveal (at its beat, on a skip, or when the run ends). */
    settleCacheReveal() {
        const r = this.cacheReveal;
        if (!r) return;
        this.cacheReveal = null;
        const got = r.bonus > 0 ? this.addRunShards(r.bonus) : 0;
        const hex = `#${r.tier.flashColor.toString(16).padStart(6, '0')}`;
        this.vfx.shardBurst(r.x, r.y, r.tier.flashColor, 10 + 6 * r.tier.shardMult);
        this.vfx.floatText(r.x, r.y - 40, `${r.tier.name} CACHE${got ? `  +${got}` : ''}`, hex, 18);
        if (audio[r.tier.sound]) audio[r.tier.sound]();
    }

    skipCacheReveal(event) {
        if (!this.cacheReveal) return;
        if (event && event.code && event.code !== 'Space' && event.code !== 'Enter') return;
        this.cacheReveal.endsAt = this.runTime;
    }

    // Called by Props when a barrel goes off: heavy AoE damage and knockback.
    explodeBarrel(x, y) {
        const R = CONFIG.BARREL_RADIUS;
        this.vfx.explosion(x, y, R);
        audio.playExplosion();
        this.timeController.triggerHitstop(CONFIG.EXPLOSION_HITSTOP);

        for (const e of this.enemies) {
            if (e.dead || !e.sprite.active) continue;
            const d = Math.hypot(e.sprite.x - x, e.sprite.y - y);
            if (d > R + Math.max(e.width, e.height) / 2) continue;
            const dir = Math.sign(e.sprite.x - x) || 1;
            e.invincibleUntil = 0; // a blast always lands, even right after a cut
            const res = e.takeHit(x, dir, CONFIG.EXPLOSION_DAMAGE);
            if (!res) continue;
            if (!e.hovers && e.sprite.body) {
                const push = e.type === 'turret' ? 0.3 : 1;
                e.sprite.body.setVelocity(dir * CONFIG.EXPLOSION_KNOCKBACK * push, CONFIG.EXPLOSION_LIFT * push);
            }
            this.vfx.hitSpark(e.sprite.x, e.sprite.y, dir);
            if (res === 'kill') this.registerKill(e);
        }

        // Too close: the blast throws a hero clear (knockback only, no damage).
        for (const pl of this.livePlayers()) {
            const ps = pl.sprite;
            if (Math.hypot(ps.x - x, ps.y - y) > CONFIG.BARREL_PLAYER_RADIUS) continue;
            const dir = Math.sign(ps.x - x) || 1;
            ps.body.setVelocity(dir * CONFIG.EXPLOSION_KNOCKBACK, CONFIG.EXPLOSION_LIFT);
        }
    }

    // ----- Damage and perks -----

    overdriveActive() {
        return this.runTime < this.overdriveUntil;
    }

    playerDamage() {
        return this.stats.damage
            * (this.perks.heavyBlade ? CONFIG.HEAVY_BLADE_DAMAGE_MULT : 1)
            * (this.overdriveActive() ? CONFIG.OVERDRIVE_DAMAGE_MULT : 1)
            * (this.flowStateActive() ? 1 + PASSIVES.FLOW_STATE.damageBonus : 1)
            * (this.shopDamageMult || 1)
            * pactMult(this.pacts.accepted, 'damage');
    }

    /** Damage of a cut (slash or Arcane Slash crescent): base damage x the weapon's multiplier. */
    bladeDamage() {
        return this.playerDamage() * this.weapon.damage;
    }

    /**
     * Scales the push an enemy's takeHit applied (based on SLASH_KNOCKBACK) to the
     * swing's knockback; Rail-Spear adds its bonus against armoured types.
     */
    weaponKnockback(e, swing) {
        if (e.dead || e.hovers || !e.sprite.body) return;
        const sp = this.weapon.special;
        let mult = (swing ? swing.knockback : CONFIG.SLASH_KNOCKBACK * this.weapon.knockback) / CONFIG.SLASH_KNOCKBACK;
        if (sp.trait === 'armorPierce' && sp.params.armoredTypes.includes(e.type)) mult *= sp.params.armoredKnockbackMult;
        if (mult !== 1) e.sprite.body.velocity.x *= mult;
    }

    heavyKnockback(e) {
        if (!this.perks.heavyBlade || e.hovers || !e.sprite.body) return;
        e.sprite.body.velocity.x *= CONFIG.HEAVY_BLADE_KNOCKBACK_MULT;
    }

    onProjectileParried(pl = this.player) {
        this.bumpCombo();
        if (this.perks.vampiricParry && pl.hp > 0) {
            pl.hp = Math.min(pl.maxHp, pl.hp + CONFIG.VAMPIRIC_PARRY_HEAL);
        }
    }

    // Arcane Slash: each live slash launches a piercing crescent from the blade's tip.
    onPlayerSlash(rect, facing) {
        if (!this.perks.arcaneSlash) return;
        const dir = facing < 0 ? -1 : 1;
        const x = dir > 0 ? rect.x + rect.w : rect.x;
        const y = rect.y + rect.h / 2;
        const g = this.add.graphics().setDepth(15);
        const a0 = dir > 0 ? -0.95 : Math.PI - 0.95;
        const a1 = dir > 0 ? 0.95 : Math.PI + 0.95;
        g.lineStyle(5, 0x66e0ff, 0.85);
        g.beginPath();
        g.arc(-dir * 18, 0, 30, a0, a1, false);
        g.strokePath();
        g.lineStyle(2, 0xffffff, 0.95);
        g.beginPath();
        g.arc(-dir * 20, 0, 27, a0, a1, false);
        g.strokePath();
        g.setPosition(x, y);
        this.arcaneWaves.push({ g, dir, travelled: 0, hits: new Set() });
    }

    // Waves move on world time: frozen in hit-stop.
    updateArcaneWaves(delta) {
        if (this.arcaneWaves.length === 0) return;
        const world = this.physics.world;
        const dt = world.isPaused ? 0 : delta / world.timeScale;
        const step = (CONFIG.ARCANE_WAVE_SPEED * dt) / 1000;
        for (let i = this.arcaneWaves.length - 1; i >= 0; i--) {
            const w = this.arcaneWaves[i];
            w.g.x += w.dir * step;
            w.travelled += step;
            w.g.alpha = Math.max(0, 1 - w.travelled / CONFIG.ARCANE_WAVE_RANGE);
            const r = { x: w.g.x - 16, y: w.g.y - 30, w: 32, h: 60 };
            for (const e of this.enemies) {
                if (e.dead || w.hits.has(e) || !rectsOverlap(r, enemyRect(e))) continue;
                w.hits.add(e);
                const dmg = this.bladeDamage() * CONFIG.ARCANE_WAVE_DAMAGE_MULT * synergyMult(this.synergies, 'arcane');
                const res = e.takeHit(w.g.x, w.dir, dmg);
                if (res === 'hit' || res === 'kill') {
                    this.vfx.hitSpark(e.sprite.x, e.sprite.y, w.dir);
                    damageNumberAt(this.vfx, e, dmg);
                    audio.playHit();
                    this.reportHit(this.player, e, res, dmg, 'slash');
                    if (res === 'kill') this.registerKill(e);
                }
            }
            this.props.hitRect(r, w.hits);
            if (w.travelled >= CONFIG.ARCANE_WAVE_RANGE || w.g.x < 0 || w.g.x > CONFIG.WORLD_WIDTH) {
                w.g.destroy();
                this.arcaneWaves.splice(i, 1);
            }
        }
    }

    // ----- XP and skills -----

    /** Total XP at which the next level begins (Infinity at the level cap). */
    xpForNextLevel() {
        return this.level >= XP_LEVEL_CAP ? Infinity : xpToReach(this.level + 1);
    }

    gainXp(amount) {
        if (this.netRole === 'guest') return; // the Host owns XP, level-ups and every pick card
        this.xp += amount;
        // No level-ups once the run is decided (the boss kill gives XP but ends the run).
        if (!this.gameOver && !this.victory) {
            while (this.xp >= this.xpForNextLevel()) {
                this.level++;
                this.pendingLevelUps++;
            }
        }
        this.events.emit('xp-changed', { xp: this.xp, level: this.level, next: this.xpForNextLevel() });
        if (this.pendingLevelUps > 0 && !this.skillSelectActive) this.levelUp();
    }

    /**
     * Pauses the run like dialogue does (physics, runTime and the
     * scene clock so spawns and wave comms wait) and asks the UI for a pick.
     * Without a ready UI scene it picks the first offer at once and never pauses.
     */
    levelUp() {
        if (this.netRole === 'guest') { this.pendingLevelUps = 0; return; }
        while (this.pendingLevelUps > 0) {
            // Co-op: odd levels upgrade Player 1, even levels Player 2.
            const cardLevel = this.level - this.pendingLevelUps + 1;
            const owner = this.coop && cardLevel % 2 === 0 ? this.players[1] : this.player;
            this.pendingLevelUps--;
            const offers = rollSkillOffers(owner.skills, CONFIG.SKILL_CHOICES);
            // Every skill taken: the level-up earns a chip draft credit instead of a mid-fight
            // card. The draft opens when the wave is cleared (offerChips, at most one per wave).
            if (offers.length === 0) {
                this.earnChipCredit(owner);
                continue;
            }

            const ui = this.scene.get('UI');
            const uiReady = ui && ui.skillUIReady && this.scene.isActive('UI');
            // Phone 2 picks its own card on its own screen; the Host only waits.
            const remote = this.netRole === 'host' && owner.slot === 2 && coopNet.connected;
            if (!remote && !uiReady) {
                this.applySkill(offers[0].id, owner);
                continue;
            }

            this.skillSelectActive = true;
            this.skillOffers = offers;
            this.skillOwner = owner;
            this.cardWaitMs = 0;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            audio.playLevelUp();
            if (remote) coopNet.sendCard({ level: cardLevel, offers });
            else this.events.emit('skill-select', { level: cardLevel, offers, owner: this.coop ? owner.slot : 0 });
            return;
        }
    }

    chooseSkill(id) {
        if (!this.skillSelectActive || !this.skillOffers) return;
        if (!this.skillOffers.some((o) => o.id === id)) return;
        if (this.netRole === 'guest') { // the Host applies it and resumes the run
            coopNet.sendPick(id);
            this.skillSelectActive = false;
            this.skillOffers = null;
            return;
        }
        this.applySkill(id, this.skillOwner);

        this.skillSelectActive = false;
        this.skillOffers = null;
        this.skillOwner = null;
        this.time.paused = false;
        // The pick key/click/button must not also jump, dash or slash on the first frame back.
        for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
        if (!this.gameOver && !this.victory && this.physics.world.isPaused) {
            this.physics.world.resume();
        }
        if (this.pendingLevelUps > 0) this.levelUp();
        const resolveChips = this.chipResolve;
        this.chipResolve = null;
        if (resolveChips) resolveChips();
    }

    applySkill(id, owner = this.player) {
        if (typeof id === 'string' && id.startsWith(CHIP_OFFER_PREFIX)) {
            this.grantChip(owner, id.slice(CHIP_OFFER_PREFIX.length));
            return;
        }
        if (typeof id === 'string' && id.startsWith(SALVAGE_PREFIX)) {
            this.applySalvage(id.slice(SALVAGE_PREFIX.length), owner);
            return;
        }
        if (!(id in owner.skills)) return;
        owner.skills[id] = true;
        this.events.emit('skill-applied', id);
        this.checkSynergies();
    }

    // ----- Protocol Chips (M2) -----

    /**
     * A level-up's chip cards for `owner` (offer ids 'chip:<id>', so the skill card flow,
     * its keys and the co-op card/pick messages carry them unchanged). Seeded per player
     * from the run seed. Under automation there are none unless a test sets
     * window.__NK_CHIPS__ (or force), so existing specs keep their exact level-up flow.
     */
    chipOffers(owner, { force = false } = {}) {
        if (!force && isAutomatedBrowser() && !(typeof window !== 'undefined' && window.__NK_CHIPS__ === true)) return [];
        if (!owner.chips) return [];
        // One chip draft per wave and player: a level-up draft during the wave replaces the post-wave one,
        // so cheap early levels can't empty the starter pool by wave 5.
        if (!force && this.chipDraftWave[owner.slot] === this.currentWave) return [];
        const rng = this.chipRngs[owner.slot] || (this.chipRngs[owner.slot] = chipDraftRng(this.runSeed, owner.slot));
        const ids = owner.chips.rollOffers(rng, CONFIG.SKILL_CHOICES, this.currentWave, this.chipPool());
        recordChipsSeen(ids);
        if (!force) this.chipDraftWave[owner.slot] = this.currentWave;
        const cards = ids.map((id) => chipCard(owner.chips, id));
        // Pool running dry: Salvage fills the empty slots (at most its 2 cards).
        const fill = salvageCards(this.currentWave + 1).slice(0, CONFIG.SKILL_CHOICES - cards.length);
        return [...cards, ...fill];
    }

    /** A level-up past the skills (rebalance): one chip draft, opened at the next wave clear. */
    earnChipCredit(owner) {
        owner.chipCredits = (owner.chipCredits || 0) + 1;
        if (owner.sprite && this.vfx) this.vfx.floatText(owner.sprite.x, owner.sprite.y - 60, 'CHIP DRAFT EARNED', '#7df9ff', 14);
        this.events.emit('chip-credit', { slot: owner.slot, credits: owner.chipCredits });
    }

    /** A Salvage card (M4): run Shards for the market, or a heal. */
    applySalvage(kind, owner = this.player) {
        if (kind === 'shards') {
            const n = salvageShards(this.currentWave + 1);
            this.shardSink(n);
            this.vfx.floatText(owner.sprite.x, owner.sprite.y - 48, `+${n} SHARDS`, '#ffb050', 18);
        } else if (kind === 'patch') {
            owner.hp = Math.min(owner.maxHp, owner.hp + owner.maxHp * SALVAGE_PATCH_FRAC);
            this.vfx.floatText(owner.sprite.x, owner.sprite.y - 48, `+${Math.round(SALVAGE_PATCH_FRAC * 100)}% HP`, '#66ff88', 18);
        } else return;
        this.events.emit('salvage-applied', { slot: owner.slot, kind });
    }

    /** Adds a chip (or a stack) to `owner`, runs its one-time effects and tells the HUD. */
    /** The chips drafts and the market may offer: the save's unlocks, or every chip in a Daily Run (same offers for everyone). */
    chipPool() {
        return this.dailyDay !== null ? [...CHIP_ORDER] : loadSave().chips.unlocked;
    }

    /** `free` (the Daily chip) skips the pick count and mastery. */
    grantChip(owner, id, { free = false } = {}) {
        if (!owner || !owner.chips || !CHIPS[id]) return null;
        const result = owner.chips.add(id);
        if (!result.added) return result;
        if (!free) {
            recordChipPick(id);
            this.chipMasteryUp(owner, id);
        }
        if (this.chipFx) this.chipFx.onPicked(owner, id, result);
        for (const syn of result.synergies) {
            if (this.sigilsKnown.has(syn.id)) continue;
            this.sigilsKnown.add(syn.id);
            recordSigil(syn.id);
            this.vfx.floatText(owner.sprite.x, owner.sprite.y - 86, `NEW SIGIL · ${syn.name.toUpperCase()}`, '#ffe066', 16);
            this.events.emit('sigil-earned', { slot: owner.slot, id: syn.id });
        }
        this.events.emit('chip-applied', { slot: owner.slot, id, stacks: result.stacks, synergies: result.synergies.map((s) => s.id) });
        return result;
    }

    /** Counts a pick toward the chip's mastery; a new rank pays its one-time bounty in run Shards. */
    chipMasteryUp(owner, id) {
        const before = (this.chipMasteryStart[id] || 0) + (this.chipPicksRun[id] || 0);
        this.chipPicksRun[id] = (this.chipPicksRun[id] || 0) + 1;
        const rank = chipMasteryRank(before + 1);
        if (rank <= chipMasteryRank(before)) return 0;
        const bounty = CHIP_MASTERY_BOUNTY[rank - 1];
        this.shardSink(bounty);
        this.vfx.floatText(owner.sprite.x, owner.sprite.y - 70, `${CHIPS[id].name.toUpperCase()} MASTERY ${'I'.repeat(rank)}  +${bounty}`, '#ffe066', 16);
        this.events.emit('chip-mastery', { slot: owner.slot, id, rank, bounty });
        return rank;
    }

    /** Opens a chip draft for `owner` now (tests and debug): the same card a level-up shows. */
    forceChipDraft(owner = this.player) {
        const offers = this.chipOffers(owner, { force: true });
        if (!offers.length || this.skillSelectActive) return false;
        const ui = this.scene.get('UI');
        if (!(ui && ui.skillUIReady && this.scene.isActive('UI'))) return false;
        this.skillSelectActive = true;
        this.skillOffers = offers;
        this.skillOwner = owner;
        this.cardWaitMs = 0;
        if (!this.physics.world.isPaused) this.physics.world.pause();
        this.time.paused = true;
        this.events.emit('skill-select', { level: this.level, offers, owner: this.coop ? owner.slot : 0 });
        return true;
    }

    /** Owns an upgrade this run: bought in the shard shop, drafted as a perk or picked as a skill. */
    ownsUpgrade(id) {
        return (this.shopBought[id] || 0) > 0 || this.perks[id] === true || this.players.some((p) => p.skills[id] === true);
    }

    /** Activates every synergy whose pair is now complete; its toast fires once per run. */
    checkSynergies() {
        for (const s of newSynergies((id) => this.ownsUpgrade(id), this.synergies)) {
            this.synergies.add(s.id);
            this.events.emit('synergy-activated', { id: s.id, title: s.name, desc: s.desc });
        }
    }

    // ----- Post-wave Protocol Chip draft and Glitch Market (M3) -----

    /**
     * Resolves once the post-wave chip draft is picked: 3 seeded chip cards for Player 1 after
     * every cleared wave (`wave` = the cleared wave, 1-based), then for co-op Player 2.
     * Skipped at once under automation (unless a test sets window.__NK_CHIPS__), without a
     * ready UI, on a Guest, or when a card flow is already open.
     */
    offerChips(wave) {
        if (this.netRole === 'guest') return Promise.resolve();
        // Co-op (M6): Player 1 picks, then Player 2 on their own phone (the Host waits, auto-picks after 12 s).
        // Player 1's card opens synchronously, as before co-op drafts existed.
        return this.players.slice(1).reduce((chain, owner) => chain.then(() => this.offerChipsTo(owner, wave)), this.offerChipsTo(this.player, wave));
    }

    offerChipsTo(owner, wave) {
        if (this.skillSelectActive || this.gameOver || this.victory) return Promise.resolve();
        const remote = this.netRole === 'host' && owner.slot === 2 && coopNet.connected;
        const ui = this.scene.get('UI');
        if (!remote && !(ui && ui.skillUIReady && this.scene.isActive('UI'))) return Promise.resolve();
        if (!(owner.chipCredits > 0)) return Promise.resolve(); // drafts are earned by level-ups
        const offers = this.chipOffers(owner);
        if (!offers.length) return Promise.resolve();
        owner.chipCredits--;
        return new Promise((resolve) => {
            this.skillSelectActive = true;
            this.skillOffers = offers;
            this.skillOwner = owner;
            this.cardWaitMs = 0;
            this.chipResolve = resolve;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            audio.playLevelUp();
            if (remote) coopNet.sendCard({ level: wave, wave, offers });
            else this.events.emit('skill-select', { level: wave, wave, offers, owner: owner.slot === 2 ? 2 : 0 });
        });
    }

    /** The Glitch Market on waves 5/10/15/20/25: spends this run's Shards. Skipped like offerChips (window.__NK_MARKET__ forces it). */
    offerMarket(wave) {
        if (!isMarketWave(wave) || this.netRole === 'guest' || this.skillSelectActive) return Promise.resolve();
        if (isAutomatedBrowser() && !(typeof window !== 'undefined' && window.__NK_MARKET__ === true)) return Promise.resolve();
        const ui = this.scene.get('UI');
        if (!(ui && ui.skillUIReady && this.scene.isActive('UI'))) return Promise.resolve();
        const pl = this.player;
        const rng = this.chipRngs.market || (this.chipRngs.market = chipDraftRng(this.runSeed, 9));
        const offers = marketOffers({
            wave, runShards: Math.floor(this.runShards), hpFrac: pl.hp / pl.maxHp, chips: pl.chips,
            unlocked: this.chipPool(), rng,
        });
        return new Promise((resolve) => {
            this.marketActive = true;
            this.marketDeals = offers;
            this.marketResolve = resolve;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            this.events.emit('market-select', { wave, offers, shards: Math.floor(this.runShards) });
        });
    }

    chooseMarket(id) {
        if (!this.marketActive || !this.marketDeals) return;
        const deal = this.marketDeals.find((o) => o.id === id);
        if (!deal) return;
        const pl = this.player;
        if (deal.kind === 'buy' && this.runShards >= deal.cost && pl.chips.canTake(deal.chip)) {
            this.runShards -= deal.cost;
            this.grantChip(pl, deal.chip);
        } else if (deal.kind === 'heal' && this.runShards >= deal.cost) {
            this.runShards -= deal.cost;
            pl.hp = Math.min(pl.maxHp, pl.hp + pl.maxHp * MARKET_HEAL_FRAC);
            this.vfx.floatText(pl.sprite.x, pl.sprite.y - 48, `+${Math.round(MARKET_HEAL_FRAC * 100)}% HP`, '#66ff88', 18);
        } else if (deal.kind === 'sell' && pl.chips.remove(deal.chip)) {
            this.runShards += -deal.cost;
        }
        this.marketActive = false;
        this.marketDeals = null;
        this.time.paused = false;
        for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
        if (!this.gameOver && !this.victory && this.physics.world.isPaused) this.physics.world.resume();
        const resolve = this.marketResolve;
        this.marketResolve = null;
        if (resolve) resolve();
    }

    // ----- Post-wave perk cards -----

    /**
     * Resolves once a perk is picked. Pauses the run like the skill screen does.
     * Skipped (resolves at once) under Playwright, without a ready UI, or when
     * every perk is already owned.
     */
    offerPerks() {
        if (isAutomatedBrowser()) return Promise.resolve();
        const offers = rollPerkOffers(this.perks, CONFIG.SKILL_CHOICES);
        const ui = this.scene.get('UI');
        const uiReady = ui && ui.skillUIReady && this.scene.isActive('UI');
        if (offers.length === 0 || !uiReady) return Promise.resolve();

        return new Promise((resolve) => {
            this.perkSelectActive = true;
            this.perkOffers = offers;
            this.perkResolve = resolve;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            audio.playLevelUp();
            this.events.emit('perk-select', { wave: this.currentWave + 1, offers });
        });
    }


    /**
     * Endless Rotation's between-biome pick (TACTICAL_OFFERS), held like the perk draft:
     * physics and the scene clock pause until 'tactical-chosen'. Skipped (returns false,
     * onChosen never runs) under automation or without the UI, like offerPerks.
     */
    offerTactical(onChosen) {
        if (isAutomatedBrowser()) return false;
        const ui = this.scene.get('UI');
        if (!(ui && ui.skillUIReady && this.scene.isActive('UI'))) return false;
        this.tacticalSelectActive = true;
        if (!this.physics.world.isPaused) this.physics.world.pause();
        this.time.paused = true;
        this.events.once('tactical-chosen', (id) => {
            this.tacticalSelectActive = false;
            this.time.paused = false;
            // The pick key/click/button must not also jump, dash or slash on the first frame back.
            for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
            if (!this.gameOver && !this.victory && this.physics.world.isPaused) this.physics.world.resume();
            onChosen(id);
        });
        audio.playLevelUp();
        this.events.emit('tactical-select', { offers: TACTICAL_OFFERS });
        return true;
    }

    // ----- Risk Pacts (src/pacts.js) -----

    /**
     * After clearing a gate wave (W10 Warden, W20 boss) of a campaign-mode run: one
     * pact, accept or decline, held like the perk draft. Resolves with the accepted
     * pact or null. Under automation (shouldAutoSkip) or without the UI it is offered
     * and declined at once, so wave-progression tests never stall here.
     */
    offerPact(wave) {
        if (!pactOffered(wave, { runMode: RunState.mode, configMode: this.runConfig.mode, offered: this.pacts.offered })) {
            return Promise.resolve(null);
        }
        this.pacts.offered.push(wave);
        const pact = makePact(wave);
        const ui = this.scene.get('UI');
        if (shouldAutoSkip() || !(ui && ui.skillUIReady && this.scene.isActive('UI'))) return Promise.resolve(null);
        return new Promise((resolve) => {
            this.pactSelectActive = true;
            if (!this.physics.world.isPaused) this.physics.world.pause();
            this.time.paused = true;
            this.events.once('pact-chosen', (id) => {
                this.pactSelectActive = false;
                this.time.paused = false;
                // The pick key/click/button must not also jump, dash or slash on the first frame back.
                for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
                if (!this.gameOver && !this.victory && this.physics.world.isPaused) this.physics.world.resume();
                resolve(id === pact.id ? this.acceptPact(pact) : null);
            });
            audio.playLevelUp();
            this.events.emit('pact-select', { wave, offers: pactCards(pact) });
        });
    }

    /** Accepts a pact for the rest of the run: Shard bonus now, damage and enemy speed via pactMult. */
    acceptPact(pact) {
        if (this.pacts.accepted.some((p) => p.id === pact.id)) return pact;
        this.pacts.accepted.push(pact);
        economy.setShardBonus(pact.id, pactMult([pact], 'shards'));
        this.events.emit('pact-accepted', pact);
        return pact;
    }

    choosePerk(id) {
        if (!this.perkSelectActive || !this.perkOffers) return;
        if (!this.perkOffers.some((o) => o.id === id)) return;
        this.applyPerk(id);

        this.perkSelectActive = false;
        this.perkOffers = null;
        this.time.paused = false;
        // The pick key/click/button must not also jump, dash or slash on the first frame back.
        for (const p of this.players) p.prevJ = p.prevLeftClick = p.prevSpace = p.prevW = p.prevShift = p.prevRightClick = true;
        if (!this.gameOver && !this.victory && this.physics.world.isPaused) {
            this.physics.world.resume();
        }
        const resolve = this.perkResolve;
        this.perkResolve = null;
        if (resolve) resolve();
    }

    applyPerk(id) {
        if (!(id in this.perks)) return;
        const already = this.perks[id];
        this.perks[id] = true;
        if (id === 'overclockedServos' && !already) {
            for (const pl of this.players) {
                pl.moveSpeedMult = CONFIG.SERVOS_SPEED_MULT;
                // Multiplies: shard shop QUICKSTEP bought earlier in the run stays.
                pl.dashCooldownMult *= CONFIG.SERVOS_DASH_COOLDOWN_MULT;
            }
        }
        this.events.emit('perk-applied', id);
        this.checkSynergies();
    }

    // ----- Spawning -----

    spawnBoss(opts = {}, waveIndex = this.currentWave) {
        this.waveDamageMult = 1; // bosses and Wardens keep their own damage
        this.scheduledCount++;
        // Appears on screen, on the roomier side of the player.
        const px = this.focusX();
        const x = Phaser.Math.Clamp(
            px + (px < CONFIG.WORLD_WIDTH / 2 ? 1 : -1) * 320,
            CONFIG.BOSS_MIN_X,
            CONFIG.BOSS_MAX_X
        );
        const phantom = opts.kind === 'phantom';
        const vance = opts.kind === 'vance';
        const grounded = phantom || vance;
        const scale = phantom ? CONFIG.PHANTOM_SCALE : vance ? CONFIG.VANCE_SCALE : 1;
        const w = Math.round(CONFIG.BOSS_WIDTH * scale);
        // A Walking Warden's box is its 64 px sheet (wardens.js); the Phantom keeps PHANTOM_SCALE.
        const h = phantom && opts.warden ? walkingWardenHeight(this) : Math.round(CONFIG.BOSS_HEIGHT * scale);
        // The Phantom and Dr. Vance stand on the floor; the other bosses hover at top-ledge height.
        const y = grounded ? CONFIG.GROUND_TOP - h / 2 - 1 : CONFIG.BOSS_HOVER_Y;
        const tint = opts.tint ?? (phantom ? CONFIG.PHANTOM_TINT : vance ? CONFIG.VANCE_TINT : CONFIG.BOSS_TINT);

        const marker = this.add
            .rectangle(x, y, w, h, tint, 0.35)
            .setDepth(9);
        this.tweens.add({ targets: marker, alpha: 0.08, yoyo: true, repeat: -1, duration: 90 });
        audio.playSpawn();

        this.time.delayedCall(CONFIG.WAVE_SPAWN_TELEGRAPH_MS * 2, () => {
            marker.destroy();
            if (this.gameOver || this.victory) return;

            const onShot = (shot) => this.bullets.push(shot);
            let boss;
            if (opts.warden) {
                boss = createWarden(this, x, y, onShot, opts);
            } else if (phantom) {
                const hp = CONFIG.PHANTOM_BASE_HP * ((waveIndex + 1) / 10);
                boss = new PhantomEnemy(this, x, y, onShot, { ...opts, hp });
            } else if (vance) {
                boss = new VanceBoss(this, x, y, onShot, opts);
            } else {
                boss = new BossEnemy(this, x, y, onShot, opts);
            }
            // A stage that reuses its W20 boss on W30 brings it back with more HP (src/waves.js).
            boss.canPhase2 = !opts.warden; // campaign bosses enrage below half HP; Wardens keep their own moves
            // Every boss and Warden: BOSS_HP_MULT (rebalance), times a reused W20 boss's hpMult.
            boss.maxHp = Math.round(boss.maxHp * BOSS_HP_MULT * (opts.hpMult || 1));
            boss.hp = boss.maxHp;
            if (grounded) {
                this.physics.add.collider(boss.sprite, this.solidPlatforms);
                this.physics.add.collider(boss.sprite, this.oneWayPlatforms);
                this.physics.add.collider(boss.sprite, this.arena.moving);
            }
            // Biome Wardens and the campaign bosses wear their own sheet at native size (bosses
            // swap to their _p2 sheet in phase 2); any other stage boss keeps the kit sprite.
            const bossArt = !opts.warden && BOSS_ART[opts.name];
            const wanted = opts.warden && WARDEN_ART[opts.warden.base] ? enemyArtKey(WARDEN_ART[opts.warden.base])
                : bossArt ? enemyArtKey(`${bossArt}_p1`) : null;
            const art = wanted && this.anims.exists(`${wanted}-idle`) ? wanted : null;
            const p2 = art && bossArt ? enemyArtKey(`${bossArt}_p2`) : null;
            boss.skin = new CharacterSkin(this, boss, 'enemy', {
                baseTint: art ? null : tint,
                scale: art ? 1 : CONFIG.BOSS_SPRITE_SCALE * scale,
                anim: art,
                phase2: p2 && this.anims.exists(`${p2}-idle`) ? { anim: p2, when: inPhase2 } : null,
            });
            this.skins.push(boss.skin);
            this.enemies.push(boss);
            this.spawnedCount++;
            boss.bestiaryId = opts.warden ? opts.warden.id : opts.id ?? boss.name;
            this.waveBossId = boss.bestiaryId;
            recordEncounter(boss.bestiaryId);
            this.boss = boss;
            this.applyHeat(boss);
            if (vance) {
                this.vanceDamageTaken = false; // the no-damage rules start with the fight
                // PHANTOM BLADE tracks the wave-30 fight only.
                this.vanceHitlessTracked = !this.biomeRun && waveIndex === CONFIG.WAVES.length - 1;
                if (this.vanceHitlessTracked) setVanceHitless(true);
            }
            this.events.emit('boss-spawn', {
                name: boss.name, hp: boss.hp, maxHp: boss.maxHp, color: grounded ? tint : null,
            });
            this.waveState = 'active';
            // Boss-wave minions (src/waves.js BOSS_MINION_CAPS): the first arrives after one stagger.
            this.minionCap = opts.warden ? 0 : waveParams(waveIndex + 1).minionCap;
            this.minionTimer = BOSS_MINION_STAGGER_MS;
        });
    }

    /** HUD wave line: campaign and finite biome "WAVE n / 30", Endless "WAVE n · CYCLE c". */
    waveLabel() {
        const n = this.currentWave + 1;
        if (!this.biomeRun) return `WAVE ${n} / ${CONFIG.WAVES.length}`;
        const w = this.biomeWave;
        if (w && w.total === null) return `WAVE ${n}  ·  CYCLE ${w.cycle + 1}`;
        return `WAVE ${n} / ${w ? w.total : '?'}`;
    }

    /** HUD line under the wave label: enemies left, or the transition cue (src/waves.js). */
    waveProgress() {
        return waveProgressLabel(this);
    }

    /** Enemies on the field now (the dead stay in this.enemies until the end of the frame). */
    get aliveWaveEnemies() {
        return this.enemies.reduce((n, e) => n + (e.dead ? 0 : 1), 0);
    }

    /** Telegraphed spawns not live yet: scheduled, not spawned, not waiting in the backlog. */
    get spawnsPending() {
        return this.scheduledCount - this.spawnedCount - this.waveBacklog.length;
    }

    /** A new wave starts from zero: nothing scheduled, nothing spawned, telegraphs next. */
    /** PERMANENT spawn platforms (src/arena.js Arena#getSpawnPlatforms). */
    getSpawnPlatforms() {
        return this.arena.getSpawnPlatforms();
    }

    beginWave(waveIndex = this.currentWave) {
        this.waveState = 'spawning';
        this.scheduledCount = 0;
        this.spawnedCount = 0;
        this.waveBacklog = [];
        this.waveBossId = null;
        this.waveCombatMs = 0;
        this.hooks.emit('onWaveStart', { wave: waveIndex + 1 });
    }

    /** Writes the queued progress and bestiary (save.flush, synchronous) and restarts the 30 s clock. */
    flushProgress() {
        this.saveFlushMs = 0;
        flushSave();
    }

    /** Records the current wave as cleared for this stage (boss / Warden ids filtered by save.js). */
    recordClear() {
        const id = this.waveBossId;
        const wave = this.currentWave + 1;
        recordWaveClear(this.runConfig.biomeId, wave, id, id);
        // M9: a milestone wave may open a chip for good; write now so the toast lands on the clear.
        if (!Object.values(CHIP_MILESTONE_WAVE).includes(wave)) return;
        const had = loadSave().chips.unlocked;
        this.flushProgress();
        const fresh = loadSave().chips.unlocked.filter((c) => !had.includes(c));
        fresh.forEach((c, i) => {
            const p = this.player?.sprite;
            if (p && this.vfx) this.vfx.floatText(p.x, p.y - 80 - i * 20, `CHIP UNLOCKED · ${CHIPS[c].name.toUpperCase()}`, '#ffe066', 15);
            this.events.emit('chip-unlocked', { id: c, wave });
        });
    }

    /**
     * An enemy knocked, teleported or tunnelled out of the arena (or below the floor)
     * re-enters at the nearest safe spot, so a wave never waits on one nobody can reach.
     */
    keepInArena(e) {
        const s = e.sprite;
        if (e.dead || !s.body) return;
        const ok = Number.isFinite(s.x) && Number.isFinite(s.y)
            && s.x >= 0 && s.x <= CONFIG.WORLD_WIDTH && s.y >= 0 && s.y <= CONFIG.GROUND_TOP;
        if (ok) return;
        const x = Phaser.Math.Clamp(Number.isFinite(s.x) ? s.x : this.focusX(), CONFIG.SPAWN_MIN_X, CONFIG.WORLD_WIDTH - CONFIG.SPAWN_MIN_X);
        s.body.reset(x, e.hovers ? CONFIG.DRONE_HOVER_Y : CONFIG.GROUND_TOP - e.height / 2 - 1);
    }

    /** Swaps in another biome mid-run (Endless Rotation): ledges, palette, gravity, banner. */
    enterBiome(mapId) {
        const map = MAPS[mapId];
        this.biomeMap = map;
        this.arena.applyMap(map);
        for (const pl of this.players) pl.setBiomeGravity(map.atmosphere.gravityScale);
        this.biomeHazards.build(map);
        this.events.emit('stage-start', { index: 0, name: map.name, title: this.biomeWave ? `CYCLE ${this.biomeWave.cycle + 1}` : 'BIOME' });
    }

    /**
     * Biome waves (Phase 3): from systems/BiomeWaves.js instead of CONFIG.WAVES.
     * Same spawner, props, bounties and markers; no district hazards, no archetype
     * mixing (biome waves name their archetypes), a Warden instead of stage bosses.
     */
    spawnBiomeWave(waveIndex) {
        this.beginWave(waveIndex);
        const wave = waveAt(this.runConfig, waveIndex);
        const prevMap = this.biomeMap ? this.biomeMap.id : null;
        this.biomeWave = wave;
        if (wave.mapId !== prevMap) this.enterBiome(wave.mapId);
        else if (waveIndex === 0) this.events.emit('stage-start', { index: 0, name: this.biomeMap.name, title: 'BIOME' });
        if (this.coop) this.revivePlayers();
        this.props.spawnForWave(waveIndex, wave.warden || !!wave.boss, this.arena, this.focusX());
        this.startBounty(waveIndex);
        this.miniEvents.start(waveIndex, !!wave.warden || !!wave.boss);
        this.hazards.setup(waveIndex, true, this.focusX()); // no campaign district hazards
        this.biomeHazards.setActive(!wave.warden && !wave.boss); // the biome's own, except vs a Warden or boss
        if (wave.warden) {
            this.spawnBoss(this.wardenOpts(wardenFor(wave)), waveIndex);
            return;
        }
        if (wave.boss) {
            this.spawnBoss(wave.boss, waveIndex);
            return;
        }
        const queue = [];
        for (const [type, n] of Object.entries(wave.enemies)) for (let i = 0; i < n; i++) queue.push(type);
        shuffle(queue);
        this.addSplitter(queue, waveIndex);
        this.spawnQueue(queue, waveIndex);
    }

    spawnWave(waveIndex) {
        if (this.biomeRun) {
            this.spawnBiomeWave(waveIndex);
            return;
        }
        this.beginWave(waveIndex);
        const wave = CONFIG.WAVES[waveIndex];

        // A new stage every WAVES_PER_THEME waves: new tints and platform layout.
        const themeIndex = Arena.themeForWave(waveIndex);
        this.arena.applyTheme(themeIndex);
        if (waveIndex % CONFIG.WAVES_PER_THEME === 0) {
            this.events.emit('stage-start', { index: themeIndex, name: this.arena.theme.name });
        }
        // Fresh loot and barrels every wave (last wave's leftovers are cleared).
        if (this.coop) this.revivePlayers();
        this.props.spawnForWave(waveIndex, !!wave.boss, this.arena, this.focusX());
        this.startBounty(waveIndex);
        this.miniEvents.start(waveIndex, !!wave.boss);
        // Biome runs skip the campaign's district hazards (biome hazards arrive in Phase 3).
        this.hazards.setup(waveIndex, !!wave.boss || !!this.biomeMap, this.focusX());

        if (wave.boss) {
            // The wave-10 milestone names a biome Warden by id (src/waves.js bossCadence).
            const opts = typeof wave.boss.warden === 'string'
                ? this.wardenOpts(wardenFor({ mapId: wardenMapOf(wave.boss.warden), cycle: 0 }))
                : wave.boss === true ? {} : wave.boss;
            this.spawnBoss(opts, waveIndex);
            return;
        }
        const queue = [];
        for (let i = 0; i < (wave.rushers ?? 0); i++) queue.push('rusher');
        for (let i = 0; i < (wave.gunners ?? 0); i++) queue.push('gunner');
        for (let i = 0; i < (wave.drones ?? 0); i++) queue.push('drone');
        for (let i = 0; i < (wave.turrets ?? 0); i++) queue.push('turret');
        shuffle(queue);
        this.mixArchetypes(queue, waveIndex);
        this.addSplitter(queue, waveIndex);
        this.spawnQueue(queue, waveIndex);
    }

    /** spawnBoss options for a biome Warden definition (BiomeWaves.wardenFor). */
    wardenOpts(def) {
        return { warden: def, kind: def.base === 'phantom' ? 'phantom' : undefined, name: def.name, tint: def.tint, hp: def.hp };
    }

    /**
     * Telegraphs then spawns every enemy type in `queue` (shared by campaign and biome
     * waves). The wave's rules (src/waves.js waveParams) apply first: onboarding waves
     * fit the budget, swap swarms out, cap Elites and keep at most maxConcurrent alive;
     * the rest wait in waveBacklog (drainBacklog) until there is room.
     */
    spawnQueue(queue, waveIndex) {
        const p = waveParams(waveIndex + 1);
        fitQueue(queue, waveIndex + 1);
        this.scheduledCount += queue.length;
        this.waveElites = 0;
        this.waveEliteCap = p.maxElites;
        const cap = p.maxConcurrent ?? Infinity;
        this.waveBacklog = queue.slice(cap);
        this.spawnTelegraphed(queue.slice(0, cap), waveIndex);
        // Regular waves hit harder as the run goes on (Player.takeDamage applies it).
        this.waveDamageMult = p.damageMult;
    }

    /** Backlogged enemies join one by one while the wave is under its maxConcurrent cap. */
    drainBacklog() {
        if (!this.waveBacklog.length || this.waveState !== 'active') return;
        const cap = waveParams(this.currentWave + 1).maxConcurrent ?? Infinity;
        const room = cap - this.enemies.length - this.spawnsPending;
        if (room > 0) this.spawnTelegraphed(this.waveBacklog.splice(0, room), this.currentWave);
    }

    /**
     * A boss wave with a minion cap (src/waves.js BOSS_MINION_CAPS) brings in one
     * rusher or gunner every BOSS_MINION_STAGGER_MS while the boss lives, never more
     * than the cap at once. They are regular enemies: the wave clears when all fall.
     */
    updateBossMinions(delta) {
        if (!this.minionCap || this.waveState !== 'active' || !this.boss || this.boss.dead) return;
        this.minionTimer -= delta;
        if (this.minionTimer > 0) return;
        this.minionTimer = BOSS_MINION_STAGGER_MS;
        const alive = this.enemies.filter((e) => e.bossMinion && !e.dead).length + this.spawnsPending;
        if (alive >= this.minionCap) return;
        const type = BOSS_MINION_TYPES[Math.floor(rand() * BOSS_MINION_TYPES.length)];
        this.scheduledCount++;
        this.spawnTelegraphed([type], this.currentWave, { bossMinion: true });
    }

    /**
     * The telegraph marker, then the enemy; waveState turns 'active' when the last one
     * lands. The caller has already counted `queue` in scheduledCount.
     */
    spawnTelegraphed(queue, waveIndex, { bossMinion = false } = {}) {
        const taken = [];
        queue.forEach((type, i) => {
            const pos = this.spawnPosFor(type, i, waveIndex, taken);
            const def = ENEMY_TYPES[type];

            const marker = this.add
                .rectangle(pos.x, pos.y, def.markerW, def.markerH, def.color, 0.35)
                .setDepth(9);
            this.tweens.add({
                targets: marker,
                alpha: 0.08,
                yoyo: true,
                repeat: -1,
                duration: 90,
            });
            audio.playSpawn();

            this.time.delayedCall(CONFIG.WAVE_SPAWN_TELEGRAPH_MS, () => {
                marker.destroy();
                if (this.gameOver || this.victory) return;
                const enemy = this.spawnEnemy(type, pos, waveIndex, { scheduled: true });
                if (bossMinion) enemy.bossMinion = true;
                else if (this.spawnsPending === 0) this.waveState = 'active';
            });
        });
    }

    /**
     * One regular enemy, live now: the Elite roll (0 before wave 4, rising from wave 16)
     * and its modifier, Heat, wave scaling, colliders and skin. opts.eliteMod: undefined
     * rolls, null means no Elite, a modifier id forces one (Splitter clones inherit).
     * opts.scheduled: already in scheduledCount; any other spawn (clones) counts itself.
     */
    spawnEnemy(type, pos, waveIndex, { clone = false, eliteMod, scheduled = false } = {}) {
        if (!scheduled) this.scheduledCount++;
        this.spawnedCount++;
        const def = ENEMY_TYPES[type];
        const enemy = def.create(this, pos.x, pos.y, (b) => this.addEnemyShot(b));
        enemy.bestiaryId = type;
        recordEncounter(type);
        const sizeMult = def.setup ? def.setup(enemy, { clone }) : 1;
        const mods = CONFIG.ELITE_MODIFIERS;
        const capped = this.waveEliteCap !== null && this.waveElites >= this.waveEliteCap;
        const mod = eliteMod !== undefined ? eliteMod
            : !capped && rand() < this.eliteChance(waveIndex) ? mods[Math.floor(rand() * mods.length)] : null;
        if (mod && eliteMod === undefined) this.waveElites++;
        if (mod) applyEliteModifier(applyElite(enemy), mod);
        scaleForWave(enemy, waveIndex); // before Heat, so its rounding never eats Heat's fractions
        this.applyHeat(enemy);

        // Drones fly through platforms; everything else stands on them.
        if (!enemy.hovers) {
            this.physics.add.collider(enemy.sprite, this.solidPlatforms);
            this.physics.add.collider(enemy.sprite, this.oneWayPlatforms);
            this.physics.add.collider(enemy.sprite, this.arena.moving);
            this.physics.add.collider(enemy.sprite, this.hazards.barrierGroup);
        }
        // Each type's own sheet, drawn at its native size (scale 1). Regular Elites keep their
        // tint and scale (that marks the Elite, not the type); mini-bosses and clones never
        // get either (their Elite aura still marks them).
        const artType = clone && def.cloneArt ? def.cloneArt : def.art;
        const art = this.anims.exists(`${enemyArtKey(artType)}-idle`) ? enemyArtKey(artType) : null;
        const eliteLook = mod && !(art && MINI_BOSS_ART.has(artType));
        const scale = art ? 1 : SPRITE_SCALE * sizeMult;
        enemy.skin = new CharacterSkin(this, enemy, 'enemy', {
            baseTint: eliteLook ? CONFIG.ELITE_TINT : null,
            scale: eliteLook ? scale * CONFIG.ELITE_SCALE : scale,
            anim: art,
        });
        this.skins.push(enemy.skin);
        if (mod) this.addEliteAura(enemy);
        this.enemies.push(enemy);
        return enemy;
    }

    /**
     * A regular enemy's shot joins play only under the wave tier's maxProjectiles
     * (src/waves.js): past it the shot fizzles. Boss shots are not capped.
     */
    addEnemyShot(b) {
        const live = this.bullets.reduce((n, x) => n + (!x.deflected && !x.fromBoss && x.sprite.active ? 1 : 0), 0);
        if (live >= waveParams(this.currentWave + 1).maxProjectiles) b.destroy();
        else this.bullets.push(b);
    }

    /**
     * A Splitter takes one rusher's slot on waves 4, 7, 10, ... (CONFIG.SPLITTER; boss
     * waves never reach here), so wave sizes stay as designed.
     */
    addSplitter(queue, waveIndex) {
        const S = CONFIG.SPLITTER;
        const slot = queue.indexOf('rusher');
        if (slot >= 0 && waveIndex >= S.fromWaveIndex && (waveIndex - S.fromWaveIndex) % S.every === 0) queue[slot] = 'splitter';
        return queue;
    }

    /** A Splitter falls: two clones (canSplit false) join the wave at once, so it waits for them. */
    splitEnemy(parent) {
        for (const side of [-1, 1]) {
            const x = Phaser.Math.Clamp(parent.sprite.x + side * 36, CONFIG.SPAWN_MIN_X, CONFIG.WORLD_WIDTH - CONFIG.SPAWN_MIN_X);
            this.spawnEnemy('splitter', { x, y: parent.sprite.y }, this.currentWave, { clone: true, eliteMod: parent.eliteMod ?? null });
        }
    }

    /** Mini-bosses (Splitter, Brute) heal their killer only when that hero is below MINIBOSS_HEAL_BELOW. */
    miniBossHeal(enemy) {
        const p = this.nearestPlayer(enemy.sprite.x, enemy.sprite.y);
        if (!p || p.hp <= 0 || p.hp / p.maxHp >= CONFIG.MINIBOSS_HEAL_BELOW) return;
        p.hp = Math.min(p.maxHp, p.hp + CONFIG.CHEST_HEAL);
        this.vfx.floatText(p.sprite.x, p.sprite.y - 48, `+${CONFIG.CHEST_HEAL} HP`, '#66ff88', 18);
    }

    /**
     * Elite chance for a wave: the wave's own chance plus Heat SWARM, still capped.
     * Biome waves carry their own `elite`, plus the biome's spawnRules bonus.
     */
    eliteChance(waveIndex) {
        const bonus = this.biomeRun && this.biomeMap && this.biomeMap.spawnRules ? this.biomeMap.spawnRules.eliteChanceBonus : 0;
        const base = this.biomeRun ? (this.biomeWave ? this.biomeWave.elite : 0) + (this.biomeWave && this.biomeWave.elite > 0 ? bonus : 0)
            : eliteChanceFor(waveIndex);
        if (base <= 0) return 0;
        return Math.min(CONFIG.ELITE_CHANCE_MAX, base + this.heatMods.eliteBonus);
    }

    /** Heat ARMORED and OVERCLOCK on a freshly spawned enemy or boss (Heat 0 changes nothing). */
    applyHeat(enemy) {
        const m = this.heatMods;
        if (this.coop) { // two heroes: tougher, faster enemies than solo
            if (typeof enemy.maxHp === 'number') enemy.hp = enemy.maxHp = Math.round(enemy.maxHp * CONFIG.COOP_ENEMY_HP_MULT);
            if (enemy.type !== 'boss' && typeof enemy.speedMult === 'number') enemy.speedMult *= CONFIG.COOP_ENEMY_SPEED_MULT;
        }
        if (m.enemyHpMult !== 1) {
            enemy.hp *= m.enemyHpMult;
            if (typeof enemy.maxHp === 'number') {
                enemy.maxHp = Math.round(enemy.maxHp * m.enemyHpMult);
                enemy.hp = enemy.maxHp;
            }
        }
        if (m.enemySpeedMult !== 1 && enemy.type !== 'boss' && typeof enemy.speedMult === 'number') {
            enemy.speedMult *= m.enemySpeedMult;
        }
        // Accepted Risk Pacts: regular enemies move faster (same rule as Heat OVERCLOCK).
        const pactSpeed = pactMult(this.pacts.accepted, 'enemySpeed');
        if (pactSpeed !== 1 && enemy.type !== 'boss' && typeof enemy.speedMult === 'number') {
            enemy.speedMult *= pactSpeed;
        }
    }

    // Pulsing purple glow behind an Elite; syncSkins keeps it on the hitbox.
    addEliteAura(enemy) {
        enemy.aura = this.add
            .ellipse(enemy.sprite.x, enemy.sprite.y, enemy.width * 2.1, enemy.height * 1.5, CONFIG.ELITE_AURA, 0.32)
            .setDepth(9);
        this.tweens.add({ targets: enemy.aura, alpha: 0.12, scale: 1.12, yoyo: true, repeat: -1, duration: 380 });
    }

    /**
     * Wave 1 uses fixed spots on the first screen (the camera starts at x 0).
     * Later waves pick random spots across [SPAWN_MIN_X, WORLD_WIDTH - SPAWN_MIN_X],
     * away from the player. Drones spawn at hover height, turrets on the floor.
     */
    spawnPosFor(type, i, waveIndex, taken) {
        const groundY = (h) => CONFIG.GROUND_TOP - h / 2;
        if (waveIndex === 0) {
            const p = CONFIG.WAVE1_SPAWNS[i % CONFIG.WAVE1_SPAWNS.length];
            if (type === 'drone') return { x: p.x, y: CONFIG.DRONE_HOVER_Y };
            if (type === 'turret') return { x: p.x, y: groundY(CONFIG.TURRET_HEIGHT) };
            return { x: p.x, y: p.y };
        }

        const min = CONFIG.SPAWN_MIN_X;
        const max = CONFIG.WORLD_WIDTH - CONFIG.SPAWN_MIN_X;
        const px = this.focusX();

        if (type === 'swarm') type = 'drone';  // hovers like a drone
        if (type === 'brute') type = 'turret'; // too heavy for ledges: the floor
        if (type === 'drone' || type === 'turret') {
            let x = min + rand() * (max - min);
            for (let t = 0; t < 20 && Math.abs(x - px) < CONFIG.SPAWN_MIN_PLAYER_DIST; t++) {
                x = min + rand() * (max - min);
            }
            return type === 'drone'
                ? { x, y: CONFIG.DRONE_HOVER_Y }
                : { x, y: groundY(CONFIG.TURRET_HEIGHT) };
        }

        // Rushers and gunners: the floor or any ledge.
        const spot = this.arena.randomSurfacePoint({
            avoidX: px, avoidDist: CONFIG.SPAWN_MIN_PLAYER_DIST, taken, spacing: 80,
        });
        return { x: Phaser.Math.Clamp(spot.x, min, max), y: spot.top - 30 };
    }

    updateWaves() {
        if (this.waveState !== 'active') return;
        this.drainBacklog();
        if (!isWaveComplete(this)) return;

        this.waveState = 'intermission';
        this.minionCap = 0;
        {
            const b = waveLengthBudget(this.currentWave + 1);
            const ms = Math.round(this.waveCombatMs);
            this.waveLog.push({ wave: this.currentWave + 1, ms, min: b.min, max: b.max, over: ms > b.max * 1000 });
        }
        this.recordClear();
        this.flushProgress();
        // The arena resets for the next wave: no stray enemy shot carries over into it.
        for (const b of this.bullets) if (!b.deflected) b.destroy();
        this.endBounty();
        this.miniEvents.end();
        this.postBossHeal(this.currentWave + 1);
        if (this.biomeRun) {
            this.advanceBiomeRun();
            return;
        }
        if (this.currentWave >= CONFIG.WAVES.length - 1) {
            this.triggerVictory();
            return;
        }
        // Cleared: a beat, then perk cards, then the radio comms, then the next wave.
        const runId = this.runId;
        const live = () => runId === this.runId && !this.gameOver && !this.victory;
        this.time.delayedCall(this.intermissionMs(), () => {
            if (!live()) return;
            const nextWaveIndex = this.currentWave + 1;
            this.offerPact(nextWaveIndex) // nextWaveIndex is the cleared wave's 1-based number
                .then(() => (live() ? this.offerPerks() : null))
                .then(() => (live() ? this.offerChips(nextWaveIndex) : null))
                .then(() => (live() ? this.offerMarket(nextWaveIndex) : null))
                .then(() => (live() ? this.playWaveComms(nextWaveIndex) : null))
                .then(() => {
                    if (!live()) return;
                    this.currentWave = nextWaveIndex;
                    this.spawnWave(nextWaveIndex);
                });
        });
    }

    /** The beat after a cleared wave: snappier through onboarding (src/waves.js ONBOARDING). */
    intermissionMs() {
        return waveParams(this.currentWave + 1).intermissionMs ?? CONFIG.WAVE_INTERMISSION_MS;
    }

    /** Clearing boss waves 5/15/20/25 heals every live hero POST_BOSS_HEAL_FRACTION of max HP. */
    postBossHeal(wave) {
        if (!POST_BOSS_HEAL_WAVES.includes(wave)) return;
        for (const pl of this.livePlayers()) {
            const amount = Math.round(pl.maxHp * POST_BOSS_HEAL_FRACTION);
            pl.hp = Math.min(pl.maxHp, pl.hp + amount);
            this.vfx.floatText(pl.sprite.x, pl.sprite.y - 48, `+${amount} HP`, '#66ff88', 18);
        }
    }

    /**
     * A biome wave is cleared. The last wave of a finite run ends it; otherwise a
     * beat, perk cards (plus WARDEN_RULES.bonusPerkDrafts after a Warden), then the
     * next wave. No radio comms.
     */
    advanceBiomeRun() {
        const wave = this.biomeWave;
        if (wave.last) {
            // The wave-30 boss leaves the exit portal; stepping in clears the biome.
            this.openPortal('exit', 'EXIT', () => this.triggerVictory());
            return;
        }
        const runId = this.runId;
        const live = () => runId === this.runId && !this.gameOver && !this.victory;
        let drafts = 1 + (wave.warden || wave.boss ? WARDEN_RULES.bonusPerkDrafts : 0); // EXTRA BOON adds one
        const proceed = () => {
            if (!live()) return;
            let chain = this.offerPact(this.currentWave + 1);
            for (let i = 0; i < drafts; i++) chain = chain.then(() => (live() ? this.offerPerks() : null));
            chain = chain.then(() => (live() ? this.offerChips(this.currentWave + 1) : null));
            chain = chain.then(() => (live() ? this.offerMarket(this.currentWave + 1) : null));
            chain.then(() => {
                if (!live()) return;
                this.currentWave += 1;
                this.spawnWave(this.currentWave); // a new mapId swaps the biome (enterBiome)
            });
        };
        // Endless Rotation: every Warden leaves a portal to the next biome of the rotation.
        if (wave.warden && this.runConfig.mode === 'endless') {
            const next = waveAt(this.runConfig, this.currentWave + 1);
            const openNext = () => this.openPortal('next', `TO ${MAPS[next.mapId].name}`, proceed);
            const offered = this.offerTactical((id) => {
                if (!live()) return;
                if (id === 'heal') {
                    for (const pl of this.livePlayers()) pl.hp = Math.min(pl.maxHp, pl.hp + Math.round(pl.maxHp * 0.4));
                } else if (id === 'shards') this.addRunShards(40, { flat: true });
                else if (id === 'draft') drafts += 1;
                openNext();
            });
            if (!offered) openNext();
            return;
        }
        this.time.delayedCall(this.intermissionMs(), proceed);
    }

    /**
     * Opens a portal where the last Warden fell (or by the heroes). waveState
     * 'portal' holds the run until a hero steps in; then onEnter runs once.
     */
    openPortal(kind, label, onEnter) {
        const x = this.lastWardenX ?? this.focusX();
        this.waveState = 'portal';
        this.portal = new Portal(this, x, { kind, label });
        this.portalEnter = onEnter;
        audio.playTeleport();
        this.events.emit('portal-open', { kind, x: this.portal.x });
    }

    updatePortal() {
        if (!this.portal || this.isRunPaused()) return;
        const pl = this.portal.check();
        if (!pl) return;
        const onEnter = this.portalEnter;
        const kind = this.portal.kind;
        this.portal.destroy();
        this.portal = null;
        this.portalEnter = null;
        audio.playTeleport();
        this.events.emit('portal-enter', { kind, slot: pl.slot });
        if (onEnter) onEnter(pl);
    }

    /**
     * Banks the run once (save.js finishRun): a Run Archive entry and career totals
     * for a victory or defeat, Mastery kills for the equipped weapon, and the
     * INFERNO / BLADE MASTER achievements. Call after awardShards.
     */
    finalizeRun(result) {
        if (this.runFinalized) return this.runSummary;
        this.runFinalized = true;
        this.runSummary = finishRun({
            result,
            wave: this.currentWave + 1,
            heat: this.heat,
            timeMs: Math.round(this.runTime),
            kills: this.kills,
            maxCombo: this.maxCombo,
            shards: this.shardsEarned,
            weapon: this.weapon.id,
            trueEnding: this.trueEnding,
            cleared: result === 'victory' && this.vanceDefeated,
            mode: this.runConfig.mode, // biome runs skip the campaign archive and best wave
        });
        this.announceAchievements(this.runSummary.achievements);
        return this.runSummary;
    }

    // Chronos Shards: everything collected this run (kills, pickups, chests), plus a
    // bonus for a win. Saved once per run.
    awardShards(won) {
        if (this.shardsAwarded) return;
        this.shardsAwarded = true;
        // Heat pays HEAT_SHARD_BONUS more per level (x1 at Heat 0).
        this.shardsEarned = Math.round((this.runShards + (won ? CONFIG.SHARDS_VICTORY_BONUS : 0)) * this.heatMods.shardMult);
        this.shards = addShards(this.shardsEarned);
        this.announceAchievements(recordShards(this.shards));
    }

    triggerGameOver() {
        if (this.gameOver) return;
        this.gameOver = true;
        audio.setMusicRate(1);
        this.flushProgress(); // before the Game Over card renders
        this.clearBounty();
        this.settleCacheReveal();
        this.awardShards(false);
        this.finalizeRun('defeat');
        audio.playGameOver();

        this.physics.world.timeScale = 40;
        for (const pl of this.players) pl.sprite.body.setVelocity(0, 0);
        for (const e of this.enemies) {
            if (!e.dead && e.sprite.body) e.sprite.body.setVelocity(0, 0);
        }
        for (const b of this.bullets) {
            if (b.sprite.body) b.sprite.body.setVelocity(0, 0);
        }

        const rec = this.records;
        let isNewMaxCombo = false;
        if (this.maxCombo > 0 && (rec.maxCombo === null || this.maxCombo > rec.maxCombo)) {
            isNewMaxCombo = true;
            rec.maxCombo = this.maxCombo;
            Storage.setNumber(CONFIG.STORAGE_KEYS.MAX_COMBO, this.maxCombo);
        }

        this.scene.get('UI').showGameOver({
            time: this.runTime,
            kills: this.kills,
            runMaxCombo: this.maxCombo,
            bestTime: rec.bestTime,
            maxCombo: rec.maxCombo,
            isNewBestTime: false,
            isNewMaxCombo,
            shardsEarned: this.shardsEarned,
            shardsTotal: this.shards,
            heat: this.heat,
            weapon: this.weapon.name,
            rankUp: this.runSummary ? this.runSummary.rankUp : null,
            characters: this.runSummary ? this.runSummary.characters : [],
            lastDamageBy: this.player.lastDamageBy,
            summary: this.runSummaryCard(),
            ...this.bankRetention(false),
        });
    }

    /**
     * Banks hero Mastery and the Daily board once (save.js recordRetention; assist runs
     * are skipped there) and returns the end card's { recap, retentionLine }.
     */
    bankRetention(won) {
        if (this.retention) return this.retention;
        markDayPlayed(dayId());
        const wavesCompleted = won ? this.currentWave + 1 : this.currentWave;
        const st = this.runStats;
        const banked = recordRetention({
            hero: this.character.id, wavesCompleted, noHit: st.hitsTaken === 0, assistUsed: this.assistUsed,
            daily: this.dailyDay !== null, day: this.dailyDay ?? 0, kills: this.kills, timeMs: Math.round(this.runTime),
        });
        const recap = buildRecapLines({
            wave: wavesCompleted, kills: this.kills, maxCombo: this.maxCombo, parries: st.parries, hitsTaken: st.hitsTaken,
            damageDealt: st.damageDealt, minHpFrac: st.minHpFrac, bestWave: this.bestWaveBefore, assistUsed: this.assistUsed,
        });
        const retentionLine = buildRetentionLine({
            shards: this.shards,
            weapons: CONFIG.WEAPON_ORDER.map((id) => ({ name: CONFIG.WEAPONS[id].name, cost: CONFIG.WEAPONS[id].cost, owned: isWeaponUnlocked(id) })),
            upgrades: UPGRADES.map((u) => ({ name: u.name, cost: u.cost, level: loadUpgrades()[u.id], max: CONFIG.UPGRADE_MAX_LEVEL })),
        });
        this.retention = { recap, retentionLine, heroRankUp: banked.rankUp, dailyBoard: banked.board };
        return this.retention;
    }

    triggerVictory() {
        if (this.victory) return;
        audio.setMusicRate(1); // the boss is down
        // Set first: runTime stops and the world stays frozen through the outro.
        this.endBounty(); // an UNTOUCHED final wave still pays before shards are banked
        this.victory = true;
        // GameComplete: the run never advances again, and no held key or stick carries
        // over into the victory screen or the next run.
        this.waveState = 'complete';
        this.minionCap = 0;
        this.recordClear(); // the campaign's last boss ends the run before updateWaves sees the clear
        this.flushProgress();
        this.input.keyboard.resetKeys();
        for (const pl of this.players) pl.sprite.body.setVelocity(0, 0);
        this.settleCacheReveal();
        this.awardShards(true);
        this.bankRetention(true);
        this.finalizeRun('victory');

        // Clear shots still in the air so the outro plays over a clean arena. Only the
        // sprites go: victory can fire mid bullet-loop in update(), which then drops
        // the entries itself (isExpired() is true once a sprite is destroyed).
        for (const b of this.bullets) b.destroy();

        const runId = this.runId;
        // Biome runs have no story outro, and their clear time is not a campaign record.
        const story = this.biomeRun
            ? Promise.resolve()
            : this.playOutro().then(() => (this.trueEnding && runId === this.runId ? this.playScript(TRUE_ENDING) : null));
        story
            .then(() => {
                if (runId !== this.runId) return;
                audio.playVictory();

                const rec = this.records;
                let isNewBestTime = false;
                let isNewMaxCombo = false;

                if (!this.biomeRun && (rec.bestTime === null || this.runTime < rec.bestTime)) {
                    isNewBestTime = true;
                    rec.bestTime = this.runTime;
                    Storage.setNumber(CONFIG.STORAGE_KEYS.BEST_TIME, this.runTime);
                }

                if (this.maxCombo > 0 && (rec.maxCombo === null || this.maxCombo > rec.maxCombo)) {
                    isNewMaxCombo = true;
                    rec.maxCombo = this.maxCombo;
                    Storage.setNumber(CONFIG.STORAGE_KEYS.MAX_COMBO, this.maxCombo);
                }

                this.scene.get('UI').showVictory({
                    time: this.runTime,
                    kills: this.kills,
                    runMaxCombo: this.maxCombo,
                    bestTime: rec.bestTime,
                    maxCombo: rec.maxCombo,
                    isNewBestTime,
                    isNewMaxCombo,
                    shardsEarned: this.shardsEarned,
                    shardsTotal: this.shards,
                    trueEnding: this.trueEnding,
                    biomeClear: this.biomeRun && this.biomeMap ? this.biomeMap.name : null,
                    heat: this.heat,
                    heatUnlocked: this.heatUnlocked,
                    weapon: this.weapon.name,
                    rankUp: this.runSummary ? this.runSummary.rankUp : null,
                    characters: this.runSummary ? this.runSummary.characters : [],
                    summary: this.runSummaryCard(),
                    ...this.retention,
                });
            });
    }
}
