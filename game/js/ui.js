// The page around the board: the case file panel, modals, toasts, tooltips.
// Builds HTML from the game state. No game rules here.
import { VAULTS } from './data.js';
import { SYMBOLS } from './scene.js';

export const $ = (id) => document.getElementById(id);
const ARROW = { up: '↑', down: '↓', left: '←', right: '→', wait: '·' };
const pad2 = (n) => String(n).padStart(2, '0');

export function starsHtml(n, max = 3) {
  let h = '';
  for (let i = 0; i < max; i++) h += `<span class="${i < n ? '' : 'off'}" style="animation-delay:${0.45 + i * 0.12}s">★</span>`;
  return h;
}

export function toast(text, kind = '') {
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.innerHTML = text;
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), 2700);
}

export function banner(text, kind = '', sub = '') {
  const el = $('banner');
  el.className = `banner ${kind}`;
  el.innerHTML = `${text}${sub ? `<small>${sub}</small>` : ''}`;
  void el.offsetWidth;
  el.classList.add('show');
}

export function modal(html) { $('modalCard').innerHTML = html; $('modal').classList.add('on'); }
export function closeModal() { $('modal').classList.remove('on'); }

// ---------- top bar and case file ----------
export function renderTop(game, progress) {
  $('caseNo').textContent = `CASE ${pad2(game.index + 1)} / ${VAULTS.length}`;
  $('caseName').textContent = game.vault.name;
  $('starTotal').textContent = progress.stars.reduce((a, b) => a + b, 0);
  $('starTotal').nextElementSibling.textContent = `/ ${VAULTS.length * 3}`;
}

export function renderFile(game, progress) {
  const v = game.vault;
  const best = progress.stars[game.index] || 0;
  $('fileStars').innerHTML = best ? '★'.repeat(best) : '';
  $('turnNow').textContent = pad2(game.turn);
  $('turnMax').textContent = pad2(v.turns);
  const late = game.turn >= v.turns - 2 && !game.won;
  $('turnNow').closest('.clock').classList.toggle('late', late);
  let ticks = '';
  for (let t = 0; t < v.turns; t++) ticks += `<i class="${t < game.turn ? 'done' : ''} ${t >= v.turns - 2 ? 'late' : ''}"></i>`;
  $('ticks').innerHTML = ticks;

  // the timeline: one row per body, one cell per turn
  const row = (name, cls, moves) => {
    let cells = '';
    for (let t = 0; t < v.turns; t++) {
      const m = moves?.[t];
      const now = t === game.turn && !game.won && !game.timeUp ? 'now' : '';
      const past = cls !== 'live' && t < game.turn ? 'past' : '';
      cells += `<i class="${m && m !== 'wait' ? 'm' : ''} ${now} ${past}">${m ? ARROW[m] : ''}</i>`;
    }
    return `<div class="tl-row ${cls}"><span class="tl-name">${name}</span><div class="tl-cells">${cells}</div></div>`;
  };
  let h = '';
  for (let e = 0; e < v.echoes; e++) {
    h += e < game.echoes.length ? row(`ECHO ${e + 1}`, 'echo', game.echoes[e]) : row(`ECHO ${e + 1}`, 'empty', null);
  }
  h += row('YOU', 'live', game.inputs);
  $('timeline').innerHTML = h;

  const left = v.echoes - game.echoes.length;
  const rb = $('rewindBtn');
  rb.disabled = !game.canRewind();
  rb.classList.toggle('ready', game.timeUp && game.canRewind());
  $('echoLeft').textContent = left ? `${left} ECHO${left > 1 ? 'ES' : ''} LEFT` : 'NO ECHOES LEFT';
  document.querySelector('[data-act="undo"]').disabled = !game.inputs.length || game.won;
  document.querySelector('[data-act="retry"]').disabled = game.won || (!game.inputs.length);
  document.querySelector('[data-act="reset"]').disabled = game.won || (!game.echoes.length && !game.inputs.length);
  document.querySelectorAll('[data-move]').forEach((b) => { b.disabled = game.won || game.timeUp; });
  $('loopTag').textContent = `LOOP ${game.echoes.length + 1} · ${game.echoes.length}/${v.echoes} ECHOES`;
}

export function renderTip(game) {
  $('tip').textContent = game.vault.tip;
  const keys = new Set();
  for (const g of game.vault.gates) keys.add(`${g.inverse ? 's' : 'd'}`);
  let h = `<span>${svgPlate('a')} plate</span>`;
  if (keys.has('d')) h += `<span>${svgDoor()} door: opens while held</span>`;
  if (keys.has('s')) h += `<span>${svgShutter()} shutter: shuts while held</span>`;
  h += `<span>${svgEcho()} echo</span><span>${svgGem()} the jewel</span>`;
  $('legend').innerHTML = h;
}

// ---------- tiny legend icons ----------
const ICON = (inner) => `<svg viewBox="0 0 20 20">${inner}</svg>`;
function symbolSvg(key, x, y, r, fill) {
  const s = SYMBOLS[key];
  if (s === 'circle') return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  if (s === 'triangle') return `<path d="M${x} ${y - r * 1.1}L${x + r} ${y + r * 0.75}H${x - r}Z" fill="${fill}"/>`;
  return `<rect x="${x - r * 0.85}" y="${y - r * 0.85}" width="${r * 1.7}" height="${r * 1.7}" fill="${fill}"/>`;
}
export const svgPlate = (k) => ICON(`<circle cx="10" cy="10" r="8" fill="#d7263d"/>${symbolSvg(k, 10, 10, 3.2, '#efe4cc')}`);
export const svgDoor = () => ICON('<rect x="2" y="2" width="16" height="16" fill="#cbb994"/><rect x="4" y="2" width="2.4" height="16" fill="#121014"/><rect x="8.8" y="2" width="2.4" height="16" fill="#121014"/><rect x="13.6" y="2" width="2.4" height="16" fill="#121014"/>');
export const svgShutter = () => ICON('<rect x="2" y="2" width="16" height="16" fill="#121014"/><path d="M2 8L8 2M2 14L14 2M6 18L18 6M12 18L18 12" stroke="#d7263d" stroke-width="2"/>');
export const svgGem = () => ICON('<path d="M3 8L6 4H14L17 8L10 17Z" fill="#d7263d"/><path d="M6 4H14L12 8H8Z" fill="#f0596b"/>');
export const svgEcho = () => ICON('<circle cx="10" cy="5" r="2.6" fill="none" stroke="#d7263d" stroke-width="1.5"/><path d="M5 18L6 9H14L15 18Z" fill="rgba(215,38,61,.45)" stroke="#d7263d" stroke-width="1.5"/>');

// ---------- modals ----------
export function titleHtml() {
  return `<div class="kicker">A TIME-LOOP HEIST</div>
    <canvas class="title-figs" id="titleFigs" width="720" height="300" style="width:360px;height:150px"></canvas>
    <h1>ECHO<i>/</i>THIEF</h1>
    <p>Every vault takes more than one pair of hands. Luckily, you have all the time in the world.</p>
    <div class="how">
      <div><b>1. CASE IT</b>Walk the vault. Plates open doors while someone stands on them, and slam striped shutters.</div>
      <div><b>2. REWIND</b>Your run becomes an <em>echo</em>. Next loop it replays every step beside you.</div>
      <div><b>3. CRACK IT</b>Work with your past selves to reach the jewel before the clock runs out.</div>
    </div>
    <div class="row"><button class="btn red big" data-act="play">OPEN THE CASE FILES</button></div>`;
}

export function casesHtml(progress, unlockedAll) {
  let h = '';
  VAULTS.forEach((v, i) => {
    const st = progress.stars[i] || 0;
    const open = unlockedAll || i === 0 || (progress.stars[i - 1] || 0) > 0 || st > 0;
    const next = open && !st && (i === 0 || (progress.stars[i - 1] || 0) > 0);
    h += `<button class="case ${st ? 'done' : ''} ${next ? 'next' : ''}" data-vault="${i}" ${open ? '' : 'disabled'}>
      <div class="n">${pad2(i + 1)}</div><div class="nm">${v.name}</div>
      <div class="st">${starsHtml(st).replace(/ style="[^"]*"/g, '')}</div><div class="eco">${'◆'.repeat(v.echoes)}</div></button>`;
  });
  const total = progress.stars.reduce((a, b) => a + b, 0);
  return `<div class="kicker">THE CASE FILES</div><h2>PICK A VAULT</h2>
    <p>${total} of ${VAULTS.length * 3} stars. Red diamonds show how many echoes a vault needs.</p>
    <div class="cases">${h}</div>`;
}

export function crackedHtml(game, stars, isNewBest, last) {
  const p = game.vault.par;
  const echoOk = game.echoes.length <= p.echoes;
  const turnOk = echoOk && game.turn <= p.turns;
  return `<div class="stamp">CRACKED</div>
    <div class="kicker">CASE ${pad2(game.index + 1)} CLOSED</div>
    <h2>${game.vault.name.toUpperCase()}</h2>
    <div class="stars-big">${starsHtml(stars)}</div>
    ${isNewBest ? '<div class="par-note">New best for this case.</div>' : ''}
    <div class="stats">
      <div>ECHOES<b class="${echoOk ? 'good' : ''}">${game.echoes.length}</b>par ${p.echoes}</div>
      <div>FINAL RUN<b class="${turnOk ? 'good' : ''}">${game.turn} turns</b>par ${p.turns}</div>
      <div>LOOPS TRIED<b>${game.loops}</b>&nbsp;</div>
    </div>
    ${stars < 3 ? `<div class="par-note">${!echoOk ? `Par is ${p.echoes} echo${p.echoes > 1 ? 'es' : ''}.` : `Par is ${p.turns} turns on the final run.`} Try again for 3 stars.</div>` : ''}
    ${last ? '<p><b>Every case is closed.</b> The city sleeps a little less soundly.</p>' : ''}
    <div class="row">
      <button class="btn" data-act="again">REPLAY</button>
      <button class="btn" data-act="cases">CASE FILES</button>
      ${last ? '' : '<button class="btn red big" data-act="next">NEXT CASE</button>'}
    </div>`;
}
