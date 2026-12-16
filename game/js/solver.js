// Exact solver for a vault. Pure logic, runs in Node and the browser.
//
// Any input sequence can be recorded as an echo, so a vault is solvable with k echoes
// exactly when the final loop has a joint plan for the thief and k echoes that gets the
// thief to the jewel within the turn limit. We search that final loop breadth first over
// everyone's positions (doors depend only on positions), so the first plan found is the
// shortest. Echoes are interchangeable, so a state keeps their positions sorted.
// The playtest uses it to prove every vault, find its par and check that it really needs
// its echoes; the bot uses it to play.
import { MOVE_NAMES, heldKeys, moveBody, tick } from './logic.js';

const MOVE_CODE = Object.fromEntries(MOVE_NAMES.map((m, i) => [m, i]));

// Distinct outcomes for one body: [[cell, move], ...] (moves into walls collapse into 'wait').
function options(v, cell, pos, held) {
  const out = [[cell, 'wait']];
  for (const m of MOVE_NAMES) {
    if (m === 'wait') continue;
    const t = moveBody(v, cell, m, pos, held);
    if (t !== cell && !out.some((o) => o[0] === t)) out.push([t, m]);
  }
  return out;
}

// Returns null, { gaveUp: true }, or { turns, plans: [thiefMoves, echo1Moves, ...] } using exactly k echoes.
export function solveWith(v, k, maxStates = 2e6) {
  const n = v.w * v.h;
  const bodies = k + 1;
  const canon = (pos) => { const e = pos.slice(1).sort((x, y) => x - y); return [pos[0], ...e]; };
  const encode = (pos) => { let key = 0; for (let i = bodies - 1; i >= 0; i--) key = key * n + pos[i]; return key; };
  const decode = (key) => { const pos = []; for (let i = 0; i < bodies; i++) { pos.push(key % n); key = Math.floor(key / n); } return pos; };
  const keys = [encode(Array(bodies).fill(v.start))];
  const prev = [-1];
  const moves = [0];
  const seen = new Map([[keys[0], 0]]);
  let frontier = [0];
  for (let depth = 1; depth <= v.turns && frontier.length; depth++) {
    const next = [];
    for (const si of frontier) {
      const pos = decode(keys[si]);
      const held = heldKeys(v, pos);
      const opts = pos.map((p) => options(v, p, pos, held));
      const idx = Array(bodies).fill(0);
      for (;;) {
        const np = canon(idx.map((j, b) => opts[b][j][0]));
        const nk = encode(np);
        if (!seen.has(nk)) {
          let code = 0;
          for (let b = bodies - 1; b >= 0; b--) code = code * 5 + MOVE_CODE[opts[b][idx[b]][1]];
          const ni = keys.length;
          keys.push(nk); prev.push(si); moves.push(code); seen.set(nk, ni);
          if (np[0] === v.gem) return { turns: depth, plans: rebuild(v, bodies, ni, prev, moves) };
          next.push(ni);
          if (keys.length > maxStates) return { gaveUp: true };
        }
        let b = 0;
        while (b < bodies && ++idx[b] >= opts[b].length) { idx[b] = 0; b++; }
        if (b === bodies) break;
      }
    }
    frontier = next;
  }
  return null;
}

// Walk the chain back, then replay it forward, following each echo through the sorting.
function rebuild(v, bodies, last, prev, moves) {
  const chain = [];
  for (let i = last; prev[i] >= 0; i = prev[i]) chain.push(moves[i]);
  chain.reverse();
  const plans = Array.from({ length: bodies }, () => []);
  let pos = Array(bodies).fill(v.start);
  let id = Array.from({ length: bodies }, (_, b) => b); // canonical slot -> body
  for (let code of chain) {
    const ms = [];
    for (let b = 0; b < bodies; b++) { ms.push(MOVE_NAMES[code % 5]); code = Math.floor(code / 5); }
    ms.forEach((m, slot) => plans[id[slot]].push(m));
    const np = tick(v, pos, ms);
    const order = np.slice(1).map((p, j) => [p, id[j + 1]]).sort((x, y) => x[0] - y[0]);
    pos = [np[0], ...order.map((o) => o[0])];
    id = [0, ...order.map((o) => o[1])];
  }
  for (let b = 1; b < bodies; b++) while (plans[b].length && plans[b][plans[b].length - 1] === 'wait') plans[b].pop();
  return plans;
}

// Fewest echoes, then fewest turns. Returns { echoes, turns, plans } or null.
export function solve(v, maxEchoes = v.echoes) {
  for (let k = 0; k <= maxEchoes; k++) {
    const r = solveWith(v, k);
    if (r && !r.gaveUp) return { echoes: k, ...r };
  }
  return null;
}
