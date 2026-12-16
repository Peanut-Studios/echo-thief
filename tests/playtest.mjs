// Automated playtest. Run: node tests/playtest.mjs
// 1. Rules on small hand-made vaults (doors, shutters, echoes, rewind, clock, undo, stars).
// 2. Every vault: solvable at par with its echoes, not with one fewer, sane size and clock.
// 3. The bot cracks every vault with 3 stars through the real Game API.
// 4. An idle player cracks nothing; a random player cracks few, and none of the last three.
// Exit code 0 = pass, 1 = fail. Update the bot when the mechanic changes;
// never delete checks to make it pass.
import { VAULTS } from '../game/js/data.js';
import { Game, parseVault, tick, gateOpen, MOVE_NAMES } from '../game/js/logic.js';
import { solve, solveWith } from '../game/js/solver.js';
import { Bot } from '../game/js/bot.js';
import { makeRng } from '../game/js/rng.js';

const T0 = performance.now();
const failures = [];
function check(ok, what) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failures.push(what);
}
const secs = (t) => `${((performance.now() - t) / 1000).toFixed(2)} s`;

// A Game on a hand-made vault.
function lab(map, opts = {}) {
  const g = new Game(0);
  g.vault = parseVault({ name: 'lab', tip: '', turns: 12, echoes: 2, par: { echoes: 1, turns: 4 }, ...opts, map });
  g.echoes = [];
  g.loops = 1;
  g.restartLoop();
  return g;
}
const at = (g, x, y) => y * g.vault.w + x;
const cellOf = (g, ch) => g.vault.tiles.indexOf(ch);
const play = (g, moves) => moves.forEach((m) => g.act(m));
const has = (g, type, f = () => true) => g.events.some((ev) => ev.type === type && f(ev));
const snap = (g) => JSON.stringify({ pos: g.pos, inputs: g.inputs, blocked: g.blocked, won: g.won, timeUp: g.timeUp, gates: g.gateStates(), echoes: g.echoes });

// ---------------------------------------------------------------- rules
function checkRules() {
  const t = performance.now();
  // Door lab: plate a far from door A; the jewel behind the door.
  const DOOR = [
    '#########',
    '#a.S....#',
    '#####A###',
    '#####G###',
    '#########',
  ];
  {
    const g = lab(DOOR);
    check(g.gateStates()[0] === false, 'door: shut at the start');
    play(g, ['left', 'left']);
    check(g.live === cellOf(g, 'a') && g.gateStates()[0] === true && has(g, 'press', (e) => e.key === 'a'), 'door: opens while its plate is held (press event)');
    g.act('right');
    check(g.gateStates()[0] === false && has(g, 'release', (e) => e.key === 'a'), 'door: shuts again when the plate is let go (release event)');
  }
  {
    // Simultaneous moves, against the gates at the start of the turn.
    const g = lab(DOOR);
    const v = g.vault, a = cellOf(g, 'a'), door = cellOf(g, 'A');
    const r1 = tick(v, [a, at(g, 5, 1)], ['right', 'down']);
    check(r1[0] === at(g, 2, 1) && r1[1] === door, 'simultaneous: a body enters a door on the turn its plate is let go');
    const r2 = tick(v, [at(g, 2, 1), at(g, 5, 1)], ['left', 'down']);
    check(r2[0] === a && r2[1] === at(g, 5, 1), 'simultaneous: a body bumps a door on the turn its plate is pressed');
    const r3 = tick(v, [at(g, 4, 1), at(g, 5, 1)], ['right', 'left']);
    check(r3[0] === at(g, 5, 1) && r3[1] === at(g, 4, 1), 'bodies pass through each other');
    check(gateOpen(v, v.gates[0], [door]) === true && gateOpen(v, v.gates[0], [at(g, 5, 1)]) === false, 'gateOpen: an occupied door is open, an empty one with no plate held is shut');
  }
  {
    // Bumps.
    const g = lab(DOOR);
    const p = g.live;
    g.act('up');
    check(g.live === p && g.blocked[0] && has(g, 'bump', (e) => e.body === 0 && e.at === p && e.move === 'up') && g.turn === 1, 'bumping a wall keeps you in place, costs the turn, emits bump');
    play(g, ['right', 'right']);
    g.act('down');
    check(g.live === at(g, 5, 1) && has(g, 'bump', (e) => e.body === 0), 'bumping a shut door keeps you in place, emits bump');
    g.act('wait');
    check(!g.blocked[0] && !has(g, 'bump'), 'waiting is not a bump');
  }
  {
    // An echo holds the plate; the thief walks through.
    const g = lab(DOOR);
    play(g, ['left', 'left']);
    check(g.rewind() && has(g, 'rewind', (e) => e.echoes === 1), 'rewind: records the loop and emits rewind');
    check(g.turn === 0 && g.pos.length === 2 && g.pos.every((p) => p === g.vault.start) && g.loops === 2, 'rewind: next loop starts at turn 0 with the echo at the start');
    play(g, ['right', 'right']);
    check(g.pos[1] === cellOf(g, 'a') && g.gateStates()[0], 'echo: replays its steps and presses the plate');
    g.act('down');
    g.act('down');
    check(g.won && has(g, 'win'), 'echo: holds the door open for the thief, who cracks the vault');
  }
  {
    // A door never closes on an occupant: the echo lets go while the thief stands in the door.
    const g = lab(DOOR);
    play(g, ['left', 'left', 'wait', 'right']);
    g.rewind();
    play(g, ['right', 'right', 'down', 'wait']);
    const door = cellOf(g, 'A');
    check(g.live === door && g.pos[1] !== cellOf(g, 'a') && g.gateStates()[0] === true, 'door: never closes on someone standing in it');
    g.act('down');
    check(g.won, 'door: the occupant walks on through');
    const h = lab(DOOR);
    play(h, ['left', 'left', 'wait', 'right']);
    h.rewind();
    play(h, ['right', 'right', 'wait', 'wait', 'down']);
    check(h.live === at(h, 5, 1) && has(h, 'bump', (e) => e.body === 0), 'door: too late once the echo let go');
  }
  {
    // An occupied door lets others in too.
    const g = lab(DOOR);
    const v = g.vault, door = cellOf(g, 'A');
    const r = tick(v, [at(g, 5, 1), door], ['down', 'wait']);
    check(r[0] === door, 'door: someone standing in a door holds it open for others');
  }
  // Shutter lab.
  const SHUT = [
    '#########',
    '#a.S.1.G#',
    '#########',
  ];
  {
    const g = lab(SHUT);
    check(g.gateStates()[0] === true, 'shutter: open at the start');
    play(g, ['left', 'left']);
    check(g.gateStates()[0] === false, 'shutter: shuts while its plate is held');
    g.act('right');
    check(g.gateStates()[0] === true, 'shutter: opens when the plate is let go');
  }
  {
    const g = lab(SHUT);
    play(g, ['left', 'left']);
    g.rewind();
    play(g, ['right', 'right']); // the echo lands on the plate as the thief enters the shutter
    check(g.live === cellOf(g, '1') && g.pos[1] === cellOf(g, 'a') && g.gateStates()[0] === true, 'shutter: never shuts on someone standing in it (moves resolve together)');
    g.act('right');
    check(g.gateStates()[0] === false, 'shutter: slams once it is empty and the plate is held');
    g.act('right');
    check(g.won, 'shutter: thief got through in time');
    const h = lab(SHUT);
    play(h, ['left', 'left']);
    h.rewind();
    play(h, ['right', 'wait', 'right']);
    check(h.live === at(h, 4, 1) && has(h, 'bump', (e) => e.body === 0), 'shutter: a held plate keeps it shut');
  }
  // Open room: echo replay, trimming, limits, clock, undo.
  const ROOM = [
    '#######',
    '#S....#',
    '#.....#',
    '#....G#',
    '#######',
  ];
  {
    const g = lab(ROOM, { echoes: 1 });
    check(!g.canRewind() && !g.rewind() && g.echoes.length === 0, 'rewind: refused with no inputs');
    const script = ['right', 'down', 'wait', 'up', 'up', 'wait', 'wait'];
    const trail = [];
    for (const m of script) { g.act(m); trail.push(g.live); }
    g.rewind();
    check(JSON.stringify(g.echoes[0]) === JSON.stringify(['right', 'down', 'wait', 'up', 'up']), 'rewind: trailing waits are trimmed, inner waits kept');
    const echoTrail = [];
    let bumped = false;
    for (let i = 0; i < 10; i++) { g.act('wait'); echoTrail.push(g.pos[1]); if (i === 4) bumped = has(g, 'bump', (e) => e.body === 1); }
    check(echoTrail.slice(0, script.length).every((p, i) => p === trail[i]), 'echo: replays its inputs exactly in the next loop');
    check(bumped, 'echo: bumps where the recording bumped');
    check(echoTrail.slice(script.length).every((p) => p === trail[trail.length - 1]), 'echo: stands still after its recording ends');
    g.act('right');
    check(!g.rewind() && g.echoes.length === 1, 'rewind: refused at the echo limit');
  }
  {
    const g = lab(ROOM, { turns: 4 });
    play(g, ['wait', 'wait', 'wait']);
    check(!g.timeUp && !has(g, 'timeup'), 'clock: time left before the limit');
    g.act('wait');
    check(g.timeUp && has(g, 'timeup') && g.turn === 4, 'clock: time runs out at the turn limit (timeup event)');
    const p = g.live;
    check(!g.act('right') && g.live === p && g.turn === 4, 'clock: no more moves after time is up');
    check(g.canRewind() && g.rewind() && g.turn === 0 && !g.timeUp, 'clock: you can still rewind when time is up');
    const h = lab(ROOM, { turns: 2, echoes: 0 });
    play(h, ['right', 'right']);
    check(h.timeUp && !h.canRewind() && h.retry() && h.turn === 0 && !h.timeUp, 'clock: out of echoes, retry starts the loop again');
    const w = lab(ROOM, { turns: 6 });
    play(w, ['right', 'right', 'right', 'down', 'down']);
    check(!w.won && !w.timeUp, 'clock: not there yet');
    w.act('right');
    check(w.won && !w.timeUp && !has(w, 'timeup'), 'clock: reaching the jewel on the last turn wins');
  }
  {
    // Undo restores the exact previous state, even across bumps, gates and time up.
    const g = lab(DOOR, { turns: 6 });
    play(g, ['left', 'left', 'wait', 'right']);
    g.rewind();
    const seq = ['right', 'up', 'right', 'down', 'wait', 'up']; // into the door, then back out as the clock runs out
    let exact = true;
    for (const m of seq) {
      const before = snap(g);
      g.act(m);
      const after = snap(g);
      if (g.won) break;
      g.undo();
      if (snap(g) !== before || !has(g, 'undo')) exact = false;
      g.act(m);
      if (snap(g) !== after) exact = false;
    }
    check(exact, 'undo: restores the exact previous state at every step');
    check(g.timeUp && g.undo() && !g.timeUp && g.turn === 5, 'undo: takes back the step that ran out the clock');
    const h = lab(DOOR);
    check(!h.undo(), 'undo: refused with no inputs');
  }
  {
    const g = lab(DOOR);
    play(g, ['left', 'left']);
    g.rewind();
    play(g, ['right', 'up']);
    const loops = g.loops;
    check(g.retry() && g.echoes.length === 1 && g.turn === 0 && g.pos.length === 2 && g.pos.every((p) => p === g.vault.start) && g.loops === loops + 1 && has(g, 'retry'), 'retry: restarts the loop and keeps the echoes');
    g.act('right');
    check(g.resetVault() && g.echoes.length === 0 && g.turn === 0 && g.pos.length === 1 && has(g, 'reset'), 'resetVault: clears the echoes');
  }
  {
    // Stars. Par here: 1 echo, 4 turns.
    const g = lab(DOOR);
    check(g.stars() === 0, 'stars: 0 before the jewel');
    play(g, ['left', 'left']);
    g.rewind();
    play(g, ['right', 'right', 'down', 'down']);
    const win = g.events.find((e) => e.type === 'win');
    check(g.won && win && win.stars === 3 && g.stars() === 3, 'stars: 3 with par echoes in par turns (win event carries stars)');
    check(!g.act('wait') && !g.rewind() && !g.retry() && !g.undo(), 'won: no more moves, rewinds, retries or undos');
    const two = lab(DOOR);
    play(two, ['left', 'left']);
    two.rewind();
    play(two, ['wait', 'right', 'right', 'down', 'down']);
    check(two.won && two.stars() === 2, 'stars: 2 with par echoes over par turns');
    const one = lab(DOOR);
    play(one, ['left', 'left']);
    one.rewind();
    one.act('wait');
    one.rewind();
    play(one, ['right', 'right', 'down', 'down']);
    check(one.won && one.echoes.length === 2 && one.stars() === 1, 'stars: 1 with more echoes than par');
  }
  console.log(`  rules: ${secs(t)}`);
}

// ---------------------------------------------------------------- vaults
function checkVaults() {
  const t = performance.now();
  check(VAULTS.length >= 9, `at least 9 vaults (${VAULTS.length})`);
  const names = new Set(VAULTS.map((d) => d.name));
  check(names.size === VAULTS.length, 'vault names are unique');
  VAULTS.forEach((def, i) => {
    const tag = `vault ${i + 1} ${def.name}`;
    let v;
    try { v = parseVault(def); } catch (err) { check(false, `${tag}: parses (${err.message})`); return; }
    const best = solveWith(v, v.echoes);
    const ok = best && !best.gaveUp;
    check(ok && best.turns === def.par.turns && def.par.echoes === v.echoes, `${tag}: solvable with ${v.echoes} echoes at par ${def.par.turns} (solver ${ok ? best.turns : best ? 'gave up' : 'none'})`);
    if (v.echoes > 0) {
      const fewer = solveWith(v, v.echoes - 1);
      check(fewer === null, `${tag}: not solvable with ${v.echoes - 1} echoes (${fewer ? (fewer.gaveUp ? 'gave up' : `found ${fewer.turns}`) : 'proved'})`);
    }
    const s = solve(v);
    check(s && s.echoes === v.echoes && s.turns === def.par.turns, `${tag}: fewest echoes is ${v.echoes}`);
    check(v.turns >= def.par.turns && v.turns <= def.par.turns + 3, `${tag}: turn limit ${v.turns} in par..par+3`);
    check(v.w <= 15 && v.h <= 10, `${tag}: map ${v.w}x${v.h} fits 15x10`);
  });
  console.log(`  vaults: ${secs(t)}`);
}

// ---------------------------------------------------------------- bot
// Applies a bot action through the real Game API. Returns whether the game took it.
function apply(g, act) {
  if (act.type === 'move') return g.act(act.move);
  if (act.type === 'rewind') return g.rewind();
  if (act.type === 'retry') return g.retry();
  if (act.type === 'reset') return g.resetVault();
  return false;
}

function botPlays(g, bot, cap = 400) {
  let inputs = 0, actions = 0, refused = 0;
  const kinds = new Set();
  while (!g.won && actions < cap) {
    const act = bot.decide(g);
    if (!act) break;
    kinds.add(act.type);
    if (!apply(g, act)) refused++;
    if (act.type === 'move') inputs++;
    actions++;
  }
  return { inputs, actions, refused, kinds };
}

function checkBot() {
  const t = performance.now();
  const bot = new Bot();
  let total = 0, totalLoops = 0, allThree = true;
  VAULTS.forEach((def, i) => {
    const g = new Game(i);
    const r = botPlays(g, bot);
    total += r.inputs;
    totalLoops += g.loops;
    const three = g.won && g.stars() === 3;
    if (!three) allThree = false;
    check(three && g.echoes.length === def.par.echoes && g.loops === def.par.echoes + 1 && r.refused === 0,
      `bot cracks ${String(i + 1).padStart(2)} ${def.name.padEnd(20)} ${g.stars()} stars, ${g.loops} loops, ${r.inputs} inputs, final loop ${g.turn} turns`);
    check(bot.decide(g) === null, `bot rests once ${def.name} is cracked`);
  });
  check(allThree, `bot cracks all ${VAULTS.length} vaults with 3 stars`);
  console.log(`  bot total: ${total} inputs, ${totalLoops} loops for the whole game`);

  // Robustness: a human messes about first (wrong echo, wandering, time out), then the bot takes over.
  const rng = makeRng(4242);
  let recovered = 0;
  for (let i = 0; i < VAULTS.length; i++) {
    const g = new Game(i);
    for (let n = 0; n < 12 && !g.won; n++) g.act(rng.pick(MOVE_NAMES));
    if (g.canRewind()) g.rewind();
    for (let n = 0; n < 40 && !g.won && !g.timeUp; n++) g.act(rng.pick(MOVE_NAMES));
    if (g.won) { recovered++; continue; }
    const r = botPlays(g, new Bot());
    if (g.won && g.stars() === 3 && r.refused === 0) recovered++;
  }
  check(recovered === VAULTS.length, `bot recovers from a human's mess and still cracks every vault with 3 stars (${recovered}/${VAULTS.length})`);
  {
    // Mid-plan takeover: the right echo recorded, then a wrong step in the next loop.
    const g = new Game(VAULTS.length - 1);
    const b = new Bot();
    for (let n = 0; n < 200 && g.echoes.length < 1; n++) apply(g, b.decide(g));
    g.act(b.decide(g).move === 'wait' ? 'up' : 'wait');
    const act = b.decide(g);
    check(act.type === 'retry', `bot retries a loop that went off script (got ${act.type})`);
    const r = botPlays(g, b);
    check(g.won && g.stars() === 3 && r.kinds.has('retry') && !r.kinds.has('reset'), 'bot keeps good echoes and still cracks it with 3 stars');
  }
  const idleBot = new Bot({ playing: false });
  check(VAULTS.every((_, i) => idleBot.decide(new Game(i)) === null), 'idle bot never acts');
  console.log(`  bot: ${secs(t)}`);
}

// ---------------------------------------------------------------- idle and random players
function checkOthers() {
  const t = performance.now();
  // Idle: the clock only runs when you act, so the idle player's turns pass as waits; out of time, retry.
  const idle = new Bot({ playing: false });
  let idleWins = 0;
  VAULTS.forEach((_, i) => {
    const g = new Game(i);
    for (let n = 0; n < 500 && !g.won; n++) {
      const act = idle.decide(g);
      if (act) apply(g, act);
      else if (g.timeUp) g.retry();
      else g.act('wait');
    }
    if (g.won) idleWins++;
  });
  check(idleWins === 0, `idle player cracks no vault (${idleWins})`);

  // Random: about 200 inputs per vault, random rewinds, retry or rewind when out of time.
  const rng = makeRng(20261216);
  const wins = [];
  let inputs = 0;
  VAULTS.forEach((_, i) => {
    const g = new Game(i);
    for (let n = 0; n < 200 && !g.won; ) {
      if (g.timeUp) { if (g.canRewind() && rng.next() < 0.5) g.rewind(); else g.retry(); continue; }
      if (g.canRewind() && rng.next() < 0.06) { g.rewind(); continue; }
      g.act(rng.pick(MOVE_NAMES));
      n++;
      inputs++;
    }
    wins.push(g.won);
  });
  const won = wins.filter(Boolean).length;
  const list = wins.map((w, i) => (w ? i + 1 : null)).filter(Boolean).join(', ') || 'none';
  console.log(`  random player: ${won}/${VAULTS.length} vaults cracked in ${inputs} inputs (cracked: ${list})`);
  check(won <= Math.floor(VAULTS.length / 3), `random play cracks few vaults (${won})`);
  check(!wins.slice(-3).some(Boolean), 'random play cracks none of the last 3 vaults');
  console.log(`  idle + random: ${secs(t)}`);
}

checkRules();
checkVaults();
checkBot();
checkOthers();
console.log(`total ${secs(T0)}`);
if (failures.length) { console.log(`PLAYTEST FAIL (${failures.length})`); process.exit(1); }
console.log('PLAYTEST PASS');
