import { CONFIG } from './config.js';
import { audio } from './audio.js';
import { makePlayerGhost } from './sprites.js';
import { createSkillState } from './skills.js';
import { emptyTouchState } from './touch.js';
import { pads, emptyPadState } from './gamepad.js';
import { AbilitySystem } from './systems/AbilitySystem.js';
import { COMBO_CHAIN_RESET_MS } from './data/weapons.js';

// Active-ability input, read by abilityHeld(): Q (the original key) or F on a keyboard,
// Y on a controller, the ABILITY button on touch. Slow-mo (E), slash, dash and jump are unchanged.
export const BINDINGS = Object.freeze({
    ability: Object.freeze({ keyboard: Object.freeze(['Q', 'F']), gamepad: 'y', touch: 'ability' }),
});

/** "Eliminated by" text: an enemy's name, kind or type, a hazard's label, else the damage source. */
function damageLabel(attacker, source) {
    const raw = attacker && typeof attacker === 'object' ? attacker.name || attacker.kind || attacker.type : attacker || source;
    return String(raw).replace(/[_-]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

export class Player {
    /**
     * slot: 1 or 2 (co-op). useKeyboard: keyboard + mouse drive this player (Player 2
     * in co-op has neither). padIndices: () => the controller indices it listens to.
     */
    constructor(scene, x, y, timeController, vfx, {
        maxHp = CONFIG.PLAYER_MAX_HP, slot = 1, useKeyboard = true, padIndices = () => [],
    } = {}) {
        this.scene = scene;
        this.slot = slot;
        this.useKeyboard = useKeyboard;
        this.padIndices = padIndices;
        this.downed = false; // co-op: out until the next wave (GameScene.downPlayer)
        this.timeController = timeController;
        this.vfx = vfx;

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

        this.facingIndicator = scene.add.rectangle(x, y, 6, 20, 0xffffff).setDepth(11);

        this.facing = 1;
        this.hp = maxHp;
        this.maxHp = maxHp;
        this.prevBoost = 1;
        this.justDamaged = false;
        this.wasOnGround = false;

        this.coyoteTimer = 0;
        this.jumpBufferTimer = 0;
        this.jumpHeld = false;
        this.prevSpace = false;
        this.prevW = false;

        // Dash and active-ability cooldowns live in one tick-driven AbilitySystem
        // (Phase 2). The GameScene adds the 'ability' slot once the loadout is known.
        this.abilities = new AbilitySystem().define('dash', { cooldownMs: CONFIG.DASH_COOLDOWN });
        this.abilityCtl = null;
        this.prevAbility = false;
        this.dashActiveTimer = 0;
        this.dashDirection = 1;
        // Character (Phase S, setCharacter): KAZE values are all neutral.
        this.airDashMax = CONFIG.AIR_DASH_MAX;
        this.charSpeedMult = 1;
        this.charReachMult = 1;
        this.cdr = 0;
        this.passive = null;
        this.jumpPower = 1;       // character stats (setCharacter)
        this.charGravity = 1;
        this.biomeGravity = 1;
        this.gravityScale = 1;    // character x biome gravity
        this.zoneGravity = 1;     // biome zero-G zone multiplier (1 outside any zone)
        this.traction = 1;        // biome slick floor (slickZone): ground accel / decel and dash-stop scale
        this.airControl = 1;
        this.airDashesLeft = this.airDashMax;
        // Phase R: jumps left before landing (ground jump + air jumps), and what the
        // current airtime did (for the landing shockwave and character passives).
        this.jumpsLeft = CONFIG.MAX_JUMPS;
        this.doubleJumped = false;
        this.aerialSlashPending = false;
        this.slashAerial = false;
        this.landShockReadyAt = 0;
        this.invincibleUntil = 0;
        this.lastAfterimageAt = 0;
        this.afterimages = [];
        this.prevShift = false;
        this.prevRightClick = false;

        this.slashState = 'idle';
        this.slashTimer = 0;
        // Weapon combo chain (Phase 2): which swing is next and time since the last one.
        this.chainStep = 0;
        this.sinceSlashMs = Infinity;
        this.slashCooldownTimer = 0;
        this.slashHits = new Set();
        this.prevJ = false;
        // A button already held when the run starts (the click that started it from
        // the menu) must be released before it can slash.
        const ptr = scene.input.activePointer;
        this.prevLeftClick = !!(ptr && ptr.leftButtonDown && ptr.leftButtonDown());
        this.attackLockUntil = 0; // performance.now() deadline, see lockAttack()

        this.lastMouseX = -1;
        this.lastMouseY = -1;

        // In-run skills picked on level-up; all off at the start of every run.
        this.skills = createSkillState();

        // Multipliers the GameScene sets from perks and the combo rank.
        this.moveSpeedMult = 1;
        this.dashCooldownMult = 1;
        this.slashCooldownMult = 1;
        this.damageTakenMult = 1;   // Heat LETHAL raises it
        this.lastDamageBy = null;   // who or what landed the last hit (Game Over "Eliminated by")
        this.lastSlowmoGhostAt = 0;

        // The equipped weapon (setWeapon); KATANA values are all 1 / no tint.
        this.weapon = CONFIG.WEAPONS[CONFIG.DEFAULT_WEAPON];
        this.reachMult = 1;
        this.weaponCooldownMult = 1;
        this.weaponSpeedMult = 1;
        this.slashTint = null;

        // On-screen buttons (touch.js). In touch mode mouse-style pointer input is
        // ignored, so a finger on a button never also slashes, dashes or turns the hero.
        this.touch = emptyTouchState();
        this.touchMode = false;

        this.keys = scene.input.keyboard.addKeys(
            'A,D,LEFT,RIGHT,SPACE,W,S,DOWN,SHIFT,E,J,' + BINDINGS.ability.keyboard.join(',')
        );

        // Controller buttons already held when the run starts (the press that started
        // it) must be released before they act, like a held mouse button.
        this.pad = this.readPad();
        if (this.pad.jump) this.prevSpace = true;
        if (this.pad.slash) this.prevJ = true;
        if (this.pad.dash) this.prevShift = true;
    }

    /** Legacy view of the dash cooldown (older code and tests read and write it). */
    get dashCooldownTimer() {
        return this.abilities.remaining('dash');
    }

    set dashCooldownTimer(ms) {
        this.abilities.setRemaining('dash', ms);
    }

    /** The swing the blade is on (or will use next), from the weapon's combo chain. */
    currentSwing() {
        const chain = this.weapon.comboChain;
        return chain[Math.min(this.chainStep, chain.length - 1)];
    }

    /** Ability input this frame: Q, controller Y, or the touch ABILITY button. */
    abilityHeld() {
        const b = BINDINGS.ability;
        return (this.useKeyboard && b.keyboard.some((k) => this.keys[k].isDown)) || !!this.touch[b.touch]
            || this.padIndices().some((i) => pads.held(i, b.gamepad));
    }

    /** Character gravity x biome gravity x slow-mo boost² (velocity scales by boost). */
    applyGravity(boost = this.prevBoost) {
        // zoneGravity: a biome zero-G zone the hero stands in (biomeHazards.js), else 1.
        if (!this.sprite.body) return; // the scene is shutting down
        const g = this.gravityScale * this.zoneGravity;
        this.sprite.body.setGravityY(CONFIG.WORLD_GRAVITY_Y * (g * boost * boost - 1));
    }

    /** Sets the zero-G zone multiplier (1 = none) and reapplies gravity if it changed. */
    setZoneGravity(scale) {
        if (this.zoneGravity === scale) return;
        this.zoneGravity = scale;
        this.applyGravity();
    }

    /** Slick floor multiplier (1 = normal grip), set every frame by the biome hazards. */
    setTraction(t) {
        this.traction = t;
    }

    /**
     * A poison tick (toxicPuddle): HP only. No knockback, no i-frames, so it never
     * interrupts a dash or a combo; reported as hazard damage like any other hit.
     */
    takePoison(amount) {
        if (this.hp <= 0 || this.downed) return false;
        const dealt = amount * this.damageTakenMult;
        this.hp = Math.max(0, this.hp - dealt);
        this.lastDamageBy = 'Toxic Puddle';
        this.scene.events.emit('player-damaged', dealt);
        if (this.scene.hooks) this.scene.hooks.emit('onDamaged', { player: this, amount: dealt, blocked: false, source: 'hazard' });
        return true;
    }

    /** This player's controllers, merged (all false with none). */
    readPad() {
        const indices = this.padIndices();
        return indices.length ? pads.state(indices) : emptyPadState();
    }

    /** Mouse aiming and clicks: keyboard player only, and not in touch mode. */
    usesMouse() {
        return this.useKeyboard && !this.touchMode;
    }

    /** Slow-mo held on any of this player's inputs (E, touch SLOW, LT/RT/LB). */
    slowmoHeld() {
        return (this.useKeyboard && this.keys.E.isDown) || this.touch.slowmo || this.readPad().slowmo;
    }

    /** Down held (drop through one-way platforms). */
    downHeld() {
        return (this.useKeyboard && (this.keys.S.isDown || this.keys.DOWN.isDown)) || this.touch.down || this.readPad().down;
    }

    /** Applies a resolved character (characters.js resolveCharacter). */
    setCharacter(c) {
        this.character = c.id;
        this.charSpeedMult = c.speed;
        this.charReachMult = c.reach;
        this.cdr = c.cdr;
        this.airDashMax = c.airDashes;
        this.airDashesLeft = c.airDashes;
        this.passive = c.passive;
        this.jumpPower = c.jumpPower ?? 1;
        this.airControl = c.airControl ?? 1;
        this.charGravity = c.gravity ?? 1;
        this.gravityScale = this.charGravity * this.biomeGravity;
        this.applyGravity();
    }

    /** Biome gravity (maps.js atmosphere.gravityScale), on top of the character's. */
    setBiomeGravity(scale) {
        this.biomeGravity = scale;
        this.gravityScale = this.charGravity * scale;
        this.applyGravity();
    }

    /** Applies a weapons.js entry: combo chain, slash cooldown, run speed and trail colour. */
    setWeapon(weapon) {
        this.weapon = weapon;
        this.reachMult = weapon.reach;
        this.weaponCooldownMult = weapon.cooldown;
        this.weaponSpeedMult = weapon.moveSpeed;
        this.slashTint = weapon.trail.color;
        this.chainStep = 0;
    }

    /** Ignores slash input until `until` (a performance.now() time). */
    lockAttack(until) {
        this.attackLockUntil = Math.max(this.attackLockUntil, until);
    }

    attackLocked() {
        return performance.now() < this.attackLockUntil;
    }

    isInvincible() {
        return performance.now() < this.invincibleUntil;
    }

    /** Inside a DEFLECT window (set by the ability on run time, so pauses and hit-stop hold it). */
    isParrying() {
        return (this.parryUntil || 0) > (this.scene.runTime || 0);
    }

    /** Blade width: the current swing's hitbox width x skill, aerial and character reach. */
    slashRange() {
        return this.currentSwing().hitbox.w
            * (this.skills.sharpenedSteel ? CONFIG.SHARPENED_STEEL_RANGE_MULT : 1)
            * (this.slashAerial ? CONFIG.AERIAL_SLASH_RANGE_MULT : 1)
            * this.charReachMult;
    }

    /** Not standing on the floor or a ledge. */
    isAirborne() {
        const body = this.sprite.body;
        return !(body.blocked.down || body.touching.down);
    }

    /**
     * Touched down: report what this airtime did ('player-landed'), then reset it.
     * The GameScene turns an aerial slash into a landing shockwave.
     */
    onLand() {
        const info = { doubleJumped: this.doubleJumped, aerialSlash: this.aerialSlashPending };
        this.padLaunched = false;
        this.doubleJumped = false;
        this.aerialSlashPending = false;
        this.scene.events.emit('player-landed', this, info);
    }

    dashCooldown() {
        return CONFIG.DASH_COOLDOWN * this.dashCooldownMult
            * (this.skills.dashMaster ? CONFIG.DASH_MASTER_COOLDOWN_MULT : 1)
            * (1 - this.cdr);
    }

    /** The live hitbox: the swing's box, widened by the reach multipliers from its near edge. */
    getSlashRect() {
        const hb = this.currentSwing().hitbox;
        const w = this.slashRange();
        const offX = this.facing * (hb.offsetX + (w - hb.w) / 2);
        const cx = this.sprite.x + offX;
        const cy = this.sprite.y + hb.offsetY;
        const h = hb.h;
        return { x: cx - w / 2, y: cy - h / 2, w, h };
    }

    /**
     * source: 'melee' | 'bullet' | 'hazard' | 'enemy' (reported in the onDamaged hook).
     * attacker: the enemy that struck (Deflect stuns exactly that one) or a hazard's name.
     */
    takeDamage(amount, fromX, source = 'enemy', attacker = null) {
        // Cyber Arena order (src/systems/CombatResolver.js): a Deflect parry first,
        // then i-frames, then the damage. Without a resolver: i-frames as before.
        const combat = this.scene.combat;
        if (combat) {
            if (combat.gate(this, { amount, fromX, source, attacker }) !== 'hit') return false;
        } else if (this.isInvincible() || this.hp <= 0) return false;
        // Wave scaling (GameScene.waveDamageMult) hardens enemy hits; hazards stay as they are.
        const scaled = source === 'hazard' ? amount : Math.round(amount * (this.scene.waveDamageMult || 1));
        const dealt = scaled * this.damageTakenMult;
        this.hp = Math.max(0, this.hp - dealt);
        this.lastDamageBy = damageLabel(attacker, source);
        this.invincibleUntil = performance.now() + CONFIG.PLAYER_HIT_INVULN;
        this.justDamaged = true;
        this.scene.events.emit('player-damaged', dealt);
        if (this.scene.hooks) this.scene.hooks.emit('onDamaged', { player: this, amount: dealt, blocked: false, source });

        const boost = this.timeController.getPlayerVelocityBoost();
        const dir = this.sprite.x >= fromX ? 1 : -1;
        this.sprite.body.setVelocityX(dir * CONFIG.PLAYER_HIT_KNOCKBACK * boost);
        this.sprite.body.setVelocityY(CONFIG.PLAYER_HIT_KNOCKBACK_Y * boost);
        return true;
    }

    update(_time, delta) {
        const now = performance.now();
        const body = this.sprite.body;
        const pointer = this.scene.input.activePointer;

        const t = this.touch;
        const g = (this.pad = this.readPad());
        const kb = this.useKeyboard;
        const left  = (kb && (this.keys.A.isDown || this.keys.LEFT.isDown)) || t.left || g.left;
        const right = (kb && (this.keys.D.isDown || this.keys.RIGHT.isDown)) || t.right || g.right;
        const onGround = body.blocked.down || body.touching.down;

        if (onGround && !this.wasOnGround) {
            this.vfx.dustPuff(this.sprite.x, this.sprite.y + CONFIG.PLAYER_HEIGHT / 2);
            this.onLand();
        }
        this.wasOnGround = onGround;

        const boost = this.timeController.getPlayerVelocityBoost();
        if (this.prevBoost !== boost) {
            const ratio = boost / this.prevBoost;
            body.velocity.x *= ratio;
            body.velocity.y *= ratio;
            // Velocity scales by boost, so gravity must scale by boost² to keep
            // the same jump height (boost alone made slow-mo jumps 2.43x higher).
            this.prevBoost = boost;
            this.applyGravity(boost);
        }

        const wallLeft  = (body.blocked.left  || body.touching.left)  && left;
        const wallRight = (body.blocked.right || body.touching.right) && right;
        const wallSliding = !onGround && (wallLeft || wallRight) && this.dashActiveTimer <= 0;

        const canTurn = this.slashState === 'idle' && this.dashActiveTimer <= 0;
        if (canTurn) {
            if (left && !right) this.facing = -1;
            else if (right && !left) this.facing = 1;

            const mouseMoved =
                pointer.x !== this.lastMouseX || pointer.y !== this.lastMouseY;
            if (mouseMoved && !left && !right && this.usesMouse()) {
                // The camera scrolls, so map the pointer through it every time.
                const world = this.scene.cameras.main.getWorldPoint(pointer.x, pointer.y);
                this.facing = world.x >= this.sprite.x ? 1 : -1;
                this.lastMouseX = pointer.x;
                this.lastMouseY = pointer.y;
            }
        }

        if (onGround) {
            this.coyoteTimer = CONFIG.COYOTE_TIME;
            this.airDashesLeft = this.airDashMax;
            // The frame after a jump the body still reads as touching the floor; only
            // refill the jumps once it is really down (not moving up).
            if (body.velocity.y >= 0) this.jumpsLeft = CONFIG.MAX_JUMPS;
        } else if (this.coyoteTimer > 0) {
            this.coyoteTimer -= delta;
        }
        // Walked off a ledge: the ground jump is gone, the air jump stays. (A jump pad
        // launch keeps every jump: hazards.js sets padLaunched.)
        if (!onGround && this.coyoteTimer <= 0 && !this.padLaunched && this.jumpsLeft > CONFIG.MAX_JUMPS - 1) {
            this.jumpsLeft = CONFIG.MAX_JUMPS - 1;
        }

        const spaceDown = (kb && this.keys.SPACE.isDown) || t.jump || g.jump;
        const wDown = kb && this.keys.W.isDown;
        const jumpPressed = (spaceDown && !this.prevSpace) || (wDown && !this.prevW);
        if (jumpPressed) this.jumpBufferTimer = CONFIG.JUMP_BUFFER;
        else if (this.jumpBufferTimer > 0) this.jumpBufferTimer -= delta;
        this.prevSpace = spaceDown;
        this.prevW = wDown;

        if (this.jumpBufferTimer > 0 && this.dashActiveTimer <= 0) {
            if (this.coyoteTimer > 0) {
                body.setVelocityY(CONFIG.JUMP_VELOCITY * this.jumpPower * boost);
                this.jumpsLeft = CONFIG.MAX_JUMPS - 1;
                this.coyoteTimer = 0;
                this.jumpBufferTimer = 0;
                this.jumpHeld = true;
                this.vfx.dustPuff(this.sprite.x, this.sprite.y + CONFIG.PLAYER_HEIGHT / 2);
                audio.playJump();
            } else if (wallSliding) {
                const wallDir = wallLeft ? -1 : 1;
                body.setVelocityX(-wallDir * CONFIG.WALL_JUMP_X * boost);
                body.setVelocityY(CONFIG.WALL_JUMP_Y * this.jumpPower * boost);
                this.facing = -wallDir;
                this.airDashesLeft = this.airDashMax;
                this.jumpsLeft = CONFIG.MAX_JUMPS - 1; // a wall-jump gives the air jump back
                this.jumpBufferTimer = 0;
                this.jumpHeld = true;
                this.vfx.dustPuff(this.sprite.x + wallDir * 14, this.sprite.y);
                audio.playJump();
            } else if (!onGround && this.jumpsLeft > 0) {
                // Double jump (Phase R). An air dash never spends it.
                body.setVelocityY(CONFIG.DOUBLE_JUMP_VELOCITY * this.jumpPower * boost);
                this.jumpsLeft -= 1;
                this.doubleJumped = true;
                this.jumpBufferTimer = 0;
                this.jumpHeld = true;
                this.vfx.jumpRing(this.sprite.x, this.sprite.y + CONFIG.PLAYER_HEIGHT / 2);
                this.spawnAfterimage();
                audio.playJump();
                this.scene.events.emit('player-double-jump', this);
            }
        }

        const cutThreshold = CONFIG.JUMP_CUT_VELOCITY * boost;
        if (this.jumpHeld && !spaceDown && !wDown && body.velocity.y < cutThreshold) {
            body.setVelocityY(cutThreshold);
            this.jumpHeld = false;
        }
        if (body.velocity.y >= 0) this.jumpHeld = false;

        // Cooldowns and ability effects advance on the same delta the old dash timer used.
        this.abilities.tick(delta);
        this.sinceSlashMs += delta;

        const shiftDown = (kb && this.keys.SHIFT.isDown) || t.dash || g.dash;
        const rightClick = this.usesMouse() && pointer.rightButtonDown();
        const dashPressed =
            (shiftDown && !this.prevShift) || (rightClick && !this.prevRightClick);
        this.prevShift = shiftDown;
        this.prevRightClick = rightClick;

        const canDash =
            this.abilities.canUse('dash') &&
            this.dashActiveTimer <= 0 &&
            (onGround || this.airDashesLeft > 0) &&
            !this.timeController.isInHitstop();

        // Input buffer: a dash pressed up to INPUT_BUFFER_MS early fires as soon as it can.
        if (dashPressed) this.dashBufferedUntil = now + CONFIG.INPUT_BUFFER_MS;
        if (canDash && now <= (this.dashBufferedUntil || 0)) {
            this.dashBufferedUntil = 0;
            this.startDash(onGround);
        }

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
                // On a slick floor the dash keeps sliding (1 - traction of its speed); else it stops dead.
                body.setVelocityX(this.traction < 1 ? body.velocity.x * (1 - this.traction) : 0);
            }
        } else {
            const grip = onGround ? this.traction : 1;
            const accelRate = (onGround ? CONFIG.ACCEL : CONFIG.ACCEL * 0.7 * this.airControl) * boost * grip;
            const decelRate = (onGround ? CONFIG.DECEL_GROUND : CONFIG.DECEL_AIR * this.airControl) * boost * grip;
            const speed = CONFIG.MOVE_SPEED * this.moveSpeedMult * this.weaponSpeedMult * this.charSpeedMult * boost;
            const targetVX =
                left && !right ? -speed
              : right && !left ? speed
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

            if (wallSliding && body.velocity.y > CONFIG.WALL_SLIDE_SPEED * boost) {
                body.setVelocityY(CONFIG.WALL_SLIDE_SPEED * boost);
            }
        }

        if (this.slashCooldownTimer > 0) this.slashCooldownTimer -= delta;

        const jDown = (kb && this.keys.J.isDown) || t.slash || g.slash;
        const leftClick = this.usesMouse() && pointer.leftButtonDown();
        const slashPressed = (jDown && !this.prevJ) || (leftClick && !this.prevLeftClick);
        this.prevJ = jDown;
        this.prevLeftClick = leftClick;

        // Input buffer: a slash pressed up to INPUT_BUFFER_MS early (cooldown, the last
        // swing still running, hit-stop) fires as soon as it can. The attack lock (a menu
        // click carried into the run) is never buffered through.
        if (slashPressed && !this.attackLocked()) this.slashBufferedUntil = now + CONFIG.INPUT_BUFFER_MS;
        if (
            now <= (this.slashBufferedUntil || 0) &&
            !this.attackLocked() &&
            this.slashCooldownTimer <= 0 &&
            this.slashState === 'idle' &&
            !this.timeController.isInHitstop()
        ) {
            this.slashBufferedUntil = 0;
            this.startSlash();
        }

        this.updateSlash(delta);

        // Active ability (Q / controller Y / touch ABILITY), on the press only.
        const abilityDown = this.abilityHeld();
        if (abilityDown && !this.prevAbility && this.abilityCtl && !this.timeController.isInHitstop()) {
            this.abilityCtl.tryActivate();
        }
        this.prevAbility = abilityDown;

        // Slow-mo leaves a fainter cyan trail while moving.
        if (
            this.timeController.slowmoActive &&
            this.dashActiveTimer <= 0 &&
            Math.abs(body.velocity.x) + Math.abs(body.velocity.y) > 40 &&
            now - this.lastSlowmoGhostAt > CONFIG.SLOWMO_GHOST_INTERVAL
        ) {
            this.spawnAfterimage(CONFIG.SLOWMO_GHOST_ALPHA);
            this.lastSlowmoGhostAt = now;
        }
        this.updateAfterimages(now);

        this.facingIndicator.x = this.sprite.x + this.facing * (CONFIG.PLAYER_WIDTH / 2 + 4);
        this.facingIndicator.y = this.sprite.y;
        this.sprite.alpha = this.isInvincible() ? 0.55 : 1;
    }

    startDash(onGround) {
        this.dashActiveTimer = CONFIG.DASH_DURATION;
        this.abilities.use('dash', { cooldownMs: this.dashCooldown() });
        this.dashDirection = this.facing;
        this.invincibleUntil = performance.now() + CONFIG.IFRAMES_DURATION;
        this.dashIframesUntil = this.invincibleUntil; // ground rings pierce these (Phase T)
        this.lastAfterimageAt = 0;
        if (!onGround) this.airDashesLeft--;
        this.vfx.dustPuff(this.sprite.x, this.sprite.y + CONFIG.PLAYER_HEIGHT / 2);
        audio.playDash();
        this.scene.events.emit('player-dash', this);
    }

    spawnAfterimage(alpha = CONFIG.AFTERIMAGE_ALPHA) {
        // Sprite silhouette when the art is loaded, plain block otherwise.
        const img = this.scene.textures.exists('player')
            ? makePlayerGhost(this.scene, this.sprite, this.facing, this.skin)
            : this.scene.add.rectangle(
                this.sprite.x,
                this.sprite.y,
                CONFIG.PLAYER_WIDTH,
                CONFIG.PLAYER_HEIGHT,
                CONFIG.PLAYER_COLOR
            );
        img.setDepth(5);
        img.alpha = alpha;
        this.afterimages.push({
            obj: img,
            alpha,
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
                a.obj.alpha = a.alpha * (1 - age / a.lifetime);
            }
        }
    }

    /**
     * Assist auto-aim: with strength s > 0, a slash turns toward the nearest enemy
     * within slash range x (1 + s) when nothing stands within range in front.
     */
    applyAutoAim() {
        const s = this.autoAim || 0;
        const enemies = this.scene.enemies;
        if (s <= 0 || !enemies) return;
        const reach = this.slashRange() * (1 + s);
        let best = null;
        let bestD = Infinity;
        for (const e of enemies) {
            if (e.dead || !e.sprite || Math.abs(e.sprite.y - this.sprite.y) > CONFIG.PLAYER_HEIGHT * 1.5) continue;
            const dx = e.sprite.x - this.sprite.x;
            if (Math.abs(dx) > reach) continue;
            if (Math.sign(dx) === this.facing && Math.abs(dx) <= this.slashRange()) return; // already facing a target
            if (Math.abs(dx) < bestD) { bestD = Math.abs(dx); best = dx; }
        }
        if (best !== null) this.facing = Math.sign(best) || this.facing;
    }

    startSlash() {
        // Aerial slash (Phase R): wider and harder while airborne; landing afterwards
        // sends out a shockwave (GameScene.onPlayerLanded).
        this.slashAerial = this.isAirborne();
        if (this.slashAerial) this.aerialSlashPending = true;
        this.applyAutoAim();
        // Combo chain: the next swing if this one follows quickly, else back to the first.
        const chain = this.weapon.comboChain;
        this.chainStep = this.sinceSlashMs <= COMBO_CHAIN_RESET_MS ? (this.chainStep + 1) % chain.length : 0;
        this.sinceSlashMs = 0;
        this.slashState = 'windup';
        this.slashTimer = CONFIG.SLASH_WINDUP / this.weapon.swingSpeed;
        this.slashHits = new Set();
        this.slashCooldownTimer = CONFIG.SLASH_COOLDOWN * this.slashCooldownMult * this.weaponCooldownMult;

        this.vfx.slashArc(
            this.sprite.x + this.facing * 14,
            this.sprite.y,
            this.facing,
            this.slashTint
        );
        audio.playSlash();
    }

    updateSlash(delta) {
        if (this.slashState === 'idle') return;
        this.slashTimer -= delta;

        if (this.slashState === 'windup' && this.slashTimer <= 0) {
            this.slashState = 'active';
            // The blade is live (and can parry) for the swing's parry window.
            this.slashTimer = Math.max(0, this.currentSwing().parryWindowMs + (this.parryBonusMs || 0));
            // The blade's hitbox is live from this frame: burst at its centre.
            const r = this.getSlashRect();
            this.vfx.slashBurst(r.x + r.w / 2, r.y + r.h / 2, this.facing, r.w, this.slashTint);
            this.scene.events.emit('player-slash', r, this.facing);
        } else if (this.slashState === 'active' && this.slashTimer <= 0) {
            this.slashState = 'idle';
            this.slashAerial = false;
        }
    }
}