// Character registry: looks, routines and dialogue. Place a character in a map with an
// 'npc' entity whose npcId matches a key here; its cell is the character's post / start.

export interface DialogueOption {
  ask: string; // what the player says
  goto: string; // node to jump to
}

export interface DialogueNode {
  say?: string[]; // lines the character speaks, in order
  sayOneOf?: string[]; // or: one line per visit, cycling through them all in a shuffled order
  options?: DialogueOption[]; // choices offered after the lines
  next?: string; // node to continue to after the lines (if no options)
  end?: boolean; // conversation ends after the lines
}

export interface Look {
  jacket: string; // body colour (fur for the dog)
  trousers: string; // legs
  skin: string;
  hair: string | 'bald'; // hair colour (ears for the dog)
  shirt?: string; // shirt front (belly for the dog)
  sleeves?: string;
  tie?: string;
  apron?: string;
  shoes?: string;
  beard?: string;
  moustache?: boolean;
  buttons?: boolean;
  badge?: boolean;
  hat?: 'cap';
  hatColor?: string;
}

export interface CharacterDef {
  name: string;
  kind?: 'human' | 'dog';
  scale?: number; // children are smaller
  vehicle?: 'mower';
  accessory?: 'trolley';
  speed: number; // m/s
  look: Look;
  /** Zone names the character wanders between (on their storey). */
  wanderZones: string[];
  avoidZones?: string[];
  outdoorsOnly?: boolean;
  /** Seconds to linger at each stop. */
  idle: [number, number];
  /** Comes to their post when the reception bell rings. */
  answersBell?: boolean;
  /** Characters with dialogue can be spoken to. */
  dialogue?: { start: string; nodes: Record<string, DialogueNode> };
  /** Characters without dialogue get a simple interaction instead. */
  interact?: { verb: string; lines: string[]; sfx?: string; flee?: boolean };
  barks?: {
    summoned?: string[]; // on arriving after the bell
    bellAgain?: string[]; // bell rung while already at the desk
    passing?: string[]; // walking past the player
    excuse?: string[]; // the player is in the way
    fart?: string[]; // the player breaks wind nearby
  };
  randomSfx?: { names: string[]; every: [number, number] };
  emitter?: { sound: string; radius: number }; // looping sound that follows them
}

const OUTSIDE = ['The Grounds', 'The Grounds', 'Front drive', 'The Rose Garden', 'Car park'];

export const CHARACTERS: Record<string, CharacterDef> = {
  bobby: {
    name: 'Bobby',
    speed: 0.85,
    look: {
      jacket: '#6a1c1c', trousers: '#1a1a20', shirt: '#ece6d6', skin: '#d8a888', hair: '#2a1e14',
      tie: '#111111', moustache: true, buttons: true, badge: true,
    },
    wanderZones: ['Reception', 'Reception', 'Ground floor corridor', 'Dining Hall', 'The Lounge Bar', 'Gentlemen', 'The Library', 'Staff Room'],
    idle: [4, 10],
    answersBell: true,
    dialogue: {
      start: 'hello',
      nodes: {
        hello: { say: ['Good evening, Sir. Welcome to the Ashgrove. How may I help?'], next: 'menu' },
        menu: {
          options: [
            { ask: 'What is my room number?', goto: 'room' },
            { ask: 'Where is the maze?', goto: 'maze' },
            { ask: 'Goodbye.', goto: 'bye' },
          ],
        },
        room: { say: ["Hello Sir, it's the one upstairs. It has a toilet."], next: 'menu' },
        maze: { say: ['Outside, you silly goose.'], next: 'menu' },
        bye: { say: ['Very good, Sir. Do ring if you need anything.'], end: true },
      },
    },
    barks: {
      summoned: ['You rang, Sir?'],
      bellAgain: ['Yes, Sir? I am right here.', 'Sir.'],
      passing: ['Evening, Sir.', 'Lovely night for it, Sir.', 'Mind the carpet, Sir. It has been shampooed.'],
      excuse: ['Excuse me, Sir.'],
      fart: ['Pardon you, Sir.', "I'll open a window, Sir.", 'Bless you, Sir.'],
    },
  },

  wilbur: {
    name: 'Wilbur',
    vehicle: 'mower',
    speed: 1.5,
    look: {
      jacket: '#3a5a2a', sleeves: '#3a5a2a', trousers: '#5a4a30', skin: '#d0a080', hair: '#8a8a80',
      beard: '#9a9a90', hat: 'cap', hatColor: '#6a5a40', shoes: '#3a2a1a',
    },
    wanderZones: OUTSIDE,
    avoidZones: ['The Hedge Maze'],
    outdoorsOnly: true,
    idle: [2, 6],
    emitter: { sound: 'mower', radius: 30 },
    dialogue: {
      start: 'pigeon',
      nodes: {
        pigeon: {
          sayOneOf: [
            "Pigeons. You can't trust 'em. They look at you sideways because they're working something out.",
            'I counted forty-three pigeons on the roof this morning. Forty-four by dinner. Nobody saw one arrive.',
            "A pigeon can find its way home from five hundred miles. Can't find its way out of my strawberry nets, mind.",
            "There's one pigeon here with a limp. Been here since 1961. That's not natural, that.",
            "They don't nod their heads, you know. They hold 'em still and walk their bodies underneath. Sneaky.",
            'My father kept racing pigeons. Never won a thing. The pigeons always came back looking pleased with themselves.',
            'Bread? No. You never give a pigeon bread. It gives them ideas.',
            "Ever seen a baby pigeon? No. Nobody has. Think about that next time you're lying awake.",
            'I put a plastic owl up on the gazebo. Next morning there were six pigeons sat on it.',
            "Pigeons were carrying messages in the war. Who's to say they ever stopped?",
            'The grey ones are fine. Keep an eye on the speckled ones. The speckled ones hold grudges.',
            "One followed me home on the bus once. Didn't pay. Got off at my stop.",
            'They go quiet when the gate is locked. Every one of them. Like they know something.',
            "You know what a group of pigeons is called? A loft. I call it a conspiracy.",
            "If a pigeon looks you in the eye for more than three seconds, you walk away. Don't run. Walk.",
          ],
          options: [
            { ask: 'Right...', goto: 'pigeon' },
            { ask: "I'll leave you to it.", goto: 'bye' },
          ],
        },
        bye: {
          sayOneOf: [
            'Mind the pigeons on your way.',
            "Watch the sky. That's where they are.",
            "Off you go. They're watching, mind.",
          ],
          end: true,
        },
      },
    },
    barks: { passing: ['Pigeons!', 'Mind your feet.', "Don't let 'em see you looking."], excuse: ['Out the way, lad!'], fart: ['Was that a pigeon?', "Pigeons. They'll blame you for that."] },
  },

  barrymore: {
    name: 'Barrymore',
    accessory: 'trolley',
    speed: 0.5,
    look: {
      jacket: '#3a6a8a', sleeves: '#e0d8c8', trousers: '#4a4a50', skin: '#e0b8a0', hair: 'bald',
      apron: '#2a4a6a', moustache: true, shoes: '#202020',
    },
    wanderZones: ['First floor', 'First floor', 'The Gallery', 'East wing, first floor', 'East wing, first floor', 'Room 21', 'Room 23', 'Room 25', 'Room 27', 'Room 28', 'Room 30'],
    idle: [5, 14],
    emitter: { sound: 'trolley_squeak', radius: 10 },
    dialogue: {
      start: 'hello',
      nodes: {
        hello: {
          say: ["Oh! Hello. Mind the floor, it's still wet. I do the toilets on this floor. All of them."],
          next: 'menu',
        },
        menu: {
          options: [
            { ask: 'What are you doing?', goto: 'toilets' },
            { ask: 'Do you have any hobbies?', goto: 'cdrom' },
            { ask: 'What do you play on it?', goto: 'duke' },
            { ask: 'Goodbye.', goto: 'bye' },
          ],
        },
        toilets: {
          say: [
            'Toilets. Always toilets. Every one in this building, I know by name.',
            "The one in the Garden Suite has a lovely flush. Very powerful. Top three, easily. Don't tell the others.",
          ],
          next: 'menu',
        },
        cdrom: {
          say: [
            'I have a large CD-ROM collection. Three hundred and twelve discs, all alphabetised.',
            'Encyclopaedias, a flight simulator, and Windows 95. The proper one, in the box, with the manual.',
          ],
          next: 'menu',
        },
        duke: {
          say: [
            'Duke Nukem 3D. Every night after my shift, on the computer down in the boiler room.',
            "The bit with the toilets is my favourite. Very realistic. Don't tell Bobby.",
          ],
          next: 'menu',
        },
        bye: { say: ['Mind how you go. And if you use the toilets, flush twice.'], end: true },
      },
    },
    barks: {
      passing: ['Wet floor, Sir.', "Squeak squeak. That's the trolley, not me.", 'Have you seen a toilet brush? Long handle?'],
      excuse: ['Coming through. Trolley.'],
      fart: ["I'll fetch the air freshener.", 'That one needs a flush.'],
    },
  },

  biscuit: {
    name: 'Biscuit',
    kind: 'dog',
    speed: 0.9,
    look: { jacket: '#b08040', trousers: '#9a7038', skin: '#b08040', hair: '#6a4420', shirt: '#e0c8a0' },
    wanderZones: ['Reception'],
    idle: [6, 16],
    interact: {
      verb: 'Pat Biscuit',
      lines: [
        'Biscuit wags his tail so hard his whole back end joins in.',
        'Biscuit rolls over for a belly rub.',
        'Biscuit sniffs your shoes with great suspicion, then forgives you.',
        'Biscuit leans against your leg and sighs.',
      ],
      sfx: 'dog_whine',
    },
    randomSfx: { names: ['dog_bark'], every: [35, 90] },
  },

  child_a: {
    name: 'A child',
    scale: 0.62,
    speed: 2.8,
    look: { jacket: '#c04040', trousers: '#3a4a8a', skin: '#e8c0a0', hair: '#c89048', shoes: '#ffffff' },
    wanderZones: OUTSIDE,
    outdoorsOnly: true,
    idle: [0.5, 3],
    interact: {
      verb: 'Talk to the child',
      lines: ['The child giggles and runs off.', 'The child stares at you, then laughs and runs away.', '"You can\'t catch me!"'],
      flee: true,
    },
    randomSfx: { names: ['kid_laugh'], every: [10, 30] },
  },
  child_b: {
    name: 'A child',
    scale: 0.58,
    speed: 2.6,
    look: { jacket: '#e0c040', trousers: '#5a3a2a', skin: '#c89070', hair: '#2a1a10', shoes: '#c03030' },
    wanderZones: OUTSIDE,
    outdoorsOnly: true,
    idle: [0.5, 3],
    interact: {
      verb: 'Talk to the child',
      lines: ['The child shrieks with laughter and runs away.', '"We\'re playing hide and seek. You\'re it!"', 'The child puts a finger to her lips: shh.'],
      flee: true,
    },
    randomSfx: { names: ['kid_laugh'], every: [12, 35] },
  },
  child_c: {
    name: 'A child',
    scale: 0.66,
    speed: 3.0,
    look: { jacket: '#4a8a4a', trousers: '#2a2a3a', skin: '#f0d0b8', hair: '#8a5020', shoes: '#202020' },
    wanderZones: OUTSIDE,
    outdoorsOnly: true,
    idle: [0.5, 3],
    interact: {
      verb: 'Talk to the child',
      lines: ['"Have you seen the man on the mower? He talks about birds."', 'The child runs rings around you, laughing.'],
      flee: true,
    },
    randomSfx: { names: ['kid_laugh'], every: [10, 30] },
  },
};
