// All content and tuning. Pure data, no logic.
//
// Vault maps (see logic.js for the tiles):
//   '#' wall  '.' floor  'S' start  'G' jewel
//   'a' 'b' 'c' plates, 'A' 'B' 'C' doors (open while the plate is held),
//   '1' '2' '3' shutters (shut while plate a, b, c is held).
// turns  = turns in every loop.  echoes = most echoes you may record.
// par    = the solver's best (fewest echoes, then fewest turns); tests/playtest.mjs checks it.

export const VAULTS = [
  {
    name: 'The Lobby',
    tip: 'Step onto the plate, then press REWIND. Next loop your echo holds it down while you take the door.',
    turns: 10, echoes: 1, par: { echoes: 1, turns: 7 },
    map: [
      '###########',
      '#.........#',
      '#S...a....#',
      '#.........#',
      '#####A#####',
      '#....G....#',
      '###########',
    ],
  },
  {
    name: 'The Shutter',
    tip: 'A striped shutter SLAMS while its plate is held. Make your echo wait before it steps on.',
    turns: 16, echoes: 1, par: { echoes: 1, turns: 14 },
    map: [
      '#########',
      '#a.S....#',
      '#######1#',
      '#.......#',
      '#A#######',
      '#G#',
      '###',
    ],
  },
  {
    name: 'Two Locks',
    tip: 'Two doors, two plates. Every echo you record walks in every later loop.',
    turns: 8, echoes: 2, par: { echoes: 2, turns: 6 },
    map: [
      '#########',
      '#a..S..b#',
      '####A####',
      '####B####',
      '####G####',
      '#########',
    ],
  },
  {
    name: 'After You',
    tip: 'This time you hold the plate. Echoes replay keys, not luck: walk into that shut door anyway.',
    turns: 8, echoes: 1, par: { echoes: 1, turns: 6 },
    map: [
      '#########',
      '#..S.a..#',
      '#A#####B#',
      '#b#####G#',
      '#########',
    ],
  },
  {
    name: 'Revolving Door',
    tip: 'Press. Wait. Let go. An echo repeats your timing exactly.',
    turns: 16, echoes: 1, par: { echoes: 1, turns: 14 },
    map: [
      '#########',
      '#.a.....#',
      '#S......#',
      '###1#####',
      '#.......#',
      '#####A###',
      '#.......#',
      '#1#######',
      '#G#',
      '###',
    ],
  },
  {
    name: 'Pendulum',
    tip: 'Both shutters must be open when you pass them, and both doors open after. Mind the clock.',
    turns: 8, echoes: 2, par: { echoes: 2, turns: 6 },
    map: [
      '#########',
      '#a#######',
      '#.#######',
      '#.#######',
      '#S.12ABG#',
      '#.#######',
      '#.#######',
      '#b#######',
      '#########',
    ],
  },
  {
    name: 'Doorstop',
    tip: 'A door can never close on someone standing in it. Not even on an echo.',
    turns: 16, echoes: 1, par: { echoes: 1, turns: 15 },
    map: [
      '##########',
      '#G..2.B.b#',
      '#######.##',
      '#S...a.A##',
      '##########',
    ],
  },
  {
    name: 'Clockwork',
    tip: 'Three locks, two echoes. One of them has to be in two places, one tick apart.',
    turns: 10, echoes: 2, par: { echoes: 2, turns: 8 },
    map: [
      '###########',
      '#####G#####',
      '#####C#####',
      '#####B#####',
      '#####A#####',
      '#####3#####',
      '#####2#####',
      '#c###1#####',
      '#a...S...b#',
      '###########',
    ],
  },
  {
    name: 'The Vestibule',
    tip: 'An echo can open the way for a later echo. Then it has to let go.',
    turns: 14, echoes: 2, par: { echoes: 2, turns: 12 },
    map: [
      '#############',
      '#S....A....b#',
      '#.....#.....#',
      '#a....#1#####',
      '#######B#####',
      '#######G#####',
      '#############',
    ],
  },
  {
    name: 'Mousetrap',
    tip: 'Step on that plate and its shutter locks you in. Unless somebody is standing in the way.',
    turns: 11, echoes: 2, par: { echoes: 2, turns: 9 },
    map: [
      '#########',
      '#a1.S.A.#',
      '####B##b#',
      '####1####',
      '####G####',
      '#########',
    ],
  },
  {
    name: 'Foot in the Door',
    tip: 'One echo, three plates. You can hold a doorway open too: just stand in it.',
    turns: 19, echoes: 1, par: { echoes: 1, turns: 18 },
    map: [
      '#########',
      '#a..S####',
      '####A####',
      '#b.....c#',
      '####B####',
      '####C####',
      '####G####',
      '#########',
    ],
  },
  {
    name: 'Crossed Wires',
    tip: 'Each echo opens a door for the other. One of them has to walk into a shut door on faith.',
    turns: 11, echoes: 2, par: { echoes: 2, turns: 11 },
    map: [
      '###########',
      '#G#b#####c#',
      '#C#.#####.#',
      '#2#A#####B#',
      '#...S..a..#',
      '###########',
    ],
  },
  {
    name: 'Metronome',
    tip: 'Three shutters, three doors, three echoes. Every plate has its own moment.',
    turns: 10, echoes: 3, par: { echoes: 3, turns: 8 },
    map: [
      '###########',
      '#####c#####',
      '#####.#####',
      '#a...S...b#',
      '#####1#####',
      '#####2#####',
      '#####3#####',
      '#####.ABCG#',
      '###########',
    ],
  },
  {
    name: 'Honor Among Thieves',
    tip: 'Two traps, two echoes. Each one has to spring the other loose.',
    turns: 15, echoes: 2, par: { echoes: 2, turns: 14 },
    map: [
      '###########',
      '#a1..S..2b#',
      '#####A#####',
      '#####1B2G##',
      '###########',
    ],
  },
  {
    name: 'The Long Con',
    tip: 'Everything you know, all at once. Whoever springs the trap needs a friend in the doorway.',
    turns: 17, echoes: 3, par: { echoes: 3, turns: 15 },
    map: [
      '###########',
      '#####c#####',
      '#####B#####',
      '#aB..S..2b#',
      '#####A#####',
      '#####C#####',
      '#####1#####',
      '#####2#####',
      '#####G#####',
      '###########',
    ],
  },
];

// The look of the play area: ink-noir paper cut. Black ink, cream paper, one red.
// scene.js reads these; the backdrop and the paper layers stay inside this palette.
export const THEME = {
  paper: '#efe4cc', paper2: '#e2d4b4', paper3: '#cbb994', paperEdge: '#fbf7ec',
  ink: '#121014', ink2: '#24201f', ink3: '#3a3431', inkSide: '#2f282a',
  red: '#d7263d', red2: '#8e1626', red3: '#f0596b',
  mat: '#3a1119', matEdge: '#7a2f3b', // the deep oxblood card under the vault
  shade: '#3b2413', // warm ink of every cast shadow on paper
  light: '#fff5df', // lamp light through the blinds
  night: ['#08070b', '#100e14', '#1d1218'], // sky, top to horizon
  city: ['#1a161c', '#110e13', '#070609'], // skyline layers, far to near
  lit: '#e9cf98', // lit windows
  shadow: 'rgba(58, 36, 18, 0.22)',
};
