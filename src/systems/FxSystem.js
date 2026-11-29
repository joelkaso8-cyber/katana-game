// Pooled particles (sparks, bursts, afterimages, slash arcs), moved with sim time so
// slow-mo and hitstop freeze them like everything else.
export class FxSystem {
    constructor(scene, pools) {
        this.scene = scene;
        this.pools = pools;
        this.live = [];
    }

    spawn(tex, x, y, o) {
        const p = this.pools.get('particles', tex, x, y);
        if (!p) return null;
        p.vx = o.vx || 0;
        p.vy = o.vy || 0;
        p.life = p.maxLife = o.life || 300;
        p.fade = o.fade !== false;
        p.shrink = o.shrink || 0;
        if (o.frame !== undefined) p.setFrame(o.frame);
        p.setFlipX(!!o.flipX);
        p.setTint(o.tint ?? 0xffffff).setDepth(o.depth ?? 6).setRotation(o.rot || 0)
            .setScale(o.scale || 1).setAlpha(o.alpha ?? 1).setBlendMode(o.add ? 1 : 0);
        this.live.push(p);
        return p;
    }

    burst(x, y, tint, n = 10, speed = 260, life = 380) {
        for (let i = 0; i < n; i++) {
            const a = Math.random() * Math.PI * 2;
            const v = speed * (0.4 + Math.random() * 0.6);
            this.spawn('sov_spark', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, rot: a, tint, life, add: true });
        }
    }

    /** A tinted copy of `src` (a sprite) at x, y: its current frame, facing and scale. */
    afterimage(x, y, src, tint) {
        this.spawn(src.texture.key, x, y, { frame: src.frame.name, flipX: src.flipX, scale: src.scaleX, tint, life: 320, alpha: 0.7, depth: 7, add: true });
    }

    arc(x, y, angle, tint, scale = 1) {
        this.spawn('sov_arc', x, y, { rot: angle, tint, life: 170, scale: scale * 1.08, depth: 9, add: true });
        this.spawn('sov_arc', x, y, { rot: angle, tint: 0xffffff, life: 70, scale, depth: 9, add: true }); // hot white flash
    }

    ring(x, y, tint, scale = 1, life = 260) {
        this.spawn('sov_glow', x, y, { tint, life, scale, depth: 5, shrink: -2.5, add: true });
    }

    /** dt: sim seconds. */
    update(dt) {
        const ms = dt * 1000;
        let w = 0;
        for (const p of this.live) {
            p.life -= ms;
            if (p.life <= 0) {
                p.setBlendMode(0);
                this.pools.release('particles', p);
                continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.9;
            p.vy *= 0.9;
            const t = p.life / p.maxLife;
            if (p.fade) p.alpha = t;
            if (p.shrink) p.scale = Math.max(0.05, p.scale + p.shrink * dt);
            this.live[w++] = p;
        }
        this.live.length = w;
    }
}
