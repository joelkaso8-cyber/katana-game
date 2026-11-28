import { CONFIG } from './config.js';

export class Player {
    constructor(scene, x, y, timeController) {
        this.scene = scene;
        this.timeController = timeController;

        // Body
        this.sprite = scene.add.rectangle(
            x, y,
            CONFIG.PLAYER_WIDTH,
            CONFIG.PLAYER_HEIGHT,
            CONFIG.PLAYER_COLOR
        );
        this.sprite.setDepth(10);
        scene.physics.add.existing(this.sprite);
        this.sprite.body.setCollideWorldBounds(true);
        this.sprite.body.setMaxVelocity(2000, 2000);

        // Facing pip
        this.facingIndicator = scene.add.rectangle(x, y, 6, 20, 0xffffff);
        this.facingIndicator.setDepth(11);

        // State
        this.facing = 1;
        this.hp = CONFIG.PLAYER_MAX_HP;
        this.maxHp = CONFIG.PLAYER_MAX_HP;
        this.prevBoost = 1;

        // Jump
        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.jumpHeld = false;
        this.prevSpace = false;
        this.prevW = false;

        // Dash
        this.dashCooldownTimer = 0;
        this.dashActiveTimer = 0;
        this.dashDirection = 1;
        this.airDashesLeft = CONFIG.AIR_DASH_MAX;
        this.invincibleUntil = 0;
        this.lastAfterimageAt = 0;
        this.afterimages = [];
        this.prevShift = false;
        this.prevRightClick = false;

        // Slash
        this.slashState = 'idle'; // 'idle' | 'windup' | 'active'
        this.slashTimer = 0;
        this.slashCooldownTimer = 0;
        this.slashHasHit = false;
        this.slashVisual = null;
        this.prevJ = false;
        this.prevLeftClick = false;

        // Mouse tracking
        this.lastMouseX = -1;
        this.lastMouseY = -1;

        // Input
        this.keys = scene.input.keyboard.addKeys(
            'A,D,LEFT,RIGHT,SPACE,W,SHIFT,E,J'
        );
    }

    isInvincible() {
        return performance.now() < this.invincibleUntil;
    }

    getSlashRect() {
        const offX = this.facing * (CONFIG.PLAYER_WIDTH / 2 + CONFIG.SLASH_RANGE / 2);
        const cx = this.sprite.x + offX;
        const cy = this.sprite.y;
        const w = CONFIG.SLASH_RANGE;
        const h = CONFIG.PLAYER_HEIGHT + 10;
        return { x: cx - w / 2, y: cy - h / 2, w, h };
    }

    update(_time, delta) {
        const now = performance.now();
        const body = this.sprite.body;
        const pointer = this.scene.input.activePointer;

        const left  = this.keys.A.isDown || this.keys.LEFT.isDown;
        const right = this.keys.D.isDown || this.keys.RIGHT.isDown;
        const onGround = body.blocked.down || body.touching.down;

        // ---------- Slow-mo boost transition ----------
        // Convention: any velocity written to body must be multiplied by `boost`
        // when slow-mo is active, and by 1 otherwise. body.velocity reads are in
        // this same scaled space — compare against CONFIG.X * boost, not CONFIG.X.
        const boost = this.timeController.getPlayerVelocityBoost();
        if (this.prevBoost !== boost) {
            const ratio = boost / this.prevBoost;
            body.velocity.x *= ratio;
            body.velocity.y *= ratio;
            // Compensate gravity so jump arcs scale correctly.
            // Velocity scales by boost, so gravity must scale by boost² to keep
            // the same jump height (boost alone made slow-mo jumps 2.43x higher).
            body.setGravityY(CONFIG.WORLD_GRAVITY_Y * (boost * boost - 1));
            this.prevBoost = boost;
        }

        // ---------- Facing ----------
        const canTurn = this.slashState === 'idle' && this.dashActiveTimer <= 0;
        if (canTurn) {
            if (left && !right) this.facing = -1;
            else if (right && !left) this.facing = 1;

            const mouseMoved =
                pointer.x !== this.lastMouseX || pointer.y !== this.lastMouseY;
            if (mouseMoved && !left && !right) {
                this.facing = pointer.worldX >= this.sprite.x ? 1 : -1;
                this.lastMouseX = pointer.x;
                this.lastMouseY = pointer.y;
            }
        }

        // ---------- Jump / coyote / buffer ----------
        if (onGround) {
            this.coyoteTimer = CONFIG.COYOTE_TIME;
            this.airDashesLeft = CONFIG.AIR_DASH_MAX;
        } else if (this.coyoteTimer > 0) {
            this.coyoteTimer -= delta;
        }

        const spaceDown = this.keys.SPACE.isDown;
        const wDown = this.keys.W.isDown;
        const jumpPressed = (spaceDown && !this.prevSpace) || (wDown && !this.prevW);
        if (jumpPressed) this.jumpBufferTimer = CONFIG.JUMP_BUFFER;
        else if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= delta;
        this.prevSpace = spaceDown;
        this.prevW = wDown;

        if (this.jumpBufferTimer > 0 && this.coyoteTimer > 0 && this.dashActiveTimer <= 0) {
            body.setVelocityY(CONFIG.JUMP_VELOCITY * boost);
            this.coyoteTimer = 0;
            this.jumpBufferTimer = 0;
            this.jumpHeld = true;
        }

        // Variable jump — release early to clamp upward velocity.
        // Compare against the *boost-scaled* threshold; body.velocity.y is scaled
        // by boost during slow-mo, so an unscaled compare triggers instantly.
        const cutThreshold = CONFIG.JUMP_CUT_VELOCITY * boost;
        if (this.jumpHeld && !spaceDown && !wDown && body.velocity.y < cutThreshold) {
            body.setVelocityY(cutThreshold);
            this.jumpHeld = false;
        }
        if (body.velocity.y >= 0) this.jumpHeld = false;

        // ---------- Dash ----------
        if (this.dashCooldownTimer > 0) this.dashCooldownTimer -= delta;

        const shiftDown = this.keys.SHIFT.isDown;
        const rightClick = pointer.rightButtonDown();
        const dashPressed =
            (shiftDown && !this.prevShift) || (rightClick && !this.prevRightClick);
        this.prevShift = shiftDown;
        this.prevRightClick = rightClick;

        const canDash =
            this.dashCooldownTimer <= 0 &&
            this.dashActiveTimer <= 0 &&
            (onGround || this.airDashesLeft > 0) &&
            !this.timeController.isInHitstop();

        if (dashPressed && canDash) this.startDash(onGround);

        if (this.dashActiveTimer > 0) {
            this.dashActiveTimer -= delta;
            body.setVelocityX(this.dashDirection * CONFIG.DASH_SPEED * boost);
            body.setVelocityY(0);
            body.setAllowGravity(false);

            if (now - this.lastAfterimageAt > CONFIG.AFTERIMAGE_INTERVAL) {
                this.spawnAfterimage();
                this.lastAfterimageAt = now;
            }

            if (this.dashActiveTimer <= 0) {
                body.setAllowGravity(true);
                body.setVelocityX(0);
            }
        } else {
            // ---------- Horizontal movement ----------
            const accelRate = (onGround ? CONFIG.ACCEL : CONFIG.ACCEL * 0.7) * boost;
            const decelRate = (onGround ? CONFIG.DECEL_GROUND : CONFIG.DECEL_AIR) * boost;
            const targetVX =
                left && !right ? -CONFIG.MOVE_SPEED * boost
              : right && !left ? CONFIG.MOVE_SPEED * boost
              : 0;

            const dt = delta / 1000;
            if (targetVX !== 0) {
                const dir = Math.sign(targetVX);
                let vx = body.velocity.x + dir * accelRate * dt;
                if ((dir > 0 && vx > targetVX) || (dir < 0 && vx < targetVX)) vx = targetVX;
                body.setVelocityX(vx);
            } else if (Math.abs(body.velocity.x) > 0) {
                const dec = decelRate * dt;
                if (Math.abs(body.velocity.x) <= dec) body.setVelocityX(0);
                else body.setVelocityX(body.velocity.x - Math.sign(body.velocity.x) * dec);
            }
        }

        // ---------- Slash input ----------
        if (this.slashCooldownTimer > 0) this.slashCooldownTimer -= delta;

        const jDown = this.keys.J.isDown;
        const leftClick = pointer.leftButtonDown();
        const slashPressed = (jDown && !this.prevJ) || (leftClick && !this.prevLeftClick);
        this.prevJ = jDown;
        this.prevLeftClick = leftClick;

        if (
            slashPressed &&
            this.slashCooldownTimer <= 0 &&
            this.slashState === 'idle' &&
            !this.timeController.isInHitstop()
        ) {
            this.startSlash();
        }

        this.updateSlash(delta);

        // ---------- Visuals ----------
        this.updateAfterimages(now);

        this.facingIndicator.x = this.sprite.x + this.facing * (CONFIG.PLAYER_WIDTH / 2 + 4);
        this.facingIndicator.y = this.sprite.y;
        this.sprite.alpha = this.isInvincible() ? 0.6 : 1;
    }

    startDash(onGround) {
        this.dashActiveTimer = CONFIG.DASH_DURATION;
        this.dashCooldownTimer = CONFIG.DASH_COOLDOWN;
        this.dashDirection = this.facing;
        this.invincibleUntil = performance.now() + CONFIG.IFRAMES_DURATION;
        this.lastAfterimageAt = 0;
        if (!onGround) this.airDashesLeft--;
    }

    spawnAfterimage() {
        const img = this.scene.add.rectangle(
            this.sprite.x,
            this.sprite.y,
            CONFIG.PLAYER_WIDTH,
            CONFIG.PLAYER_HEIGHT,
            CONFIG.PLAYER_COLOR
        );
        img.setDepth(5);
        img.alpha = CONFIG.AFTERIMAGE_ALPHA;
        this.afterimages.push({
            obj: img,
            bornAt: performance.now(),
            lifetime: CONFIG.AFTERIMAGE_LIFETIME,
        });
    }

    updateAfterimages(now) {
        for (let i = this.afterimages.length - 1; i >= 0; i--) {
            const a = this.afterimages[i];
            const age = now - a.bornAt;
            if (age >= a.lifetime) {
                a.obj.destroy();
                this.afterimages.splice(i, 1);
            } else {
                a.obj.alpha = CONFIG.AFTERIMAGE_ALPHA * (1 - age / a.lifetime);
            }
        }
    }

    startSlash() {
        this.slashState = 'windup';
        this.slashTimer = CONFIG.SLASH_WINDUP;
        this.slashHasHit = false;
        this.slashCooldownTimer = CONFIG.SLASH_COOLDOWN;

        const offX = this.facing * (CONFIG.PLAYER_WIDTH / 2 + CONFIG.SLASH_RANGE / 2);
        this.slashVisual = this.scene.add.rectangle(
            this.sprite.x + offX,
            this.sprite.y,
            CONFIG.SLASH_RANGE,
            CONFIG.PLAYER_HEIGHT + 10,
            0xffffff
        );
        this.slashVisual.setFillStyle(0xffffff, 0.5);
        this.slashVisual.setDepth(15);
    }

    updateSlash(delta) {
        if (this.slashState === 'idle') return;
        this.slashTimer -= delta;

        // Anchor the visual to the player in BOTH windup and active so a
        // dash mid-windup doesn't strand the sword behind the player.
        if (this.slashVisual) {
            const offX = this.facing * (CONFIG.PLAYER_WIDTH / 2 + CONFIG.SLASH_RANGE / 2);
            this.slashVisual.x = this.sprite.x + offX;
            this.slashVisual.y = this.sprite.y;
        }

        if (this.slashState === 'windup') {
            if (this.slashTimer <= 0) {
                this.slashState = 'active';
                this.slashTimer = CONFIG.SLASH_ACTIVE;
                if (this.slashVisual) this.slashVisual.setFillStyle(0xffffff, 0.9);
            }
        } else if (this.slashState === 'active') {
            if (this.slashTimer <= 0) {
                this.slashState = 'idle';
                if (this.slashVisual) {
                    this.slashVisual.destroy();
                    this.slashVisual = null;
                }
            }
        }
    }
}