// The rules of Echo Thief. Pure logic: no DOM, runs in Node for the playtest.
//
// A vault is a grid. Every loop the thief starts at S with a fixed number of turns.
// REWIND saves the current loop's inputs as an echo: in every later loop each echo
// replays its inputs, turn for turn, alongside the live thief. Echoes press plates
// just like the thief. The live thief must reach the jewel (G) before the turns run out.
//
// Tiles: '#' wall, '.' floor, 'S' start, 'G' jewel,
//        'a' 'b' 'c' plates, 'A' 'B' 'C' doors (open while their plate is held),
//        '1' '2' '3' shutters (closed while plate a/b/c is held, open otherwise).
// A door or shutter never closes on someone standing in it.
// Moves resolve together: everyone moves against the doors as they were at the start of the turn.
import { VAULTS } from './data.js';

export const MOVES = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0], wait: [0, 0] };
export const MOVE_NAMES = ['up', 'down', 'left', 'right', 'wait'];
const SHUTTER = { 1: 'a', 2: 'b', 3: 'c' };

export function parseVault(def) {
  const rows = def.map;
  const h = rows.length;
  const w = Math.max(...rows.map((r) => r.length));
  const tiles = [];
  let start = -1;
  let gem = -1;
  const plates = {}; // key -> [cell]
  const gates = []; // {cell, key, inverse}
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x] ?? ' ';
      const i = y * w + x;
      tiles.push(ch);
      if (ch === 'S') start = i;
      else if (ch === 'G') gem = i;
      else if (ch >= 'a' && ch <= 'c') (plates[ch] ||= []).push(i);
      else if (ch >= 'A' && ch <= 'C') gates.push({ cell: i, key: ch.toLowerCase(), inverse: false });
      else if (SHUTTER[ch]) gates.push({ cell: i, key: SHUTTER[ch], inverse: true });
    }
  }
  if (start < 0 || gem < 0) throw new Error(`vault ${def.name} needs S and G`);
  const gateAt = new Map(gates.map((g) => [g.cell, g]));
  return { ...def, w, h, tiles, start, gem, plates, gates, gateAt };
}

export const isWall = (v, i) => v.tiles[i] === '#' || v.tiles[i] === ' ' || v.tiles[i] === undefined;

// Which plate keys are held by anybody in `pos` (array of cells).
export function heldKeys(v, pos) {
  const held = new Set();
  for (const p of pos) { const ch = v.tiles[p]; if (ch >= 'a' && ch <= 'c') held.add(ch); }
  return held;
}

// Is the gate at `cell` open, given everyone's positions?
export function gateOpen(v, gate, pos, held = heldKeys(v, pos)) {
  if (pos.includes(gate.cell)) return true;
  return held.has(gate.key) !== gate.inverse;
}

export function target(v, cell, move) {
  const [dx, dy] = MOVES[move];
  const x = (cell % v.w) + dx;
  const y = Math.floor(cell / v.w) + dy;
  if (x < 0 || y < 0 || x >= v.w || y >= v.h) return cell;
  return y * v.w + x;
}

// Where a body at `cell` ends up after `move`, given the gates at the start of the turn.
export function moveBody(v, cell, move, pos, held) {
  if (move === 'wait') return cell;
  const t = target(v, cell, move);
  if (t === cell || isWall(v, t)) return cell;
  const g = v.gateAt.get(t);
  if (g && !gateOpen(v, g, pos, held)) return cell;
  return t;
}

// One turn for everyone. pos[0] is the live thief, pos[1..] the echoes.
export function tick(v, pos, moves) {
  const held = heldKeys(v, pos);
  return pos.map((p, i) => moveBody(v, p, moves[i], pos, held));
}

export class Game {
  constructor(vaultIndex = 0) {
    this.index = vaultIndex;
    this.vault = parseVault(VAULTS[vaultIndex]);
    this.echoes = []; // recorded inputs, one array per echo, oldest first
    this.events = [];
    this.loops = 1;
    this.restartLoop();
  }

  get turns() { return this.vault.turns; }
  get maxEchoes() { return this.vault.echoes; }
  get turn() { return this.inputs.length; }
  get live() { return this.pos[0]; }

  // Back to turn 0 of a loop with the current echoes.
  restartLoop() {
    this.inputs = [];
    this.pos = [this.vault.start, ...this.echoes.map(() => this.vault.start)];
    this.blocked = this.pos.map(() => false);
    this.won = false;
    this.timeUp = false;
  }

  echoMove(e, t) { return this.echoes[e][t] ?? 'wait'; }

  // The one verb: the live thief takes a step (or waits). Returns false if the turn was not taken.
  act(move) {
    this.events = [];
    if (this.won || this.timeUp || !MOVES[move]) return false;
    const t = this.turn;
    const moves = [move, ...this.echoes.map((_, e) => this.echoMove(e, t))];
    const before = this.pos;
    const heldBefore = heldKeys(this.vault, before);
    this.pos = tick(this.vault, before, moves);
    this.inputs.push(move);
    this.blocked = moves.map((m, i) => m !== 'wait' && this.pos[i] === before[i]);
    this.pos.forEach((p, i) => {
      if (p !== before[i]) this.events.push({ type: 'move', body: i, from: before[i], to: p });
      else if (this.blocked[i]) this.events.push({ type: 'bump', body: i, at: p, move: moves[i] });
    });
    const held = heldKeys(this.vault, this.pos);
    for (const k of held) if (!heldBefore.has(k)) this.events.push({ type: 'press', key: k });
    for (const k of heldBefore) if (!held.has(k)) this.events.push({ type: 'release', key: k });
    if (this.live === this.vault.gem) {
      this.won = true;
      this.events.push({ type: 'win', stars: this.stars() });
    } else if (this.turn >= this.turns) {
      this.timeUp = true;
      this.events.push({ type: 'timeup' });
    }
    return true;
  }

  canRewind() { return !this.won && this.echoes.length < this.maxEchoes && this.inputs.length > 0; }

  // Save this loop as an echo and start the next loop.
  rewind() {
    this.events = [];
    if (!this.canRewind()) return false;
    const rec = this.inputs.slice();
    while (rec.length && rec[rec.length - 1] === 'wait') rec.pop(); // a parked echo just stays put
    this.echoes.push(rec);
    this.loops += 1;
    this.restartLoop();
    this.events.push({ type: 'rewind', echoes: this.echoes.length });
    return true;
  }

  // Throw this loop away and try it again (echoes kept).
  retry() {
    this.events = [];
    if (this.won) return false;
    this.loops += 1;
    this.restartLoop();
    this.events.push({ type: 'retry' });
    return true;
  }

  // Take back the last step by replaying the loop without it.
  undo() {
    this.events = [];
    if (this.won || !this.inputs.length) return false;
    const keep = this.inputs.slice(0, -1);
    this.restartLoop();
    for (const m of keep) this.act(m);
    this.events = [{ type: 'undo' }];
    return true;
  }

  // Forget every echo and start the vault over.
  resetVault() {
    this.events = [];
    this.echoes = [];
    this.loops += 1;
    this.restartLoop();
    this.events.push({ type: 'reset' });
    return true;
  }

  // Gates' open state right now, for the scene and UI.
  gateStates() {
    const held = heldKeys(this.vault, this.pos);
    return this.vault.gates.map((g) => gateOpen(this.vault, g, this.pos, held));
  }

  // 1 star: cracked. 2: with no more echoes than par. 3: and the final loop in par turns or fewer.
  stars() {
    if (!this.won) return 0;
    const p = this.vault.par;
    if (!p || this.echoes.length > p.echoes) return 1;
    return this.turn <= p.turns ? 3 : 2;
  }
}
