// Bestiary (Order C, Commit 5): the Records panel's third tab. Every regular enemy,
// biome Warden and campaign boss, in that order. Encountered ones (save v3
// bestiary.encountered) show their pixel-art sprite, lifetime kills
// (bestiary.killsByEnemyId) and a one-line tactical tip; the rest stay dark silhouettes.
// Ids match what GameScene records: the enemy type, the Warden id, the boss id.
import { MAPS } from './data/maps.js';
import { CAMPAIGN_BOSSES, CAMPAIGN_BOSS_ORDER } from './waves.js';
import { enemyArtKey } from './art/enemySprites.js';
import { loadSave } from './save.js';
import { CONFIG } from './config.js';

const ENEMIES = [
    ['rusher', 'RUSHER', 'Cut it while it winds up: the lunge becomes a parry.'],
    ['gunner', 'GUNNER', 'Slash its shots back; it backs off when you close in.'],
    ['drone', 'BOMBER DRONE', 'Slash it mid-dive to parry the bomb run.'],
    ['turret', 'TURRET', 'Creeps along the floor: close in between volleys.'],
    ['splitter', 'SPLITTER', 'Splits in two when it falls: save a cut for the clones.'],
    ['swarm', 'SWARM', 'Shrugs off grounded cuts: jump-slash or catch the dive.'],
    ['aegis', 'AEGIS', 'Its shield guards the front: hit it from behind or above.'],
    ['stalker', 'STALKER', 'It shimmers, then blinks behind you: turn and cut.'],
    ['sniper', 'SNIPER', 'Its sight line locks before the rail fires: move.'],
    ['brute', 'BRUTE', 'Long wind-up, then a shockwave ring: jump it.'],
];

// A Warden's tip is the tip for the first move of its attack pattern.
const MOVE_TIPS = {
    aimedShot: 'Aimed shots fly straight: deflect them home.',
    laserSweep: 'Jump the sweep; never wait in the laser line.',
    billboardDrop: 'Step out from under the marker before it drops.',
    dash: 'Cut into the dash wind-up to parry it.',
    plasmaGeyser: 'Move off the glowing vents before they erupt.',
    shotSpread: 'Stand between the spread lanes, deflect the rest.',
    orbitShots: 'Orbiting shots close in: slash them as they pass.',
    windSlash: 'The wind blade is parryable: meet it with a cut.',
    teleportBehind: 'It blinks behind you: turn and cut on arrival.',
    gustPush: 'Gusts shove you: keep off the arena edges.',
    singularityPull: 'Dash away from the pull, then punish.',
};
const WARDEN_ART = { phantom: 'cyber_samurai', guardian: 'tesla_warden' };

const BOSS_TIPS = {
    SLUM_ENFORCER: 'Hovers out of reach: deflect its shots straight back up.',
    VAULT_GUARDIAN: 'Faster volleys: keep slashing shots back at it.',
    CHRONOS_PHANTOM: 'Parry the dash; its spread shots return to sender.',
    WARDEN_PRIME: 'The fastest volleys yet: deflect every shot back.',
    DR_VANCE: 'Enrages at half HP: parry the lunge, deflect the volley.',
};
const BOSS_ART = { VAULT_GUARDIAN: 'vault_guardian_p1', CHRONOS_PHANTOM: 'chronos_phantom_p1', WARDEN_PRIME: 'warden_prime_p1', DR_VANCE: 'dr_vance_p1' };

/** Every entry: { id, name, group ('enemy' | 'warden' | 'boss'), art (texture key or null), tint, tip }. */
export function bestiaryEntries() {
    const out = ENEMIES.map(([id, name, tip]) => ({ id, name, group: 'enemy', art: enemyArtKey(id), tint: null, tip }));
    const seen = new Set();
    for (const m of Object.values(MAPS)) {
        const w = m.biomeWarden;
        if (!w || seen.has(w.id)) continue;
        seen.add(w.id);
        const first = w.attackPattern && w.attackPattern[0] && w.attackPattern[0].move;
        out.push({
            id: w.id, name: w.name, group: 'warden', art: enemyArtKey(WARDEN_ART[w.base] ?? 'tesla_warden'), tint: null,
            tip: MOVE_TIPS[first] ?? 'Learn its pattern: it repeats.',
        });
    }
    for (const id of CAMPAIGN_BOSS_ORDER) {
        const b = CAMPAIGN_BOSSES[id];
        out.push({ id, name: b.name, group: 'boss', art: BOSS_ART[id] ? enemyArtKey(BOSS_ART[id]) : null, tint: b.tint ?? null, tip: BOSS_TIPS[id] ?? '' });
    }
    return out;
}

/** The entries with this save's state: { ...entry, seen, kills }. */
export function bestiaryState(save = loadSave()) {
    const enc = new Set(save.bestiary.encountered);
    const kills = save.bestiary.killsByEnemyId;
    return bestiaryEntries().map((e) => ({ ...e, seen: enc.has(e.id), kills: kills[e.id] || 0 }));
}

const GROUP_COLOR = { enemy: '#66e0ff', warden: '#ffe600', boss: '#ff5ad2' };
const MONO = { fontFamily: CONFIG.UI_FONT };

/**
 * Draws the grid into `body` (a container): two columns of rows, each a sprite box,
 * the name and kill count, and the tip. Returns { rows, found, total }.
 */
export function drawBestiary(scene, body, { left, top, width, rowH = 34, gap = 2 }) {
    const list = bestiaryState();
    const perCol = Math.ceil(list.length / 2);
    const colW = (width - 16) / 2;
    const rows = list.map((e, i) => {
        const x = left + Math.floor(i / perCol) * (colW + 16);
        const y = top + (i % perCol) * (rowH + gap);
        const parts = [
            scene.add.rectangle(x, y, colW, rowH, e.seen ? 0x0f1d26 : 0x11151d).setOrigin(0).setStrokeStyle(1, 0x2a3242),
            scene.add.rectangle(x + 2, y + 2, 34, rowH - 4, 0x05070b).setOrigin(0),
        ];
        parts.push(spriteFor(scene, e, x + 19, y + rowH / 2, rowH - 6));
        const nameColor = e.seen ? GROUP_COLOR[e.group] : '#5a6272';
        parts.push(scene.add.text(x + 44, y + 3, e.seen ? e.name : '???', { ...MONO, fontSize: '13px', fontStyle: 'bold', color: nameColor }));
        parts.push(scene.add.text(x + colW - 8, y + 3, e.seen ? `${e.kills} ${e.kills === 1 ? 'kill' : 'kills'}` : '', {
            ...MONO, fontSize: '12px', color: '#c8d0de',
        }).setOrigin(1, 0));
        parts.push(scene.add.text(x + 44, y + 18, e.seen ? e.tip : 'Not encountered yet.', {
            ...MONO, fontSize: '11px', color: e.seen ? '#aab0bf' : '#4a5262',
        }));
        body.add(parts);
        return { entry: e, parts };
    });
    return { rows, found: list.filter((e) => e.seen).length, total: list.length };
}

/** The entry's first idle frame scaled into a `box` px square; a dark silhouette if unseen. */
function spriteFor(scene, e, cx, cy, box) {
    const key = e.art && scene.textures.exists(e.art) ? e.art : 'enemy';
    const s = scene.add.image(cx, cy, key, key === 'enemy' ? undefined : 0);
    s.setScale(Math.min(1, box / Math.max(s.width, s.height)));
    if (!e.seen) s.setTintFill(0x2a3242);
    else if (key === 'enemy' && e.tint) s.setTint(e.tint);
    return s;
}
