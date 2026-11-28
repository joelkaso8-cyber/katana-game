import { CONFIG } from './config.js';
import { Bullet } from './bullet.js';

function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export class RusherEnemy {
    constructor(scene, x, y) {
        this.scene = scene;
        this.type = 'rusher';
        this.color = CONFIG.RUSHER_COLOR;
        this.width = CONFIG.RUSHER_WIDTH;
        this.height = CONFIG.RUSHER_HEIGHT;
        this.hp = CONFIG.RUSHER_HP;
        this.dead = false;

        this.state = 'patrol';
        this.stateTimer = 0;
        this.patrolDir = Math.random() < 0.5 ? -1 : 1;
        this.facing = this.patrolDir;
        this.flashUntil = 0;
        this.invincibleUntil = 0;
        this.telegraphIcon = null;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(600);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const now = performance.now();

        if (now > this.flashUntil && this.state !== 'telegraph') {
            this.sprite.setFillStyle(this.color);
        }

        if (this.state === 'telegraph') {
            this.sprite.setFillStyle(0xffaa22);
            if (this.telegraphIcon) {
                this.telegraphIcon.x = this.sprite.x;
                this.telegraphIcon.y = this.sprite.y - this.height * 0.75;
            }
        } else if (this.telegraphIcon) {
            this.telegraphIcon.destroy();
            this.telegraphIcon = null;
        }

        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const dist = Math.hypot(dx, dy);

        this.stateTimer -= delta;

        switch (this.state) {
            case 'patrol': {
                body.setVelocityX(this.patrolDir * CONFIG.RUSHER_SPEED);
                this.facing = this.patrolDir;
                if (body.blocked.right || body.touching.right) this.patrolDir = -1;
                if (body.blocked.left  || body.touching.left)  this.patrolDir = 1;
                if (dist < CONFIG.RUSHER_DETECT_RANGE) {
                    this.state = 'chase';
                }
                break;
            }
            case 'chase': {
                const sign = Math.sign(dx) || 1;
                this.facing = sign;
                body.setVelocityX(sign * CONFIG.RUSHER_CHASE_SPEED);

                if (Math.abs(dx) < CONFIG.RUSHER_ATTACK_RANGE && Math.abs(dy) < 60) {
                    this.state = 'telegraph';
                    this.stateTimer = CONFIG.RUSHER_TELEGRAPH_MS;
                    body.setVelocityX(0);
                    this.telegraphIcon = this.scene.add
                        .text(this.sprite.x, this.sprite.y - this.height * 0.75, '!', {
                            fontFamily: CONFIG.UI_FONT,
                            fontSize: '22px',
                            color: '#ffaa22',
                            fontStyle: 'bold',
                        })
                        .setOrigin(0.5)
                        .setDepth(15);
                } else if (dist > CONFIG.RUSHER_DETECT_RANGE * 1.5) {
                    this.state = 'patrol';
                }
                break;
            }
            case 'telegraph': {
                body.setVelocityX(0);
                if (this.stateTimer <= 0) {
                    this.state = 'lunge';
                    this.stateTimer = CONFIG.RUSHER_LUNGE_DURATION;
                    body.setVelocityX(this.facing * CONFIG.RUSHER_LUNGE_SPEED);
                }
                break;
            }
            case 'lunge': {
                const er = {
                    x: this.sprite.x - this.width / 2,
                    y: this.sprite.y - this.height / 2,
                    w: this.width,
                    h: this.height,
                };
                const pr = {
                    x: player.sprite.x - CONFIG.PLAYER_WIDTH / 2,
                    y: player.sprite.y - CONFIG.PLAYER_HEIGHT / 2,
                    w: CONFIG.PLAYER_WIDTH,
                    h: CONFIG.PLAYER_HEIGHT,
                };
                if (rectsOverlap(er, pr)) {
                    player.takeDamage(CONFIG.RUSHER_DAMAGE, this.sprite.x);
                }
                if (this.stateTimer <= 0) {
                    this.state = 'recover';
                    this.stateTimer = CONFIG.RUSHER_RECOVER_MS;
                    body.setVelocityX(0);
                }
                break;
            }
            case 'recover': {
                if (this.stateTimer <= 0) this.state = 'chase';
                break;
            }
        }
    }

    takeHit(_fromX, direction) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK);
        this.hp--;

        if (this.state === 'telegraph' || this.state === 'lunge') {
            this.state = 'recover';
            this.stateTimer = 250;
        }

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        if (this.sprite && !this.sprite.destroyed) this.sprite.destroy();
        if (this.telegraphIcon && !this.telegraphIcon.destroyed) this.telegraphIcon.destroy();
    }
}

export class GunnerEnemy {
    constructor(scene, x, y, onBulletFired) {
        this.scene = scene;
        this.onBulletFired = onBulletFired;
        this.type = 'gunner';
        this.color = CONFIG.GUNNER_COLOR;
        this.width = CONFIG.GUNNER_WIDTH;
        this.height = CONFIG.GUNNER_HEIGHT;
        this.hp = CONFIG.GUNNER_HP;
        this.dead = false;

        this.state = 'idle';
        this.stateTimer = 0;
        this.facing = 1;
        this.aimDir = { x: 1, y: 0 };
        this.flashUntil = 0;
        this.invincibleUntil = 0;
        this.laserLine = null;

        this.sprite = scene.add.rectangle(x, y, this.width, this.height, this.color);
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);
        this.sprite.body.setDragX(600);
    }

    update(_time, delta, player) {
        if (this.dead) return;
        const body = this.sprite.body;
        const now = performance.now();

        if (now > this.flashUntil) {
            this.sprite.setFillStyle(this.color);
        }

        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const dist = Math.hypot(dx, dy);

        this.stateTimer -= delta;

        switch (this.state) {
            case 'idle': {
                body.setVelocityX(0);
                if (dist < CONFIG.GUNNER_DETECT_RANGE) {
                    if (Math.abs(dist - CONFIG.GUNNER_PREFERRED_DIST) > 90) {
                        this.state = 'reposition';
                    } else {
                        this.beginAim(player);
                    }
                }
                break;
            }
            case 'reposition': {
                const sign = Math.sign(dx) || 1;
                this.facing = sign;
                if (dist > CONFIG.GUNNER_PREFERRED_DIST) {
                    body.setVelocityX(sign * CONFIG.GUNNER_SPEED);
                } else {
                    body.setVelocityX(-sign * CONFIG.GUNNER_SPEED);
                }
                if (Math.abs(dist - CONFIG.GUNNER_PREFERRED_DIST) <= 70) {
                    this.beginAim(player);
                }
                break;
            }
            case 'aim': {
                body.setVelocityX(0);
                this.drawLaser();
                if (this.stateTimer <= 0) {
                    this.fire();
                    this.destroyLaser();
                    this.state = 'recover';
                    this.stateTimer = CONFIG.GUNNER_RECOVER_MS;
                }
                break;
            }
            case 'recover': {
                if (this.stateTimer <= 0) this.state = 'idle';
                break;
            }
        }
    }

    beginAim(player) {
        this.state = 'aim';
        this.stateTimer = CONFIG.GUNNER_TELEGRAPH_MS;
        const dx = player.sprite.x - this.sprite.x;
        const dy = player.sprite.y - this.sprite.y;
        const len = Math.hypot(dx, dy) || 1;
        this.aimDir = { x: dx / len, y: dy / len };
        this.facing = Math.sign(dx) || 1;
        this.laserLine = this.scene.add.graphics().setDepth(8);
    }

    drawLaser() {
        if (!this.laserLine) return;
        this.laserLine.clear();
        this.laserLine.lineStyle(1.5, 0xff3344, 0.65);
        this.laserLine.beginPath();
        this.laserLine.moveTo(this.sprite.x, this.sprite.y);
        this.laserLine.lineTo(
            this.sprite.x + this.aimDir.x * 900,
            this.sprite.y + this.aimDir.y * 900
        );
        this.laserLine.strokePath();
    }

    destroyLaser() {
        if (this.laserLine) {
            this.laserLine.destroy();
            this.laserLine = null;
        }
    }

    fire() {
        const bullet = new Bullet(
            this.scene,
            this.sprite.x + this.aimDir.x * 20,
            this.sprite.y + this.aimDir.y * 20,
            this.aimDir.x * CONFIG.BULLET_SPEED,
            this.aimDir.y * CONFIG.BULLET_SPEED
        );
        this.onBulletFired?.(bullet);
    }

    takeHit(_fromX, direction) {
        if (this.dead) return null;
        const now = performance.now();
        if (now < this.invincibleUntil) return null;

        this.invincibleUntil = now + 100;
        this.flashUntil = now + 80;
        this.sprite.setFillStyle(0xffffff);
        this.sprite.body.setVelocityX(direction * CONFIG.SLASH_KNOCKBACK);
        this.hp--;
        this.destroyLaser();

        if (this.hp <= 0) {
            this.dead = true;
            return 'kill';
        }
        return 'hit';
    }

    cleanup() {
        this.destroyLaser();
        if (this.sprite && !this.sprite.destroyed) this.sprite.destroy();
    }
}