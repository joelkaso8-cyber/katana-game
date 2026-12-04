// Dev/test hook (Phase M). Only installed when the page URL has ?debug=1; without
// it nothing here runs and window.__test__ stays undefined.
//
// window.__test__ = { setWave, damagePlayer, spawnVance, forceUnlock, resetSave }
//   setWave(n)        clears the arena and makes wave n (1-30) current, without spawning it
//   damagePlayer(hp)  one hit on the player, through the normal Player.takeDamage path
//   spawnVance()      spawns Dr. Vance (wave-30 boss config) on the current wave
//   forceUnlock(id)   unlocks an achievement the way the game does (toast + NEON LEGEND check)
//   resetSave()       removes every neon_katana_* key and writes a fresh v2 save
//   grantChip(id, slot)   adds a Protocol Chip (or a stack) to player `slot` (1 or 2); returns its stacks
//   forceChipDraft(slot)  opens a chip draft card for that player now (true when shown)
//   addShards(n)          banks n Shards (the Chip Lab and Loadout purchases spend them)
//   buyChipUnlock(id)     the Chip Lab purchase: 'bought', 'owned', 'poor' or 'unknown'
//   chipSave()            the save's chips record { unlocked, seen, mastery } and the Shard balance
import { CONFIG } from './config.js';
import { migrateSave, unlockChain, addShards, loadSave, buyChipUnlock } from './save.js';

export function debugEnabled() {
    try {
        return new URLSearchParams(window.location.search).get('debug') === '1';
    } catch (_) {
        return false;
    }
}

function gameScene(game) {
    const g = game.scene.getScene('Game');
    return g && game.scene.isActive('Game') ? g : null;
}

function clearArena(g) {
    for (const e of g.enemies) {
        e.dead = true;
        e.cleanup();
        if (e.skin) {
            e.skin.destroy();
            g.skins = g.skins.filter((s) => s !== e.skin);
        }
        if (e.aura) e.aura.destroy();
    }
    g.enemies = [];
    g.boss = null;
    for (const b of g.bullets) b.destroy();
    g.bullets = [];
}

export function installTestHooks(game) {
    window.__test__ = {
        addShards(n) {
            return addShards(n);
        },
        buyChipUnlock(id) {
            return buyChipUnlock(id);
        },
        chipSave() {
            const s = loadSave();
            return { ...s.chips, shards: s.currency.shards };
        },
        grantChip(id, slot = 1) {
            const g = gameScene(game);
            if (!g) return false;
            const res = g.grantChip(g.players[slot - 1], id);
            return res && res.added ? res.stacks : false;
        },
        forceChipDraft(slot = 1) {
            const g = gameScene(game);
            return g ? g.forceChipDraft(g.players[slot - 1]) : false;
        },
        setWave(n) {
            const g = gameScene(game);
            if (!g) return false;
            clearArena(g);
            g.currentWave = Math.max(0, Math.min(CONFIG.WAVES.length - 1, Math.floor(n) - 1));
            g.waveState = 'spawning';
            return g.currentWave + 1;
        },
        damagePlayer(amount = 10) {
            const g = gameScene(game);
            if (!g) return false;
            g.player.invincibleUntil = 0;
            return g.player.takeDamage(amount, g.player.sprite.x + 40);
        },
        spawnVance() {
            const g = gameScene(game);
            if (!g) return false;
            g.spawnBoss(CONFIG.WAVES[CONFIG.WAVES.length - 1].boss, g.currentWave);
            return true;
        },
        forceUnlock(id) {
            const g = gameScene(game);
            return g ? g.unlock(id) : unlockChain(id); // the ids this unlocked ([] on a repeat)
        },
        resetSave() {
            try {
                for (let i = window.localStorage.length - 1; i >= 0; i--) {
                    const key = window.localStorage.key(i);
                    if (key && key.startsWith('neon_katana_')) window.localStorage.removeItem(key);
                }
            } catch (_) { /* blocked storage: nothing to reset */ }
            return migrateSave().save;
        },
    };
}
