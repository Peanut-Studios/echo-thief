// Wires the rules (logic.js), the board (scene.js), the page (ui.js) and the sound (audio.js).
import { VAULTS } from './data.js';
import { Game } from './logic.js';
import { Scene, drawFigure } from './scene.js';
import { audio } from './audio.js';
import * as ui from './ui.js';

const { $ } = ui;
const params = new URLSearchParams(location.search);
const SAVE_KEY = 'echo-thief.progress';
const unlockedAll = params.has('all');

const state = {
  phase: 'title', // title | cases | play | won
  game: new Game(0),
  progress: loadProgress(),
};

function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) || '{}');
    return { stars: Array.from({ length: VAULTS.length }, (_, i) => p.stars?.[i] || 0) };
  } catch { return { stars: VAULTS.map(() => 0) }; }
}
function saveProgress() { try { localStorage.setItem(SAVE_KEY, JSON.stringify(state.progress)); } catch { /* private mode */ } }

function render() {
  ui.renderTop(state.game, state.progress);
  ui.renderFile(state.game, state.progress);
}

// ---------- flow ----------
function showTitle() {
  state.phase = 'title';
  ui.modal(ui.titleHtml());
  paintTitleFigures();
}

function showCases() {
  state.phase = 'cases';
  ui.modal(ui.casesHtml(state.progress, unlockedAll));
}

function openVault(i, fresh = true) {
  if (!fresh && state.game.index === i && !state.game.won && state.phase === 'cases') {
    state.phase = 'play'; // resume the vault in progress, echoes and all
    ui.closeModal();
    render();
    return;
  }
  state.game = new Game(i);
  state.phase = 'play';
  ui.closeModal();
  scene.setGame(state.game);
  scene.wipe = 1;
  ui.renderTip(state.game);
  render();
  ui.banner(state.game.vault.name.toUpperCase(), '', `Case ${i + 1}`);
  audio.retry();
  audio.music.setIntensity(0.15 + (i / VAULTS.length) * 0.5);
}

function won() {
  const g = state.game;
  const stars = g.stars();
  const prev = state.progress.stars[g.index] || 0;
  if (stars > prev) { state.progress.stars[g.index] = stars; saveProgress(); }
  state.phase = 'won';
  ui.banner('THE JEWEL', 'red', 'is yours');
  render();
  setTimeout(() => {
    if (state.phase !== 'won' || state.game !== g) return;
    ui.modal(ui.crackedHtml(g, stars, stars > prev && prev > 0, g.index === VAULTS.length - 1));
    setTimeout(() => audio.stamp(), 380);
  }, 1100);
}

// ---------- the player's verbs ----------
function feed(events, gatesBefore) {
  scene.handle(events);
  let steps = 0;
  for (const e of events) {
    if (e.type === 'move' && steps++ < 4) audio.step(e.body > 0);
    else if (e.type === 'bump' && e.body === 0) audio.bump();
    else if (e.type === 'press') audio.press();
    else if (e.type === 'release') audio.release();
  }
  if (gatesBefore) {
    const after = state.game.gateStates();
    if (after.some((o, i) => o && !gatesBefore[i])) audio.gateOpen();
    if (after.some((o, i) => !o && gatesBefore[i])) audio.gateShut();
  }
}

let lastTimeToast = 0;
function act(move) {
  const g = state.game;
  if (state.phase !== 'play') return false;
  const before = g.gateStates();
  if (!g.act(move)) {
    if (g.timeUp && performance.now() - lastTimeToast > 1500) lastTimeToast = performance.now(), ui.toast('Out of time. <b>REWIND</b> to keep this run as an echo, or <b>RETRY</b>.', 'red');
    return false;
  }
  audio.tick();
  feed(g.events, before);
  flashKey(move);
  const late = g.turn / g.turns;
  audio.music.setIntensity(Math.min(1, 0.15 + (g.index / VAULTS.length) * 0.45 + late * 0.4));
  if (g.events.some((e) => e.type === 'win')) { audio.win(); won(); return true; }
  if (g.timeUp) {
    audio.timeup();
    ui.banner("TIME'S UP", 'red', g.canRewind() ? 'Rewind to keep this run as an echo' : 'Retry the loop');
  }
  render();
  return true;
}

function rewind() {
  const g = state.game;
  if (state.phase !== 'play') return false;
  if (!g.canRewind()) {
    ui.toast(g.echoes.length >= g.maxEchoes ? 'No echoes left. <b>RETRY</b> the loop or <b>RESET</b> the vault.' : 'Take at least one step first.', 'red');
    return false;
  }
  g.rewind();
  feed(g.events);
  audio.rewind();
  ui.banner('REWIND', 'red', `Echo ${g.echoes.length} will replay your run`);
  render();
  return true;
}

function simple(kind) {
  const g = state.game;
  if (state.phase !== 'play') return false;
  const ok = kind === 'undo' ? g.undo() : kind === 'retry' ? g.retry() : g.resetVault();
  if (!ok) return false;
  feed(g.events);
  if (kind === 'undo') audio.undo();
  else audio.retry();
  if (kind === 'reset') ui.toast('Vault reset. Every echo is gone.');
  render();
  return true;
}

function flashKey(move) {
  const k = document.querySelector(`[data-move="${move}"]`);
  if (!k) return;
  k.classList.add('hit');
  setTimeout(() => k.classList.remove('hit'), 90);
}

// ---------- input ----------
function firstGesture() { audio.init(); if (audio.isMusicOn()) audio.music.start(); }
document.addEventListener('pointerdown', firstGesture, { once: true });
document.addEventListener('keydown', firstGesture, { once: true });

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-move],[data-act],[data-vault]');
  if (!t || t.disabled) return;
  if (t.dataset.move) { act(t.dataset.move); return; }
  audio.click();
  if (t.dataset.vault !== undefined) { openVault(Number(t.dataset.vault), false); return; }
  const a = t.dataset.act;
  if (a === 'play' || a === 'cases' || a === 'menu') showCases();
  else if (a === 'rewind') rewind();
  else if (a === 'undo' || a === 'retry' || a === 'reset') simple(a);
  else if (a === 'next') openVault(Math.min(VAULTS.length - 1, state.game.index + 1));
  else if (a === 'again') openVault(state.game.index);
  else if (a === 'mute') { audio.setMuted(!audio.isMuted()); renderSoundButtons(); }
  else if (a === 'music') { audio.setMusic(!audio.isMusicOn()); if (audio.isMusicOn()) audio.music.start(); else audio.music.stop(); renderSoundButtons(); }
});
document.addEventListener('mouseover', (ev) => { if (ev.target.closest('.btn,.case,.key')) audio.hover(); });

const KEYS = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'wait', Period: 'wait' };
document.addEventListener('keydown', (ev) => {
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (state.phase === 'play') {
    if (KEYS[ev.code]) { ev.preventDefault(); act(KEYS[ev.code]); }
    else if (ev.code === 'KeyR') rewind();
    else if (ev.code === 'KeyZ') simple('undo');
    else if (ev.code === 'Backspace') { ev.preventDefault(); simple('retry'); }
    else if (ev.code === 'Escape') showCases();
  } else if (state.phase === 'won' && $('modal').classList.contains('on') && (ev.code === 'Enter' || ev.code === 'Space')) {
    ev.preventDefault();
    if (state.game.index < VAULTS.length - 1) openVault(state.game.index + 1); else showCases();
  } else if (state.phase === 'title' && (ev.code === 'Enter' || ev.code === 'Space')) { ev.preventDefault(); showCases(); }
});

function renderSoundButtons() {
  $('muteBtn').classList.toggle('off', audio.isMuted());
  $('musicBtn').classList.toggle('off', !audio.isMusicOn());
}

// Tooltips: any element with data-tip (HTML allowed).
const tip = $('tipBox');
document.addEventListener('mousemove', (ev) => {
  const el = ev.target.closest('[data-tip]');
  if (!el) { tip.classList.remove('on'); return; }
  tip.innerHTML = el.dataset.tip;
  tip.classList.add('on');
  tip.style.left = `${Math.min(window.innerWidth - tip.offsetWidth - 8, ev.clientX + 14)}px`;
  tip.style.top = `${Math.min(window.innerHeight - tip.offsetHeight - 8, ev.clientY + 16)}px`;
});

// ---------- the board ----------
function fit() {
  const narrow = window.innerWidth <= 900;
  const availW = narrow ? window.innerWidth - 40 : window.innerWidth - 44 - 22 - 300 - 16;
  const availH = narrow ? window.innerHeight * 0.6 : window.innerHeight - 56 - 36 - 16;
  const w = Math.max(320, Math.floor(Math.min(availW, (availH * 16) / 9)));
  const h = Math.round((w * 9) / 16);
  scene.resize(w, h);
  $('file').style.maxHeight = narrow ? 'none' : `${window.innerHeight - 56 - 36}px`;
}

function paintTitleFigures() {
  const cv = $('titleFigs');
  if (!cv) return;
  const c = cv.getContext('2d');
  const draw = (t) => {
    if (!cv.isConnected) return;
    c.setTransform(2, 0, 0, 2, 0, 0);
    c.clearRect(0, 0, 360, 150);
    c.fillStyle = 'rgba(60,36,18,.18)';
    c.beginPath(); c.ellipse(180, 142, 150, 6, 0, 0, Math.PI * 2); c.fill();
    drawFigure(c, 90, 142, 140, { echo: true, facing: 1, t, alpha: 0.35 });
    drawFigure(c, 135, 142, 140, { echo: true, facing: 1, t: t + 0.4, alpha: 0.7 });
    drawFigure(c, 200, 142, 150, { facing: 1, t });
    requestAnimationFrame((ms) => draw(ms / 1000));
  };
  draw(0);
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  scene.update(dt);
  scene.draw();
  requestAnimationFrame(frame);
}

await document.fonts.ready;
const scene = new Scene($('scene'));
fit();
window.addEventListener('resize', fit);
scene.setGame(state.game);
ui.renderTip(state.game);
render();
renderSoundButtons();
if (params.has('vault')) openVault(Math.max(0, Math.min(VAULTS.length - 1, Number(params.get('vault')) - 1)));
else showTitle();
requestAnimationFrame(frame);

// Hooks for the browser smoke test (tests/smoke.mjs). Keep these.
window.__pw = { state, act, rewind, simple, openVault, showCases };
document.body.dataset.ready = '1';
