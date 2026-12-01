// Dev only: unlock every hero for playtesting without grinding kills or shards.
// main.js loads this under import.meta.env.DEV, so production builds never contain it.
//
//   unlockHeroes()        in the browser console: owns all 8 heroes (the menu updates)
//   unlockHeroes(false)   puts back exactly the heroes owned before the first unlock
//   ?unlock=heroes        in the URL: does unlockHeroes() on load
//
// The owned list from before the first unlock is kept under BACKUP_KEY, so relocking
// never loses a hero bought or earned in real play.
import { CHARACTER_ORDER, DEFAULT_CHARACTER_ID } from './data/characters.js';
import { loadSave, writeSave, getCharacterState } from './save.js';

const BACKUP_KEY = 'neon_katana_dev_unlock_backup';

export function installDevUnlock(game) {
    const refreshMenu = () => {
        const m = game.scene.getScene('MenuScene');
        if (!m || !game.scene.isActive('MenuScene')) return;
        if (m.refreshCharacters) m.refreshCharacters();
        if (m.refresh) m.refresh();
    };

    window.unlockHeroes = (on = true) => {
        const save = loadSave();
        const owned = getCharacterState(save).unlocked;
        if (on) {
            if (localStorage.getItem(BACKUP_KEY) === null) localStorage.setItem(BACKUP_KEY, JSON.stringify(owned));
            save.unlocks.characters = CHARACTER_ORDER.slice();
        } else {
            let before = [DEFAULT_CHARACTER_ID];
            try {
                const kept = JSON.parse(localStorage.getItem(BACKUP_KEY));
                if (Array.isArray(kept)) before = kept;
            } catch (_) { /* no backup: back to the default hero */ }
            save.unlocks.characters = CHARACTER_ORDER.filter((id) => before.includes(id) || id === DEFAULT_CHARACTER_ID);
            if (!save.unlocks.characters.includes(save.selectedCharacter)) save.selectedCharacter = DEFAULT_CHARACTER_ID;
            localStorage.removeItem(BACKUP_KEY);
        }
        writeSave(save);
        refreshMenu();
        const now = getCharacterState().unlocked;
        console.info(`[dev] heroes owned: ${now.join(', ')}`);
        return now;
    };

    if (new URLSearchParams(window.location.search).get('unlock') === 'heroes') window.unlockHeroes(true);
}
