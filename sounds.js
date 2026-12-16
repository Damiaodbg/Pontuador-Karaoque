// sounds.js — efeitos sonoros sintetizados com WebAudio (nenhum arquivo de áudio, 100% offline).
let ac = null;
let master = null;
let noiseBuf = null;
let muted = false;

export function initSounds(ctx) {
  if (ac === ctx) return;
  ac = ctx;
  master = ac.createGain();
  master.gain.value = muted ? 0 : 0.9;
  master.connect(ac.destination);
  const len = ac.sampleRate * 2;
  noiseBuf = ac.createBuffer(1, len, ac.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
}

export function setMuted(m) {
  muted = m;
  if (master) master.gain.value = m ? 0 : 0.9;
}

const rand = (a, b) => a + Math.random() * (b - a);

function tone({ type = 'sine', f0, f1 = null, t = 0, dur = 0.3, vol = 0.25, lp = null, vibrato = null }) {
  if (!ac) return;
  const t0 = ac.currentTime + t;
  const o = ac.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.03, dur / 3));
  g.gain.setValueAtTime(vol, t0 + Math.max(0.03, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  let node = o;
  if (lp) {
    const f = ac.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f);
    node = f;
  }
  node.connect(g);
  g.connect(master);
  if (vibrato) {
    const l = ac.createOscillator();
    l.frequency.value = vibrato.rate;
    const lg = ac.createGain();
    lg.gain.value = vibrato.depth;
    l.connect(lg);
    lg.connect(o.frequency);
    l.start(t0);
    l.stop(t0 + dur + 0.1);
  }
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

function noise({ t = 0, dur = 0.1, vol = 0.3, type = 'bandpass', freq = 1000, q = 1, f1 = null }) {
  if (!ac) return;
  const t0 = ac.currentTime + t;
  const s = ac.createBufferSource();
  s.buffer = noiseBuf;
  s.loop = true;
  const f = ac.createBiquadFilter();
  f.type = type;
  f.frequency.setValueAtTime(freq, t0);
  if (f1) f.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
  f.Q.value = q;
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.02, dur / 3));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  s.connect(f);
  f.connect(g);
  g.connect(master);
  s.start(t0, Math.random());
  s.stop(t0 + dur + 0.05);
}

function applause(dur, intensity) {
  noise({ dur, vol: 0.12 * intensity, freq: 2500, q: 0.6 });
  const n = Math.floor(dur * 90 * intensity);
  for (let i = 0; i < n; i++) {
    noise({ t: rand(0, dur), dur: rand(0.015, 0.045), vol: rand(0.05, 0.35) * intensity, freq: rand(1200, 5000), q: 0.8 });
  }
}

// ---------- efeitos
export function tick(i = 0) {
  tone({ type: 'square', f0: 500 + (i % 20) * 25, dur: 0.035, vol: 0.05 });
}

export function drumroll(dur = 1.6) {
  const n = Math.floor(dur * 28);
  for (let i = 0; i < n; i++) {
    const p = i / n;
    noise({ t: (i / n) * dur, dur: 0.05, vol: 0.06 + 0.16 * p, freq: 900, q: 0.8 });
  }
}

const sound = {
  pessimo() {
    // trombone triste + vaia + tomate
    const notes = [233, 220, 208];
    notes.forEach((f, i) => tone({ type: 'sawtooth', f0: f, dur: 0.42, t: i * 0.5, vol: 0.22, lp: 900 }));
    tone({ type: 'sawtooth', f0: 196, f1: 150, dur: 1.5, t: 1.5, vol: 0.24, lp: 800, vibrato: { rate: 6, depth: 6 } });
    noise({ t: 0.2, dur: 2.6, vol: 0.35, freq: 350, q: 0.9 });
    tone({ type: 'sine', f0: 210, f1: 140, dur: 2.2, t: 0.3, vol: 0.12, lp: 500, vibrato: { rate: 3, depth: 18 } });
    for (let i = 0; i < 5; i++) noise({ t: 0.5 + i * 0.35, dur: 0.16, vol: 0.4, type: 'lowpass', freq: 700 });
  },
  ruim() {
    // apito de "caiu" + sapo
    tone({ type: 'sine', f0: 1400, f1: 180, dur: 1.0, vol: 0.22, vibrato: { rate: 9, depth: 25 } });
    for (let i = 0; i < 3; i++) {
      tone({ type: 'square', f0: 120, f1: 80, dur: 0.18, t: 1.2 + i * 0.3, vol: 0.12, lp: 500, vibrato: { rate: 38, depth: 40 } });
    }
    tone({ type: 'sawtooth', f0: 311, f1: 262, dur: 0.5, t: 2.2, vol: 0.14, lp: 800 });
  },
  regular() {
    // "mééé" + grilos
    tone({ type: 'triangle', f0: 330, dur: 0.4, vol: 0.25 });
    tone({ type: 'triangle', f0: 294, dur: 0.7, t: 0.5, vol: 0.25, vibrato: { rate: 5, depth: 3 } });
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 4; i++) tone({ type: 'square', f0: 4300, dur: 0.045, t: 1.4 + k * 0.7 + i * 0.075, vol: 0.025 });
    }
  },
  bom() {
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone({ type: 'triangle', f0: f, dur: 0.18, t: i * 0.11, vol: 0.2 }));
    tone({ type: 'triangle', f0: 1046.5, dur: 0.7, t: 0.5, vol: 0.2 });
    tone({ type: 'sine', f0: 1568, dur: 0.6, t: 0.5, vol: 0.1 });
    applause(2.6, 0.7);
  },
  excelente() {
    // fanfarra + chuva de brilhos + aplausos
    [392, 392, 392].forEach((f, i) => tone({ type: 'sawtooth', f0: f, dur: 0.14, t: i * 0.17, vol: 0.16, lp: 2600 }));
    tone({ type: 'sawtooth', f0: 523.25, dur: 0.5, t: 0.55, vol: 0.18, lp: 2600 });
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone({ type: 'sawtooth', f0: f, dur: 1.3, t: 1.1, vol: 0.1, lp: 3000, vibrato: { rate: 5.5, depth: 4 } }));
    for (let i = 0; i < 14; i++) tone({ type: 'sine', f0: rand(1500, 3800), dur: 0.12, t: 1.2 + i * 0.12, vol: 0.05 });
    applause(4, 1);
  },
};

export function playCrickets() {
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  for (let k = 0; k < 4; k++) {
    for (let i = 0; i < 4; i++) tone({ type: 'square', f0: 4300, dur: 0.045, t: 0.2 + k * 0.7 + i * 0.075, vol: 0.03 });
  }
}

export function playTier(id) {
  if (!ac) return;
  if (ac.state === 'suspended') ac.resume();
  (sound[id] || sound.regular)();
}
