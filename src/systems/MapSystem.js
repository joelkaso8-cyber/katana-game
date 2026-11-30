// The run's map: places the landmark and prop images, owns the blocking solids, runs the
// telegraphed hazards on sim time and the atmosphere particles. Data and pure rules live in
// src/data/sovereignMaps.js; the pixels in MapArt.js. The floor itself is ArenaRenderer's.
//
// Hazards (Part 2): idle -> telegraph -> active -> cooldown -> telegraph ... (hazardPhase). The
// telegraph is drawn and heard before any damage. Active: the player is hit once per cycle (damage,
// armor penetration, knockback, burn or slow per the rule) and respects i-frames like any hit.
// Non-boss enemies take HAZARD_ENEMY.damageMult of it with a shove and a stagger, once per cycle
// each (this.enemyHazards switches that off). Bosses and mini-bosses can re-anchor the map's spots
// (syncHazards / triggerHazards) or add one-shot spots (addTempHazard), cleared at every wave end.
// Landmarks block the player and enemies (pushOutOfSolids); projectiles fly over them.
import Phaser from 'phaser';
import { mapSolids, mapHazards, hazardPhase, hazardPhaseRemaining, pushOutOfSolids, LANDMARK_KINDS, HAZARD_ENEMY } from '../data/sovereignMaps.js';
import { K, landmarkTexture, propTexture, moteTexture } from './MapArt.js';

const WARN_HEAR_PX = 900; // telegraph sounds only for spots near the player

export class MapSystem {
    constructor(scene, map) {
        this.scene = scene;
        this.def = map;
        this.id = map.id;
        this.solids = mapSolids(map);
        this.enemyHazards = HAZARD_ENEMY.enabled;
        this.landmarks = map.landmarks.map((l) => {
            const img = scene.add.image(l.x, l.y, landmarkTexture(scene, l.kind)).setOrigin(0.5, 0.86).setScale(K).setDepth(18);
            return { ...l, label: LANDMARK_KINDS[l.kind].label, img };
        });
        this.props = map.props.map((p) => {
            const img = scene.add.image(p.x, p.y, propTexture(scene, p.kind)).setScale(K).setDepth(-4);
            if (p.kind === 'railing' && (p.x < 200 || p.x > scene.physics.world.bounds.width - 200)) img.setRotation(Math.PI / 2);
            return { ...p, img };
        });
        this.hazards = mapHazards(map).map((h) => this.prepare(h));
        this.cyclesDone = 0; // permanent spots that finished an active phase (telegraph + active done)
        this.gfx = scene.add.graphics().setDepth(-3);
        const m = map.atmosphere.mote;
        this.moteKey = moteTexture(scene, map);
        this.emitter = scene.add.particles(0, 0, this.moteKey, {
            emitZone: { type: 'random', source: new Phaser.Geom.Rectangle(-420, -260, 840, 520) },
            lifespan: { min: 2600, max: 4200 },
            speedX: m.rise ? { min: -12, max: 12 } : { min: -22, max: 22 },
            speedY: m.rise ? { min: -46, max: -16 } : { min: -18, max: 18 },
            scale: { start: 1.6, end: 0.6 },
            alpha: { start: 0.85, end: 0 },
            tint: m.colors,
            frequency: 4200 / m.count,
            maxAliveParticles: m.count,
            blendMode: Phaser.BlendModes.ADD,
        }).setDepth(30);
        if (scene.player) this.emitter.startFollow(scene.player.sprite);
    }

    /** Runtime fields of a hazard spot. */
    prepare(h) {
        return { ...h, state: 'idle', t: 0, cycle: -1, hitKey: null, hits: 0, enemyHits: 0, enemyKey: null, enemyHit: new Set(), warnedKey: null };
    }

    /** Circle (x, y, r) pushed out of every landmark: { x, y, hit }. */
    collide(x, y, r) {
        return pushOutOfSolids(this.solids, x, y, r);
    }

    /** Every permanent spot starts its next telegraph together at sim ms `at` (boss cadence). */
    syncHazards(at) {
        for (const h of this.hazards) if (!h.temp) h.anchor = at;
    }

    /** Spots matching `filter` (all by default) start a telegraph now; returns how many. */
    triggerHazards(now, filter = () => true) {
        let n = 0;
        for (const h of this.hazards) {
            if (h.temp || !filter(h)) continue;
            const ph = hazardPhase(h, now);
            if (ph.state === 'telegraph' || ph.state === 'active') continue; // already firing
            h.anchor = now;
            n++;
        }
        return n;
    }

    /** A one-shot spot (boss / mini-boss): one telegraph + active, then removed. */
    addTempHazard(spec, now) {
        const h = this.prepare({
            label: spec.kind, armorPen: 0, knockback: 0, ...spec, temp: true, once: true,
            cooldownMs: spec.cooldownMs ?? 300, anchor: now + (spec.delayMs || 0), offsetMs: 0,
        });
        h.periodMs = h.telegraphMs + h.activeMs + h.cooldownMs;
        h.expireAt = h.anchor + h.periodMs;
        this.hazards.push(h);
        return h;
    }

    /** Wave transitions: every temporary spot goes. */
    clearTemp() {
        this.hazards = this.hazards.filter((h) => !h.temp);
    }

    /** now: sim ms. Advances every spot, applies hits, redraws. */
    update(now) {
        const s = this.scene;
        const p = s.player;
        const g = this.gfx;
        const warn = this.def.atmosphere.warn;
        g.clear();
        let keep = 0;
        for (const h of this.hazards) {
            if (h.temp && now >= h.expireAt) continue;
            this.hazards[keep++] = h;
            const ph = hazardPhase(h, now);
            if (!h.temp && h.state === 'active' && ph.state !== 'active') this.cyclesDone++;
            h.state = ph.state;
            h.t = ph.t;
            h.cycle = ph.cycle;
            const key = `${h.anchor}:${h.cycle}`;
            if (h.state === 'telegraph' && h.warnedKey !== key) {
                h.warnedKey = key;
                if (p && Math.hypot(p.x - h.x, p.y - h.y) < WARN_HEAR_PX && s.audioSys.hazardWarn) s.audioSys.hazardWarn(h.kind);
            }
            if (h.state === 'active') {
                if (h.hitKey !== key && p && !p.dead && Math.hypot(p.x - h.x, p.y - h.y) <= h.radius + p.r) {
                    h.hitKey = key; // once per cycle, i-frames or not
                    this.hitPlayer(h, p);
                }
                if (this.enemyHazards) this.hitEnemies(h, key);
            }
            this.drawHazard(g, h, now, warn);
        }
        this.hazards.length = keep;
    }

    hitPlayer(h, p) {
        if (!p.takeDamage(h.damage, h.x, h.y, { armorPen: h.armorPen || 0 })) return;
        h.hits++;
        const d = Math.hypot(p.x - h.x, p.y - h.y);
        const ang = d > 1 ? Math.atan2(p.y - h.y, p.x - h.x) : p.aim + Math.PI; // dead centre: shoved backwards
        if (h.knockback && p.knock) p.knock(Math.cos(ang), Math.sin(ang), h.knockback);
        if (h.burnDps) p.burn(h.burnDps, h.burnMs);
        if (h.slow) p.slow(h.slow, h.slowMs);
    }

    hitEnemies(h, key) {
        if (h.enemyKey !== key) { h.enemyKey = key; h.enemyHit.clear(); }
        const s = this.scene;
        for (const e of [...s.enemies.list]) {
            if (!e.alive || e.isBoss || e.type === 'dummy' || h.enemyHit.has(e.uid)) continue;
            if (Math.hypot(e.x - h.x, e.y - h.y) > h.radius + e.r) continue;
            h.enemyHit.add(e.uid);
            h.enemyHits++;
            s.combat.environmentDamage(e, h.damage * HAZARD_ENEMY.damageMult, h.x, h.y, HAZARD_ENEMY.knockback, HAZARD_ENEMY.staggerMs);
        }
    }

    drawHazard(g, h, now, warn) {
        const { x, y, radius: R } = h;
        if (h.state === 'idle' || h.state === 'cooldown') {
            g.lineStyle(1, warn, h.state === 'cooldown' ? 0.1 + 0.1 * h.t : 0.14).strokeCircle(x, y, R);
            return;
        }
        if (h.state === 'telegraph') {
            const pulse = 0.5 + 0.5 * Math.sin(now / 70);
            g.lineStyle(2, warn, 0.45 + 0.45 * pulse).strokeCircle(x, y, R);
            g.fillStyle(warn, 0.06 + 0.2 * h.t).fillCircle(x, y, R * h.t);
            if (h.kind === 'steam_vent') {
                // Rising ring: grows from the grate out to the burst edge, steam puffs lift.
                g.lineStyle(3, 0xe8fbff, 0.7).strokeCircle(x, y, R * (0.25 + 0.75 * h.t));
                for (let i = 0; i < 5; i++) g.fillStyle(0xe8fbff, 0.35).fillCircle(x + Math.cos(i * 1.3) * R * 0.4, y - 10 - ((now / 6 + i * 23) % 40), 3);
            } else if (h.kind === 'lantern_flare') {
                // Amber rune: a slow-turning glyph ring around the lantern.
                const turn = now / 600;
                g.lineStyle(2, 0xffb347, 0.85).strokeCircle(x, y, R * 0.62);
                for (let i = 0; i < 6; i++) {
                    const a = turn + (i / 6) * Math.PI * 2;
                    g.fillStyle(0xffb347, 0.9).fillRect(x + Math.cos(a) * R * 0.8 - 3, y + Math.sin(a) * R * 0.8 - 3, 6, 6);
                }
            } else {
                // Cracking soil and spores: cracks run out from the centre, spores drift up.
                g.lineStyle(2, 0x2a1a10, 0.9);
                for (let i = 0; i < 8; i++) {
                    const a = (i / 8) * Math.PI * 2 + 0.2;
                    g.lineBetween(x, y, x + Math.cos(a) * R * h.t, y + Math.sin(a) * R * h.t);
                }
                for (let i = 0; i < 6; i++) g.fillStyle(0xd4ff8a, 0.6).fillCircle(x + Math.cos(i * 2.2) * R * 0.6, y - ((now / 9 + i * 31) % 50), 2);
            }
            return;
        }
        // Active, per kind.
        const a = 0.65 * (1 - h.t) + 0.15;
        if (h.kind === 'steam_vent') {
            g.fillStyle(0xe8fbff, a).fillCircle(x, y, R);
            g.lineStyle(3, warn, a).strokeCircle(x, y, R * (1 + 0.3 * h.t));
        } else if (h.kind === 'lantern_flare') {
            g.fillStyle(0xff6a2a, a).fillCircle(x, y, R);
            g.fillStyle(0xffd27a, a).fillCircle(x, y, R * 0.55);
        } else {
            g.fillStyle(0x24160c, 0.5 * a + 0.2).fillCircle(x, y, R);
            g.fillStyle(0x6b4a2a, a);
            for (let i = 0; i < 9; i++) {
                const ang = (i / 9) * Math.PI * 2 + 0.3;
                const tip = R * (0.7 + 0.3 * Math.sin(i * 2.1));
                g.fillTriangle(x + Math.cos(ang - 0.18) * 14, y + Math.sin(ang - 0.18) * 14, x + Math.cos(ang + 0.18) * 14, y + Math.sin(ang + 0.18) * 14, x + Math.cos(ang) * tip, y + Math.sin(ang) * tip);
            }
            g.lineStyle(2, warn, a).strokeCircle(x, y, R);
        }
    }

    /**
     * Per-spot lifecycle at sim ms `now` (the snapshot().hazards contract): id, mapId, phase
     * (idle | telegraph | active | cooldown), ms left in that phase, and the damaging circle while active.
     */
    hazardStates(now = this.scene.simNow) {
        return this.hazards.map((h, i) => {
            const ph = hazardPhase(h, now);
            return {
                id: h.temp ? `${h.kind}:temp:${h.anchor}` : `${h.kind}:${i}`,
                mapId: this.id,
                kind: h.kind,
                phase: ph.state,
                phaseRemainingMs: Math.ceil(hazardPhaseRemaining(h, now)), // rounded up: a running phase never reads 0
                activeZone: ph.state === 'active' ? { x: h.x, y: h.y, radius: h.radius } : null,
                temp: !!h.temp,
            };
        });
    }

    /** Debug-hook view of the map: textures, counts, hazards and particles. */
    snapshot() {
        return {
            id: this.id,
            name: this.def.name,
            floorKey: this.def.floorKey,
            bounds: { ...this.def.bounds },
            landmarks: this.landmarks.map((l) => ({ kind: l.kind, x: l.x, y: l.y, textureKey: l.img.texture.key })),
            props: this.props.map((p) => ({ kind: p.kind, textureKey: p.img.texture.key })),
            solids: this.solids.length,
            enemyHazards: this.enemyHazards,
            hazards: this.hazards.map((h) => ({
                kind: h.kind, x: h.x, y: h.y, radius: h.radius, state: h.state, t: h.t, cycle: h.cycle, anchor: h.anchor,
                telegraphMs: h.telegraphMs, activeMs: h.activeMs, cooldownMs: h.cooldownMs, damage: h.damage,
                hits: h.hits, enemyHits: h.enemyHits, temp: !!h.temp,
            })),
            particles: { textureKey: this.moteKey, alive: this.emitter.getAliveParticleCount(), max: this.def.atmosphere.mote.count, emitting: this.emitter.emitting },
            rainCap: this.def.atmosphere.rain,
        };
    }
}
