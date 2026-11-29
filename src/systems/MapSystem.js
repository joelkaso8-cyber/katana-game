// The run's map (Part 1): places the landmark and prop images, owns the blocking solids, runs
// the telegraphed hazards on sim time and the atmosphere particles. Data and pure rules live in
// src/data/sovereignMaps.js; the pixels in MapArt.js. The floor itself is ArenaRenderer's.
//
// Hazards hurt the player only (enemies walk through them), once per cycle, and respect the
// player's i-frames like any other hit. Landmarks block the player and enemies (pushOutOfSolids
// in SovereignPlayer.clamp and EnemySystem); projectiles fly over them.
import Phaser from 'phaser';
import { mapSolids, mapHazards, hazardPhase, pushOutOfSolids, LANDMARK_KINDS } from '../data/sovereignMaps.js';
import { K, landmarkTexture, propTexture, moteTexture } from './MapArt.js';

export class MapSystem {
    constructor(scene, map) {
        this.scene = scene;
        this.def = map;
        this.id = map.id;
        this.solids = mapSolids(map);
        this.landmarks = map.landmarks.map((l) => {
            const img = scene.add.image(l.x, l.y, landmarkTexture(scene, l.kind)).setOrigin(0.5, 0.86).setScale(K).setDepth(18);
            return { ...l, label: LANDMARK_KINDS[l.kind].label, img };
        });
        this.props = map.props.map((p) => {
            const img = scene.add.image(p.x, p.y, propTexture(scene, p.kind)).setScale(K).setDepth(-4);
            if (p.kind === 'railing' && (p.x < 200 || p.x > scene.physics.world.bounds.width - 200)) img.setRotation(Math.PI / 2);
            return { ...p, img };
        });
        this.hazards = mapHazards(map).map((h) => ({ ...h, state: 'idle', t: 0, cycle: -1, hitCycle: -1, hits: 0 }));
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

    /** Circle (x, y, r) pushed out of every landmark: { x, y, hit }. */
    collide(x, y, r) {
        return pushOutOfSolids(this.solids, x, y, r);
    }

    /** now: sim ms. Advances every hazard, hurts the player once per active cycle, redraws. */
    update(now) {
        const p = this.scene.player;
        const g = this.gfx;
        const warn = this.def.atmosphere.warn;
        g.clear();
        for (const h of this.hazards) {
            const ph = hazardPhase(h, now);
            h.state = ph.state;
            h.t = ph.t;
            h.cycle = ph.cycle;
            if (h.state === 'active' && h.hitCycle !== h.cycle && p && !p.dead && Math.hypot(p.x - h.x, p.y - h.y) <= h.radius + p.r) {
                if (p.takeDamage(h.damage, h.x, h.y)) h.hits++;
                h.hitCycle = h.cycle; // once per cycle, i-frames or not
            }
            this.drawHazard(g, h, warn);
        }
    }

    drawHazard(g, h, warn) {
        const { x, y, radius: R } = h;
        if (h.state === 'idle') {
            g.lineStyle(1, warn, 0.14).strokeCircle(x, y, R);
            return;
        }
        if (h.state === 'telegraph') {
            // Warning: the ring pulses and a disc fills inward-out as the burst approaches.
            const pulse = 0.5 + 0.5 * Math.sin(h.t * Math.PI * 6);
            g.lineStyle(2, warn, 0.45 + 0.45 * pulse).strokeCircle(x, y, R);
            g.fillStyle(warn, 0.08 + 0.22 * h.t).fillCircle(x, y, R * h.t);
            return;
        }
        // Active burst, per kind.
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
            hazards: this.hazards.map((h) => ({ kind: h.kind, x: h.x, y: h.y, radius: h.radius, state: h.state, hits: h.hits })),
            particles: { textureKey: this.moteKey, alive: this.emitter.getAliveParticleCount(), max: this.def.atmosphere.mote.count, emitting: this.emitter.emitting },
            rainCap: this.def.atmosphere.rain,
        };
    }
}
