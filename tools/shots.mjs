// Dev screenshots: node tools/shots.mjs [vaultIndex] -> build/shots/ (title, cases, play, win, cracked).
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');
fs.mkdirSync('build/shots', { recursive: true });
const server = await serve(new URL('../game', import.meta.url).pathname);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errs = []; p.on('pageerror', e => errs.push(String(e))); p.on('console', m => m.type()==='error' && errs.push(m.text()));
const base = `http://127.0.0.1:${server.address().port}/`;
await p.goto(base); await p.waitForSelector('body[data-ready="1"]'); await p.waitForTimeout(600);
await p.screenshot({ path: 'build/shots/1-title.png' });
await p.click('[data-act="play"]'); await p.waitForTimeout(400);
await p.screenshot({ path: 'build/shots/2-cases.png' });
const v = Number(process.argv[2] || 8);
await p.evaluate((v) => window.__pw.openVault(v), v);
await p.evaluate(async () => { const m = await import('./js/bot.js'); window.__bot = new m.Bot(); });
for (let i = 0; i < 400; i++) {
  const a = await p.evaluate(() => window.__bot.decide(window.__pw.state.game));
  if (!a) break;
  if (a.type === 'move') await p.click(`[data-move="${a.move}"]`); else await p.click(`[data-act="${a.type === 'reset' ? 'reset' : a.type}"]`);
  await p.waitForTimeout(40);
  const g = await p.evaluate(() => ({ e: window.__pw.state.game.echoes.length, t: window.__pw.state.game.turn }));
  if (g.e === 2 && g.t === 5) await p.screenshot({ path: 'build/shots/3-play.png' });
}
await p.waitForTimeout(400); await p.screenshot({ path: 'build/shots/4-win.png' });
await p.waitForTimeout(1600); await p.screenshot({ path: 'build/shots/5-cracked.png' });
console.log('errors', errs);
await b.close(); server.close();
