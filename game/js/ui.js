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
  el.innerHTML = `<span class="toast-k">${kind === 'red' ? '!' : '§'}</span><span>${text}</span>`;
  $('toasts').appendChild(el);
  while ($('toasts').children.length > 3) $('toasts').firstElementChild.remove();
  setTimeout(() => el.remove(), 2700);
}

export function banner(text, kind = '', sub = '') {
  const el = $('banner');
  el.className = `banner ${kind}`;
  el.innerHTML = `<span class="b-strip"><span class="b-text">${text}</span>${sub ? `<small>${sub}</small>` : ''}</span>`;
  void el.offsetWidth;
  el.classList.add('show');
}

// Each modal body names its kind (title, cases, cracked) so the page can dress the backdrop.
export function modal(html) {
  const kind = (html.match(/data-kind="([a-z]+)"/) || [])[1] || '';
  $('modalCard').innerHTML = html;
  $('modalCard').dataset.kind = kind;
  $('modal').dataset.kind = kind;
  $('modal').classList.add('on');
  $('modalCard').scrollTop = 0;
}
export function closeModal() { $('modal').classList.remove('on'); }

// ---------- top bar and case file ----------
export function renderTop(game, progress) {
  $('caseNo').textContent = `CASE ${pad2(game.index + 1)} / ${VAULTS.length}`;
  $('caseName').textContent = game.vault.name;
  $('starTotal').textContent = progress.stars.reduce((a, b) => a + b, 0);
  $('starTotal').nextElementSibling.textContent = `/ ${VAULTS.length * 3}`;
}

const digits = (n) => pad2(n).split('').map((d) => `<span class="dg">${d}</span>`).join('');

export function renderFile(game, progress) {
  const v = game.vault;
  const best = progress.stars[game.index] || 0;
  $('fileNo').textContent = pad2(game.index + 1);
  $('fileName').textContent = v.name;
  $('fileStars').innerHTML = best
    ? `<span class="rstamp"><span class="rs-stars">${'★'.repeat(best)}<span class="off">${'★'.repeat(3 - best)}</span></span><span class="rs-word">CRACKED</span></span>`
    : '<span class="rstamp open"><span class="rs-word">OPEN</span><span class="rs-sub">unsolved</span></span>';
  $('turnNow').innerHTML = digits(game.turn);
  $('turnMax').textContent = pad2(v.turns);
  const leftTurns = Math.max(0, v.turns - game.turn);
  $('turnsLeft').textContent = game.won ? 'cracked' : leftTurns ? `${leftTurns} left` : 'time up';
  const late = game.turn >= v.turns - 2 && !game.won;
  const clock = $('turnNow').closest('.clock');
  clock.classList.toggle('late', late);
  clock.classList.toggle('up', !!game.timeUp && !game.won);
  let ticks = '';
  for (let t = 0; t < v.turns; t++) ticks += `<i class="${t < game.turn ? 'done' : ''} ${t >= v.turns - 2 ? 'late' : ''}"></i>`;
  $('ticks').innerHTML = ticks;

  // the timeline: a film strip, one row per body, one frame per turn, a red playhead on the current turn
  const live = !game.won && !game.timeUp;
  const row = (name, cls, moves) => {
    let cells = '';
    for (let t = 0; t < v.turns; t++) {
      const m = moves?.[t];
      const c = [];
      if (m) c.push(m === 'wait' ? 'w' : `m d-${m}`);
      else if (moves && cls === 'echo') c.push('end');
      if (t === game.turn && live) c.push('now');
      if (cls === 'echo' && t < game.turn) c.push('past');
      cells += `<i class="${c.join(' ')}"></i>`;
    }
    return `<div class="tl-row ${cls}"><span class="tl-name">${name}</span><div class="tl-cells">${cells}</div></div>`;
  };
  let ruler = '';
  for (let t = 0; t < v.turns; t++) ruler += `<i class="${t === game.turn && live ? 'now' : ''}">${(t + 1) % 5 === 0 || t === 0 ? t + 1 : ''}</i>`;
  let h = `<div class="tl-ruler"><span class="tl-name">TURN</span><div class="tl-cells">${ruler}</div></div>`;
  for (let e = 0; e < v.echoes; e++) {
    h += e < game.echoes.length ? row(`ECHO ${e + 1}`, 'echo', game.echoes[e]) : row(`ECHO ${e + 1}`, 'empty', null);
  }
  h += row('YOU', 'live', game.inputs);
  if (live) h += '<div class="playhead" aria-hidden="true"></div>';
  const tl = $('timeline');
  tl.className = `timeline rows-${v.echoes + 1}`;
  tl.style.setProperty('--n', v.turns);
  tl.style.setProperty('--t', game.turn);
  tl.style.setProperty('--rows', v.echoes + 1);
  tl.innerHTML = h;

  const left = v.echoes - game.echoes.length;
  const rb = $('rewindBtn');
  rb.disabled = !game.canRewind();
  rb.classList.toggle('ready', game.timeUp && game.canRewind());
  $('echoLeft').textContent = left ? `${left} ECHO${left > 1 ? 'ES' : ''} LEFT` : 'NO ECHOES LEFT';
  document.querySelector('[data-act="undo"]').disabled = !game.inputs.length || game.won;
  document.querySelector('[data-act="retry"]').disabled = game.won || (!game.inputs.length);
  document.querySelector('[data-act="reset"]').disabled = game.won || (!game.echoes.length && !game.inputs.length);
  document.querySelectorAll('[data-move]').forEach((b) => { b.disabled = game.won || game.timeUp; });
  let pips = '';
  for (let e = 0; e < v.echoes; e++) pips += `<i class="${e < game.echoes.length ? 'on' : ''}"></i>`;
  $('loopTag').innerHTML = `<b>LOOP ${game.echoes.length + 1}</b><span class="pips">${pips}</span><span>${game.echoes.length}/${v.echoes} ECHOES</span>`;
}

export function renderTip(game) {
  $('tip').textContent = game.vault.tip;
  const keys = new Set();
  for (const g of game.vault.gates) keys.add(`${g.inverse ? 's' : 'd'}`);
  const item = (svg, name, tip) => `<span data-tip="${tip}">${svg}<em>${name}</em></span>`;
  let h = item(svgPlate('a'), 'plate', 'Plate: opens its matching door while anyone stands on it.');
  if (keys.has('d')) h += item(svgDoor(), 'door', 'Door: open only while its plate is held. It never closes on someone in it.');
  if (keys.has('s')) h += item(svgShutter(), 'shutter', 'Striped shutter: slams shut while its plate is held.');
  h += item(svgEcho(), 'echo', 'Echo: a past run of yours, replaying every step.');
  h += item(svgGem(), 'jewel', 'The jewel: reach it before the clock runs out.');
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
  return `<div class="poster" data-kind="title">
    <div class="slash" aria-hidden="true"></div>
    <div class="poster-top"><span>A TIME-LOOP HEIST</span><span class="dot">●</span><span>FIFTEEN VAULTS</span><span class="dot">●</span><span>ONE THIEF, MANY TIMES</span></div>
    <div class="poster-main">
      <div class="poster-art">
        <div class="spot" aria-hidden="true"></div>
        <canvas class="title-figs" id="titleFigs" width="720" height="300"></canvas>
        <div class="caption">fig. 1: the suspect. And the suspect. And the suspect.</div>
      </div>
      <h1 class="logo"><span class="l1">ECHO</span><span class="l2"><i>/</i>THIEF</span></h1>
    </div>
    <p class="tagline">Every vault takes more than one pair of hands. Luckily, you have all the time in the world.</p>
    <div class="how">
      <div><b><em>01</em>CASE IT</b>Walk the vault. Plates open doors while someone stands on them, and slam striped shutters.</div>
      <div><b><em>02</em>REWIND</b>Your run becomes an <u>echo</u>. Next loop it replays every step beside you.</div>
      <div><b><em>03</em>CRACK IT</b>Work with your past selves to reach the jewel before the clock runs out.</div>
    </div>
    <div class="row cta"><button class="btn red big" data-act="play">OPEN THE CASE FILES</button><span class="press">or press <kbd>Enter</kbd></span></div>
  </div>`;
}

export function casesHtml(progress, unlockedAll) {
  let h = '';
  VAULTS.forEach((v, i) => {
    const st = progress.stars[i] || 0;
    const open = unlockedAll || i === 0 || (progress.stars[i - 1] || 0) > 0 || st > 0;
    const next = open && !st && (i === 0 || (progress.stars[i - 1] || 0) > 0);
    const cls = ['case', st ? 'done' : '', next ? 'next' : '', open ? '' : 'locked', st === 3 ? 'perfect' : ''].join(' ');
    h += `<button class="${cls}" data-vault="${i}" ${open ? '' : 'disabled'} style="--r:${((i * 37) % 7) - 3}">
      <span class="tab"><b class="n">${pad2(i + 1)}</b></span>
      <span class="body">
        <span class="nm">${v.name}</span>
        <span class="st">${starsHtml(st).replace(/ style="[^"]*"/g, '')}</span>
        <span class="eco">${'<i></i>'.repeat(v.echoes)}<em>${v.echoes} ECHO${v.echoes > 1 ? 'ES' : ''}</em></span>
      </span>
      ${st ? '<span class="closed">CLOSED</span>' : ''}
      ${next ? '<span class="next-flag">NEXT</span>' : ''}
      ${open ? '' : '<span class="seal" aria-hidden="true"><span>SEALED</span></span>'}
    </button>`;
  });
  const total = progress.stars.reduce((a, b) => a + b, 0);
  const max = VAULTS.length * 3;
  const closed = progress.stars.filter((s) => s > 0).length;
  return `<div class="desk" data-kind="cases">
    <div class="desk-h">
      <div><div class="kicker">THE CASE FILES</div><h2>PICK A VAULT</h2></div>
      <div class="desk-stats">
        <div><b>${closed}<span>/${VAULTS.length}</span></b>cases closed</div>
        <div><b class="red">★ ${total}<span>/${max}</span></b>stars</div>
      </div>
    </div>
    <div class="desk-bar"><i style="width:${(total / max) * 100}%"></i></div>
    <div class="cases">${h}</div>
    <div class="desk-foot"><span><i class="eco-i"></i> echoes the vault needs</span><span>★ crack it · ★ par echoes · ★ par turns</span><span>crack a case to unseal the next</span></div>
  </div>`;
}

export function crackedHtml(game, stars, isNewBest, last) {
  const p = game.vault.par;
  const echoOk = game.echoes.length <= p.echoes;
  const turnOk = echoOk && game.turn <= p.turns;
  const line = (label, val, par, ok) => `<div class="ledger-row ${ok ? 'ok' : ''}"><span class="lbl">${label}</span><span class="dots"></span><b>${val}</b><span class="par">${par}</span></div>`;
  return `<div class="report" data-kind="cracked">
    <div class="stamp">CRACKED</div>
    <div class="report-h"><span class="kicker">CASE ${pad2(game.index + 1)} / ${VAULTS.length} · CLOSED</span>${isNewBest ? '<span class="best">NEW BEST</span>' : ''}</div>
    <h2>${game.vault.name.toUpperCase()}</h2>
    <div class="stars-big">${starsHtml(stars)}</div>
    <div class="ledger">
      ${line('Echoes used', game.echoes.length, `par ${p.echoes}`, echoOk)}
      ${line('Final run', `${game.turn} turns`, `par ${p.turns}`, turnOk)}
      ${line('Loops tried', game.loops, '', false)}
    </div>
    ${stars < 3 ? `<div class="par-note">${!echoOk ? `Par is ${p.echoes} echo${p.echoes > 1 ? 'es' : ''}.` : `Par is ${p.turns} turns on the final run.`} Replay it for the third star.</div>` : '<div class="par-note good">A clean job. Par echoes, par turns.</div>'}
    ${last ? '<p class="finale"><b>Every case is closed.</b> The city sleeps a little less soundly.</p>' : ''}
    <div class="row">
      <button class="btn" data-act="again">REPLAY</button>
      <button class="btn" data-act="cases">CASE FILES</button>
      ${last ? '' : '<button class="btn red big" data-act="next">NEXT CASE <kbd>Enter</kbd></button>'}
    </div>
  </div>`;
}
