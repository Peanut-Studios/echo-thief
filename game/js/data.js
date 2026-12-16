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
    turns: 12, echoes: 1, par: { echoes: 1, turns: 7 },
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
    turns: 14, echoes: 1, par: { echoes: 1, turns: 14 },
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
    turns: 12, echoes: 2, par: { echoes: 2, turns: 9 },
    map: [
      '#############',
      '#a.........b#',
      '#.....S.....#',
      '######A######',
      '######B######',
      '######G######',
      '#############',
    ],
  },
  {
    name: 'Baton Pass',
    tip: 'Only one echo. It can hold one plate, then run to the other.',
    turns: 14, echoes: 1, par: { echoes: 1, turns: 10 },
    map: [
      '#############',
      '#S.....a.b..#',
      '######A######',
      '#...........#',
      '#.....B######',
      '#.....G#',
      '########',
    ],
  },
  {
    name: 'Doorstop',
    tip: 'A door can never close on someone standing in it.',
    turns: 16, echoes: 1, par: { echoes: 1, turns: 15 },
    map: [
      '##############',
      '#S..a#......b#',
      '#....A.......#',
      '#....#####B###',
      '#....#....G..#',
      '##############',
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
    turns: 9, echoes: 2, par: { echoes: 2, turns: 6 },
    map: [
      '#########',
      '#a..S..b#',
      '####.####',
      '####1####',
      '####2####',
      '####A####',
      '####B####',
      '####G####',
      '#########',
    ],
  },
  {
    name: 'Crossed Wires',
    tip: 'One echo can take its plate early. The other has to wait its turn.',
    turns: 21, echoes: 2, par: { echoes: 2, turns: 19 },
    map: [
      '###########',
      '#a...S...b#',
      '#####.#####',
      '#.........#',
      '#.#########',
      '#1........#',
      '#########B#',
      '#########A#',
      '#########G#',
      '###########',
    ],
  },
  {
    name: 'The Vestibule',
    tip: 'An echo can open the way for a later echo. Then it has to let go.',
    turns: 16, echoes: 2, par: { echoes: 2, turns: 14 },
    map: [
      '###############',
      '#S.....A.....b#',
      '#......#......#',
      '#......#......#',
      '#a.....#1######',
      '########B######',
      '########G######',
      '###############',
    ],
  },
];

// The look of the play area: ink-noir paper cut. Black ink, cream paper, one red.
export const THEME = {
  paper: '#efe4cc', paper2: '#e2d4b4', paper3: '#cbb994',
  ink: '#121014', ink2: '#24201f', ink3: '#3a3431',
  red: '#d7263d', red2: '#8e1626',
  shadow: 'rgba(58, 36, 18, 0.22)',
};
