// Echo Thief sound: every sound is synthesized with the Web Audio API (no files).
// Mood: a muted noir jazz club. Upright bass plucks, brushed drums, vibraphone and
// rhodes, tape and vinyl texture. All levels are gentle; nothing 8-bit.
//
// Graph:  sfx ──────────────┐
//         music → lowpass → duck ┼→ master (0.5) → soft compressor → speakers
//         reverb (generated noise impulse) ┘
//
// Every exported function is safe before init() and when Web Audio is missing: it
// does nothing and never throws. Call audio.init() from the first user gesture.

const KEY_MUTED = 'echo-thief.muted';
const KEY_MUSIC = 'echo-thief.music';
const MASTER = 0.5;

const store = {
  get(k) { try { return globalThis.localStorage?.getItem(k) ?? null; } catch { return null; } },
  set(k, v) { try { globalThis.localStorage?.setItem(k, v); } catch { /* private mode */ } },
};

let muted = store.get(KEY_MUTED) === '1';
let musicOn = store.get(KEY_MUSIC) !== '0'; // default on

let ctx = null; // AudioContext, created lazily by init()
let offline = false; // true when a test swaps in an OfflineAudioContext
let master, sfxBus, verbIn, musicBus, musicLP, musicDuck, noiseBuf, crackleBuf;

const mtof = (n) => 440 * Math.pow(2, (n - 69) / 12);
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (x, a = -1, b = 1) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- the graph

function build() {
  const sr = ctx.sampleRate;
  master = ctx.createGain();
  master.gain.value = muted ? 0 : MASTER;
  const comp = ctx.createDynamicsCompressor(); // soft glue, catches stacked footsteps
  comp.threshold.value = -20; comp.knee.value = 14; comp.ratio.value = 3.5;
  comp.attack.value = 0.004; comp.release.value = 0.25;
  master.connect(comp); comp.connect(ctx.destination);

  sfxBus = ctx.createGain(); sfxBus.gain.value = 1.6; sfxBus.connect(master);

  // Reverb: a stereo impulse of decaying noise that darkens as it fades (a small club).
  const len = Math.floor(sr * 2.6);
  const ir = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    let y = 0;
    for (let i = 0; i < len; i++) {
      const p = i / len;
      y += ((Math.random() * 2 - 1) - y) * (0.55 - 0.45 * p); // one-pole lowpass, closing
      d[i] = y * Math.pow(1 - p, 3.2);
    }
  }
  const conv = ctx.createConvolver(); conv.buffer = ir;
  const pre = ctx.createDelay(0.1); pre.delayTime.value = 0.025;
  const verbOut = ctx.createGain(); verbOut.gain.value = 0.6;
  verbIn = ctx.createGain();
  verbIn.connect(pre); pre.connect(conv); conv.connect(verbOut); verbOut.connect(master);

  // Music bus: level → tone (opens with intensity) → duck (dips under big effects).
  musicBus = ctx.createGain(); musicBus.gain.value = 0.0001;
  musicLP = ctx.createBiquadFilter(); musicLP.type = 'lowpass'; musicLP.Q.value = 0.5;
  musicLP.frequency.value = 2400;
  musicDuck = ctx.createGain();
  const musicSend = ctx.createGain(); musicSend.gain.value = 0.22;
  musicBus.connect(musicLP); musicLP.connect(musicDuck); musicDuck.connect(master);
  musicDuck.connect(musicSend); musicSend.connect(verbIn);

  // 2 s of white noise shared by every noisy sound (read from random offsets).
  noiseBuf = ctx.createBuffer(1, sr * 2, sr);
  const nd = noiseBuf.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

  // Vinyl/tape bed: soft hiss plus sparse crackles. An odd length hides the loop.
  crackleBuf = ctx.createBuffer(1, Math.floor(sr * 6.7), sr);
  const cd = crackleBuf.getChannelData(0);
  let h = 0;
  for (let i = 0; i < cd.length; i++) { h += ((Math.random() * 2 - 1) - h) * 0.2; cd[i] = h * 0.05; }
  for (let k = 0; k < 6.7 * 9; k++) {
    const at = Math.floor(Math.random() * (cd.length - 200));
    const amp = rand(0.08, 0.5) * (Math.random() < 0.5 ? -1 : 1);
    const n = Math.floor(rand(8, 60));
    for (let j = 0; j < n; j++) cd[at + j] += amp * (Math.random() * 2 - 1) * Math.pow(1 - j / n, 2);
  }

  if (!offline && globalThis.document) {
    // Save CPU (and avoid a late burst) while the tab is hidden.
    document.addEventListener('visibilitychange', () => {
      try { if (document.hidden) ctx.suspend(); else ctx.resume(); } catch { /* ignore */ }
    });
  }
}

// Can we make sound right now? (Skips work while muted or before the first gesture.)
function live() {
  if (!ctx || muted) return false;
  if (offline) return true;
  if (ctx.state !== 'running') { ctx.resume?.().catch(() => {}); return false; }
  return true;
}

// ---------------------------------------------------------------- building blocks

// A voice: one short-lived gain → [lowpass] → [pan] → bus (+ reverb send).
// Every node made for the sound is registered and disconnected when it is done,
// so nothing piles up however long the game runs.
function voice(t, dur, { wet = 0.12, pan = 0, level = 1, lp = 0, dest = sfxBus } = {}) {
  const nodes = [];
  const g = ctx.createGain(); g.gain.value = level; nodes.push(g);
  let last = g;
  if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; last.connect(f); last = f; nodes.push(f); }
  if (pan && ctx.createStereoPanner) {
    const p = ctx.createStereoPanner(); p.pan.value = clamp(pan); last.connect(p); last = p; nodes.push(p);
  }
  last.connect(dest);
  if (wet > 0) { const s = ctx.createGain(); s.gain.value = wet; last.connect(s); s.connect(verbIn); nodes.push(s); }
  const ms = Math.max(0, t - ctx.currentTime + dur + 0.4) * 1000;
  setTimeout(() => { for (const n of nodes) { try { n.disconnect(); } catch { /* gone */ } } }, ms);
  return { in: g, t, add(n) { nodes.push(n); return n; } };
}

// Exponential attack/decay envelope (sounds natural, never clicks).
function env(v, t, a, peak, d) {
  const g = v.add(ctx.createGain());
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  return g;
}

// An oscillator with an envelope and an optional pitch glide.
function osc(v, { type = 'sine', f, f2, glide, t = v.t, a = 0.004, d = 0.2, peak = 0.2, detune = 0, dest = v.in }) {
  const o = v.add(ctx.createOscillator());
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + (glide ?? a + d));
  o.detune.value = detune;
  const g = env(v, t, a, peak, d);
  o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + a + d + 0.05);
  return o;
}

// Filtered noise with an envelope and an optional filter sweep.
function noise(v, { t = v.t, a = 0.002, d = 0.1, peak = 0.2, type = 'bandpass', f = 1000, f2, Q = 1, rate = 1, dest = v.in }) {
  const s = v.add(ctx.createBufferSource());
  s.buffer = noiseBuf; s.playbackRate.value = rate;
  const fl = v.add(ctx.createBiquadFilter());
  fl.type = type; fl.Q.value = Q;
  fl.frequency.setValueAtTime(f, t);
  if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + a + d);
  const g = env(v, t, a, peak, d);
  s.connect(fl); fl.connect(g); g.connect(dest);
  s.start(t, Math.random() * 1.4); s.stop(t + a + d + 0.05);
  return g;
}

// ---------------------------------------------------------------- instruments

// Upright bass: triangle through a lowpass that closes fast, plus a finger thump.
function pluck(v, t, n, peak = 0.3, dur = 0.6) {
  const f = mtof(n);
  const lp = v.add(ctx.createBiquadFilter());
  lp.type = 'lowpass'; lp.Q.value = 2.5;
  lp.frequency.setValueAtTime(f * 10, t);
  lp.frequency.exponentialRampToValueAtTime(f * 2.2, t + 0.14);
  lp.connect(v.in);
  osc(v, { type: 'triangle', f: f * 1.015, f2: f, glide: 0.04, t, a: 0.006, d: dur, peak, dest: lp });
  osc(v, { f, t, a: 0.008, d: dur * 1.1, peak: peak * 0.6, dest: lp });
  noise(v, { t, d: 0.025, peak: peak * 0.3, type: 'lowpass', f: 700 });
}

// Vibraphone: fundamental + 4th and 10th partials (bar modes), motor tremolo.
function vibe(v, t, n, peak = 0.1, dur = 1.6) {
  const f = mtof(n);
  const trem = v.add(ctx.createGain()); trem.connect(v.in);
  const lfo = v.add(ctx.createOscillator()); lfo.frequency.value = 5.4;
  const depth = v.add(ctx.createGain()); depth.gain.value = 0.22;
  lfo.connect(depth); depth.connect(trem.gain);
  lfo.start(t); lfo.stop(t + dur + 0.1);
  osc(v, { f, t, a: 0.002, d: dur, peak, dest: trem });
  osc(v, { f: f * 4, t, a: 0.001, d: dur * 0.22, peak: peak * 0.3, dest: trem });
  if (f * 10 < ctx.sampleRate / 2.5) osc(v, { f: f * 10, t, a: 0.001, d: 0.05, peak: peak * 0.08, dest: trem });
}

// Rhodes-ish electric piano: a 1:1 FM pair whose brightness fades after the strike.
function rhodes(v, t, n, peak = 0.04, dur = 1.4) {
  const f = mtof(n);
  const car = osc(v, { f, t, a: 0.004, d: dur, peak });
  const mod = v.add(ctx.createOscillator()); mod.frequency.value = f;
  const idx = v.add(ctx.createGain());
  idx.gain.setValueAtTime(f * 1.3, t);
  idx.gain.exponentialRampToValueAtTime(f * 0.04, t + 0.6);
  mod.connect(idx); idx.connect(car.frequency);
  mod.start(t); mod.stop(t + dur + 0.1);
}

// Briefly lower the music under a big effect.
function duck(depth = 0.35, hold = 0.6) {
  if (!musicDuck) return;
  const now = ctx.currentTime, g = musicDuck.gain;
  g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
  g.setTargetAtTime(depth, now, 0.03); g.setTargetAtTime(1, now + hold, 0.35);
}

// Run a sound only when audio is live; never let an error escape into the game.
const sfx = (fn) => (...args) => { try { if (live()) fn(ctx.currentTime + 0.005, ...args); } catch { /* stay silent */ } };

// ---------------------------------------------------------------- effects

let stepLog = []; // recent step times, to cap how many land at once
let tickTock = false;
let lastHover = -1;

const fx = {
  step: sfx((now, isEcho) => {
    stepLog = stepLog.filter((x) => now - x < 0.05);
    if (stepLog.length >= 5) return;
    stepLog.push(now);
    const t = now + (isEcho ? rand(0.015, 0.05) : rand(0, 0.008));
    const v = voice(t, 0.5, isEcho
      ? { wet: 0.6, pan: rand(-0.45, 0.45), level: 0.34, lp: 1400 }
      : { wet: 0.07, pan: rand(-0.15, 0.15), level: 1 });
    const det = isEcho ? rand(-80, -35) : rand(-40, 40);
    const f = rand(110, 140);
    osc(v, { f, f2: f * 0.5, t, a: 0.003, d: isEcho ? 0.16 : 0.11, peak: 0.4, detune: det }); // heel
    noise(v, { t: t + 0.006, d: isEcho ? 0.12 : 0.06, peak: 0.22, f: rand(900, 1500), Q: 1.2, rate: isEcho ? 0.8 : 1 }); // sole scuff
  }),

  bump: sfx((t) => {
    const v = voice(t, 0.4, { wet: 0.1, level: 0.9 });
    osc(v, { f: 78, f2: 42, t, a: 0.003, d: 0.22, peak: 0.45 });
    osc(v, { type: 'triangle', f: 150, f2: 90, t, a: 0.002, d: 0.07, peak: 0.08 });
    noise(v, { t, d: 0.12, peak: 0.3, type: 'lowpass', f: 380 });
  }),

  press: sfx((t) => {
    const v = voice(t, 0.3, { wet: 0.1, level: 0.8 });
    noise(v, { t, d: 0.012, peak: 0.22, type: 'highpass', f: 3500 });
    osc(v, { f: 1600, f2: 1100, t, a: 0.001, d: 0.02, peak: 0.04 });
    osc(v, { f: 165, f2: 85, t: t + 0.012, a: 0.003, d: 0.08, peak: 0.28 }); // plate sinks
  }),

  release: sfx((t) => {
    const v = voice(t, 0.3, { wet: 0.12, level: 0.7 });
    noise(v, { t, d: 0.01, peak: 0.16, type: 'highpass', f: 4500 });
    osc(v, { f: 900, f2: 1500, t, a: 0.002, d: 0.06, peak: 0.035 }); // spring
    noise(v, { t: t + 0.035, d: 0.008, peak: 0.1, type: 'highpass', f: 5000 });
    osc(v, { f: 120, f2: 160, t, a: 0.003, d: 0.07, peak: 0.22 });
  }),

  gateOpen: sfx((t) => {
    const v = voice(t, 0.8, { wet: 0.25, level: 0.8 });
    noise(v, { t, a: 0.05, d: 0.42, peak: 0.16, f: 700, f2: 2200, Q: 4 }); // bars scrape in the track
    noise(v, { t, a: 0.03, d: 0.4, peak: 0.18, type: 'lowpass', f: 220 }); // rumble
    for (const p of [420, 1137, 1873, 2690]) osc(v, { f: p, f2: p * 0.985, t, a: 0.002, d: 0.5, peak: 0.022 });
    noise(v, { t: t + 0.46, d: 0.015, peak: 0.14, type: 'highpass', f: 3000 }); // latch
    osc(v, { f: 2200, t: t + 0.46, a: 0.001, d: 0.03, peak: 0.025 });
  }),

  gateShut: sfx((t) => {
    const v = voice(t, 0.9, { wet: 0.3, level: 0.85 });
    noise(v, { t, a: 0.01, d: 0.06, peak: 0.1, f: 1800, Q: 3 }); // quick slide
    const s = t + 0.06;
    osc(v, { f: 72, f2: 38, t: s, a: 0.003, d: 0.35, peak: 0.5 }); // slam
    noise(v, { t: s, d: 0.25, peak: 0.38, type: 'lowpass', f: 1300, f2: 280 });
    for (const p of [310, 857, 1430, 2210, 3170]) osc(v, { f: p, t: s, a: 0.001, d: 0.35, peak: 0.028 }); // clank
    duck(0.6, 0.2);
  }),

  // The signature: a tape spooling back. Whoosh + a chord diving in pitch with
  // flutter + a reverse-cymbal swell that snaps off as the tape catches.
  rewind: sfx((t) => {
    const v = voice(t, 1.1, { wet: 0.35, level: 0.9 });
    noise(v, { t, a: 0.15, d: 0.62, peak: 0.3, f: 2600, f2: 260, Q: 1.4 }); // whoosh
    const lp = v.add(ctx.createBiquadFilter()); lp.type = 'lowpass'; lp.frequency.value = 2400; lp.connect(v.in);
    const flutter = v.add(ctx.createOscillator()); flutter.frequency.value = 9;
    const fdepth = v.add(ctx.createGain()); fdepth.gain.value = 30; flutter.connect(fdepth);
    flutter.start(t); flutter.stop(t + 0.85);
    for (const n of [74, 77, 81, 84]) { // Dm7 up high, spooled down two octaves and more
      const o = osc(v, { type: 'triangle', f: mtof(n), f2: mtof(n) / 6, glide: 0.72, t, a: 0.03, d: 0.7, peak: 0.05, dest: lp });
      fdepth.connect(o.detune);
    }
    noise(v, { t, a: 0.62, d: 0.08, peak: 0.2, type: 'highpass', f: 5500, Q: 0.5 }); // reverse cymbal
    osc(v, { f: 95, f2: 45, t: t + 0.74, a: 0.003, d: 0.2, peak: 0.4 }); // tape catches
    noise(v, { t: t + 0.74, d: 0.02, peak: 0.12, type: 'highpass', f: 2500 });
    duck(0.25, 0.8);
  }),

  retry: sfx((t) => {
    const v = voice(t, 0.6, { wet: 0.25, level: 0.6 });
    noise(v, { t, a: 0.08, d: 0.3, peak: 0.22, f: 2000, f2: 300, Q: 1.4 });
    osc(v, { type: 'triangle', f: mtof(77), f2: mtof(77) / 4, glide: 0.36, t, a: 0.02, d: 0.34, peak: 0.06 });
    osc(v, { f: 90, f2: 50, t: t + 0.36, a: 0.003, d: 0.14, peak: 0.25 });
    duck(0.5, 0.4);
  }),

  undo: sfx((t) => {
    const v = voice(t, 0.2, { wet: 0.06, level: 0.6 });
    noise(v, { t, d: 0.01, peak: 0.2, type: 'highpass', f: 5000 });
    osc(v, { f: 2600, f2: 2000, t, a: 0.001, d: 0.03, peak: 0.05 });
    noise(v, { t: t + 0.04, d: 0.006, peak: 0.08, type: 'highpass', f: 4000 });
  }),

  // Out of time: a low dark hit, a dissonant muted stab and a tired alarm-bell trill.
  timeup: sfx((t) => {
    const v = voice(t, 1.4, { wet: 0.3, level: 0.85 });
    osc(v, { f: 58, f2: 40, t, a: 0.004, d: 0.9, peak: 0.5 });
    noise(v, { t, d: 0.4, peak: 0.25, type: 'lowpass', f: 420 });
    pluck(v, t, 34, 0.3, 0.9); // Bb1 against the D minor: tension
    for (const n of [58, 59]) osc(v, { type: 'triangle', f: mtof(n), t, a: 0.005, d: 0.5, peak: 0.05 });
    for (let i = 0; i < 8; i++) {
      const s = t + 0.08 + i * 0.055, k = 1 - i / 10;
      for (const [r, p] of [[1, 0.03], [2.76, 0.016], [5.4, 0.008]]) osc(v, { f: 1180 * r, t: s, a: 0.001, d: 0.1, peak: p * k });
    }
    duck(0.3, 1.0);
  }),

  // Cracked: bass walks V → i under a vibraphone run that lands on an open D chord.
  win: sfx((t) => {
    const v = voice(t, 2.4, { wet: 0.35, level: 0.9 });
    pluck(v, t, 33, 0.32, 0.5); // A1
    pluck(v, t + 0.55, 38, 0.36, 1.3); // D2
    [65, 69, 72, 76, 81].forEach((n, i) => vibe(v, t + i * 0.09, n, 0.07, 0.8));
    for (const n of [62, 69, 74, 76, 78]) vibe(v, t + 0.55 + rand(0, 0.015), n, 0.055, 1.6); // D6/9 shimmer
    noise(v, { t: t + 0.55, a: 0.004, d: 1.1, peak: 0.04, f: 6000, Q: 0.7 }); // brushed ride
    noise(v, { t: t + 0.3, a: 0.2, d: 0.2, peak: 0.03, f: 2400, Q: 0.6 }); // brush swish into it
    duck(0.2, 1.5);
  }),

  stamp: sfx((t) => {
    const v = voice(t, 0.4, { wet: 0.15, level: 0.9 });
    osc(v, { f: 115, f2: 48, t, a: 0.002, d: 0.18, peak: 0.5 });
    noise(v, { t, d: 0.06, peak: 0.38, type: 'lowpass', f: 900 });
    noise(v, { t, d: 0.04, peak: 0.12, f: 2200, Q: 0.8 }); // paper slap
  }),

  click: sfx((t) => {
    const v = voice(t, 0.15, { wet: 0.04, level: 0.7 });
    osc(v, { f: 1300, f2: 800, t, a: 0.001, d: 0.035, peak: 0.1 });
    noise(v, { t, d: 0.01, peak: 0.08, type: 'highpass', f: 3000 });
  }),

  hover: sfx((t) => {
    if (t - lastHover < 0.05) return;
    lastHover = t;
    const v = voice(t, 0.1, { wet: 0.1, level: 0.6 });
    osc(v, { f: 2400, t, a: 0.001, d: 0.025, peak: 0.04 });
  }),

  tick: sfx((t) => {
    tickTock = !tickTock;
    const v = voice(t, 0.1, { wet: 0.05, level: 0.6 });
    noise(v, { t, d: 0.014, peak: 0.14, f: tickTock ? 4200 : 3600, Q: 2 });
    osc(v, { f: tickTock ? 3200 : 2700, t, a: 0.001, d: 0.015, peak: 0.012 });
  }),
};

// ---------------------------------------------------------------- music

// D minor, 92 bpm, swung. Two 4-bar progressions alternate (8-bar form).
const BPM = 92, SPB = 60 / BPM, SWING = 0.64, LOOKAHEAD = 0.15;
const CH = {
  Dm7: { root: 2, tones: [0, 3, 7, 10], voicing: [53, 57, 60, 64] },
  Bbmaj7: { root: 10, tones: [0, 4, 7, 11], voicing: [57, 60, 62, 65] },
  Gm7: { root: 7, tones: [0, 3, 7, 10], voicing: [53, 57, 58, 62] },
  Em7b5: { root: 4, tones: [0, 3, 6, 10], voicing: [55, 58, 62, 64] },
  A7b9: { root: 9, tones: [0, 4, 7, 10], voicing: [55, 58, 61, 64] },
};
const FORM = ['Dm7', 'Bbmaj7', 'Em7b5', 'A7b9', 'Dm7', 'Gm7', 'Em7b5', 'A7b9'].map((k) => CH[k]);

const M = { want: false, on: false, timer: 0, next: 0, beat: 0, intensity: 0.3, bass: 38, lead: 74, crackle: null };

// The octave of pitch class `pc` nearest to `prev`, within [lo, hi].
function near(pc, prev, lo, hi) {
  let best = lo, bd = 1e9;
  for (let n = lo; n <= hi; n++) {
    if (((n % 12) + 12) % 12 !== pc) continue;
    const d = Math.abs(n - prev) + Math.random() * 0.5;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

// Walking bass: root on 1, chord tones in the middle, a chromatic approach on 4.
function bassNote(beat, chord, next, walking) {
  const pc = (iv) => (chord.root + iv) % 12;
  let n;
  if (beat === 0) n = near(chord.root, M.bass, 31, 45);
  else if (beat === 3 && walking) {
    const target = near(next.root, M.bass, 31, 45);
    n = Math.random() < 0.75 ? target + pick([-1, 1]) : near((next.root + 7) % 12, M.bass, 31, 47);
  } else if (beat === 2 && !walking) n = near(pc(7), M.bass, 31, 47);
  else n = near(pc(pick(chord.tones.slice(1))), M.bass, 31, 47);
  M.bass = n;
  return n;
}

function playBeat(b, t) {
  const i = M.intensity, beat = b % 4, bar = Math.floor(b / 4) % 8;
  const chord = FORM[bar], next = FORM[(bar + 1) % 8];
  const off = t + SPB * SWING; // the swung "and"
  const v = voice(t, SPB + 2, { dest: musicBus, wet: 0 });

  // Bass: two-feel when calm, walking quarters as tension rises.
  const walking = i >= 0.35;
  if (walking || beat % 2 === 0) pluck(v, t, bassNote(beat, chord, next, walking), 0.3, walking ? SPB * 0.9 : SPB * 1.8);
  if (i > 0.7 && beat === 3 && Math.random() < 0.25) pluck(v, off, M.bass, 0.1, 0.12); // ghosted skip

  // Brushes: ride taps on every beat, skip notes, hat "chick" on 2 and 4, sweeps.
  noise(v, { t, d: 0.09, peak: rand(0.04, 0.055), f: 5200, Q: 0.8 });
  if (beat % 2 === 1) {
    noise(v, { t, d: 0.035, peak: 0.04, type: 'highpass', f: 7000, Q: 0.7 });
    if (Math.random() < 0.45 + 0.5 * i) noise(v, { t: off, d: 0.07, peak: 0.028, f: 5200, Q: 0.8 });
  }
  if (beat % 2 === 0 && Math.random() < 0.75) noise(v, { t, a: 0.09, d: SPB * 1.4, peak: 0.016 + 0.014 * i, f: 1800, f2: 2600, Q: 0.6 });
  if (i > 0.5 && beat % 2 === 0) osc(v, { f: 60, f2: 44, t, a: 0.004, d: 0.16, peak: 0.1 }); // feathered kick
  if (Math.random() < i * 0.3) noise(v, { t: off, d: 0.05, peak: 0.022, f: 1800 }); // ghost snare

  // Rhodes comps: a rolled rootless voicing on 1 or the "and" of 1, sometimes a stab on 3.
  if (beat === 0 && Math.random() < 0.45 + 0.35 * i) {
    const s = Math.random() < 0.5 ? t : off;
    chord.voicing.forEach((n, k) => rhodes(v, s + k * 0.012, n, 0.03, 1.5));
  } else if (beat === 2 && Math.random() < 0.25 * i) {
    chord.voicing.forEach((n) => rhodes(v, off, n, 0.022, 0.4));
  }

  // Vibraphone: a sparse line of chord tones, moving by small steps.
  if (Math.random() < 0.06 + 0.3 * i) {
    const tones = chord.tones.map((x) => (chord.root + x) % 12);
    const opts = [];
    for (let n = 67; n <= 86; n++) if (tones.includes(n % 12) && n !== M.lead && Math.abs(n - M.lead) <= 5) opts.push(n);
    M.lead = opts.length ? pick(opts) : near(chord.root, M.lead, 67, 86);
    vibe(v, Math.random() < 0.5 ? t : off, M.lead, 0.045, 1.4);
  }
}

function schedule() {
  try {
    const now = ctx.currentTime;
    if (M.next < now - 0.2) M.next = now + 0.05; // after a stall, skip ahead instead of bursting
    while (M.next < now + LOOKAHEAD) {
      if (!muted) playBeat(M.beat, M.next);
      M.next += SPB;
      M.beat = (M.beat + 1) % 64; // 8-bar form x2; bounded counter
    }
  } catch { /* keep the loop alive */ }
}

function applyIntensity(tau = 0.8) {
  if (!ctx || !M.on) return;
  const now = ctx.currentTime, i = M.intensity;
  musicBus.gain.setTargetAtTime(0.28 + 0.14 * i, now, tau); // well under the effects
  musicLP.frequency.setTargetAtTime(1500 + 3500 * i, now, tau);
}

function musicStart() {
  M.want = true;
  if (!ctx || !musicOn || M.on) return;
  M.on = true;
  M.next = ctx.currentTime + 0.1;
  M.beat = 0;
  musicBus.gain.cancelScheduledValues(ctx.currentTime);
  applyIntensity(0.6);
  const c = ctx.createBufferSource(); // vinyl bed
  c.buffer = crackleBuf; c.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 500;
  const g = ctx.createGain(); g.gain.value = 0.18;
  c.connect(hp); hp.connect(g); g.connect(musicBus);
  c.start();
  M.crackle = { c, hp, g };
  M.timer = setInterval(schedule, 25);
  schedule();
}

function musicStop(keepWant = false) {
  if (!keepWant) M.want = false;
  if (!M.on) return;
  M.on = false;
  clearInterval(M.timer);
  const now = ctx.currentTime;
  musicBus.gain.cancelScheduledValues(now);
  musicBus.gain.setTargetAtTime(0.0001, now, 0.15);
  const cr = M.crackle; M.crackle = null;
  if (cr) {
    cr.c.stop(now + 0.8);
    cr.c.onended = () => { for (const n of [cr.c, cr.hp, cr.g]) n.disconnect(); };
  }
}

// ---------------------------------------------------------------- public API

const guard = (fn) => (...args) => { try { return fn(...args); } catch { return undefined; } };

export const audio = {
  // Create the AudioContext on the first user gesture; later calls just resume it.
  init: guard(() => {
    if (!ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return;
      try {
        ctx = new AC();
        offline = typeof OfflineAudioContext !== 'undefined' && ctx instanceof OfflineAudioContext;
        build();
      } catch { ctx = null; return; }
    }
    if (!offline && ctx.state === 'suspended') ctx.resume?.().catch(() => {});
    if (M.want) musicStart();
  }),

  setMuted: guard((on) => {
    muted = !!on;
    store.set(KEY_MUTED, muted ? '1' : '0');
    if (ctx) master.gain.setTargetAtTime(muted ? 0 : MASTER, ctx.currentTime, 0.02);
  }),
  isMuted: () => muted,

  setMusic: guard((on) => {
    musicOn = !!on;
    store.set(KEY_MUSIC, musicOn ? '1' : '0');
    if (!musicOn) musicStop(true);
    else if (M.want) musicStart();
  }),
  isMusicOn: () => musicOn,

  ...fx,

  music: {
    start: guard(() => musicStart()),
    stop: guard(() => musicStop()),
    setIntensity: guard((x) => {
      M.intensity = clamp(Number(x) || 0, 0, 1);
      applyIntensity();
    }),
  },
};
