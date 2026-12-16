// The board: ink-noir paper cut, drawn in code at full resolution.
// Cream paper floor, black ink walls that cast long hard shadows, one accent red.
// It only draws. main.js hands it the game and its events.
import { THEME } from './data.js';
import { MOVES, heldKeys } from './logic.js';
import { makeRng } from './rng.js';

const T = THEME;
const SHADOW = [0.95, 0.55]; // long shadows fall down and to the right (per unit of height)
const WALL_H = 1.25; // wall height in tiles, for its shadow
const GLIDE = 0.13; // seconds to glide one cell

// The three plate symbols, cut out of the red. Exported for the interface legend.
export const SYMBOLS = { a: 'circle', b: 'triangle', c: 'square' };

function symbolPath(c, key, x, y, r) {
  c.beginPath();
  const s = SYMBOLS[key];
  if (s === 'circle') c.arc(x, y, r, 0, Math.PI * 2);
  else if (s === 'triangle') { c.moveTo(x, y - r * 1.1); c.lineTo(x + r * 1.05, y + r * 0.75); c.lineTo(x - r * 1.05, y + r * 0.75); c.closePath(); }
  else c.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
}

// Thief silhouette in tile units: origin at the feet, y up is negative.
function thiefPath(c, s, facing, step, flap) {
  const f = facing;
  const X = (x) => x * s * f;
  const Y = (y) => y * s;
  c.beginPath();
  // legs
  const l = Math.sin(step * Math.PI) * 0.06;
  c.rect(X(-0.11 + l) - (f < 0 ? 0.075 * s : 0), Y(-0.2), 0.075 * s, 0.2 * s);
  c.rect(X(0.04 - l) - (f < 0 ? 0.075 * s : 0), Y(-0.2), 0.075 * s, 0.2 * s);
  // coat, flared at the hem
  c.moveTo(X(-0.16), Y(-0.62));
  c.quadraticCurveTo(X(0), Y(-0.68), X(0.16), Y(-0.62));
  c.lineTo(X(0.2), Y(-0.36));
  c.lineTo(X(0.25 + flap * 0.03), Y(-0.16));
  c.lineTo(X(-0.22), Y(-0.16));
  c.lineTo(X(-0.2), Y(-0.36));
  c.closePath();
  // head
  c.moveTo(X(0.1), Y(-0.74));
  c.arc(X(0.01), Y(-0.74), 0.095 * s, 0, Math.PI * 2);
  // fedora: brim and crown, tipped forward
  c.moveTo(X(-0.2), Y(-0.81));
  c.quadraticCurveTo(X(0.02), Y(-0.86), X(0.24), Y(-0.8));
  c.lineTo(X(0.22), Y(-0.77));
  c.quadraticCurveTo(X(0.02), Y(-0.81), X(-0.2), Y(-0.78));
  c.closePath();
  c.moveTo(X(-0.11), Y(-0.82));
  c.lineTo(X(-0.09), Y(-0.97));
  c.quadraticCurveTo(X(0.02), Y(-0.93), X(0.12), Y(-0.98));
  c.lineTo(X(0.13), Y(-0.83));
  c.closePath();
}

// The red scarf: a band at the neck and a tail streaming behind.
function scarfPath(c, s, facing, t) {
  const f = facing;
  const X = (x) => x * s * f;
  const Y = (y) => y * s;
  const w1 = Math.sin(t * 7) * 0.03;
  const w2 = Math.sin(t * 7 + 1.4) * 0.04;
  c.beginPath();
  c.moveTo(X(-0.13), Y(-0.66));
  c.lineTo(X(0.13), Y(-0.66));
  c.lineTo(X(0.13), Y(-0.6));
  c.lineTo(X(-0.1), Y(-0.6));
  c.quadraticCurveTo(X(-0.24), Y(-0.6 + w1), X(-0.36), Y(-0.55 + w2));
  c.lineTo(X(-0.4), Y(-0.6 + w2));
  c.quadraticCurveTo(X(-0.26), Y(-0.66 + w1), X(-0.13), Y(-0.66));
  c.closePath();
}

export class Scene {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.t = 0;
    this.game = null;
    this.particles = [];
    this.shake = 0;
    this.wipe = 0; // rewind wipe, 1 -> 0
    this.flash = 0;
    this.dpr = 1;
    this.cssW = 960; this.cssH = 540;
    this.grain = this.makeGrain();
  }

  resize(cssW, cssH, dpr = window.devicePixelRatio || 1) {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr;
    this.cv.width = Math.round(cssW * dpr);
    this.cv.height = Math.round(cssH * dpr);
    this.cv.style.width = `${cssW}px`;
    this.cv.style.height = `${cssH}px`;
    if (this.game) this.layout();
  }

  // A new vault (or a resize): work out the tile size and paint the static layer.
  setGame(game) {
    this.game = game;
    this.vaultIndex = game.index;
    this.layout();
    this.snap();
    this.gateOpen = game.gateStates().map((o) => (o ? 1 : 0));
    this.press = {};
  }

  layout() {
    const v = this.game.vault;
    const pad = 0.9;
    this.s = Math.floor(Math.min(this.cssW / (v.w + pad * 2), this.cssH / (v.h + pad * 2)));
    this.ox = Math.round((this.cssW - v.w * this.s) / 2);
    this.oy = Math.round((this.cssH - v.h * this.s) / 2);
    this.base = this.paintBase();
  }

  // Display positions jump to the game's positions (new loop, undo).
  snap() {
    const g = this.game;
    this.bodies = g.pos.map((p, i) => ({ cell: p, x: this.cx(p), y: this.cy(p), fx: this.cx(p), fy: this.cy(p), t: 1, facing: 1, step: 0, bump: 0, bdx: 0, bdy: 0, echo: i > 0 }));
  }

  cx(cell) { return this.ox + ((cell % this.game.vault.w) + 0.5) * this.s; }
  cy(cell) { return this.oy + (Math.floor(cell / this.game.vault.w) + 0.5) * this.s; }

  handle(events) {
    for (const e of events) {
      const b = this.bodies?.[e.body];
      if (e.type === 'move' && b) {
        b.fx = b.x; b.fy = b.y; b.cell = e.to; b.t = 0;
        const dx = this.cx(e.to) - this.cx(e.from);
        if (dx) b.facing = Math.sign(dx);
        b.step += 1;
        this.dust(this.cx(e.from), this.cy(e.from) + this.s * 0.38, e.body > 0 ? T.red : T.paper3);
      } else if (e.type === 'bump' && b) {
        const [dx, dy] = MOVES[e.move];
        b.bump = 1; b.bdx = dx; b.bdy = dy;
        if (e.body === 0) this.shake = Math.max(this.shake, 3);
      } else if (e.type === 'press') {
        this.press[e.key] = 1;
        for (const p of this.game.vault.plates[e.key]) this.burst(this.cx(p), this.cy(p), 8, [T.red, T.ink], 0.6);
      } else if (e.type === 'win') {
        const g = this.game.vault.gem;
        this.burst(this.cx(g), this.cy(g), 70, [T.red, T.paper, T.ink, T.red2], 1.6);
        this.flash = 1;
        this.shake = 6;
      } else if (e.type === 'timeup') {
        this.shake = 4;
      } else if (['rewind', 'retry', 'reset', 'undo'].includes(e.type)) {
        if (e.type !== 'undo') this.wipe = 1;
        this.snap();
        this.gateOpen = this.game.gateStates().map((o) => (o ? 1 : 0));
      }
    }
  }

  dust(x, y, color) {
    for (let i = 0; i < 5; i++) {
      this.particles.push({ x: x + (Math.random() - 0.5) * this.s * 0.3, y, vx: (Math.random() - 0.5) * 30, vy: -10 - Math.random() * 15, life: 0.35 + Math.random() * 0.2, max: 0.5, size: 2 + Math.random() * 2.5, color, rot: 0, vr: 0, g: 20 });
    }
  }

  // Paper confetti: little rotating cut-outs.
  burst(x, y, n, colors, power) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (60 + Math.random() * 160) * power;
      this.particles.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80 * power, life: 0.8 + Math.random() * 0.9, max: 1.6, size: 3 + Math.random() * 5, color: colors[i % colors.length], rot: Math.random() * 6, vr: (Math.random() - 0.5) * 14, g: 260 });
    }
  }

  update(dt) {
    this.t += dt;
    const g = this.game;
    if (!g) return;
    for (const b of this.bodies) {
      b.t = Math.min(1, b.t + dt / GLIDE);
      const e = 1 - (1 - b.t) ** 3;
      b.x = b.fx + (this.cx(b.cell) - b.fx) * e;
      b.y = b.fy + (this.cy(b.cell) - b.fy) * e;
      b.bump = Math.max(0, b.bump - dt * 7);
    }
    const target = g.gateStates();
    this.gateOpen = target.map((o, i) => {
      const cur = this.gateOpen[i] ?? 0;
      const goal = o ? 1 : 0;
      return cur + Math.sign(goal - cur) * Math.min(Math.abs(goal - cur), dt * 7);
    });
    for (const k of Object.keys(this.press)) this.press[k] = Math.max(0, this.press[k] - dt * 3);
    this.shake = Math.max(0, this.shake - dt * 20);
    this.wipe = Math.max(0, this.wipe - dt * 2.2);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    for (const p of this.particles) {
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.g * dt; p.vx *= 0.985; p.rot += p.vr * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  // ---------- static layer: ink, paper floor, long wall shadows, cut edges ----------
  paintBase() {
    const v = this.game.vault;
    const s = this.s;
    const cv = document.createElement('canvas');
    cv.width = this.cv.width; cv.height = this.cv.height;
    const c = cv.getContext('2d');
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const rng = makeRng(1000 + this.game.index * 77);
    const floorCell = (x, y) => x >= 0 && y >= 0 && x < v.w && y < v.h && !'# '.includes(v.tiles[y * v.w + x]) && v.tiles[y * v.w + x] !== undefined;

    // ink backdrop with a faint red glow behind the vault
    c.fillStyle = T.ink;
    c.fillRect(0, 0, this.cssW, this.cssH);
    const glow = c.createRadialGradient(this.cssW / 2, this.cssH / 2, 10, this.cssW / 2, this.cssH / 2, this.cssW * 0.6);
    glow.addColorStop(0, 'rgba(142,22,38,0.16)');
    glow.addColorStop(1, 'rgba(142,22,38,0)');
    c.fillStyle = glow;
    c.fillRect(0, 0, this.cssW, this.cssH);

    // the floor sheet's own shadow on the ink, then the cream floor
    const floorPath = new Path2D();
    for (let y = 0; y < v.h; y++) for (let x = 0; x < v.w; x++) if (floorCell(x, y)) floorPath.rect(this.ox + x * s - 0.5, this.oy + y * s - 0.5, s + 1, s + 1);
    c.save();
    c.fillStyle = '#000';
    c.translate(s * 0.12, s * 0.16);
    c.fill(floorPath);
    c.restore();
    c.fillStyle = T.paper;
    c.fill(floorPath);

    // floor tiles: faint seams and a little tonal variation, so steps are easy to count
    c.save();
    c.clip(floorPath);
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (!floorCell(x, y)) continue;
        const px = this.ox + x * s;
        const py = this.oy + y * s;
        c.fillStyle = `rgba(120, 90, 50, ${0.02 + rng.next() * 0.05})`;
        c.fillRect(px, py, s, s);
        c.strokeStyle = 'rgba(80, 58, 30, 0.16)';
        c.lineWidth = 1;
        c.strokeRect(px + 0.5, py + 0.5, s - 1, s - 1);
      }
    }
    // paper fibres
    for (let i = 0; i < 260; i++) {
      c.strokeStyle = `rgba(90, 66, 36, ${0.05 + rng.next() * 0.07})`;
      c.lineWidth = 0.6;
      const x = this.ox + rng.next() * v.w * s;
      const y = this.oy + rng.next() * v.h * s;
      const a = rng.next() * Math.PI;
      const l = 3 + rng.next() * 9;
      c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 2, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
    }
    // long hard wall shadows, cast across the floor
    const sh = document.createElement('canvas');
    sh.width = cv.width; sh.height = cv.height;
    const sc = sh.getContext('2d');
    sc.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    sc.fillStyle = '#000';
    const L = WALL_H * s;
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (floorCell(x, y)) continue;
        const near = floorCell(x + 1, y) || floorCell(x, y + 1) || floorCell(x + 1, y + 1) || floorCell(x + 2, y + 1) || floorCell(x + 1, y + 2);
        if (!near) continue;
        this.extrude(sc, this.ox + x * s, this.oy + y * s, s, s, L);
      }
    }
    c.globalAlpha = 0.2;
    c.drawImage(sh, 0, 0, this.cssW, this.cssH);
    c.globalAlpha = 1;
    // start mark: a chalk circle and a red X
    const sx = this.cx(v.start); const sy = this.cy(v.start);
    c.setLineDash([3, 4]);
    c.strokeStyle = 'rgba(18,16,20,0.35)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(sx, sy, s * 0.34, 0, Math.PI * 2); c.stroke();
    c.setLineDash([]);
    c.restore();

    // walls: black ink cut with a slightly uneven knife, with a faint rim of light
    c.fillStyle = T.ink;
    c.strokeStyle = 'rgba(239,228,204,0.10)';
    c.lineWidth = 1;
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (floorCell(x, y)) continue;
        const touches = floorCell(x - 1, y) || floorCell(x + 1, y) || floorCell(x, y - 1) || floorCell(x, y + 1) || floorCell(x - 1, y - 1) || floorCell(x + 1, y + 1) || floorCell(x - 1, y + 1) || floorCell(x + 1, y - 1);
        if (!touches) continue;
        const j = () => (rng.next() - 0.5) * s * 0.07;
        const px = this.ox + x * s; const py = this.oy + y * s; const e = s * 0.03;
        c.beginPath();
        c.moveTo(px - e + j(), py - e + j());
        c.lineTo(px + s / 2 + j(), py - e + j());
        c.lineTo(px + s + e + j(), py - e + j());
        c.lineTo(px + s + e + j(), py + s / 2 + j());
        c.lineTo(px + s + e + j(), py + s + e + j());
        c.lineTo(px + s / 2 + j(), py + s + e + j());
        c.lineTo(px - e + j(), py + s + e + j());
        c.lineTo(px - e + j(), py + s / 2 + j());
        c.closePath();
        c.fill();
      }
    }
    // rim light along wall edges that face the floor (down and right faces catch none)
    c.strokeStyle = 'rgba(239,228,204,0.16)';
    c.lineWidth = 1.2;
    for (let y = 0; y < v.h; y++) {
      for (let x = 0; x < v.w; x++) {
        if (floorCell(x, y)) continue;
        const px = this.ox + x * s; const py = this.oy + y * s;
        c.beginPath();
        if (floorCell(x, y + 1)) { c.moveTo(px, py + s - 1); c.lineTo(px + s, py + s - 1); }
        if (floorCell(x + 1, y)) { c.moveTo(px + s - 1, py); c.lineTo(px + s - 1, py + s); }
        c.stroke();
      }
    }
    return cv;
  }

  // A box extruded along the light: the long shadow of a block of height L.
  extrude(c, x, y, w, h, L) {
    const dx = SHADOW[0] * L; const dy = SHADOW[1] * L;
    c.beginPath();
    c.moveTo(x, y); c.lineTo(x + w, y); c.lineTo(x + w + dx, y + dy); c.lineTo(x + w + dx, y + h + dy); c.lineTo(x + dx, y + h + dy); c.lineTo(x, y + h);
    c.closePath();
    c.fill();
  }

  makeGrain() {
    const cv = document.createElement('canvas');
    cv.width = 160; cv.height = 160;
    const c = cv.getContext('2d');
    const img = c.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.random() * 255;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v;
      img.data[i + 3] = Math.random() < 0.5 ? 28 : 0;
    }
    c.putImageData(img, 0, 0);
    return cv;
  }

  // ---------- per frame ----------
  draw() {
    const c = this.ctx;
    const g = this.game;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (!g) { c.fillStyle = T.ink; c.fillRect(0, 0, this.cssW, this.cssH); return; }
    const sk = this.shake;
    if (sk) c.translate((Math.random() - 0.5) * sk, (Math.random() - 0.5) * sk);
    c.drawImage(this.base, 0, 0, this.cssW, this.cssH);
    const v = g.vault;
    const s = this.s;
    const held = heldKeys(v, g.pos);

    this.drawPaths(c);
    for (const [key, cells] of Object.entries(v.plates)) for (const p of cells) this.drawPlate(c, p, key, held.has(key));
    this.drawGem(c);
    this.drawShadows(c);
    v.gates.forEach((gate, i) => this.drawGate(c, gate, this.gateOpen[i] ?? 0));
    // echoes first, the thief on top; lower rows drawn later
    const order = this.bodies.map((b, i) => i).sort((a, b) => (a === 0) - (b === 0) || this.bodies[a].y - this.bodies[b].y);
    for (const i of order) this.drawBody(c, i);
    for (const p of this.particles) {
      c.save();
      c.globalAlpha = Math.min(1, p.life / 0.3);
      c.translate(p.x, p.y); c.rotate(p.rot);
      c.fillStyle = p.color;
      c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      c.restore();
    }
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    // vignette, grain, rewind wipe, flash
    const vg = c.createRadialGradient(this.cssW / 2, this.cssH / 2, this.cssH * 0.35, this.cssW / 2, this.cssH / 2, this.cssW * 0.72);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.55)');
    c.fillStyle = vg;
    c.fillRect(0, 0, this.cssW, this.cssH);
    c.globalAlpha = 0.5;
    c.fillStyle = c.createPattern(this.grain, 'repeat');
    c.save();
    c.translate(Math.floor(Math.random() * 160), Math.floor(Math.random() * 160));
    c.fillRect(-160, -160, this.cssW + 160, this.cssH + 160);
    c.restore();
    c.globalAlpha = 1;
    if (this.wipe > 0) {
      const w = this.wipe;
      c.fillStyle = `rgba(142,22,38,${w * 0.45})`;
      c.fillRect(0, 0, this.cssW, this.cssH);
      c.fillStyle = `rgba(18,16,20,${w * 0.9})`;
      const band = this.cssW * (1 - w);
      c.fillRect(band - 40, 0, 40, this.cssH);
      for (let y = 0; y < this.cssH; y += 6) { c.fillStyle = `rgba(0,0,0,${w * 0.25})`; c.fillRect(0, y, this.cssW, 2); }
    }
    if (this.flash > 0) { c.fillStyle = `rgba(239,228,204,${this.flash * 0.35})`; c.fillRect(0, 0, this.cssW, this.cssH); }
  }

  // Each echo's remaining recording as a dashed red trail, so you can plan around it.
  drawPaths(c) {
    const g = this.game;
    const v = g.vault;
    c.save();
    c.setLineDash([this.s * 0.08, this.s * 0.12]);
    c.lineWidth = Math.max(1.5, this.s * 0.045);
    c.lineCap = 'round';
    g.echoes.forEach((rec, e) => {
      let cell = g.pos[e + 1];
      const pts = [[this.cx(cell), this.cy(cell)]];
      // walk the rest of the recording through an empty room (doors open), as a guide
      for (let t = g.turn; t < rec.length; t++) {
        const [dx, dy] = MOVES[rec[t]];
        const x = (cell % v.w) + dx; const y = Math.floor(cell / v.w) + dy;
        const n = y * v.w + x;
        if ('# '.includes(v.tiles[n]) || v.tiles[n] === undefined) continue;
        cell = n;
        pts.push([this.cx(cell), this.cy(cell)]);
      }
      if (pts.length < 2) return;
      c.strokeStyle = 'rgba(215,38,61,0.45)';
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
      const [ex, ey] = pts[pts.length - 1];
      c.setLineDash([]);
      c.fillStyle = 'rgba(215,38,61,0.5)';
      c.beginPath(); c.arc(ex, ey, this.s * 0.07, 0, Math.PI * 2); c.fill();
      c.setLineDash([this.s * 0.08, this.s * 0.12]);
    });
    c.restore();
  }

  drawPlate(c, cell, key, down) {
    const s = this.s;
    const x = this.cx(cell); const y = this.cy(cell);
    const r = s * 0.33;
    const lift = down ? s * 0.01 : s * 0.05;
    const pulse = this.press[key] || 0;
    c.fillStyle = 'rgba(40,24,10,0.35)';
    c.beginPath(); c.arc(x + lift * 1.6, y + lift * 1.2, r, 0, Math.PI * 2); c.fill();
    c.fillStyle = down ? T.red2 : T.red;
    c.beginPath(); c.arc(x, y, r * (1 + pulse * 0.12), 0, Math.PI * 2); c.fill();
    c.strokeStyle = 'rgba(18,16,20,0.5)';
    c.lineWidth = 1.5;
    c.beginPath(); c.arc(x, y, r * 0.82, 0, Math.PI * 2); c.stroke();
    c.fillStyle = T.paper;
    symbolPath(c, key, x, y, r * 0.38);
    c.fill();
  }

  drawGem(c) {
    const s = this.s;
    const v = this.game.vault;
    const x = this.cx(v.gem);
    const bob = Math.sin(this.t * 2.4) * s * 0.04;
    const y = this.cy(v.gem) - s * 0.06 + bob;
    const r = s * 0.27;
    // pedestal
    c.fillStyle = T.ink;
    c.fillRect(x - s * 0.22, this.cy(v.gem) + s * 0.2, s * 0.44, s * 0.12);
    // long shadow of the jewel
    c.fillStyle = 'rgba(40,24,10,0.22)';
    c.beginPath(); c.ellipse(x + s * 0.3, this.cy(v.gem) + s * 0.3, s * 0.32, s * 0.09, 0.5, 0, Math.PI * 2); c.fill();
    // faceted cut jewel
    const top = y - r * 0.55; const mid = y - r * 0.1; const bot = y + r * 0.95;
    c.fillStyle = T.red;
    c.beginPath(); c.moveTo(x - r, mid); c.lineTo(x - r * 0.55, top); c.lineTo(x + r * 0.55, top); c.lineTo(x + r, mid); c.lineTo(x, bot); c.closePath(); c.fill();
    c.fillStyle = '#f0596b';
    c.beginPath(); c.moveTo(x - r * 0.55, top); c.lineTo(x + r * 0.55, top); c.lineTo(x + r * 0.3, mid); c.lineTo(x - r * 0.3, mid); c.closePath(); c.fill();
    c.fillStyle = T.red2;
    c.beginPath(); c.moveTo(x + r * 0.3, mid); c.lineTo(x + r, mid); c.lineTo(x, bot); c.closePath(); c.fill();
    // glint
    const gl = (Math.sin(this.t * 3) + 1) / 2;
    c.fillStyle = `rgba(255,246,228,${0.4 + gl * 0.6})`;
    const gx = x - r * 0.3; const gy = top + r * 0.15; const gs = s * (0.05 + gl * 0.05);
    c.beginPath(); c.moveTo(gx, gy - gs); c.lineTo(gx + gs * 0.3, gy); c.lineTo(gx, gy + gs); c.lineTo(gx - gs * 0.3, gy); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(gx - gs, gy); c.lineTo(gx, gy - gs * 0.3); c.lineTo(gx + gs, gy); c.lineTo(gx, gy + gs * 0.3); c.closePath(); c.fill();
  }

  // Long shadows for closed gates and for everybody standing in the room.
  drawShadows(c) {
    const s = this.s;
    const g = this.game;
    c.save();
    c.fillStyle = 'rgba(40,24,10,0.2)';
    g.vault.gates.forEach((gate, i) => {
      const shut = 1 - (this.gateOpen[i] ?? 0);
      if (shut <= 0.02) return;
      this.extrude(c, this.cx(gate.cell) - s / 2, this.cy(gate.cell) - s / 2, s, s, WALL_H * s * 0.8 * shut);
    });
    for (const [i, b] of this.bodies.entries()) {
      if (g.pos[i] < 0) continue;
      const fx = b.x; const fy = b.y + s * 0.38;
      c.setTransform(this.dpr, 0, this.dpr * -SHADOW[0] * 1.1, this.dpr * -SHADOW[1] * 1.1, this.dpr * fx, this.dpr * fy);
      c.globalAlpha = i === 0 ? 1 : 0.5;
      thiefPath(c, s * 0.95, b.facing, b.step, 0);
      c.fill();
      c.globalAlpha = 1;
    }
    c.restore();
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  // Doors are ink bars that slide into the wall; shutters are hatched panels that drop.
  drawGate(c, gate, open) {
    const s = this.s;
    const x = this.cx(gate.cell) - s / 2; const y = this.cy(gate.cell) - s / 2;
    const v = this.game.vault;
    const w = v.w;
    const horizontal = !'# '.includes(v.tiles[gate.cell - 1] ?? '#') || !'# '.includes(v.tiles[gate.cell + 1] ?? '#');
    const verticalPassage = !'# '.includes(v.tiles[gate.cell - w] ?? '#') || !'# '.includes(v.tiles[gate.cell + w] ?? '#');
    const shut = 1 - open;
    c.save();
    c.beginPath(); c.rect(x - 1, y - 1, s + 2, s + 2); c.clip();
    // the slot the gate lives in
    c.fillStyle = 'rgba(18,16,20,0.12)';
    c.fillRect(x, y, s, s);
    if (!gate.inverse) {
      // bars across the passage, sliding sideways into the wall
      const n = 4;
      const across = verticalPassage || !horizontal;
      for (let i = 0; i < n; i++) {
        const t = (i + 0.5) / n;
        const len = s * shut;
        c.fillStyle = T.ink;
        if (across) c.fillRect(x + t * s - s * 0.06, y, s * 0.12, Math.max(0, len));
        else c.fillRect(x, y + t * s - s * 0.06, Math.max(0, len), s * 0.12);
      }
      if (shut > 0.05) {
        c.fillStyle = T.ink;
        if (across) c.fillRect(x, y + len(s, shut) - s * 0.1, s, s * 0.1);
        else c.fillRect(x + len(s, shut) - s * 0.1, y, s * 0.1, s);
      }
    } else {
      // a striped shutter that drops from above
      const h = s * shut;
      c.fillStyle = T.ink;
      c.fillRect(x, y, s, h);
      c.save();
      c.beginPath(); c.rect(x, y, s, h); c.clip();
      c.strokeStyle = T.red;
      c.lineWidth = s * 0.09;
      for (let k = -s; k < s * 2; k += s * 0.28) { c.beginPath(); c.moveTo(x + k, y); c.lineTo(x + k + s, y + s); c.stroke(); }
      c.restore();
    }
    c.restore();
    // the badge: which plate drives it. Solid = opens, hollow = shuts.
    const bx = this.cx(gate.cell); const by = this.cy(gate.cell);
    const br = s * 0.17;
    c.fillStyle = gate.inverse ? T.ink : T.paper;
    c.strokeStyle = T.red;
    c.lineWidth = Math.max(1.5, s * 0.05);
    c.beginPath(); c.arc(bx, by, br * 1.45, 0, Math.PI * 2);
    c.globalAlpha = 0.35 + shut * 0.65;
    c.fill(); c.stroke();
    symbolPath(c, gate.key, bx, by, br * 0.62);
    if (gate.inverse) { c.stroke(); } else { c.fillStyle = T.red; c.fill(); }
    c.globalAlpha = 1;
  }

  drawBody(c, i) {
    const b = this.bodies[i];
    const s = this.s;
    const g = this.game;
    const echo = i > 0;
    const hop = b.t < 1 ? Math.sin(b.t * Math.PI) * s * 0.06 : 0;
    const bump = Math.sin(b.bump * Math.PI) * s * 0.12;
    const x = b.x + b.bdx * bump;
    const y = b.y + s * 0.4 - hop + b.bdy * bump;
    const flap = Math.sin(this.t * 6 + i);
    c.save();
    c.translate(x, y);
    if (echo) {
      // a red after-image trail, then the hollow red figure
      const jit = Math.sin(this.t * 13 + i * 2) * s * 0.02;
      c.globalAlpha = 0.18;
      c.fillStyle = T.red;
      thiefPath(c, s * 0.95, b.facing, b.step, flap); c.save(); c.translate(-b.facing * s * 0.1 + jit, 0); c.fill(); c.restore();
      c.globalAlpha = 0.5;
      thiefPath(c, s * 0.95, b.facing, b.step, flap);
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = T.red2;
      c.lineWidth = Math.max(1, s * 0.03);
      c.stroke();
      // echo number on the hat
      c.fillStyle = T.paper;
      c.font = `${Math.round(s * 0.26)}px "Bebas Neue", sans-serif`;
      c.textAlign = 'center';
      c.fillText(String(i), 0, -s * 1.0);
    } else {
      c.fillStyle = T.ink;
      thiefPath(c, s * 0.95, b.facing, b.step, flap);
      c.fill();
      c.fillStyle = T.red;
      scarfPath(c, s * 0.95, b.facing, this.t);
      c.fill();
      // the eye glint under the hat brim
      c.fillStyle = T.paper;
      c.fillRect(b.facing * s * 0.05 - s * 0.02, -s * 0.73, s * 0.04, s * 0.02);
      if (g.won) {
        c.fillStyle = T.red;
        c.beginPath(); c.arc(b.facing * s * 0.22, -s * 0.5, s * 0.08, 0, Math.PI * 2); c.fill();
      }
    }
    c.restore();
  }
}

function len(s, shut) { return s * shut; }

// A standing figure for the title card: the thief, or a red echo.
export function drawFigure(c, x, y, s, { echo = false, facing = 1, t = 0, alpha = 1 } = {}) {
  c.save();
  c.translate(x, y);
  c.globalAlpha = alpha * (echo ? 0.55 : 1);
  c.fillStyle = echo ? T.red : T.ink;
  thiefPath(c, s, facing, 0, Math.sin(t * 6));
  c.fill();
  if (echo) { c.globalAlpha = alpha; c.strokeStyle = T.red2; c.lineWidth = Math.max(1, s * 0.03); c.stroke(); }
  else { c.fillStyle = T.red; scarfPath(c, s, facing, t); c.fill(); }
  c.restore();
}
