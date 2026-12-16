// Vault report: proves every vault with the exact solver. Run: node tools/vaults.mjs [index...]
// For each vault: size, echoes, turn limit, solver par, whether one echo fewer also works (must not),
// whether one more echo would be faster (info only), solve time and the plans.
// Exit 1 if a vault is unsolvable, its par differs from data.js, or it is solvable with fewer echoes
// (also: tip of 110+ characters, map over 15x10, turn limit not par + 0..3).
import { VAULTS } from '../game/js/data.js';
import { parseVault } from '../game/js/logic.js';
import { solveWith } from '../game/js/solver.js';

const LETTER = { up: 'u', down: 'd', left: 'l', right: 'r', wait: 'w' };
const only = process.argv.slice(2).map(Number);
const problems = [];
const t0 = performance.now();

VAULTS.forEach((def, i) => {
  if (only.length && !only.includes(i)) return;
  const v = parseVault(def);
  const tag = `${String(i + 1).padStart(2)} ${def.name}`;
  const t = performance.now();
  // The solver's default state budget, as the game and the playtest use it.
  const best = solveWith(v, v.echoes);
  const fewer = v.echoes > 0 ? solveWith(v, v.echoes - 1) : null;
  const ms = performance.now() - t;
  const more = solveWith(v, v.echoes + 1, 2e6);
  const msMore = performance.now() - t - ms;
  const say = (r) => (!r ? 'no' : r.gaveUp ? 'gave up' : `yes (${r.turns})`);
  const lines = [];
  lines.push(`${tag}  ${v.w}x${v.h}  echoes ${v.echoes}  turns ${v.turns}  par ${best && !best.gaveUp ? best.turns : '-'} (data ${def.par.turns})`);
  lines.push(`    fewer echoes: ${say(fewer)}   one more echo: ${say(more)}   ${ms.toFixed(0)} ms (+${msMore.toFixed(0)} ms)`);
  if (!best || best.gaveUp) problems.push(`${tag}: ${best ? 'solver gave up' : 'unsolvable'} with ${v.echoes} echoes in ${v.turns} turns`);
  else {
    if (def.par.turns !== best.turns || def.par.echoes !== v.echoes) problems.push(`${tag}: par ${best.turns} but data says ${def.par.echoes}/${def.par.turns}`);
    best.plans.forEach((p, b) => lines.push(`    ${b === 0 ? 'thief ' : `echo ${b} `} ${p.map((m) => LETTER[m]).join('')}`));
  }
  if (fewer) problems.push(`${tag}: ${fewer.gaveUp ? 'could not prove it needs' : 'solvable with fewer than'} ${v.echoes} echoes (${say(fewer)})`);
  if (def.tip.length >= 110) problems.push(`${tag}: tip is ${def.tip.length} characters`);
  if (v.w > 15 || v.h > 10) problems.push(`${tag}: map is ${v.w}x${v.h}`);
  if (def.par.turns > def.turns || def.turns > def.par.turns + 3) problems.push(`${tag}: turn limit ${def.turns} is not par ${def.par.turns} + 0..3`);
  console.log(lines.join('\n'));
});

console.log(`\ntotal ${((performance.now() - t0) / 1000).toFixed(1)} s`);
if (problems.length) { console.log(`\nPROBLEMS (${problems.length})\n  ${problems.join('\n  ')}`); process.exit(1); }
console.log('ALL VAULTS OK');
