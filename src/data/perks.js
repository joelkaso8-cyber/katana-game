// Perks (Phase 2 drafts, Phase 3 build-craft). Pure data, read by PerkSystem.
// Stacking is additive (Risk of Rain 2 / Isaac style): every pick of the same perk adds its
// `stat` again or raises its hook's stack count. tier 1-3; high-tier drafts offer tier 3.
//   stat: { key: PlayerStats field, add }   applied once per stack
//   hook: name PerkSystem implements, scaled by stacks
// Mythic evolutions: owning both `evolveWith` perks opens a MYTHIC PERK draft once.

export const ARCHETYPES = {
    VOLT: { color: 0xfff04d, label: 'VOLT' },
    CRIMSON: { color: 0xff3355, label: 'CRIMSON' },
    CHRONO: { color: 0x5ef2ff, label: 'CHRONO' },
    VOID: { color: 0xb46aff, label: 'VOID' },
};

export const PERKS = [
    // VOLT: crits, chains, armor break
    { id: 'volt_arc', arch: 'VOLT', tier: 1, name: 'Arc Conductor', desc: 'Slash hits chain lightning to 1 more enemy (40% damage) per stack.', hook: 'chain' },
    { id: 'volt_overload', arch: 'VOLT', tier: 1, name: 'Overload', desc: '+5% crit chance per stack.', stat: { key: 'critChance', add: 0.05 } },
    { id: 'volt_breaker', arch: 'VOLT', tier: 1, name: 'Breaker Coil', desc: '+50% shield and armor break per stack.', stat: { key: 'armorBreak', add: 0.5 } },
    { id: 'volt_capacitor', arch: 'VOLT', tier: 2, name: 'Capacitor Dash', desc: '+12 Dash-Slash damage per stack.', stat: { key: 'dashDamage', add: 12 } },
    { id: 'volt_static', arch: 'VOLT', tier: 2, name: 'Static Discharge', desc: 'Kills have a 20% chance per stack to shock everything within 130 px (25 damage).', hook: 'static' },
    { id: 'volt_thunderhead', arch: 'VOLT', tier: 3, name: 'Thunderhead', desc: '+0.5x crit damage per stack.', stat: { key: 'critMult', add: 0.5 } },

    // CRIMSON: lifesteal, raw damage, HP
    { id: 'crimson_leech', arch: 'CRIMSON', tier: 1, name: 'Neon Leech', desc: 'Heal 1 HP per kill per stack.', hook: 'leech' },
    { id: 'crimson_edge', arch: 'CRIMSON', tier: 1, name: 'Serrated Edge', desc: '+6 slash damage per stack.', stat: { key: 'slashDamage', add: 6 } },
    { id: 'crimson_vital', arch: 'CRIMSON', tier: 1, name: 'Vital Pump', desc: '+15 max HP per stack (healed now).', stat: { key: 'maxHp', add: 15 } },
    { id: 'crimson_rush', arch: 'CRIMSON', tier: 2, name: 'Bloodrush', desc: '+8% all damage per stack.', stat: { key: 'damageMult', add: 0.08 } },
    { id: 'crimson_hemorrhage', arch: 'CRIMSON', tier: 2, name: 'Hemorrhage', desc: 'Crits heal 2 HP per stack.', hook: 'critHeal' },
    { id: 'crimson_nova', arch: 'CRIMSON', tier: 3, name: 'Blood Nova', desc: 'Elite and boss kills heal 10 HP and burst for 60 damage (160 px) per stack.', hook: 'bloodNova' },

    // CHRONO: cooldowns, slow-mo, parry
    { id: 'chrono_haste', arch: 'CHRONO', tier: 1, name: 'Haste Loop', desc: '-10% dash cooldown per stack.', stat: { key: 'dashCooldown', mult: 0.9 } },
    { id: 'chrono_reserve', arch: 'CHRONO', tier: 1, name: 'Time Reserve', desc: 'Kills give +0.05 extra slow-mo energy per stack.', hook: 'reserve' },
    { id: 'chrono_parry', arch: 'CHRONO', tier: 1, name: 'Still Moment', desc: '+40 ms parry window per stack.', stat: { key: 'parryWindow', add: 40 } },
    { id: 'chrono_tempo', arch: 'CHRONO', tier: 2, name: 'Tempo Blade', desc: '-8% slash cooldown per stack.', stat: { key: 'slashCooldown', mult: 0.92 } },
    { id: 'chrono_dilation', arch: 'CHRONO', tier: 2, name: 'Dilation', desc: 'Slow-mo drains 15% slower per stack.', stat: { key: 'slowDrainMult', mult: 0.85 } },
    { id: 'chrono_echo', arch: 'CHRONO', tier: 3, name: 'Echo Thrusters', desc: '+1 dash charge per stack.', stat: { key: 'dashCharges', add: 1 } },

    // VOID: reach, magnet, projectiles
    { id: 'void_reach', arch: 'VOID', tier: 1, name: 'Void Reach', desc: '+12% slash range per stack.', stat: { key: 'slashRange', mult: 1.12 } },
    { id: 'void_pull', arch: 'VOID', tier: 1, name: 'Gravity Well', desc: '+40 px XP magnet per stack.', stat: { key: 'magnet', add: 40 } },
    { id: 'void_width', arch: 'VOID', tier: 1, name: 'Event Wake', desc: '+20% Dash-Slash width per stack.', stat: { key: 'dashWidthMult', mult: 1.2 } },
    { id: 'void_rift', arch: 'VOID', tier: 2, name: 'Rift Mirror', desc: 'Parried orbs pierce and deal +50% damage per stack.', hook: 'rift' },
    { id: 'void_bolts', arch: 'VOID', tier: 2, name: 'Void Bolts', desc: 'Each Dash-Slash fires 2 homing-free void bolts per stack at the nearest enemies.', hook: 'bolts' },
    { id: 'void_singularity', arch: 'VOID', tier: 3, name: 'Singularity', desc: 'Every 10th kill implodes: 80 damage within 200 px per stack.', hook: 'singularity' },
];

export const MYTHICS = [
    { id: 'storm_god', name: 'Storm God Dash-Slash', evolveWith: ['volt_capacitor', 'chrono_haste'], color: 0xfff04d,
        desc: 'Every enemy your Dash-Slash cuts calls lightning that chains to 3 more (60% damage).' },
    { id: 'phantom_army', name: 'Crimson Phantom Army', evolveWith: ['crimson_leech', 'chrono_echo'], color: 0xff3355,
        desc: 'A crimson phantom repeats each Dash-Slash 0.3 s later for 60% damage.' },
    { id: 'void_chronomancer', name: 'Void Chronomancer', evolveWith: ['void_rift', 'chrono_dilation'], color: 0xb46aff,
        desc: 'In slow-mo, enemy orbs within 180 px reflect on their own.' },
    { id: 'blood_lightning', name: 'Blood Lightning', evolveWith: ['crimson_hemorrhage', 'volt_overload'], color: 0xff66aa,
        desc: 'Crits chain to 2 enemies; each enemy struck heals 1 HP.' },
    { id: 'event_horizon', name: 'Event Horizon', evolveWith: ['void_singularity', 'void_pull'], color: 0x8a5cff,
        desc: 'Singularities trigger every 5 kills, reach 300 px and pull every XP shard to you.' },
    { id: 'overclock_riposte', name: 'Overclock Riposte', evolveWith: ['chrono_parry', 'volt_breaker'], color: 0x5ef2ff,
        desc: 'A successful parry fires 8 reflected bolts in a ring.' },
    { id: 'crimson_tide', name: 'Crimson Tide', evolveWith: ['crimson_edge', 'void_reach'], color: 0xff4d6d,
        desc: 'Slashes launch a piercing crimson wave forward (50% slash damage).' },
];
