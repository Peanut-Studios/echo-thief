// Renders the itch.io cover (630x500) from tools/cover.html to itch/cover.png.
// Run after art changes: node tools/cover.mjs
// Trying other shots: node tools/cover.mjs "v=11&t=5" build/cover-try.png
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { serve } from './serve.mjs';

const query = process.argv[2] || '';
const out = process.argv[3] || 'itch/cover.png';
const { chromium } = createRequire(import.meta.url)('playwright');
const server = await serve('.');
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 630, height: 500 } });
page.on('pageerror', (e) => { console.error(e); process.exitCode = 1; });
page.on('console', (m) => { if (m.type() === 'error') { console.error(m.text()); process.exitCode = 1; } });
await page.goto(`http://127.0.0.1:${server.address().port}/tools/cover.html${query ? `?${query}` : ''}`);
await page.waitForSelector('body[data-ready="1"]', { timeout: 15000 });
fs.mkdirSync(path.dirname(out), { recursive: true });
await page.screenshot({ path: out });
await browser.close();
server.close();
console.log(`saved ${out} (630x500)`);
