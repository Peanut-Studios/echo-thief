// The board: ink-noir paper cut, drawn in code at full resolution.
//
// Layers, back to front: a rainy cut-paper skyline at night, an oxblood mat card,
// the cream floor sheet (torn edges, blind-slat lamp light, long hard wall shadows),
// thick black wall card, then everything that moves. One key light from the upper left:
// every shadow falls down and to the right.
// It only draws. main.js hands it the game and its events.
import { THEME } from './data.js';
import { MOVES, heldKeys, isWall } from './logic.js';
import { makeRng } from './rng.js';

const T = THEME;
const TAU = Math.PI * 2;
const SHADOW = [0.95, 0.55]; // shadow offset per unit of height (down and to the right)
const WALL_H = 1.1; // wall height in tiles, for its cast shadow
const GLIDE = 0.13; // seconds to glide one cell
const STREAK = 0.55; // seconds for a figure to streak back on rewind
const INTRO = 0.9; // seconds for a vault to be laid down
const FIG = 0.92; // figure height, in tiles
const SHADE_A = 0.3; // strength of cast shadows on paper

// The three plate symbols, cut out of the red. Exported for the interface legend.
export const SYMBOLS = { a: 'circle', b: 'triangle', c: 'square' };

function symbolPath(c, key, x, y, r) {
  c.beginPath();
  const s = SYMBOLS[key];
  if (s === 'circle') c.arc(x, y, r, 0, TAU);
  else if (s === 'triangle') { c.moveTo(x, y - r * 1.1); c.lineTo(x + r * 1.05, y + r * 0.75); c.lineTo(x - r * 1.05, y + r * 0.75); c.closePath(); }
  else c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const easeOut = (t) => 1 - (1 - t) ** 3;
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const rgba = (hex, a) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
};

function makeCanvas(w, h) {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w));
  cv.height = Math.max(1, Math.round(h));
  return cv;
}

// ---------- cut-paper geometry ----------

// Outline loops of a set of grid cells, clockwise on screen (solid on the right).
function traceLoops(w, h, solid) {
  const edges = new Map();
  const add = (x1, y1, x2, y2) => {
    const k = `${x1},${y1}`;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push([x2, y2]);
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!solid(x, y)) continue;
      if (!solid(x, y - 1)) add(x, y, x + 1, y);
      if (!solid(x + 1, y)) add(x + 1, y, x + 1, y + 1);
      if (!solid(x, y + 1)) add(x + 1, y + 1, x, y + 1);
      if (!solid(x - 1, y)) add(x, y + 1, x, y);
    }
  }
  const loops = [];
  for (const [k, list] of edges) {
    while (list.length) {
      const [sx, sy] = k.split(',').map(Number);
      let [nx, ny] = list.shift();
      let dx = nx - sx; let dy = ny - sy;
      const pts = [[sx, sy]];
      let guard = 0;
      while (!(nx === sx && ny === sy) && guard++ < 100000) {
        pts.push([nx, ny]);
        const out = edges.get(`${nx},${ny}`);
        if (!out || !out.length) break;
        let best = 0;
        if (out.length > 1) {
          // at a pinch, turn right: keeps diagonal neighbours as separate loops
          const rank = ([ex, ey]) => { const cr = dx * (ey - ny) - dy * (ex - nx); return cr > 0 ? 0 : cr === 0 ? 1 : 2; };
          out.forEach((e, i) => { if (rank(e) < rank(out[best])) best = i; });
        }
        const [ex, ey] = out.splice(best, 1)[0];
        dx = ex - nx; dy = ey - ny; nx = ex; ny = ey;
      }
      const simple = pts.filter((b, i) => {
        const a = pts[(i - 1 + pts.length) % pts.length];
        const c = pts[(i + 1) % pts.length];
        return (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0;
      });
      if (simple.length >= 3) loops.push(simple);
    }
  }
  return loops;
}

// Push a rectilinear loop outward by m (cell units).
function offsetLoop(pts, m) {
  const n = pts.length;
  const nrm = (a, b) => { const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
  return pts.map((q, i) => {
    const n1 = nrm(pts[(i - 1 + n) % n], q);
    const n2 = nrm(q, pts[(i + 1) % n]);
    return [q[0] + m * (n1[0] + n2[0]), q[1] + m * (n1[1] + n2[1])];
  });
}

// A slow wobble for torn edges: a few sines with random phases.
function wobble(rng, scale) {
  const ph = [0, 1, 2, 3].map(() => rng.next() * TAU);
  return (u) => Math.sin(u * 0.045 / scale + ph[0]) * 0.45 + Math.sin(u * 0.11 / scale + ph[1]) * 0.3 + Math.sin(u * 0.29 / scale + ph[2]) * 0.17 + Math.sin(u * 0.83 / scale + ph[3]) * 0.08;
}

// Resample a px loop into a hand-torn (or knife-cut) edge: low wobble plus high jag.
function deckle(pts, { step, amp, jag, rng, scale = 1, bias = 0 }) {
  const wob = wobble(rng, scale);
  const out = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]; const b = pts[(i + 1) % pts.length];
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    const nx = dy / len; const ny = -dx / len;
    const k = Math.max(1, Math.round(len / step));
    for (let j = 0; j < k; j++) {
      const u = j / k;
      const d = bias + wob(dist + u * len) * amp + (rng.next() - 0.5) * jag;
      out.push([a[0] + dx * u + nx * d, a[1] + dy * u + ny * d]);
    }
    dist += len;
  }
  return out;
}

function pathOf(loops) {
  const p = new Path2D();
  for (const l of loops) {
    l.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
    p.closePath();
  }
  return p;
}

// ---------- the thief: a cut-paper silhouette, built in tile units ----------
// Origin at the feet, facing +x, y up is negative. All subpaths wind clockwise so they union.

function headXf(c, p) {
  c.translate(0.015, -0.765 + p.slump * 0.05 - p.br * 0.006);
  c.rotate(0.07 + p.slump * 0.4 - p.raise * 0.22);
}

function bodyPath(c, p) {
  const sh = -0.665 - p.br * 0.01 + p.slump * 0.035;
  const hem = -0.17;
  const sw = p.move * 0.06 + Math.sin(p.t * 5.3) * 0.008;
  // legs and shoes, swinging from the hip
  for (const L of [-1, 1]) {
    c.save();
    c.translate(L * 0.045, -0.3);
    c.rotate(p.walk * 0.55 * L);
    c.rect(-0.036, 0, 0.072, 0.27);
    c.rect(-0.045, 0.255, 0.13, 0.045);
    c.restore();
  }
  // arms: tucked in the coat, or raised high with the jewel
  if (p.raise > 0) {
    for (const L of [-1, 1]) {
      c.save();
      c.translate(L * 0.1, sh + 0.06);
      c.rotate(-L * (Math.PI - 0.2) * p.raise);
      c.rect(-0.034, 0, 0.068, 0.33);
      c.restore();
    }
  }
  // trench coat: popped collar, belted waist, hem trailing when moving
  c.moveTo(-0.1, sh);
  c.lineTo(-0.118, sh - 0.075);
  c.lineTo(-0.055, sh - 0.03);
  c.lineTo(0.025, sh - 0.03);
  c.lineTo(0.095, sh - 0.072);
  c.lineTo(0.13, sh + 0.02);
  c.quadraticCurveTo(0.172, sh + 0.12, 0.128, -0.45);
  c.lineTo(0.178 - sw * 0.4, hem - 0.012);
  c.lineTo(0.03, hem + 0.004);
  c.lineTo(-0.205 - sw, hem + 0.012 - sw * 0.3);
  c.lineTo(-0.134, -0.45);
  c.quadraticCurveTo(-0.178, sh + 0.1, -0.14, sh + 0.02);
  c.closePath();
  // belt tail
  c.save();
  c.translate(-0.13, -0.45);
  c.rotate(0.25 + p.move * 0.5 + Math.sin(p.t * 6) * 0.05);
  c.rect(-0.018, 0, 0.036, 0.11);
  c.restore();
  // head, nose and fedora
  c.save();
  headXf(c, p);
  c.moveTo(0.074, 0);
  c.arc(0, 0, 0.074, 0, TAU);
  c.moveTo(0.058, -0.015); c.lineTo(0.098, 0.012); c.lineTo(0.06, 0.03); c.closePath();
  c.moveTo(-0.175, -0.045);
  c.quadraticCurveTo(0.02, -0.098, 0.22, -0.056);
  c.quadraticCurveTo(0.24, -0.034, 0.203, -0.03);
  c.quadraticCurveTo(0.02, -0.062, -0.175, -0.026);
  c.closePath();
  c.moveTo(-0.112, -0.055);
  c.lineTo(-0.096, -0.168);
  c.quadraticCurveTo(-0.045, -0.198, 0.0, -0.174);
  c.quadraticCurveTo(0.055, -0.203, 0.11, -0.17);
  c.lineTo(0.122, -0.06);
  c.closePath();
  c.restore();
}

// The red scarf: a band at the neck, its tail streaming behind (drooping when still).
function scarfPath(c, p) {
  const sh = -0.665 - p.br * 0.01 + p.slump * 0.035;
  const L = 0.17 + p.move * 0.13;
  const w1 = Math.sin(p.t * 8) * 0.025 * (0.4 + p.move);
  const w2 = Math.sin(p.t * 8 + 1.3) * 0.035 * (0.4 + p.move);
  const end = sh + 0.06 + (1 - p.move) * 0.13 + w2;
  c.moveTo(-0.115, sh - 0.012);
  c.lineTo(0.125, sh - 0.012);
  c.lineTo(0.13, sh + 0.05);
  c.lineTo(-0.07, sh + 0.052);
  c.quadraticCurveTo(-0.07 - L * 0.5, sh + 0.05 + w1, -0.07 - L, end);
  c.lineTo(-0.1 - L, end - 0.055);
  c.quadraticCurveTo(-0.09 - L * 0.45, sh - 0.01 + w1, -0.115, sh - 0.012);
  c.closePath();
}

const IDLE = { face: 1, walk: 0, move: 0, br: 0, slump: 0, raise: 0, t: 0, sx: 1, sy: 1, lean: 0 };
const patterns = new WeakMap();

function halftoneFor(c) {
  if (patterns.has(c)) return patterns.get(c);
  const cv = makeCanvas(6, 6);
  const h = cv.getContext('2d');
  h.fillStyle = T.red2;
  h.beginPath(); h.arc(1.5, 1.5, 1.25, 0, TAU); h.arc(4.5, 4.5, 1.25, 0, TAU); h.fill();
  const pat = c.createPattern(cv, 'repeat');
  patterns.set(c, pat);
  return pat;
}

// Paint one figure. kind: 'thief' | 'echo' | 'ghost' | 'shadow'.
function paintFigure(c, x, y, size, p, kind, alpha = 1, color) {
  const xf = (dx = 0, dy = 0) => {
    c.translate(x + dx, y + dy);
    c.rotate(p.lean);
    c.scale(size * p.face * p.sx, size * p.sy);
  };
  c.save();
  c.lineJoin = 'round';
  if (kind === 'shadow' || kind === 'ghost') {
    c.globalAlpha = alpha;
    xf();
    c.beginPath(); bodyPath(c, p); if (kind === 'ghost') scarfPath(c, p);
    c.fillStyle = color;
    c.fill();
    c.restore();
    return;
  }
  const m0 = c.getTransform();
  if (kind === 'thief') {
    c.globalAlpha = alpha;
    // the cut-out sits a hair above the floor
    c.save(); xf(size * 0.035, size * 0.03); c.beginPath(); bodyPath(c, p); c.fillStyle = 'rgba(30,14,6,0.3)'; c.fill(); c.restore();
    xf();
    // a thin cream margin, as if cut out with scissors
    c.beginPath(); bodyPath(c, p); scarfPath(c, p);
    c.lineWidth = 0.062; c.strokeStyle = T.paper; c.stroke();
    c.beginPath(); bodyPath(c, p);
    c.fillStyle = T.ink; c.fill();
    c.beginPath(); scarfPath(c, p);
    c.fillStyle = T.red; c.fill();
    // the eye glint under the brim
    c.save(); headXf(c, p); c.fillStyle = T.paper; c.fillRect(0.022, -0.022, 0.042, 0.014); c.restore();
  } else {
    // echo: a translucent red cut-out, halftone printed, perforated outline
    c.globalAlpha = alpha * 0.42;
    xf();
    c.beginPath(); bodyPath(c, p);
    c.fillStyle = T.red; c.fill();
    c.save();
    c.clip();
    c.setTransform(m0);
    c.globalAlpha = alpha * 0.55;
    c.fillStyle = halftoneFor(c);
    c.fillRect(x - size * 0.6, y - size * 1.25, size * 1.2, size * 1.35);
    c.restore();
    c.globalAlpha = alpha;
    c.setLineDash([0.045, 0.03]);
    c.lineWidth = 0.03; c.strokeStyle = T.red; c.stroke();
    c.setLineDash([]);
    c.beginPath(); scarfPath(c, p);
    c.globalAlpha = alpha * 0.85; c.fillStyle = T.paper; c.fill();
    c.lineWidth = 0.018; c.strokeStyle = T.red2; c.stroke();
  }
  c.restore();
}

// A faceted cut-paper jewel centred at x, y.
function paintJewel(c, x, y, r) {
  const top = y - r * 0.55; const mid = y - r * 0.08; const bot = y + r * 0.95;
  c.save();
  c.lineJoin = 'round';
  c.beginPath(); c.moveTo(x - r, mid); c.lineTo(x - r * 0.55, top); c.lineTo(x + r * 0.55, top); c.lineTo(x + r, mid); c.lineTo(x, bot); c.closePath();
  c.lineWidth = Math.max(1.5, r * 0.22); c.strokeStyle = T.paper; c.stroke();
  c.fillStyle = T.red; c.fill();
  c.fillStyle = T.red3;
  c.beginPath(); c.moveTo(x - r * 0.55, top); c.lineTo(x + r * 0.55, top); c.lineTo(x + r * 0.32, mid); c.lineTo(x - r * 0.32, mid); c.closePath(); c.fill();
  c.fillStyle = '#b81d33';
  c.beginPath(); c.moveTo(x - r, mid); c.lineTo(x - r * 0.32, mid); c.lineTo(x, bot); c.closePath(); c.fill();
  c.fillStyle = T.red2;
  c.beginPath(); c.moveTo(x + r * 0.32, mid); c.lineTo(x + r, mid); c.lineTo(x, bot); c.closePath(); c.fill();
  c.beginPath(); c.moveTo(x + r * 0.55, top); c.lineTo(x + r, mid); c.lineTo(x + r * 0.32, mid); c.closePath(); c.fill();
  // a cream cut-out sliver of reflected light
  c.fillStyle = 'rgba(255,246,228,0.9)';
  c.beginPath(); c.moveTo(x - r * 0.42, top + r * 0.1); c.lineTo(x - r * 0.2, top + r * 0.1); c.lineTo(x - r * 0.5, mid - r * 0.02); c.lineTo(x - r * 0.72, mid - r * 0.02); c.closePath(); c.fill();
  c.restore();
}

function paintStar(c, x, y, r, a) {
  c.save();
  c.globalAlpha = a;
  c.fillStyle = '#fff6e4';
  c.beginPath();
  c.moveTo(x, y - r); c.lineTo(x + r * 0.18, y - r * 0.18); c.lineTo(x + r, y); c.lineTo(x + r * 0.18, y + r * 0.18);
  c.lineTo(x, y + r); c.lineTo(x - r * 0.18, y + r * 0.18); c.lineTo(x - r, y); c.lineTo(x - r * 0.18, y - r * 0.18);
  c.closePath(); c.fill();
  c.restore();
}

export class Scene {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.t = 0;
    this.game = null;
    this.particles = [];
    this.shake = 0;
    this.wipe = 0; // rewind effect, 1 -> 0
    this.flash = 0;
    this.intro = 0; // vault being laid down, 1 -> 0
    this.alarm = 0; // time's up flash, 1 -> 0
    this.winT = -1;
    this.dpr = 1;
    this.cssW = 960; this.cssH = 540;
    this.bodies = [];
    this.press = {};
    this.lift = new Map();
    this.gateAnim = [];
    this.signals = [];
    this.glints = [];
    this.glintClock = 0;
    this.kx = 0; this.ky = 0;
    this.paperTex = this.makeFibres(220, 'rgba(96,64,30,', 0.05, 0.12, 520);
    this.inkTex = this.makeFibres(200, 'rgba(240,226,200,', 0.025, 0.06, 260);
    this.grain = [0, 1, 2, 3].map(() => this.ctx.createPattern(this.makeGrain(), 'repeat'));
    this.scan = this.ctx.createPattern(this.makeScan(), 'repeat');
    const rng = makeRng(77);
    this.drops = Array.from({ length: 170 }, () => ({ x: rng.next(), y: rng.next(), sp: 0.9 + rng.next() * 0.8, len: 0.5 + rng.next(), far: rng.next() < 0.55 }));
    this.tear = Array.from({ length: 400 }, () => rng.next());
    this.motes = Array.from({ length: 14 }, () => ({ u: rng.next(), v: rng.next() - 0.5, ph: rng.next() * TAU, sp: 0.02 + rng.next() * 0.04 }));
  }

  resize(cssW, cssH, dpr = window.devicePixelRatio || 1) {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    this.cv.style.width = `${cssW}px`;
    this.cv.style.height = `${cssH}px`;
    this.buildBackdrop();
    this.fxBuf = makeCanvas(this.cv.width, this.cv.height);
    if (this.game) this.layout();
  }

  // A new vault: work out the tile size, paint the static layers, lay the vault down.
  setGame(game) {
    this.game = game;
    this.vaultIndex = game.index;
    this.layout();
    this.snap();
    this.press = {};
    this.particles = [];
    this.signals = [];
    this.glints = [];
    this.winT = -1;
    this.alarm = 0;
    this.intro = 1;
    this.syncGates(true);
    this.syncPlates(true);
  }

  layout() {
    const v = this.game.vault;
    const pad = 1.0;
    this.s = Math.max(8, Math.floor(Math.min(this.cssW / (v.w + pad * 2), this.cssH / (v.h + pad * 2.1))));
    this.ox = Math.round((this.cssW - v.w * this.s) / 2);
    this.oy = Math.round((this.cssH - v.h * this.s) / 2 + this.s * 0.08);
    if (!this.sky) this.buildBackdrop();
    this.gateGeo = v.gates.map((gate) => this.gateGeometry(gate));
    this.paintBoard();
  }

  cx(cell) { return this.ox + ((cell % this.game.vault.w) + 0.5) * this.s; }
  cy(cell) { return this.oy + (Math.floor(cell / this.game.vault.w) + 0.5) * this.s; }

  newBody(cell, i, from) {
    const x = this.cx(cell); const y = this.cy(cell);
    return { cell, x, y, fx: from ? from.x : x, fy: from ? from.y : y, t: from ? 0 : 1, dur: STREAK, rew: !!from, facing: from ? from.facing : 1, face: from ? from.face : 1, step: 0, bump: 0, bdx: 0, bdy: 0, land: 0, fan: from ? from.fan : 0, ghosts: [], ghostClock: 0, pop: from ? 0 : 1, echo: i > 0 };
  }

  // Display positions jump to the game's positions.
  snap() {
    this.bodies = this.game.pos.map((p, i) => ({ ...this.newBody(p, i), pop: 0 }));
  }

  syncGates(instant) {
    const open = this.game.gateStates();
    this.gateAnim = this.game.vault.gates.map((gate, i) => {
      const prev = this.gateAnim[i];
      const u = open[i] ? 0 : 1;
      return instant || !prev ? { u, v: 0 } : prev;
    });
  }

  syncPlates(instant) {
    const v = this.game.vault;
    const held = heldKeys(v, this.game.pos);
    for (const [k, cells] of Object.entries(v.plates)) {
      for (const p of cells) {
        const target = held.has(k) ? 0 : 1;
        if (instant || !this.lift.has(p)) this.lift.set(p, { u: target, v: 0 });
      }
    }
  }

  handle(events) {
    const g = this.game;
    for (const e of events) {
      const b = this.bodies?.[e.body];
      if (e.type === 'move' && b) {
        b.fx = b.x; b.fy = b.y; b.cell = e.to; b.t = 0; b.dur = GLIDE; b.rew = false;
        const dx = this.cx(e.to) - this.cx(e.from);
        if (dx) b.facing = Math.sign(dx);
        b.step += 1;
        this.dust(this.cx(e.from), this.cy(e.from) + this.s * 0.38, e.body > 0 ? T.red : T.paper3, 5);
      } else if (e.type === 'bump' && b) {
        const [dx, dy] = MOVES[e.move];
        b.bump = 1; b.bdx = dx; b.bdy = dy;
        if (dx) b.facing = Math.sign(dx);
        if (e.body === 0) this.shake = Math.max(this.shake, 3.5);
        this.dust(b.x + dx * this.s * 0.4, b.y + this.s * 0.2 + dy * this.s * 0.35, e.body > 0 ? T.red : T.ink3, 4);
      } else if (e.type === 'press') {
        this.press[e.key] = 1;
        const plates = g.vault.plates[e.key] || [];
        for (const p of plates) {
          this.burst(this.cx(p), this.cy(p), 10, [T.red, T.ink, T.paper], 0.55);
          g.vault.gates.forEach((gate, i) => {
            if (gate.key !== e.key) return;
            const bd = this.gateGeo[i].badge;
            this.signals.push({ x1: this.cx(p), y1: this.cy(p), x2: bd.x, y2: bd.y, t: 0 });
          });
        }
      } else if (e.type === 'release') {
        for (const p of g.vault.plates[e.key] || []) this.dust(this.cx(p), this.cy(p), T.red2, 4);
      } else if (e.type === 'win') {
        const gem = g.vault.gem;
        this.winT = 0;
        this.burst(this.cx(gem), this.cy(gem) - this.s * 0.4, 90, [T.red, T.paper, T.ink, T.red2, T.paper], 1.5);
        this.flash = 1;
        this.shake = 7;
      } else if (e.type === 'timeup') {
        this.alarm = 1;
        this.shake = 5;
      } else if (e.type === 'rewind' || e.type === 'retry' || e.type === 'reset') {
        this.wipe = 1;
        this.streakBack(e.type);
        this.syncGates(true);
        this.syncPlates(true);
        this.winT = -1;
      } else if (e.type === 'undo') {
        // glide everyone back to where the shorter loop leaves them
        if (this.bodies.length !== g.pos.length) this.snap();
        g.pos.forEach((p, i) => {
          const bb = this.bodies[i];
          if (bb.cell === p) return;
          bb.fx = bb.x; bb.fy = bb.y; bb.cell = p; bb.t = 0; bb.dur = GLIDE * 1.3; bb.rew = true;
        });
      }
    }
  }

  // Rewind: everyone streaks back to the start. Your run becomes the newest echo.
  streakBack(type) {
    const g = this.game;
    const old = this.bodies;
    const start = g.vault.start;
    const out = [];
    g.pos.forEach((p, i) => {
      let from = old[i];
      if (type === 'rewind') from = i === 0 ? null : i === g.pos.length - 1 ? old[0] : old[i];
      const b = this.newBody(p, i, from);
      if (from && from.cell === start && Math.hypot(from.x - b.x, from.y - b.y) < 1) { b.t = 1; b.rew = false; }
      out.push(b);
    });
    if (type === 'reset') {
      for (const b of old.slice(1)) this.dust(b.x, b.y, T.red, 12);
    }
    this.bodies = out;
  }

  dust(x, y, color, n = 5) {
    for (let i = 0; i < n; i++) {
      this.particles.push({ kind: 'dust', x: x + (Math.random() - 0.5) * this.s * 0.3, y, vx: (Math.random() - 0.5) * 40, vy: -10 - Math.random() * 18, life: 0.35 + Math.random() * 0.25, max: 0.6, size: this.s * (0.04 + Math.random() * 0.05), color, rot: 0, vr: 0, g: 30 });
    }
  }

  // Paper confetti: little rotating, flipping cut-outs.
  burst(x, y, n, colors, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (60 + Math.random() * 190) * power;
      this.particles.push({ kind: 'conf', shape: i % 3, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 110 * power, life: 1 + Math.random() * 1.4, max: 2.2, size: this.s * (0.07 + Math.random() * 0.08), color: colors[i % colors.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 12, flip: Math.random() * 6, fs: 6 + Math.random() * 8, seed: Math.random() * 10, g: 320 });
    }
  }

  update(dt) {
    this.t += dt;
    const g = this.game;
    if (!g) return;
    if (this.bodies.length !== g.pos.length) this.snap();
    const s = this.s;
    if (this.intro > 0) { this.intro = Math.max(0, this.intro - dt / INTRO); this.wipe = 0; }
    // bodies: glide, streak, land, flip, fan out when sharing a cell
    const groups = new Map();
    g.pos.forEach((p, i) => { if (!groups.has(p)) groups.set(p, []); groups.get(p).push(i); });
    for (const [, ids] of groups) {
      ids.forEach((id, j) => {
        const b = this.bodies[id];
        const target = ids.length > 1 ? (j - (ids.length - 1) / 2) * s * 0.19 : 0;
        b.fan += (target - b.fan) * Math.min(1, dt * 12);
      });
    }
    this.bodies.forEach((b, i) => {
      const was = b.t;
      b.t = Math.min(1, b.t + dt / b.dur);
      const e = b.rew ? easeInOut(b.t) : easeOut(b.t);
      b.x = b.fx + (this.cx(b.cell) - b.fx) * e;
      b.y = b.fy + (this.cy(b.cell) - b.fy) * e;
      if (was < 1 && b.t >= 1) { b.land = 1; if (b.rew) b.rew = false; }
      b.bump = Math.max(0, b.bump - dt * 6);
      b.land = Math.max(0, b.land - dt * 6);
      b.pop = Math.max(0, b.pop - dt * 3);
      b.face += (b.facing - b.face) * Math.min(1, dt * 16);
      if (Math.abs(b.facing - b.face) < 0.01) b.face = b.facing;
      // red after-images for echoes (and for everyone while streaking back)
      if ((i > 0 || b.rew) && b.t < 1) {
        b.ghostClock -= dt;
        if (b.ghostClock <= 0) {
          b.ghostClock = b.rew ? 0.018 : 0.028;
          b.ghosts.push({ x: b.x + b.fan, y: b.y, face: b.face, walk: Math.sin(b.t * Math.PI) * (b.step % 2 ? 1 : -1), life: b.rew ? 0.22 : 0.3, max: b.rew ? 0.22 : 0.3 });
        }
      }
      for (const gh of b.ghosts) gh.life -= dt;
      b.ghosts = b.ghosts.filter((gh) => gh.life > 0);
    });
    // gates: doors slide, shutters fall and bounce
    const open = g.gateStates();
    this.gateAnim.forEach((a, i) => {
      const goal = open[i] ? 0 : 1;
      const gate = g.vault.gates[i];
      if (gate.inverse && goal === 1) {
        a.v += 46 * dt;
        a.u += a.v * dt;
        if (a.u >= 1) {
          if (a.v > 2.5) {
            this.shake = Math.max(this.shake, Math.min(3, a.v * 0.35));
            const geo = this.gateGeo[i];
            this.dust(geo.x + s / 2, geo.y + s * (geo.horiz ? 1 : 0.5), T.ink3, 4);
          }
          a.u = 1; a.v = a.v > 2.5 ? -a.v * 0.32 : 0;
        }
      } else {
        const k = Math.min(1, dt * (gate.inverse ? 14 : 10));
        a.u += (goal - a.u) * k;
        a.v = 0;
        if (Math.abs(goal - a.u) < 0.002) a.u = goal;
      }
    });
    // plates: a spring, so they thunk down and pop back up
    const held = heldKeys(g.vault, g.pos);
    for (const [k, cells] of Object.entries(g.vault.plates)) {
      for (const p of cells) {
        const L = this.lift.get(p) || { u: 1, v: 0 };
        const goal = held.has(k) ? 0 : 1;
        L.v += ((goal - L.u) * 520 - L.v * 26) * dt;
        L.u += L.v * dt;
        this.lift.set(p, L);
      }
    }
    for (const k of Object.keys(this.press)) this.press[k] = Math.max(0, this.press[k] - dt * 2.5);
    for (const sg of this.signals) sg.t += dt / 0.7;
    this.signals = this.signals.filter((sg) => sg.t < 1);
    this.shake = Math.max(0, this.shake - dt * 22);
    this.wipe = Math.max(0, this.wipe - dt * 1.25);
    this.flash = Math.max(0, this.flash - dt * 2.2);
    this.alarm = Math.max(0, this.alarm - dt * 1.4);
    if (this.winT >= 0) {
      const before = this.winT;
      this.winT += dt;
      if (before < 0.35 && this.winT >= 0.35) {
        // a second wave of confetti drifts down over the whole board
        for (let i = 0; i < 70; i++) {
          const x = this.ox + Math.random() * g.vault.w * s;
          this.particles.push({ kind: 'conf', shape: i % 3, x, y: this.oy - s * (0.5 + Math.random() * 2), vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 80, life: 2 + Math.random() * 1.5, max: 3.5, size: s * (0.07 + Math.random() * 0.08), color: [T.red, T.paper, T.ink, T.red][i % 4], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 8, flip: Math.random() * 6, fs: 5 + Math.random() * 6, seed: Math.random() * 10, g: 160 });
        }
      }
    }
    if (!g.won) {
      this.glintClock -= dt;
      if (this.glintClock <= 0) {
        this.glintClock = 0.35 + Math.random() * 0.6;
        this.glints.push({ dx: (Math.random() - 0.5) * 0.36, dy: (Math.random() - 0.7) * 0.3, life: 0.55, max: 0.55 });
      }
    }
    for (const gl of this.glints) gl.life -= dt;
    this.glints = this.glints.filter((gl) => gl.life > 0);
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vy += p.g * dt;
      p.rot += p.vr * dt;
      if (p.kind === 'conf') {
        p.vx *= 0.97 ** (dt * 60);
        p.vy = Math.min(p.vy, 130);
        p.vx += Math.sin(this.t * 4 + p.seed) * 40 * dt;
        p.flip += p.fs * dt;
      } else p.vx *= 0.94 ** (dt * 60);
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // ---------- static layers ----------

  layer() {
    const cv = makeCanvas(this.cv.width, this.cv.height);
    const c = cv.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    return { cv, c };
  }

  makeFibres(size, color, a0, a1, n) {
    const cv = makeCanvas(size, size);
    const c = cv.getContext('2d');
    const rng = makeRng(size * 13 + n);
    for (let i = 0; i < n; i++) {
      const x = rng.next() * size; const y = rng.next() * size;
      c.strokeStyle = `${color}${a0 + rng.next() * (a1 - a0)})`;
      c.lineWidth = 0.4 + rng.next() * 0.7;
      const a = rng.next() * Math.PI; const l = 2 + rng.next() * 10;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (rng.next() - 0.5) * 4, y + Math.sin(a) * l * 0.5 + (rng.next() - 0.5) * 4, x + Math.cos(a) * l, y + Math.sin(a) * l);
      c.stroke();
    }
    for (let i = 0; i < n; i++) {
      c.fillStyle = `${color}${(a0 + rng.next() * (a1 - a0)) * 0.8})`;
      c.fillRect(rng.next() * size, rng.next() * size, 1, 1);
    }
    return this.ctx.createPattern(cv, 'repeat');
  }

  makeGrain() {
    const cv = makeCanvas(192, 192);
    const c = cv.getContext('2d');
    const img = c.createImageData(192, 192);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() < 0.5 ? 0 : 255;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v;
      img.data[i + 3] = Math.random() * 30;
    }
    c.putImageData(img, 0, 0);
    return cv;
  }

  makeScan() {
    const cv = makeCanvas(4, 4);
    const c = cv.getContext('2d');
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.fillRect(0, 0, 4, 2);
    return cv;
  }

  // The night outside the vault: sky, moon, light shafts, a three-layer cut-paper skyline.
  buildBackdrop() {
    const W = this.cssW; const H = this.cssH;
    const rng = makeRng(4242);
    const sky = this.layer();
    let c = sky.c;
    const gr = c.createLinearGradient(0, 0, 0, H);
    gr.addColorStop(0, T.night[0]); gr.addColorStop(0.6, T.night[1]); gr.addColorStop(1, T.night[2]);
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
    // moon, upper left, where the key light comes from
    const mx = W * 0.075; const my = H * 0.2; const mr = H * 0.085;
    const halo = c.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 4);
    halo.addColorStop(0, 'rgba(239,228,204,0.07)'); halo.addColorStop(1, 'rgba(239,228,204,0)');
    c.fillStyle = halo; c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.beginPath(); c.arc(mx + 4, my + 5, mr, 0, TAU); c.fill();
    c.fillStyle = '#4a4239';
    c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.fill();
    c.fillStyle = '#3c352f';
    for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(mx + (rng.next() - 0.5) * mr * 1.1, my + (rng.next() - 0.5) * mr * 1.1, mr * (0.08 + rng.next() * 0.15), 0, TAU); c.fill(); }
    // light shafts from the upper left, as if through blinds
    c.save();
    c.translate(mx, my);
    c.rotate(Math.atan2(SHADOW[1], SHADOW[0]));
    for (let i = 0; i < 9; i++) {
      const y0 = -H * 0.5 + i * H * 0.13;
      const sh = c.createLinearGradient(0, 0, W * 1.2, 0);
      sh.addColorStop(0, 'rgba(255,245,223,0.035)'); sh.addColorStop(1, 'rgba(255,245,223,0)');
      c.fillStyle = sh;
      c.fillRect(0, y0, W * 1.3, H * 0.055);
    }
    c.restore();
    // far skyline
    this.skyline(c, rng, { base: H, minH: 0.3, maxH: 0.56, minW: 0.05, maxW: 0.1, color: T.city[0], lit: 0.05, win: 'rgba(233,207,152,0.10)', rim: '#252027' });
    const haze = c.createLinearGradient(0, H * 0.5, 0, H);
    haze.addColorStop(0, 'rgba(60,24,32,0)'); haze.addColorStop(1, 'rgba(60,24,32,0.22)');
    c.fillStyle = haze; c.fillRect(0, H * 0.5, W, H * 0.5);
    this.sky = sky.cv;
    // nearer skyline layers sit in front of the searchlights
    const city = this.layer();
    c = city.c;
    this.skyline(c, rng, { base: H, minH: 0.18, maxH: 0.4, minW: 0.06, maxW: 0.12, color: T.city[1], lit: 0.12, win: 'rgba(233,207,152,0.16)', rim: '#2a2428', shadow: true });
    this.skyline(c, rng, { base: H, minH: 0.07, maxH: 0.2, minW: 0.08, maxW: 0.16, color: T.city[2], lit: 0.06, win: 'rgba(215,38,61,0.35)', rim: '#221d21', shadow: true, towers: true });
    this.city = city.cv;
    // vignette and the red alarm edge
    const vg = this.layer();
    c = vg.c;
    const R = Math.hypot(W, H) / 2;
    let rad = c.createRadialGradient(W / 2, H / 2, R * 0.45, W / 2, H / 2, R);
    rad.addColorStop(0, 'rgba(0,0,0,0)'); rad.addColorStop(0.7, 'rgba(6,3,4,0.32)'); rad.addColorStop(1, 'rgba(6,3,4,0.72)');
    c.fillStyle = rad; c.fillRect(0, 0, W, H);
    this.vignette = vg.cv;
    const al = this.layer();
    c = al.c;
    rad = c.createRadialGradient(W / 2, H / 2, R * 0.5, W / 2, H / 2, R);
    rad.addColorStop(0, 'rgba(160,12,30,0)'); rad.addColorStop(1, 'rgba(190,18,40,0.75)');
    c.fillStyle = rad; c.fillRect(0, 0, W, H);
    this.alarmEdge = al.cv;
  }

  skyline(c, rng, o) {
    const W = this.cssW; const H = this.cssH;
    const shapes = new Path2D();
    const wins = [];
    let x = -rng.next() * W * 0.05;
    while (x < W) {
      const w = W * (o.minW + rng.next() * (o.maxW - o.minW));
      const h = H * (o.minH + rng.next() * (o.maxH - o.minH));
      const top = o.base - h;
      shapes.rect(x, top, w, h + 2);
      // art deco setbacks and spires
      const kind = rng.next();
      if (kind < 0.35) { shapes.rect(x + w * 0.15, top - h * 0.08, w * 0.7, h * 0.08 + 1); shapes.rect(x + w * 0.3, top - h * 0.15, w * 0.4, h * 0.07 + 1); }
      else if (kind < 0.55) { shapes.moveTo(x + w * 0.42, top); shapes.lineTo(x + w * 0.5, top - h * 0.28); shapes.lineTo(x + w * 0.58, top); shapes.closePath(); }
      else if (kind < 0.7 && o.towers) {
        // a water tower on stilts
        const tx = x + w * 0.6; const tw = w * 0.22;
        shapes.rect(tx, top - tw * 1.5, tw, tw * 0.9);
        shapes.moveTo(tx - tw * 0.1, top - tw * 1.5); shapes.lineTo(tx + tw * 0.5, top - tw * 1.95); shapes.lineTo(tx + tw * 1.1, top - tw * 1.5); shapes.closePath();
        shapes.rect(tx + tw * 0.1, top - tw * 0.6, tw * 0.08, tw * 0.6);
        shapes.rect(tx + tw * 0.82, top - tw * 0.6, tw * 0.08, tw * 0.6);
      } else if (kind < 0.8) { shapes.rect(x + w * 0.7, top - h * 0.2, 1.5, h * 0.2); }
      const cols = Math.max(2, Math.floor(w / 9));
      const rows = Math.floor(h / 12);
      for (let r = 1; r < rows; r++) {
        for (let k = 0; k < cols; k++) {
          if (rng.next() < o.lit) wins.push([x + (k + 0.5) * (w / cols) - 1.5, top + r * 12, 3, 5]);
        }
      }
      x += w + (rng.next() < 0.3 ? W * 0.01 : -1);
    }
    if (o.shadow) {
      c.save(); c.translate(6, 4); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill(shapes); c.restore();
    }
    c.fillStyle = o.color;
    c.fill(shapes);
    // a rim of moonlight on the edges facing up and left
    c.save();
    c.clip(shapes);
    c.translate(1.2, 1.2);
    c.globalCompositeOperation = 'destination-over';
    c.restore();
    c.save();
    c.strokeStyle = o.rim; c.lineWidth = 1;
    c.translate(0.5, 0.5);
    c.stroke(shapes);
    c.restore();
    c.fillStyle = o.color;
    c.save(); c.translate(1, 1); c.fill(shapes); c.restore();
    c.fillStyle = o.win;
    for (const [wx, wy, ww, wh] of wins) c.fillRect(wx, wy, ww, wh);
  }

  // Where each gate's bars come from and where its badge hangs.
  gateGeometry(gate) {
    const v = this.game.vault;
    const s = this.s;
    const gx = gate.cell % v.w; const gy = Math.floor(gate.cell / v.w);
    const wall = (x, y) => x < 0 || y < 0 || x >= v.w || y >= v.h || isWall(v, y * v.w + x);
    const horiz = !wall(gx - 1, gy) || !wall(gx + 1, gy); // you walk through it left-right
    const vert = !wall(gx, gy - 1) || !wall(gx, gy + 1);
    const passH = horiz && !(vert && !horiz);
    let from;
    if (passH) from = wall(gx, gy - 1) ? 'top' : wall(gx, gy + 1) ? 'bottom' : 'none';
    else from = wall(gx - 1, gy) ? 'left' : wall(gx + 1, gy) ? 'right' : 'none';
    const cand = passH ? [[0, -1], [0, 1], [-1, 0], [1, 0]] : [[-1, 0], [1, 0], [0, -1], [0, 1]];
    let badge = { x: this.ox + (gx + 0.5) * s, y: this.oy + (gy + 0.5) * s, onWall: false };
    for (const [dx, dy] of cand) {
      if (wall(gx + dx, gy + dy) && gx + dx >= 0 && gy + dy >= 0 && gx + dx < v.w && gy + dy < v.h) {
        badge = { x: this.ox + (gx + 0.5 + dx * 0.78) * s, y: this.oy + (gy + 0.5 + dy * 0.78) * s, onWall: true, dx, dy };
        break;
      }
    }
    return { x: this.ox + gx * s, y: this.oy + gy * s, horiz: passH, from, badge };
  }

  // The vault itself: mat card, floor sheet, wall card. Rebuilt on resize and vault change.
  paintBoard() {
    const v = this.game.vault;
    const s = this.s;
    const W = this.cssW; const H = this.cssH;
    const rng = makeRng(1000 + this.game.index * 77);
    const floor = (x, y) => x >= 0 && y >= 0 && x < v.w && y < v.h && !isWall(v, y * v.w + x);
    // solid = floor plus every wall touching it, with enclosed pockets filled in
    const solidA = new Uint8Array(v.w * v.h);
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        let near = false;
        for (let j = -1; j <= 1 && !near; j++) for (let i = -1; i <= 1; i++) if (floor(x + i, y + j)) { near = true; break; }
        solidA[y * v.w + x] = near ? 1 : 0;
      }
    }
    const reach = new Uint8Array(v.w * v.h);
    const stack = [];
    for (let x = 0; x < v.w; x++) { stack.push([x, 0], [x, v.h - 1]); }
    for (let y = 0; y < v.h; y++) { stack.push([0, y], [v.w - 1, y]); }
    while (stack.length) {
      const [x, y] = stack.pop();
      if (x < 0 || y < 0 || x >= v.w || y >= v.h) continue;
      const i = y * v.w + x;
      if (reach[i] || solidA[i]) continue;
      reach[i] = 1;
      stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
    }
    const solid = (x, y) => x >= 0 && y >= 0 && x < v.w && y < v.h && (solidA[y * v.w + x] || !reach[y * v.w + x]);
    const wallCell = (x, y) => solid(x, y) && !floor(x, y);
    const toPx = (l) => l.map(([x, y]) => [this.ox + x * s, this.oy + y * s]);
    const solidLoops = traceLoops(v.w, v.h, solid);
    const wallLoops = traceLoops(v.w, v.h, wallCell);
    const sc = Math.max(0.6, s / 48);

    const mkPath = (m, o) => pathOf(solidLoops.map((l) => deckle(toPx(offsetLoop(l, m)), { rng, scale: sc, ...o })));
    const matPath = mkPath(0.52, { step: 3, amp: s * 0.07, jag: 2.2 });
    const matCore = mkPath(0.52, { step: 3, amp: s * 0.07, jag: 3, bias: 1.6 });
    const sheetPath = mkPath(0.24, { step: 2.5, amp: s * 0.05, jag: 1.8 });
    const sheetCore = mkPath(0.24, { step: 2.5, amp: s * 0.05, jag: 2.6, bias: 1.4 });
    const wallPath = pathOf(wallLoops.map((l) => deckle(toPx(l), { step: s / 3, amp: 0.45, jag: 0.5, rng, scale: sc })));
    this.sheetPath = sheetPath;
    const bx = this.ox; const by = this.oy; const bw = v.w * s; const bh = v.h * s;
    const ccx = bx + bw / 2; const ccy = by + bh / 2;
    const blur = (px) => `blur(${(px * this.dpr).toFixed(1)}px)`;

    // --- the oxblood mat, a little askew ---
    const mat = this.layer();
    let c = mat.c;
    c.translate(ccx, ccy); c.rotate(-0.009); c.translate(-ccx, -ccy);
    c.save(); c.filter = blur(Math.max(5, s * 0.22)); c.fillStyle = 'rgba(0,0,0,0.85)'; c.translate(s * 0.2, s * 0.3); c.fill(matPath); c.restore();
    c.fillStyle = T.matEdge; c.fill(matCore);
    c.fillStyle = T.mat; c.fill(matPath);
    c.save(); c.clip(matPath);
    c.fillStyle = this.inkTex; c.globalAlpha = 0.9; c.fillRect(0, 0, W, H);
    const mg = c.createLinearGradient(bx, by, bx + bw, by + bh);
    mg.addColorStop(0, 'rgba(255,220,200,0.06)'); mg.addColorStop(1, 'rgba(0,0,0,0.25)');
    c.globalAlpha = 1; c.fillStyle = mg; c.fillRect(0, 0, W, H);
    c.restore();
    this.matL = mat.cv;

    // --- shadow mask: every wall cell extruded along the light ---
    const shm = this.layer();
    const L = WALL_H * s;
    shm.c.fillStyle = '#000';
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (wallCell(x, y)) this.extrude(shm.c, bx + x * s, by + y * s, s, s, L);
    shm.c.globalCompositeOperation = 'source-in';
    shm.c.fillStyle = T.shade; shm.c.fillRect(0, 0, W, H);

    // --- blind-slat lamp light, perpendicular to the light ---
    const bands = this.layer();
    c = bands.c;
    c.save();
    c.translate(ccx, ccy);
    c.rotate(Math.atan2(SHADOW[1], SHADOW[0]));
    c.filter = blur(Math.max(1, s * 0.03));
    c.fillStyle = T.light;
    const period = s * 0.78;
    const D = Math.hypot(W, H);
    for (let k = -D; k < D; k += period) c.fillRect(k, -D, period * 0.46, 2 * D);
    c.restore();
    c.globalCompositeOperation = 'destination-in';
    const lm = c.createRadialGradient(ccx - bw * 0.12, ccy - bh * 0.15, 0, ccx - bw * 0.12, ccy - bh * 0.15, Math.max(bw, bh) * 0.75);
    lm.addColorStop(0, 'rgba(0,0,0,1)'); lm.addColorStop(0.55, 'rgba(0,0,0,0.75)'); lm.addColorStop(1, 'rgba(0,0,0,0.12)');
    c.fillStyle = lm; c.fillRect(0, 0, W, H);
    const bandsRaw = this.layer();
    bandsRaw.c.setTransform(1, 0, 0, 1, 0, 0); bandsRaw.c.drawImage(bands.cv, 0, 0);
    c.globalCompositeOperation = 'destination-out';
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(shm.cv, 0, 0);

    // --- the cream floor sheet ---
    const sheet = this.layer();
    c = sheet.c;
    c.save(); c.filter = blur(Math.max(2, s * 0.07)); c.fillStyle = 'rgba(14,2,6,0.75)'; c.translate(s * 0.07, s * 0.11); c.fill(sheetPath); c.restore();
    c.fillStyle = T.paperEdge; c.fill(sheetCore);
    c.fillStyle = T.paper2; c.fill(sheetPath);
    c.save();
    c.clip(sheetPath);
    // the rooms are a fresher cut of paper than the margin
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (!floor(x, y)) continue;
        const px = bx + x * s; const py = by + y * s;
        c.fillStyle = T.paper; c.fillRect(px - 0.5, py - 0.5, s + 1, s + 1);
        c.fillStyle = `rgba(120,86,46,${0.015 + rng.next() * 0.045})`; c.fillRect(px, py, s, s);
      }
    }
    c.fillStyle = this.paperTex; c.fillRect(0, 0, W, H);
    // floor seams: pressed grooves, dark on the top-left, catching light on the bottom-right
    c.lineWidth = 1;
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (!floor(x, y)) continue;
        const px = bx + x * s; const py = by + y * s;
        c.strokeStyle = 'rgba(86,60,30,0.2)';
        c.beginPath(); c.moveTo(px + 0.5, py + s); c.lineTo(px + 0.5, py + 0.5); c.lineTo(px + s, py + 0.5); c.stroke();
        c.strokeStyle = 'rgba(255,250,238,0.45)';
        c.beginPath(); c.moveTo(px + 1.5, py + s - 0.5); c.lineTo(px + s - 0.5, py + s - 0.5); c.lineTo(px + s - 0.5, py + 1.5); c.stroke();
      }
    }
    // the room lamp: a warm pool, falling off to the corners
    const pool = c.createRadialGradient(ccx - bw * 0.15, ccy - bh * 0.2, 0, ccx, ccy, Math.max(bw, bh) * 0.8);
    pool.addColorStop(0, 'rgba(255,248,230,0.22)'); pool.addColorStop(0.6, 'rgba(255,248,230,0)'); pool.addColorStop(1, 'rgba(60,32,12,0.22)');
    c.fillStyle = pool; c.fillRect(0, 0, W, H);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 0.5; c.drawImage(bands.cv, 0, 0);
    c.globalAlpha = SHADE_A; c.drawImage(shm.cv, 0, 0);
    c.globalAlpha = 1;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // contact shadow where the wall card meets the paper
    c.save(); c.filter = blur(Math.max(1.5, s * 0.05)); c.fillStyle = 'rgba(40,20,8,0.45)'; c.translate(s * 0.03, s * 0.045); c.fill(wallPath); c.restore();
    // start mark: a chalk ring with four ticks
    const sx = this.cx(v.start); const sy = this.cy(v.start);
    c.strokeStyle = 'rgba(18,16,20,0.32)';
    c.lineWidth = Math.max(1.2, s * 0.03);
    c.setLineDash([s * 0.06, s * 0.06]);
    c.beginPath(); c.arc(sx, sy, s * 0.34, 0, TAU); c.stroke();
    c.setLineDash([]);
    for (let k = 0; k < 4; k++) {
      const a = k * Math.PI / 2;
      c.beginPath(); c.moveTo(sx + Math.cos(a) * s * 0.4, sy + Math.sin(a) * s * 0.4); c.lineTo(sx + Math.cos(a) * s * 0.47, sy + Math.sin(a) * s * 0.47); c.stroke();
    }
    c.restore();
    this.sheetL = sheet.cv;

    // --- the black wall card: visible thickness, a sheen, a rim of light ---
    const walls = this.layer();
    c = walls.c;
    const d = Math.max(2, Math.round(s * 0.075));
    for (let k = d; k >= 1; k--) {
      c.save(); c.translate(k * 0.85, k); c.fillStyle = k === d ? '#171315' : T.inkSide; c.fill(wallPath); c.restore();
    }
    const wg = c.createLinearGradient(bx, by, bx + bw, by + bh);
    wg.addColorStop(0, '#29232a'); wg.addColorStop(0.5, T.ink); wg.addColorStop(1, '#0b090c');
    c.fillStyle = wg; c.fill(wallPath);
    c.save();
    c.clip(wallPath);
    c.fillStyle = this.inkTex; c.fillRect(0, 0, W, H);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 0.07; c.drawImage(bandsRaw.cv, 0, 0);
    c.restore();
    c.strokeStyle = 'rgba(255,238,210,0.3)';
    c.lineWidth = 1;
    c.beginPath();
    for (const l of wallLoops) {
      l.forEach((a, i) => {
        const b = l[(i + 1) % l.length];
        const nx = b[1] - a[1]; const ny = -(b[0] - a[0]);
        if (!(ny < 0 || nx < 0)) return; // only edges facing up or left catch the light
        const ux = Math.sign(nx) * 0.7; const uy = Math.sign(ny) * 0.7;
        c.moveTo(bx + a[0] * s - ux, by + a[1] * s - uy);
        c.lineTo(bx + b[0] * s - ux, by + b[1] * s - uy);
      });
    }
    c.stroke();
    this.wallL = walls.cv;

    // all three flattened, for every frame after the intro
    const board = this.layer();
    board.c.setTransform(1, 0, 0, 1, 0, 0);
    board.c.drawImage(this.matL, 0, 0);
    board.c.drawImage(this.sheetL, 0, 0);
    board.c.drawImage(this.wallL, 0, 0);
    this.boardL = board.cv;
  }

  // A box extruded along the light: the long shadow of a block of height L.
  extrude(c, x, y, w, h, L) {
    const dx = SHADOW[0] * L; const dy = SHADOW[1] * L;
    c.beginPath();
    c.moveTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w + dx, y + dy); c.lineTo(x + w + dx, y + h + dy); c.lineTo(x + dx, y + h + dy); c.lineTo(x, y + h);
    c.closePath();
    c.fill();
  }

  // ---------- per frame ----------
  base(c) { c.setTransform(this.dpr, 0, 0, this.dpr, this.kx * this.dpr, this.ky * this.dpr); }

  draw() {
    const c = this.ctx;
    const g = this.game;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    if (!g || !this.boardL) { c.fillStyle = T.ink; c.fillRect(0, 0, this.cv.width, this.cv.height); return; }
    const sk = this.shake;
    this.kx = sk ? (Math.random() - 0.5) * sk : 0;
    this.ky = sk ? (Math.random() - 0.5) * sk : 0;
    // the night outside: barely moves when the vault shakes
    c.drawImage(this.sky, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBeams(c);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.city, 0, 0);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawRain(c);
    // the vault
    const e = (1 - this.intro) * INTRO;
    c.setTransform(1, 0, 0, 1, this.kx * this.dpr, this.ky * this.dpr);
    if (this.intro > 0) {
      const lay = (img, t0, lift) => {
        const p = easeOut(clamp01((e - t0) / 0.4));
        if (p <= 0) return;
        c.globalAlpha = p;
        c.drawImage(img, 0, -lift * (1 - p) * this.dpr);
      };
      lay(this.matL, 0, 26);
      lay(this.sheetL, 0.1, 18);
      lay(this.wallL, 0.22, 12);
      c.globalAlpha = 1;
    } else c.drawImage(this.boardL, 0, 0);
    this.base(c);

    this.drawPaths(c);
    this.drawPlates(c);
    this.drawSignals(c);
    this.drawPedestal(c);
    this.drawShadows(c);
    this.drawGates(c);
    this.drawGem(c);
    this.drawFigures(c);
    this.drawParticles(c);
    this.drawSpot(c);
    this.drawWin(c);
    this.drawTimeUp(c);
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.intro > 0) this.drawCurtain(c, e);
    if (this.wipe > 0) this.drawRewind(c);
    this.drawFilm(c);
  }

  drawBeams(c) {
    const W = this.cssW; const H = this.cssH;
    c.save();
    c.globalCompositeOperation = 'lighter';
    [[0.2, 0.0, 0.31], [0.83, 2.1, 0.23]].forEach(([fx, ph, sp]) => {
      const ox = W * fx; const oy = H * 1.02;
      const a = -Math.PI / 2 + Math.sin(this.t * sp + ph) * 0.62;
      const len = H * 1.4; const half = 0.07;
      const gr = c.createLinearGradient(ox, oy, ox + Math.cos(a) * len, oy + Math.sin(a) * len);
      gr.addColorStop(0, 'rgba(255,240,215,0.13)'); gr.addColorStop(1, 'rgba(255,240,215,0)');
      c.fillStyle = gr;
      c.beginPath();
      c.moveTo(ox, oy);
      c.lineTo(ox + Math.cos(a - half) * len, oy + Math.sin(a - half) * len);
      c.lineTo(ox + Math.cos(a + half) * len, oy + Math.sin(a + half) * len);
      c.closePath();
      c.fill();
    });
    c.restore();
  }

  drawRain(c) {
    const W = this.cssW; const H = this.cssH;
    c.save();
    c.lineWidth = 1;
    for (const far of [true, false]) {
      c.strokeStyle = far ? 'rgba(190,180,175,0.07)' : 'rgba(215,205,195,0.13)';
      c.beginPath();
      for (const d of this.drops) {
        if (d.far !== far) continue;
        const sp = (far ? 420 : 760) * d.sp;
        const len = (far ? 9 : 18) * d.len;
        const y = ((d.y * (H + 60) + this.t * sp) % (H + 60)) - 30;
        const x = ((d.x * (W + 80) + y * 0.2) % (W + 80)) - 40;
        c.moveTo(x, y); c.lineTo(x - len * 0.2, y - len);
      }
      c.stroke();
    }
    c.restore();
  }

  // Each echo's remaining recording as a dashed red trail, so you can plan around it.
  drawPaths(c) {
    const g = this.game;
    const v = g.vault;
    const s = this.s;
    const n = g.echoes.length;
    const dashes = [[0.14, 0.09], [0.04, 0.07], [0.16, 0.06, 0.03, 0.06]];
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    g.echoes.forEach((rec, e) => {
      let cell = g.pos[e + 1];
      const off = (e - (n - 1) / 2) * s * 0.08;
      const pts = [[this.cx(cell) + off, this.cy(cell) + off]];
      // walk the rest of the recording through an empty room (doors open), as a guide
      for (let t = g.turn; t < rec.length; t++) {
        const [dx, dy] = MOVES[rec[t]];
        const x = (cell % v.w) + dx; const y = Math.floor(cell / v.w) + dy;
        const nn = y * v.w + x;
        if ('# '.includes(v.tiles[nn]) || v.tiles[nn] === undefined) continue;
        cell = nn;
        pts.push([this.cx(cell) + off, this.cy(cell) + off]);
      }
      if (pts.length < 2) return;
      const lw = Math.max(1.5, s * 0.045);
      // the next step, solid and bold
      c.setLineDash([]);
      c.strokeStyle = rgba(T.red, 0.75);
      c.lineWidth = lw * 1.4;
      const [ax, ay] = pts[0]; const [bx2, by2] = pts[1];
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(ax + (bx2 - ax) * 0.6, ay + (by2 - ay) * 0.6); c.stroke();
      // the rest, a perforated cut line
      c.setLineDash(dashes[e % 3].map((d) => d * s));
      c.strokeStyle = rgba(T.red, 0.5);
      c.lineWidth = lw;
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
      c.setLineDash([]);
      // chevrons at every cell along the way
      c.fillStyle = rgba(T.red, 0.55);
      for (let i = 1; i < pts.length - 1; i++) {
        const [x0, y0] = pts[i - 1]; const [x1, y1] = pts[i];
        const a = Math.atan2(y1 - y0, x1 - x0);
        c.save(); c.translate(x1, y1); c.rotate(a);
        c.beginPath(); c.moveTo(s * 0.07, 0); c.lineTo(-s * 0.04, -s * 0.06); c.lineTo(-s * 0.04, s * 0.06); c.closePath(); c.fill();
        c.restore();
      }
      // where the echo ends up: a ring with its number
      const [ex, ey] = pts[pts.length - 1];
      const r = s * 0.14;
      c.fillStyle = rgba(T.paper, 0.9);
      c.strokeStyle = rgba(T.red, 0.8);
      c.lineWidth = Math.max(1.2, s * 0.03);
      c.beginPath(); c.arc(ex, ey, r, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = T.red;
      c.font = `${Math.round(s * 0.22)}px "Bebas Neue", sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(e + 1), ex, ey + s * 0.01);
    });
    c.restore();
  }

  // Plates: red discs in a recessed well. They sink flush when held.
  drawPlates(c) {
    const g = this.game;
    const s = this.s;
    const held = heldKeys(g.vault, g.pos);
    for (const [key, cells] of Object.entries(g.vault.plates)) {
      const down = held.has(key);
      const pulse = this.press[key] || 0;
      for (const cell of cells) {
        const x = this.cx(cell); const y = this.cy(cell);
        const L = this.lift.get(cell) || { u: 1 };
        const u = Math.max(-0.3, Math.min(1.3, L.u));
        const r = s * 0.31;
        const h = s * 0.07 * u;
        // the well, its upper-left inner wall in shadow
        c.fillStyle = 'rgba(60,36,16,0.3)';
        c.beginPath(); c.arc(x, y, r * 1.14, 0, TAU); c.fill();
        c.fillStyle = 'rgba(40,20,8,0.35)';
        c.beginPath(); c.arc(x, y, r * 1.14, Math.PI * 0.75, Math.PI * 1.75); c.arc(x + 2, y + 2, r * 1.05, Math.PI * 1.75, Math.PI * 0.75, true); c.fill();
        // its cast shadow, then the side of the disc, then the top
        if (h > 0.3) {
          c.fillStyle = rgba(T.shade, 0.3);
          c.beginPath(); c.arc(x + h * SHADOW[0] * 1.6, y + h * SHADOW[1] * 1.6, r, 0, TAU); c.fill();
          c.fillStyle = T.red2;
          for (let k = 0; k < Math.ceil(h); k++) { c.beginPath(); c.arc(x - k * 0.5, y - k, r, 0, TAU); c.fill(); }
        }
        const tx = x - h * 0.5; const ty = y - h;
        c.fillStyle = down ? '#b81d33' : T.red;
        c.beginPath(); c.arc(tx, ty, r * (1 + pulse * 0.08), 0, TAU); c.fill();
        // a lit edge on the upper left
        c.strokeStyle = down ? 'rgba(255,180,180,0.2)' : 'rgba(255,200,200,0.45)';
        c.lineWidth = Math.max(1, s * 0.02);
        c.beginPath(); c.arc(tx, ty, r * 0.93, Math.PI * 0.95, Math.PI * 1.6); c.stroke();
        // the symbol, cut clean through to the cream underneath
        c.fillStyle = 'rgba(60,20,10,0.5)';
        symbolPath(c, key, tx + 1, ty + 1, r * 0.42); c.fill();
        c.fillStyle = T.paper;
        symbolPath(c, key, tx, ty, r * 0.42); c.fill();
        if (pulse > 0) {
          c.strokeStyle = rgba(T.red, pulse * 0.8);
          c.lineWidth = s * 0.04 * pulse;
          c.beginPath(); c.arc(x, y, r * (1.2 + (1 - pulse) * 0.9), 0, TAU); c.stroke();
        }
      }
    }
  }

  // When a plate goes down, a red pulse runs along a cut-paper thread to its gates.
  drawSignals(c) {
    if (!this.signals.length) return;
    const s = this.s;
    c.save();
    c.lineCap = 'round';
    for (const sg of this.signals) {
      const a = 1 - sg.t;
      c.strokeStyle = rgba(T.red, 0.55 * a);
      c.lineWidth = Math.max(1, s * 0.03);
      c.setLineDash([s * 0.05, s * 0.07]);
      c.lineDashOffset = -sg.t * s;
      c.beginPath(); c.moveTo(sg.x1, sg.y1); c.lineTo(sg.x2, sg.y2); c.stroke();
      const p = easeOut(Math.min(1, sg.t * 1.4));
      const px = sg.x1 + (sg.x2 - sg.x1) * p; const py = sg.y1 + (sg.y2 - sg.y1) * p;
      c.setLineDash([]);
      c.fillStyle = rgba(T.red, a);
      c.beginPath(); c.arc(px, py, s * 0.07, 0, TAU); c.fill();
      c.fillStyle = rgba(T.paper, a);
      c.beginPath(); c.arc(px, py, s * 0.03, 0, TAU); c.fill();
    }
    c.restore();
  }

  // The pedestal and the pool of spotlight on the floor around it.
  drawPedestal(c) {
    const s = this.s;
    const v = this.game.vault;
    const x = this.cx(v.gem); const y = this.cy(v.gem);
    const flick = 0.92 + Math.sin(this.t * 9) * 0.03 + Math.sin(this.t * 23) * 0.02;
    const pool = c.createRadialGradient(x, y + s * 0.12, 0, x, y + s * 0.12, s * 0.9);
    pool.addColorStop(0, `rgba(255,250,236,${0.55 * flick})`); pool.addColorStop(1, 'rgba(255,250,236,0)');
    c.save();
    c.fillStyle = pool;
    c.beginPath(); c.ellipse(x, y + s * 0.12, s * 0.9, s * 0.62, 0, 0, TAU); c.fill();
    // long shadow
    c.fillStyle = rgba(T.shade, SHADE_A);
    this.extrude(c, x - s * 0.17, y + s * 0.12, s * 0.34, s * 0.24, s * 0.4);
    // base, column and cap: stacked black card
    c.fillStyle = T.inkSide;
    c.fillRect(x - s * 0.3 + 1.5, y + s * 0.26 + 1.5, s * 0.6, s * 0.12);
    c.fillStyle = T.ink;
    c.fillRect(x - s * 0.3, y + s * 0.26, s * 0.6, s * 0.12);
    c.fillRect(x - s * 0.16, y + s * 0.02, s * 0.32, s * 0.26);
    c.fillRect(x - s * 0.24, y - s * 0.02, s * 0.48, s * 0.08);
    c.fillStyle = 'rgba(255,238,210,0.35)';
    c.fillRect(x - s * 0.3, y + s * 0.26, s * 0.6, 1);
    c.fillRect(x - s * 0.24, y - s * 0.02, s * 0.48, 1);
    c.fillRect(x - s * 0.16, y + s * 0.06, 1, s * 0.2);
    c.restore();
  }

  // Long shadows for gates and for everybody standing in the room.
  drawShadows(c) {
    const s = this.s;
    const g = this.game;
    c.save();
    c.clip(this.sheetPath);
    c.fillStyle = rgba(T.shade, SHADE_A);
    this.gateGeo.forEach((geo, i) => {
      const u = clamp01(this.gateAnim[i]?.u ?? 0);
      if (u <= 0.02) return;
      const gate = g.vault.gates[i];
      const r = this.gateRect(geo, u);
      if (gate.inverse) this.extrude(c, r.x, r.y, r.w, r.h, WALL_H * s * 0.95);
      else {
        // bars cast striped shadows
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4;
          if (geo.horiz) this.extrude(c, geo.x + t * s - s * 0.035, r.y, s * 0.07, r.h, WALL_H * s * 0.95);
          else this.extrude(c, r.x, geo.y + t * s - s * 0.035, r.w, s * 0.07, WALL_H * s * 0.95);
        }
      }
    });
    const m0 = c.getTransform();
    const k = 1.05;
    for (const [i, b] of this.bodies.entries()) {
      const fx = b.x + b.fan; const fy = b.y + s * 0.38;
      c.setTransform(m0.multiply(new DOMMatrix([1, 0, -SHADOW[0] * k, -SHADOW[1] * k, fx, fy])));
      paintFigure(c, 0, 0, s * FIG, this.pose(b, i), 'shadow', i === 0 ? 1 : 0.45, rgba(T.shade, SHADE_A));
    }
    c.setTransform(m0);
    c.restore();
    // contact shadows right under the feet
    for (const [i, b] of this.bodies.entries()) {
      c.fillStyle = `rgba(30,14,6,${i === 0 ? 0.3 : 0.14})`;
      c.beginPath(); c.ellipse(b.x + b.fan + s * 0.04, b.y + s * 0.39, s * 0.2, s * 0.06, 0, 0, TAU); c.fill();
    }
  }

  // The part of the cell a gate covers when it is u shut.
  gateRect(geo, u) {
    const s = this.s;
    const l = s * u;
    switch (geo.from) {
      case 'top': return { x: geo.x, y: geo.y, w: s, h: l };
      case 'bottom': return { x: geo.x, y: geo.y + s - l, w: s, h: l };
      case 'left': return { x: geo.x, y: geo.y, w: l, h: s };
      case 'right': return { x: geo.x + s - l, y: geo.y, w: l, h: s };
      default: return geo.horiz ? { x: geo.x, y: geo.y + (s - l) / 2, w: s, h: l } : { x: geo.x + (s - l) / 2, y: geo.y, w: l, h: s };
    }
  }

  // Doors are iron bars sliding out of the wall; shutters are striped panels that slam.
  drawGates(c) {
    const s = this.s;
    const g = this.game;
    const held = heldKeys(g.vault, g.pos);
    g.vault.gates.forEach((gate, i) => {
      const geo = this.gateGeo[i];
      const u = Math.max(0, Math.min(1.05, this.gateAnim[i]?.u ?? 0));
      const { x, y } = geo;
      c.save();
      // the threshold: a dark slot with seat holes for bars, hazard paint for shutters
      c.fillStyle = 'rgba(30,18,10,0.14)';
      if (geo.horiz) c.fillRect(x + s * 0.38, y, s * 0.24, s); else c.fillRect(x, y + s * 0.38, s, s * 0.24);
      if (!gate.inverse) {
        c.fillStyle = 'rgba(18,16,20,0.4)';
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4;
          const far = geo.from === 'top' || geo.from === 'left' ? 0.93 : 0.07;
          const hx = geo.horiz ? x + t * s : x + far * s; const hy = geo.horiz ? y + far * s : y + t * s;
          c.beginPath(); c.arc(hx, hy, s * 0.04, 0, TAU); c.fill();
        }
      } else {
        c.save();
        c.beginPath();
        if (geo.horiz) c.rect(x + s * 0.4, y, s * 0.2, s); else c.rect(x, y + s * 0.4, s, s * 0.2);
        c.clip();
        c.strokeStyle = 'rgba(18,16,20,0.28)';
        c.lineWidth = s * 0.05;
        for (let k = -s; k < s * 2; k += s * 0.16) { c.beginPath(); c.moveTo(x + k, y); c.lineTo(x + k + s, y + s); c.stroke(); }
        c.restore();
      }
      c.beginPath(); c.rect(x - 1, y - 1, s + 2, s + 2); c.clip();
      const r = this.gateRect(geo, Math.min(1, u));
      const over = Math.max(0, u - 1) * s; // a shutter's bounce past the floor line
      if (u > 0.01) {
        if (!gate.inverse) {
          // iron bars: ink rods with a lit left edge, joined by a crossbar near the tips
          for (let k = 0; k < 4; k++) {
            const t = (k + 0.5) / 4;
            if (geo.horiz) {
              const bxx = x + t * s - s * 0.035;
              c.fillStyle = T.ink; c.fillRect(bxx, r.y, s * 0.07, r.h);
              c.fillStyle = 'rgba(255,238,210,0.35)'; c.fillRect(bxx, r.y, Math.max(1, s * 0.015), r.h);
            } else {
              const byy = y + t * s - s * 0.035;
              c.fillStyle = T.ink; c.fillRect(r.x, byy, r.w, s * 0.07);
              c.fillStyle = 'rgba(255,238,210,0.35)'; c.fillRect(r.x, byy, r.w, Math.max(1, s * 0.015));
            }
          }
          c.fillStyle = T.ink;
          const tip = s * 0.1;
          if (geo.from === 'top') c.fillRect(x, r.y + r.h - tip * 1.6, s, tip * 0.6);
          else if (geo.from === 'bottom') c.fillRect(x, r.y + tip, s, tip * 0.6);
          else if (geo.from === 'left') c.fillRect(r.x + r.w - tip * 1.6, y, tip * 0.6, s);
          else if (geo.from === 'right') c.fillRect(r.x + tip, y, tip * 0.6, s);
        } else {
          // the shutter: hazard stripes in ink and red, a heavy bottom rail
          const R = { ...r };
          if (over > 0) { if (geo.from === 'top') R.h += over; else if (geo.from === 'left') R.w += over; }
          c.fillStyle = T.ink; c.fillRect(R.x, R.y, R.w, R.h);
          c.save();
          c.beginPath(); c.rect(R.x, R.y, R.w, R.h); c.clip();
          c.strokeStyle = T.red;
          c.lineWidth = s * 0.09;
          const off = geo.horiz ? R.y + R.h : R.x + R.w;
          for (let k = -2 * s; k < s * 2; k += s * 0.26) {
            c.beginPath();
            if (geo.horiz) { c.moveTo(x + k, off - s); c.lineTo(x + k + s, off); } else { c.moveTo(off - s, y + k); c.lineTo(off, y + k + s); }
            c.stroke();
          }
          c.restore();
          c.fillStyle = T.ink;
          const rail = s * 0.11;
          if (geo.from === 'top') c.fillRect(x, R.y + R.h - rail, s, rail);
          else if (geo.from === 'bottom') c.fillRect(x, R.y, s, rail);
          else if (geo.from === 'left') c.fillRect(R.x + R.w - rail, y, rail, s);
          else if (geo.from === 'right') c.fillRect(R.x, y, rail, s);
          c.fillStyle = 'rgba(255,238,210,0.3)';
          if (geo.from === 'top') c.fillRect(x, R.y + R.h - rail, s, 1);
          else if (geo.from === 'left') c.fillRect(R.x + R.w - rail, y, 1, s);
        }
      }
      c.restore();
      this.drawBadge(c, gate, geo, held.has(gate.key));
    });
  }

  // The badge on the wall next to each gate: which plate drives it. Solid = opens, hollow = shuts.
  drawBadge(c, gate, geo, held) {
    const s = this.s;
    const { x, y } = geo.badge;
    const r = s * 0.2;
    const pulse = this.press[gate.key] || 0;
    c.save();
    if (geo.badge.onWall) {
      // a rivet strap from the badge to the gate
      c.strokeStyle = 'rgba(239,228,204,0.45)';
      c.lineWidth = Math.max(1, s * 0.025);
      c.beginPath(); c.moveTo(x, y); c.lineTo(x - geo.badge.dx * s * 0.28, y - geo.badge.dy * s * 0.28); c.stroke();
    }
    c.fillStyle = 'rgba(0,0,0,0.5)';
    c.beginPath(); c.arc(x + 1.5, y + 2, r, 0, TAU); c.fill();
    c.fillStyle = T.paper;
    c.beginPath(); c.arc(x, y, r * (1 + pulse * 0.15), 0, TAU); c.fill();
    c.strokeStyle = held ? T.red : T.red2;
    c.lineWidth = Math.max(1.2, s * 0.03);
    c.beginPath(); c.arc(x, y, r * 0.84, 0, TAU); c.stroke();
    symbolPath(c, gate.key, x, y, r * 0.42);
    if (gate.inverse) { c.lineWidth = Math.max(1.2, s * 0.035); c.strokeStyle = T.red; c.stroke(); } else { c.fillStyle = T.red; c.fill(); }
    if (held || pulse > 0) {
      c.strokeStyle = rgba(T.red, 0.35 + pulse * 0.5);
      c.lineWidth = Math.max(1, s * 0.02);
      c.beginPath(); c.arc(x, y, r * (1.2 + pulse * 0.5), 0, TAU); c.stroke();
    }
    c.restore();
  }

  drawGem(c) {
    const s = this.s;
    const g = this.game;
    if (g.won) return; // it is in the thief's hands
    const x = this.cx(g.vault.gem);
    const y = this.cy(g.vault.gem) - s * 0.32 + Math.sin(this.t * 2.4) * s * 0.035;
    paintJewel(c, x, y, s * 0.24);
    for (const gl of this.glints) {
      const k = Math.sin((1 - gl.life / gl.max) * Math.PI);
      paintStar(c, x + gl.dx * s, y + gl.dy * s, s * 0.12 * k, k);
    }
  }

  pose(b, i) {
    const g = this.game;
    const moving = b.t < 1 && !b.rew ? 1 : 0;
    const sq = b.land * b.land;
    const breath = Math.sin(this.t * 2.3 + i * 1.7);
    const won = g.won && i === 0;
    const slump = g.timeUp && !g.won ? 1 : 0;
    const raise = won ? easeOut(clamp01((this.winT - 0.05) / 0.3)) : 0;
    const bump = Math.sin(b.bump * Math.PI);
    return {
      face: Math.abs(b.face) < 0.06 ? 0.06 * Math.sign(b.face || 1) : b.face,
      walk: moving ? Math.sin(b.t * Math.PI) * (b.step % 2 ? 1 : -1) : 0,
      move: moving ? Math.sin(b.t * Math.PI) * 0.6 + 0.4 : 0,
      br: slump ? 0 : breath,
      slump,
      raise,
      t: this.t + i * 0.7,
      sx: 1 + sq * 0.12 + bump * 0.06 * Math.abs(b.bdx) - b.pop * 0.3,
      sy: 1 - sq * 0.13 + (slump ? 0 : breath * 0.008) + raise * 0.04 - b.pop * 0.5,
      lean: moving ? b.facing * 0.06 * Math.sin(b.t * Math.PI) : 0,
    };
  }

  drawFigures(c) {
    const s = this.s;
    const g = this.game;
    const fs = s * FIG;
    const order = this.bodies.map((b, i) => i).sort((a, b) => (a === 0) - (b === 0) || this.bodies[a].y - this.bodies[b].y);
    const tags = [];
    for (const i of order) {
      const b = this.bodies[i];
      const echo = i > 0;
      // after-images
      for (const gh of b.ghosts) {
        const p = { ...IDLE, face: gh.face, walk: gh.walk, t: this.t };
        paintFigure(c, gh.x, gh.y + s * 0.4, fs, p, 'ghost', (gh.life / gh.max) * (echo ? 0.3 : 0.22), echo ? T.red : T.ink);
      }
      const hop = b.t < 1 && !b.rew ? Math.sin(b.t * Math.PI) * s * 0.07 : 0;
      const bump = Math.sin(b.bump * Math.PI) * s * 0.12;
      const x = b.x + b.fan + b.bdx * bump;
      const y = b.y + s * 0.4 - hop + b.bdy * bump;
      const p = this.pose(b, i);
      if (echo) {
        // a projector flicker, and now and then a jump of a frame
        const f = Math.sin(this.t * 31 + i * 7) * Math.sin(this.t * 7.3 + i * 2);
        const glitch = f > 0.86 ? (i % 2 ? 1 : -1) * s * 0.04 : 0;
        const a = g.timeUp && !g.won ? 0.55 : 0.82 + f * 0.12;
        paintFigure(c, x + glitch, y, fs, p, 'echo', a);
        tags.push([x, y - fs * 1.1, i]);
      } else {
        paintFigure(c, x, y, fs, p, 'thief', 1);
        if (p.raise > 0) {
          const hy = y - fs * (0.665 + 0.33 * p.raise) - s * 0.22;
          paintJewel(c, x, hy, s * 0.24);
          paintStar(c, x - s * 0.08, hy - s * 0.1, s * 0.16 * (0.6 + Math.sin(this.t * 7) * 0.4), 0.9);
        }
      }
    }
    // evidence tags with each echo's number, hung above the hat
    for (const [x, y, n] of tags) this.drawTag(c, x, y, n);
  }

  drawTag(c, x, y, n) {
    const s = this.s;
    const w = s * 0.26; const h = s * 0.25;
    const top = y - h;
    c.save();
    c.strokeStyle = rgba(T.red, 0.6);
    c.lineWidth = 1;
    c.beginPath(); c.moveTo(x, y + s * 0.02); c.lineTo(x, top + h * 0.2); c.stroke();
    c.translate(x, top + h / 2);
    c.rotate(Math.sin(this.t * 2 + n) * 0.08);
    const path = () => {
      c.beginPath();
      c.moveTo(-w / 2, -h / 2 + w * 0.22); c.lineTo(-w / 2 + w * 0.22, -h / 2); c.lineTo(w / 2 - w * 0.22, -h / 2); c.lineTo(w / 2, -h / 2 + w * 0.22);
      c.lineTo(w / 2, h / 2); c.lineTo(-w / 2, h / 2); c.closePath();
    };
    c.fillStyle = 'rgba(0,0,0,0.3)';
    c.save(); c.translate(1.5, 1.5); path(); c.fill(); c.restore();
    path();
    c.fillStyle = T.paper; c.fill();
    c.strokeStyle = T.red; c.lineWidth = Math.max(1, s * 0.02); c.stroke();
    c.fillStyle = T.red;
    c.font = `${Math.round(s * 0.24)}px "Bebas Neue", sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(String(n), 0, h * 0.1);
    c.restore();
  }

  drawParticles(c) {
    for (const p of this.particles) {
      c.save();
      c.globalAlpha = Math.min(1, p.life / 0.3);
      c.translate(p.x, p.y);
      c.rotate(p.rot);
      c.fillStyle = p.color;
      if (p.kind === 'dust') {
        const k = 1 + (1 - p.life / p.max) * 0.8;
        c.globalAlpha *= 0.6;
        c.beginPath(); c.arc(0, 0, p.size * k, 0, TAU); c.fill();
      } else {
        c.scale(Math.cos(p.flip), 1);
        if (p.shape === 0) c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        else if (p.shape === 1) { c.beginPath(); c.moveTo(0, -p.size * 0.6); c.lineTo(p.size * 0.55, p.size * 0.4); c.lineTo(-p.size * 0.55, p.size * 0.4); c.closePath(); c.fill(); }
        else { c.beginPath(); c.arc(0, 0, p.size * 0.42, 0, TAU); c.fill(); }
      }
      c.restore();
    }
  }

  // The spotlight on the jewel: a cone from the upper left, with dust turning in it.
  drawSpot(c) {
    const s = this.s;
    const g = this.game;
    const gx = this.cx(g.vault.gem); const gy = this.cy(g.vault.gem);
    const sx = gx - s * 3.4; const sy = gy - s * 4.6;
    const ax = gx - sx; const ay = gy - sy;
    const al = Math.hypot(ax, ay);
    const px = -ay / al; const py = ax / al;
    const flick = 0.9 + Math.sin(this.t * 9) * 0.05 + Math.sin(this.t * 23) * 0.03;
    const win = g.won ? 1.6 : 1;
    c.save();
    c.globalCompositeOperation = 'screen';
    const gr = c.createLinearGradient(sx, sy, gx, gy);
    gr.addColorStop(0, 'rgba(255,246,226,0)'); gr.addColorStop(1, `rgba(255,246,226,${0.15 * flick * win})`);
    c.fillStyle = gr;
    c.beginPath();
    c.moveTo(sx + px * s * 0.1, sy + py * s * 0.1);
    c.lineTo(gx + px * s * 0.75, gy + py * s * 0.75);
    c.lineTo(gx - px * s * 0.75, gy - py * s * 0.75);
    c.lineTo(sx - px * s * 0.1, sy - py * s * 0.1);
    c.closePath();
    c.fill();
    c.fillStyle = 'rgba(255,246,226,0.5)';
    for (const m of this.motes) {
      const u = (m.u + this.t * m.sp) % 1;
      const w = (m.v + Math.sin(this.t * 0.7 + m.ph) * 0.15) * u * 1.3;
      const mx = sx + ax * u + px * s * w; const my = sy + ay * u + py * s * w;
      c.globalAlpha = Math.sin(u * Math.PI) * 0.8;
      c.fillRect(mx, my, 1.5, 1.5);
    }
    c.restore();
  }

  // The jewel is yours: a flare of light rays and a red shock ring.
  drawWin(c) {
    if (this.winT < 0 || !this.game.won) return;
    const s = this.s;
    const b = this.bodies[0];
    const x = b.x + b.fan; const y = b.y - s * 0.6;
    const t = this.winT;
    const k = Math.min(1, t * 4) * (0.45 + 0.55 * Math.max(0, 1 - t / 2.5));
    c.save();
    c.globalCompositeOperation = 'screen';
    c.translate(x, y);
    c.rotate(t * 0.35);
    const R = s * (2.2 + Math.min(1, t * 2) * 2.4);
    const gr = c.createRadialGradient(0, 0, 0, 0, 0, R);
    gr.addColorStop(0, `rgba(255,246,226,${0.5 * k})`); gr.addColorStop(1, 'rgba(255,246,226,0)');
    c.fillStyle = gr;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(Math.cos(a - 0.09) * R, Math.sin(a - 0.09) * R); c.lineTo(Math.cos(a + 0.09) * R, Math.sin(a + 0.09) * R); c.closePath(); c.fill();
    }
    c.restore();
    if (t < 0.8) {
      const p = easeOut(t / 0.8);
      c.save();
      c.strokeStyle = rgba(T.red, 1 - p);
      c.lineWidth = s * 0.18 * (1 - p) + 1;
      c.beginPath(); c.arc(x, y, s * (0.3 + p * 3.2), 0, TAU); c.stroke();
      c.strokeStyle = rgba(T.paper, (1 - p) * 0.8);
      c.lineWidth = s * 0.05 * (1 - p) + 0.5;
      c.beginPath(); c.arc(x, y, s * (0.2 + p * 2.4), 0, TAU); c.stroke();
      c.restore();
    }
  }

  // Out of time: the lamp dies, a red alarm throbs at the edges.
  drawTimeUp(c) {
    const g = this.game;
    const on = g.timeUp && !g.won;
    if (!on && this.alarm <= 0) return;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (on) {
      c.fillStyle = 'rgba(12,6,8,0.3)';
      c.fillRect(0, 0, this.cv.width, this.cv.height);
      c.globalAlpha = 0.35 + Math.sin(this.t * 4.5) * 0.2 + this.alarm * 0.4;
      c.drawImage(this.alarmEdge, 0, 0);
    }
    if (this.alarm > 0) {
      c.globalAlpha = 1;
      c.fillStyle = rgba(T.red, this.alarm * 0.3);
      c.fillRect(0, 0, this.cv.width, this.cv.height);
    }
    c.restore();
  }

  // Laying a new vault down: an ink sheet with a torn edge slides away.
  drawCurtain(c, e) {
    const W = this.cssW; const H = this.cssH;
    const p = easeInOut(clamp01(e / (INTRO * 0.8)));
    const edge = -80 + p * (W + 200);
    c.save();
    c.beginPath();
    const step = 8;
    const pts = [];
    for (let y = -step, i = 0; y <= H + step; y += step, i++) pts.push([edge + (this.tear[i % this.tear.length] - 0.5) * 14 + Math.sin(y * 0.03) * 10, y]);
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.lineTo(W + 20, H + step); c.lineTo(W + 20, -step); c.closePath();
    c.fillStyle = T.ink;
    c.fill();
    // the torn fibres and a red folder stripe
    c.strokeStyle = 'rgba(239,228,204,0.55)';
    c.lineWidth = 2;
    c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x - 1, y) : c.moveTo(x - 1, y))); c.stroke();
    c.fillStyle = T.red;
    c.fillRect(edge + 26, 0, 4, H);
    c.restore();
  }

  // Rewind: the tape runs backwards. Red tint, tracking wobble, scan lines.
  drawRewind(c) {
    const w = this.wipe;
    const k = Math.sin(Math.min(1, w * 1.15) * Math.PI * 0.5);
    const W = this.cv.width; const H = this.cv.height;
    const bc = this.fxBuf.getContext('2d');
    bc.setTransform(1, 0, 0, 1, 0, 0);
    bc.globalCompositeOperation = 'copy';
    bc.drawImage(this.cv, 0, 0);
    bc.globalCompositeOperation = 'source-over';
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    const bands = 18;
    const bh = Math.ceil(H / bands);
    for (let i = 0; i < bands; i++) {
      const dx = (Math.sin(i * 1.9 + this.t * 47) * 0.7 + (Math.random() - 0.5) * 0.6) * k * W * 0.012;
      c.drawImage(this.fxBuf, 0, i * bh, W, bh, dx, i * bh, W, bh);
    }
    c.globalCompositeOperation = 'multiply';
    c.fillStyle = rgba(T.red, 0.75 * k);
    c.fillRect(0, 0, W, H);
    c.globalCompositeOperation = 'source-over';
    c.globalAlpha = 0.6 * k;
    c.fillStyle = this.scan;
    c.fillRect(0, 0, W, H);
    // a rolling tracking band
    const ty = (1 - ((this.t * 1.6) % 1)) * H;
    c.globalAlpha = 0.25 * k;
    c.fillStyle = '#fff1e8';
    c.fillRect(0, ty, W, H * 0.025);
    c.globalAlpha = 0.12 * k;
    c.fillRect(0, ty - H * 0.06, W, H * 0.05);
    c.restore();
    // REW, top right
    const s = Math.max(12, this.cssH * 0.045);
    c.save();
    c.globalAlpha = Math.min(1, k * 1.5) * (Math.sin(this.t * 14) > -0.3 ? 1 : 0.4);
    c.fillStyle = T.paper;
    c.font = `${Math.round(s)}px "Bebas Neue", sans-serif`;
    c.textAlign = 'right'; c.textBaseline = 'top';
    const tx = this.cssW - 18; const ty2 = 14;
    c.fillText('REW', tx, ty2);
    const gw = c.measureText('REW').width;
    const ax = tx - gw - s * 0.35;
    for (let j = 0; j < 2; j++) {
      const x0 = ax - j * s * 0.5;
      c.beginPath(); c.moveTo(x0, ty2 + s * 0.12); c.lineTo(x0, ty2 + s * 0.72); c.lineTo(x0 - s * 0.5, ty2 + s * 0.42); c.closePath(); c.fill();
    }
    c.restore();
  }

  // Film grain, a vignette, the odd scratch.
  drawFilm(c) {
    const W = this.cssW; const H = this.cssH;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(this.vignette, 0, 0);
    c.restore();
    c.save();
    c.globalAlpha = 0.55;
    c.fillStyle = this.grain[Math.floor(this.t * 24) % 4];
    c.translate(-Math.floor(Math.random() * 192), -Math.floor(Math.random() * 192));
    c.fillRect(0, 0, W + 192, H + 192);
    c.restore();
    if (Math.random() < 0.05) {
      const x = Math.random() * W;
      c.strokeStyle = 'rgba(239,228,204,0.07)';
      c.lineWidth = 1;
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x + (Math.random() - 0.5) * 6, H); c.stroke();
    }
    if (Math.random() < 0.08) {
      c.fillStyle = 'rgba(10,8,8,0.35)';
      c.beginPath(); c.arc(Math.random() * W, Math.random() * H, 0.8 + Math.random() * 1.5, 0, TAU); c.fill();
    }
    if (this.flash > 0) {
      c.fillStyle = `rgba(255,246,228,${this.flash * 0.4})`;
      c.fillRect(0, 0, W, H);
    }
  }
}

// A standing figure for the title card: the thief, or a red echo.
export function drawFigure(c, x, y, s, { echo = false, facing = 1, t = 0, alpha = 1 } = {}) {
  const p = { ...IDLE, face: facing, br: Math.sin(t * 2.3), t, sy: 1 + Math.sin(t * 2.3) * 0.008 };
  paintFigure(c, x, y, s, p, echo ? 'echo' : 'thief', echo ? Math.min(1, alpha * 1.3) : alpha);
}
