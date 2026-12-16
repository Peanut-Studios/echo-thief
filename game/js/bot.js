// Playtest bot. Decides one action at a time, the way a player would press keys.
// Used by tests/playtest.mjs (rules in Node) and tests/smoke.mjs (real clicks in a browser).
// No DOM: it only reads a Game (logic.js) and asks the exact solver for a plan.
//
// Strategy: solve the vault once (fewest echoes, then fewest turns). The plan has one move
// list per body: plan[0] the thief, plan[1..] the echoes. Loop e records echo e by playing
// plan[e + 1], then rewinds; once every echo is recorded, the final loop plays plan[0].
// If the game does not match the plan (a human played first, time ran out), it retries the
// loop, or resets the vault when the recorded echoes are wrong.
import { solve } from './solver.js';

const same = (a, b) => a.length === b.length && a.every((m, i) => m === b[i]);

export class Bot {
  constructor({ playing = true } = {}) {
    this.playing = playing; // false = the idle player, who never acts
    this.plans = new Map(); // vault key -> solver plans (solving is the slow part)
  }

  plan(game) {
    const v = game.vault;
    const key = `${game.index}|${v.map.join('/')}`; // the map too, in case a vault is swapped in
    if (!this.plans.has(key)) this.plans.set(key, solve(v)?.plans ?? null);
    return this.plans.get(key);
  }

  // Returns {type: 'move', move}, {type: 'rewind'}, {type: 'retry'}, {type: 'reset'} or null.
  decide(game) {
    if (!this.playing || game.won) return null;
    const plans = this.plan(game);
    if (!plans) return null; // unsolvable: nothing sensible to do
    const k = plans.length - 1; // echoes the plan uses
    const e = game.echoes.length;
    // Recorded echoes must be the plan's echoes, in order (rewind trims trailing waits, so do the solver's plans).
    const echoesOk = e <= k && game.echoes.every((rec, i) => same(rec, plans[i + 1]));
    if (!echoesOk) return { type: 'reset' };
    // This loop's script: the next echo (one 'wait' if it just stands still, since rewind needs an input) or the thief.
    const script = e < k ? (plans[e + 1].length ? plans[e + 1] : ['wait']) : plans[0];
    const t = game.inputs.length;
    if (!same(game.inputs, script.slice(0, t))) return { type: 'retry' }; // off script: start the loop over
    if (t === script.length) return e < k ? { type: 'rewind' } : { type: 'retry' };
    if (game.timeUp) return { type: 'retry' };
    return { type: 'move', move: script[t] };
  }
}
