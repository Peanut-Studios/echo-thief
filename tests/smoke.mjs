// Browser smoke test for Echo Thief: serves the game, lets the playtest bot crack every vault
// through real clicks (and one vault through the real keyboard), fails on any script error,
// and saves screenshots to build/screens/.
// Run: node tests/smoke.mjs [dir]   (dir defaults to game/; verify.sh passes build/web)
// State is only read from window.__pw; every action is a real click or key press.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from '../tools/serve.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const dir = process.argv[2] || 'game';
const OUT = 'build/screens';
const GAP = 30; // ms between clicks, roughly a fast player
fs.mkdirSync(OUT, { recursive: true });

const t0 = Date.now();
const server = await serve(dir);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('requestfailed', (r) => errors.push(`request failed: ${r.url()}`));
page.on('response', (r) => { if (r.status() >= 400) errors.push(`HTTP ${r.status()}: ${r.url()}`); });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };
const shot = (name) => page.screenshot({ path: `${OUT}/${name}.png` });
const wait = (ms) => page.waitForTimeout(ms);

// Read-only views of the game.
const G = () => page.evaluate(() => {
  const s = window.__pw.state;
  const g = s.game;
  return { phase: s.phase, index: g.index, turn: g.turn, turns: g.turns, echoes: g.echoes.length, maxEchoes: g.maxEchoes, won: g.won, timeUp: g.timeUp, loops: g.loops, par: g.vault.par, stars: s.progress.stars.slice() };
});
const moveKeysDisabled = () => page.$$eval('[data-move]', (bs) => bs.length > 0 && bs.every((b) => b.disabled));

const KEY = { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', wait: 'Space' };
const ACT_KEY = { rewind: 'KeyR', retry: 'Backspace' }; // reset has no key: click it

// A real mouse click at the button, without Playwright's wait for a stable layout (the
// pressed-key animation makes that wait slow). A click that lands on the wrong thing
// still fails the run: the vault would not get cracked.
const FAST = { force: true };

// The bot plays the open vault until it is cracked, one real input at a time.
// `onStep` (optional) sees each action and the game right after it.
async function crack(useKeys, onStep) {
  for (let i = 0; i < 300; i++) {
    const { phase, won, a } = await page.evaluate(() => {
      const s = window.__pw.state;
      return { phase: s.phase, won: s.game.won, a: s.game.won ? null : window.__bot.decide(s.game) };
    });
    if (won || phase !== 'play' || !a) break;
    if (a.type === 'move') {
      if (useKeys) await page.keyboard.press(KEY[a.move]);
      else await page.click(`[data-move="${a.move}"]`, FAST);
    } else if (useKeys && ACT_KEY[a.type]) await page.keyboard.press(ACT_KEY[a.type]);
    else await page.click(`#file [data-act="${a.type}"]`, FAST);
    await wait(GAP);
    if (onStep) await onStep(a, await G());
  }
  return G();
}

// Screenshots without the hover tooltip.
async function cleanShot(name) {
  await page.mouse.move(4, 714);
  await wait(60);
  await shot(name);
}

async function waitCracked() {
  await page.waitForSelector('#modal.on .stamp', { timeout: 5000 });
  await wait(700); // let the stamp and stars land
}

try {
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForSelector('body[data-ready="1"]', { timeout: 15000 });
  const N = await page.evaluate(async () => (await import('./js/data.js')).VAULTS.length);
  await page.evaluate(async () => { const m = await import('./js/bot.js'); window.__bot = new m.Bot(); });
  await wait(500);
  await shot('1-title');
  check((await G()).phase === 'title' && await page.isVisible('#modal.on [data-act="play"]'), 'title screen shows with a play button');

  await page.click('[data-act="play"]');
  await page.waitForSelector('#modal.on [data-vault="0"]');
  await wait(400);
  await cleanShot('2-cases');
  check(await page.$$eval('.cases [data-vault]', (b) => b.length) === N, `case select lists all ${N} vaults`);
  check(await page.isDisabled(`[data-vault="${N - 1}"]`), 'later vaults are locked on a fresh save');

  // ---------- vault 1: buttons, time up, then the bot on the keyboard ----------
  await page.click('[data-vault="0"]');
  await page.waitForSelector('#modal.on', { state: 'detached' });
  await wait(300);
  let g = await G();
  check(g.phase === 'play' && g.index === 0 && g.turn === 0, 'clicking case 1 opens vault 1');
  check(await page.isDisabled('#file [data-act="undo"]') && await page.isDisabled('#rewindBtn'), 'undo and rewind are disabled before the first step');

  await page.click('[data-move="right"]'); await wait(GAP);
  await page.click('[data-move="down"]'); await wait(GAP);
  check((await G()).turn === 2, 'move buttons take turns');
  await page.click('#file [data-act="undo"]'); await wait(GAP);
  check((await G()).turn === 1, 'UNDO takes back one step');
  const loopsBefore = (await G()).loops;
  await page.click('#file [data-act="retry"]'); await wait(GAP);
  g = await G();
  check(g.turn === 0 && g.loops === loopsBefore + 1, 'RETRY starts the loop over');

  // Run the clock out by waiting.
  for (let i = 0; i < g.turns; i++) { await page.click('[data-move="wait"]'); await wait(GAP); }
  await wait(250);
  g = await G();
  check(g.timeUp && g.turn === g.turns, `the clock runs out after ${g.turns} turns`);
  check(await moveKeysDisabled(), 'move keys are disabled when time is up');
  check(!(await page.isDisabled('#rewindBtn')) && await page.$eval('#rewindBtn', (b) => b.classList.contains('ready')), 'REWIND is offered when time is up');
  await page.keyboard.press('ArrowRight'); await wait(GAP);
  check((await G()).turn === g.turns, 'arrow keys do nothing once time is up');
  await wait(150);
  await cleanShot('6-timeup');
  check(await page.locator('.toast', { hasText: /time/i }).count() > 0, 'a toast explains what to do when time is up');

  await page.click('#rewindBtn'); await wait(GAP);
  g = await G();
  check(g.echoes === 1 && g.turn === 0 && !g.timeUp, 'REWIND turns the run into an echo');
  check(await page.$$eval('#timeline .tl-row.echo', (r) => r.length) === 1, 'the timeline shows the echo');
  await page.click('#file [data-act="reset"]'); await wait(GAP);
  g = await G();
  check(g.echoes === 0 && g.turn === 0, 'RESET forgets every echo');

  // The bot cracks vault 1 with the real keyboard.
  await page.evaluate(() => document.activeElement?.blur());
  await page.mouse.move(4, 714);
  await wait(2800); // let the reset toast fade before the rewind screenshot
  let rewindShot = false;
  let keyRewinds = 0;
  g = await crack(true, async (a) => {
    if (a.type !== 'rewind') return;
    keyRewinds++;
    if (!rewindShot) { rewindShot = true; await wait(140); await shot('4-rewind'); }
  });
  check(g.won && keyRewinds > 0, 'the bot cracks vault 1 with arrow keys and R');
  await waitCracked();
  await cleanShot('5-cracked');
  check((await G()).stars[0] === 3, 'vault 1 cracked with 3 stars');
  check(await page.isVisible('#modal.on [data-act="next"]'), 'the cracked modal offers NEXT CASE');
  await page.click('#modal.on [data-act="next"]');

  // ---------- every other vault, by clicking ----------
  // The mid-run screenshot: vault 9 (or the first later vault) that uses 2+ echoes.
  const echoesPer = await page.evaluate(async () => (await import('./js/data.js')).VAULTS.map((v) => v.echoes));
  let playShotVault = echoesPer.findIndex((e, i) => i >= 8 && e >= 2);
  if (playShotVault < 0) playShotVault = echoesPer.findIndex((e, i) => i >= 1 && e >= 2);
  let playShot = false;
  for (let i = 1; i < N; i++) {
    await page.waitForSelector('#modal.on', { state: 'detached' });
    g = await G();
    if (g.index !== i || g.phase !== 'play') { check(false, `NEXT CASE opens vault ${i + 1} (got ${g.index + 1}, ${g.phase})`); break; }
    const t1 = Date.now();
    g = await crack(false, async (a, s) => {
      if (playShot || i !== playShotVault || a.type !== 'move') return;
      if (s.echoes === 2 && s.turn === Math.max(2, Math.floor(s.par.turns / 2))) {
        playShot = true;
        await wait(1300); // the REWIND banner fades out
        await cleanShot('3-play');
        await page.setViewportSize({ width: 820, height: 1000 });
        await wait(350);
        await shot('7-narrow');
        const fits = await page.evaluate(() => { const c = document.getElementById('scene').getBoundingClientRect(); return c.width > 300 && c.right <= window.innerWidth + 1; });
        check(fits, 'the board fits a narrow 820px window');
        await page.setViewportSize({ width: 1280, height: 720 });
        await wait(200);
      }
    });
    await waitCracked();
    const s = (await G()).stars[i];
    check(g.won && s === 3, `vault ${i + 1} cracked with ${s} stars (${g.loops} loops, ${((Date.now() - t1) / 1000).toFixed(1)} s)`);
    if (i < N - 1) await page.click('#modal.on [data-act="next"]');
  }
  check(playShot, `mid-run screenshot taken on vault ${playShotVault + 1} with 2 echoes`);

  // ---------- the end ----------
  check(await page.isVisible('#modal.on [data-act="again"]') && await page.locator('#modal.on [data-act="next"]').count() === 0, 'the final cracked modal has no NEXT button');
  g = await G();
  check(g.stars.every((s) => s === 3), `every vault has 3 stars (${g.stars.join('')})`);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('echo-thief.progress') || '{}'));
  check(Array.isArray(saved.stars) && saved.stars.length === N && saved.stars.every((s) => s === 3), 'progress is saved in localStorage');

  await page.reload();
  await page.waitForSelector('body[data-ready="1"]', { timeout: 15000 });
  await page.click('[data-act="play"]');
  await page.waitForSelector('#modal.on [data-vault="0"]');
  await wait(400);
  await cleanShot('8-final');
  const cases = await page.$$eval('.cases [data-vault]', (bs) => bs.map((b) => ({ done: b.classList.contains('done'), on: b.querySelectorAll('.st span:not(.off)').length, disabled: b.disabled })));
  check(cases.length === N && cases.every((c) => c.done && c.on === 3 && !c.disabled), 'after a reload the case select shows 3 stars on every vault');
  check(Number(await page.textContent('#starTotal')) === N * 3, `the top bar counts ${N * 3} stars`);
} catch (e) {
  failures.push(String(e));
  console.log(`FAIL ${e}`);
  await shot('error').catch(() => {});
}
check(errors.length === 0, `no script errors${errors.length ? `: ${errors.join(' | ')}` : ''}`);
await browser.close();
server.close();
console.log(`smoke: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (failures.length) { console.log('SMOKE FAIL'); process.exit(1); }
console.log(`SMOKE PASS (screenshots in ${OUT}/)`);
