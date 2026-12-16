// Exact solver for a vault. Pure logic, runs in Node and the browser.
//
// Any input sequence can be recorded as an echo, so a vault is solvable with k echoes
// exactly when the final loop has a joint plan for the thief and k echoes that gets the
// thief to the jewel within the turn limit. We search that final loop breadth first over
// everyone's positions (doors depend only on positions), so the first plan found is the
// shortest. Echoes are interchangeable, so a state keeps their positions sorted.
// A state whose thief cannot reach the jewel in the turns left, even with every door open,
// is never expanded: that keeps the proofs that a vault needs its echoes fast.
// The playtest uses it to prove every vault, find its par and check that it really needs
// its echoes; the bot uses it to play.
import { MOVE_NAMES, isWall, target, tick } from './logic.js';

const STEPS = ['up', 'down', 'left', 'right'];

// The vault as flat tables over its open cells: neighbours, gates, plates, distance to the jewel.
function compile(v) {
  const n = v.w * v.h;
  const id = new Int32Array(n).fill(-1);
  const cells = [];
  for (let i = 0; i < n; i++) if (!isWall(v, i)) { id[i] = cells.length; cells.push(i); }
  const F = cells.length;
  const nb = new Int32Array(F * 4).fill(-1);
  const gate = new Int8Array(F).fill(-1); // plate key 0..2 that drives the gate here, -1 none
  const inv = new Uint8Array(F); // 1 = shutter (shut while its plate is held)
  const plate = new Int8Array(F).fill(-1);
  cells.forEach((cell, c) => {
    STEPS.forEach((m, d) => { const t = target(v, cell, m); if (t !== cell && !isWall(v, t)) nb[c * 4 + d] = id[t]; });
    const g = v.gateAt.get(cell);
    if (g) { gate[c] = g.key.charCodeAt(0) - 97; inv[c] = g.inverse ? 1 : 0; }
    const ch = v.tiles[cell];
    if (ch >= 'a' && ch <= 'c') plate[c] = ch.charCodeAt(0) - 97;
  });
  const gem = id[v.gem];
  const dist = new Int32Array(F).fill(1e9);
  dist[gem] = 0;
  const queue = [gem];
  for (let q = 0; q < queue.length; q++) {
    const c = queue[q];
    for (let d = 0; d < 4; d++) {
      const t = nb[c * 4 + d];
      if (t >= 0 && dist[t] > dist[c] + 1) { dist[t] = dist[c] + 1; queue.push(t); }
    }
  }
  return { F, cells, id, nb, gate, inv, plate, dist, start: id[v.start], gem };
}

// Returns null, { gaveUp: true }, or { turns, plans: [thiefMoves, echo1Moves, ...] } using exactly k echoes.
export function solveWith(v, k, maxStates = 2e6) {
  const C = compile(v);
  const { F, nb, gate, inv, plate, dist, gem } = C;
  const B = k + 1;
  const M = F ** k; // a key is thief * M + the echoes' sorted positions in base F
  const space = F * M;
  const bits = space <= 2 ** 28 ? new Uint32Array(Math.ceil(space / 32)) : null;
  const set = bits ? null : new Set();
  const visit = (key) => {
    if (bits) {
      const w = Math.floor(key / 32), m = 1 << (key - w * 32);
      if (bits[w] & m) return false;
      bits[w] |= m;
      return true;
    }
    if (set.has(key)) return false;
    set.add(key);
    return true;
  };

  let cap = 1 << 14;
  let keys = new Float64Array(cap);
  let parent = new Int32Array(cap);
  let count = 0;
  const push = (key, from) => {
    if (count === cap) {
      cap *= 2;
      const k2 = new Float64Array(cap); k2.set(keys); keys = k2;
      const p2 = new Int32Array(cap); p2.set(parent); parent = p2;
    }
    keys[count] = key; parent[count] = from;
    return count++;
  };

  let startKey = C.start;
  for (let e = 0; e < k; e++) startKey = startKey * F + C.start;
  visit(startKey); push(startKey, -1);
  if (C.start === gem) return { turns: 0, plans: Array.from({ length: B }, () => []) };

  const pos = new Int32Array(B);
  const opt = new Int32Array(B * 5);
  const optN = new Int32Array(B);
  const odo = new Int32Array(B);
  const tmp = new Int32Array(B);
  const ekeys = new Float64Array(5 ** k);
  let lo = 0, hi = 1;
  for (let depth = 1; depth <= v.turns && lo < hi; depth++) {
    const left = v.turns - depth;
    for (let s = lo; s < hi; s++) {
      // Decode: echoes are the low digits, the thief the top one.
      let key = keys[s];
      for (let b = k; b >= 1; b--) { const q = Math.floor(key / F); pos[b] = key - q * F; key = q; }
      pos[0] = key;
      let held = 0;
      for (let b = 0; b < B; b++) { const p = plate[pos[b]]; if (p >= 0) held |= 1 << p; }
      // Each body's distinct outcomes against the gates as they are now.
      for (let b = 0; b < B; b++) {
        const p = pos[b];
        let n = 0;
        opt[b * 5 + n++] = p;
        for (let d = 0; d < 4; d++) {
          const t = nb[p * 4 + d];
          if (t < 0) continue;
          const g = gate[t];
          if (g >= 0 && (((held >> g) & 1) === inv[t])) {
            let occupied = false;
            for (let j = 0; j < B; j++) if (pos[j] === t) { occupied = true; break; }
            if (!occupied) continue;
          }
          opt[b * 5 + n++] = t;
        }
        optN[b] = n;
      }
      // Every combination of echo outcomes, as sorted keys.
      let ne = 0;
      if (k === 0) ekeys[ne++] = 0;
      else {
        odo.fill(0);
        for (;;) {
          for (let b = 1; b < B; b++) {
            const val = opt[b * 5 + odo[b]];
            let j = b - 1;
            while (j >= 1 && tmp[j] > val) { tmp[j + 1] = tmp[j]; j--; }
            tmp[j + 1] = val;
          }
          let ek = 0;
          for (let b = 1; b < B; b++) ek = ek * F + tmp[b];
          ekeys[ne++] = ek;
          let b = 1;
          while (b < B && ++odo[b] >= optN[b]) { odo[b] = 0; b++; }
          if (b === B) break;
        }
      }
      for (let i = 0; i < optN[0]; i++) {
        const t = opt[i];
        if (dist[t] > left) continue; // the thief could not make it even with every door open
        const base = t * M;
        for (let e = 0; e < ne; e++) {
          const nk = base + ekeys[e];
          if (!visit(nk)) continue;
          const ni = push(nk, s);
          if (t === gem) return { turns: depth, plans: rebuild(v, C, k, ni, keys, parent) };
          if (count > maxStates) return { gaveUp: true };
        }
      }
    }
    lo = hi; hi = count;
  }
  return null;
}

// Canonical key of real positions (cells of the vault), matching solveWith's encoding.
function keyOf(C, k, cellsPos) {
  const e = cellsPos.slice(1).map((c) => C.id[c]).sort((x, y) => x - y);
  let key = C.id[cellsPos[0]];
  for (const x of e) key = key * C.F + x;
  return key;
}

// Walk the chain of states back, then replay it forward with the real rules, finding at each
// step a joint move (waits preferred over bumps) that lands on the next state.
function rebuild(v, C, k, last, keys, parent) {
  const chain = [];
  for (let i = last; i >= 0; i = parent[i]) chain.push(keys[i]);
  chain.reverse();
  const B = k + 1;
  const order = ['wait', ...MOVE_NAMES.filter((m) => m !== 'wait')];
  const plans = Array.from({ length: B }, () => []);
  let pos = Array(B).fill(v.start);
  for (let s = 1; s < chain.length; s++) {
    const idx = Array(B).fill(0);
    let found = null;
    for (;;) {
      const ms = idx.map((j) => order[j]);
      const np = tick(v, pos, ms);
      if (keyOf(C, k, np) === chain[s]) { found = [ms, np]; break; }
      let b = 0;
      while (b < B && ++idx[b] >= order.length) { idx[b] = 0; b++; }
      if (b === B) break;
    }
    if (!found) throw new Error(`solver: cannot replay step ${s} of ${v.name}`);
    found[0].forEach((m, b) => plans[b].push(m));
    pos = found[1];
  }
  for (let b = 1; b < B; b++) while (plans[b].length && plans[b][plans[b].length - 1] === 'wait') plans[b].pop();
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
