export const SPEAKERS = {
    VANCE: {
        id: 'vance', name: 'DR. VANCE', tag: 'HANDLER',
        color: 0x66e0ff, pitch: 300, waveType: 'triangle',
    },
    ZERO: {
        id: 'zero', name: 'SUBJECT ZERO', tag: 'ASSASSIN',
        color: 0xff5566, pitch: 720, waveType: 'square',
    },
    GUARD: {
        id: 'guard', name: 'FACILITY GUARD', tag: 'RADIO',
        color: 0xffaa22, pitch: 180, waveType: 'sawtooth',
    },
};

export const INTRO_DIALOGUE = {
    id: 'intro', pauseRun: true, skippable: false,
    lines: [
        { speaker: 'VANCE', text: "Subject Zero. Can you hear me?" },
        { speaker: 'ZERO',  text: "Loud and clear, doctor." },
        {
            speaker: 'VANCE',
            text: "Fifteen floors. Three districts, a warden for each. And the Vault Guardian at the top. Before we begin — confirm your condition.",
            choices: [
                { key: '1', label: '"Just give me the target."',        tone: 'cold'     },
                { key: '2', label: '"The Chronos withdrawal is worse."', tone: 'unstable' },
            ],
        },
        { speaker: 'VANCE', text: '', toneBased: true, scope: 'intro' },
    ],
};

export const INTRO_FINAL_COLD =
    "Cold as always. Good. Cold is what survives. Target is at the top floor. Bring back what's in the vault — and don't open it.";

export const INTRO_FINAL_UNSTABLE =
    "Worse than yesterday, or worse than you'll admit? The drug doesn't like to be ignored, Zero. Neither do I. Bring back the vault. Don't open it. I mean it.";

export const WAVE_COMMS = {
    2: {
        id: 'comms-2', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'GUARD', text: "—shooter on floor two! He's—he's hitting the bullets back, what the hell—" },
            { speaker: 'GUARD', text: "Say again, repeat, I didn't copy— [static] Radio's dead." },
        ],
    },
    3: {
        id: 'comms-3', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'VANCE', text: "Movement in the ceiling vents. Security drones, Zero. Light frames, fast, and they dive." },
            { speaker: 'VANCE', text: "Watch for the orange flash before they drop. Cut them on the way down." },
        ],
    },
    4: {
        id: 'comms-4', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'GUARD', text: "Bring the heavy unit up! Floor four, now, before he—" },
            { speaker: 'VANCE', text: "Armoured turret on your floor. Slow, but it fires rounds the size of your head." },
            { speaker: 'VANCE', text: "Too big to ignore, too slow to miss. Send one back into it." },
        ],
    },
    5: {
        id: 'comms-5', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'GUARD', text: "Enforcer to the slums floor! He's cutting through everyone—" },
            { speaker: 'VANCE', text: "Their district boss. Same tricks as the turrets, only it floats. Return its fire." },
        ],
    },
    6: {
        id: 'comms-6', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'VANCE', text: "You're through the slums. Next is the Cyber Foundry." },
            { speaker: 'VANCE', text: "Hotter floors, and they've had time to prepare for you. The gold-glowing ones take twice the cutting." },
        ],
    },
    10: {
        id: 'comms-10', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'GUARD', text: "Foundry deck's gone quiet. Something's moving between the frames—" },
            { speaker: 'VANCE', text: "That's no warden, Zero. It's a Chronos Phantom. Your own echo, running on borrowed seconds." },
            { speaker: 'VANCE', text: "It dashes, it fires in threes, and it steps in behind you. Keep turning." },
        ],
    },
    11: {
        id: 'comms-11', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'VANCE', text: "Orbital Spire. Last district. The air's thin up there, Zero. So is my patience." },
        ],
    },
    15: {
        id: 'comms-15', pauseRun: true, skippable: true,
        lines: [
            { speaker: 'GUARD', text: "He's slowing down. I swear to God, everything is—crawling—" },
            { speaker: 'GUARD', text: "The vault. He's heading for the vault. Someone tell the doctor—" },
            { speaker: 'VANCE', text: "The Vault Guardian is the last thing between you and that door. Send its fire back." },
        ],
    },
};

export const OUTRO_TWIST = {
    id: 'outro', pauseRun: true, skippable: false,
    lines: [
        { speaker: 'ZERO',  text: "I'm at the vault. It's not a vault — it's a bedroom. There's a crayon drawing on the wall. It says 'for Dad.'" },
        { speaker: 'VANCE', text: "You drew that. When you were six." },
        { speaker: 'ZERO',  text: "I don't remember any of this." },
        { speaker: 'ZERO',  text: "You're my father." },
        { speaker: 'VANCE', text: "I'm your father. And you've cleared this facility forty-two times. Every year, on the anniversary, I dose myself with Chronos and run the tape. You reach the vault. You say 'Dad.' And then I rewind." },
        { speaker: 'VANCE', text: '', toneBased: true, scope: 'outro' },
    ],
};

export const OUTRO_FINAL_COLD =
    "Close your eyes, sweetheart. You'll be home soon. You're always home soon.";

export const OUTRO_FINAL_UNSTABLE =
    "Close your eyes, sweetheart. I don't know how many more tapes I have in me. But I'll keep recording. For you. Always for you.";

export function resolveIntroFinal(tone) {
    return tone === 'unstable' ? INTRO_FINAL_UNSTABLE : INTRO_FINAL_COLD;
}

export function resolveOutroFinal(tone) {
    return tone === 'unstable' ? OUTRO_FINAL_UNSTABLE : OUTRO_FINAL_COLD;
}
