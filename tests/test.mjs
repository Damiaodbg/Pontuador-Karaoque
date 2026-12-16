// Testes do detector de tom e da pontuação. Rodar com: node tests/test.mjs
import { createYin, rms } from '../yin.js';
import { Scorer, freqToMidi, PARAMS } from '../score.js';

let failures = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${msg}`);
  if (!ok) failures++;
};

// --- gerador pseudo-aleatório determinístico
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gauss(r) {
  return Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());
}

// Voz sintética: harmônicos com amplitude decrescente
function voice(freq, n, sr, phase0 = 0, noise = 0, r = Math.random) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let h = 1; h <= 8; h++) v += Math.sin(2 * Math.PI * freq * h * (i / sr) + phase0 * h) / h;
    out[i] = 0.2 * v + noise * (r() * 2 - 1);
  }
  return out;
}

// ---------------------------------------------------------------- 1) YIN
console.log('\n1) Precisão do detector de tom (voz sintética com ruído)');
for (const sr of [44100, 48000]) {
  const yin = createYin(sr);
  const r = rng(1);
  let worst = 0;
  for (const f of [82.4, 110, 146.8, 196, 261.6, 329.6, 440, 587.3, 783.99]) {
    const buf = voice(f, yin.inputSize, sr, r() * 6, 0.02, r);
    const res = yin(buf);
    const err = Math.abs(1200 * Math.log2(res.freq / f));
    worst = Math.max(worst, err);
  }
  check(worst < 5, `sr=${sr}: pior erro em 82–784 Hz = ${worst.toFixed(2)} cents (limite 5)`);
}
{
  const sr = 48000;
  const yin = createYin(sr);
  const r = rng(2);
  const noise = new Float32Array(yin.inputSize).map(() => (r() * 2 - 1) * 0.2);
  const res = yin(noise);
  check(res.clarity < 0.85 || res.freq === 0, `ruído branco não parece voz (clareza ${res.clarity.toFixed(2)})`);
  const silence = new Float32Array(yin.inputSize);
  check(rms(silence) === 0, 'silêncio tem volume 0');
}

// ------------------------------------------------- 2) Pontuação por simulação
// Gera quadros de tom (a cada 20 ms) de um cantor com erro de afinação sigma (cents).
function simulateSinger({ sigma, random = false, bias = 0, seed = 1, chromatic = false }) {
  const r = rng(seed);
  const tonic = 48 + Math.floor(r() * 12);
  const scale = [0, 2, 4, 5, 7, 9, 11];
  const pts = [];
  let t = 0;
  for (let k = 0; k < 40; k++) {
    let target;
    if (random) target = 48 + r() * 24; // qualquer frequência
    else if (chromatic) target = 48 + Math.floor(r() * 25); // semitons quaisquer
    else target = tonic + scale[Math.floor(r() * 7)] + 12 * Math.floor(r() * 2);
    const dur = 0.25 + r() * 0.95;
    const noteErr = (gauss(r) * sigma + bias) / 100;
    const vib = dur > 0.6 ? (0.1 + r() * 0.15) : 0;
    for (let tt = 0; tt < dur; tt += 0.02) {
      let m = target + noteErr + gauss(r) * 0.04;
      m += vib * Math.sin(2 * Math.PI * 5.5 * tt);
      if (tt < 0.08) m -= (0.08 - tt) * 10; // "escorregada" no início
      pts.push({ t: t + tt, m });
    }
    t += dur + r() * 0.15;
  }
  return pts;
}

function meanScore(cfg, trials = 40) {
  let s = 0;
  const scores = [];
  for (let i = 0; i < trials; i++) {
    const sc = new Scorer();
    for (const p of simulateSinger({ ...cfg, seed: 100 + i })) sc.add(p.t, p.m);
    const a = sc.analyze();
    s += a.score;
    scores.push(a.score);
  }
  scores.sort((a, b) => a - b);
  return { mean: s / trials, min: scores[0], max: scores[scores.length - 1] };
}

console.log('\n2) Nota para cantores simulados (média de 40 execuções)');
const table = [];
for (const sigma of [0, 5, 10, 15, 20, 30, 40]) {
  const r = meanScore({ sigma });
  table.push({ sigma, ...r });
  console.log(`    erro de afinação σ=${String(sigma).padStart(2)} cents -> nota média ${r.mean.toFixed(1)}  (min ${r.min}, max ${r.max})`);
}
const rnd = meanScore({ sigma: 0, random: true });
console.log(`    cantando QUALQUER frequência        -> nota média ${rnd.mean.toFixed(1)}  (min ${rnd.min}, max ${rnd.max})`);
const bias = meanScore({ sigma: 6, bias: 18 });
console.log(`    firme, mas 18 cents acima sempre    -> nota média ${bias.mean.toFixed(1)}  (compensação de referência)`);
const biasBig = meanScore({ sigma: 6, bias: 40 });
console.log(`    firme, mas 40 cents acima sempre    -> nota média ${biasBig.mean.toFixed(1)}  (fora do limite de compensação)`);
const chrom = meanScore({ sigma: 6, chromatic: true });
console.log(`    afinado, mas notas fora da escala   -> nota média ${chrom.mean.toFixed(1)}`);

const mono = table.every((row, i) => i === 0 || row.mean < table[i - 1].mean);
check(mono, 'nota diminui sempre que a afinação piora');
check(table[0].mean >= 92, `cantor perfeito ≥ 92 (obtido ${table[0].mean.toFixed(1)})`);
check(table[2].mean >= 70 && table[2].mean <= 92, `σ=10c fica entre BOM e EXCELENTE (obtido ${table[2].mean.toFixed(1)})`);
check(table[4].mean >= 30 && table[4].mean <= 62, `σ=20c fica em RUIM/REGULAR/BOM-baixo (obtido ${table[4].mean.toFixed(1)})`);
check(table[6].mean <= 25, `σ=40c é PÉSSIMO/RUIM (obtido ${table[6].mean.toFixed(1)})`);
check(rnd.mean <= 25, `cantar qualquer frequência é PÉSSIMO/RUIM (obtido ${rnd.mean.toFixed(1)})`);
check(bias.mean >= 80, `leve desvio constante é compensado (obtido ${bias.mean.toFixed(1)})`);
check(biasBig.mean < bias.mean - 20, 'desvio grande não é perdoado');
check(chrom.mean < table[1].mean, 'notas fora da escala pesam na nota');

// ---------------------------------- 3) Ponta a ponta: áudio -> YIN -> nota
console.log('\n3) Ponta a ponta com áudio sintético (48 kHz)');
function endToEnd(sigmaCents, seed, gateRms = 0.02) {
  const sr = 48000;
  const r = rng(seed);
  const yin = createYin(sr);
  const size = yin.inputSize;
  const hop = Math.round(sr * 0.02);
  const scale = [0, 2, 4, 5, 7, 9, 11];
  const tonic = 55;
  // monta o áudio
  const parts = [];
  for (let k = 0; k < 24; k++) {
    const target = tonic + scale[Math.floor(r() * 7)] + 12 * Math.floor(r() * 2) + (gauss(r) * sigmaCents) / 100;
    const f = 440 * 2 ** ((target - 69) / 12);
    const n = Math.round(sr * (0.4 + r() * 0.8));
    parts.push(voice(f, n, sr, r() * 6, 0.01, r));
    parts.push(new Float32Array(Math.round(sr * 0.12))); // respiração
  }
  const total = parts.reduce((a, p) => a + p.length, 0);
  const audio = new Float32Array(total);
  let o = 0;
  for (const p of parts) {
    audio.set(p, o);
    o += p.length;
  }
  const sc = new Scorer();
  for (let end = size; end <= total; end += hop) {
    const win = audio.subarray(end - size, end);
    if (rms(win) < gateRms) continue;
    const res = yin(win);
    if (res.freq > 75 && res.freq < 1000 && res.clarity >= 0.85) sc.add(end / sr, freqToMidi(res.freq));
  }
  return sc.analyze();
}
const e1 = endToEnd(5, 11);
const e2 = endToEnd(35, 12);
console.log(`    cantor afinado (σ=5c)    -> nota ${e1.score}, ${e1.notes} notas, desvio médio ${e1.meanDevCents.toFixed(1)}c`);
console.log(`    cantor desafinado (σ=35c)-> nota ${e2.score}, ${e2.notes} notas, desvio médio ${e2.meanDevCents.toFixed(1)}c`);
check(e1.score >= 85, 'áudio afinado recebe nota alta');
check(e2.score <= 40 && e1.score - e2.score >= 40, 'áudio desafinado recebe nota baixa (≥ 40 pontos abaixo do afinado)');
check(e1.notes >= 18, `quase todas as 24 notas foram detectadas (${e1.notes})`);

const silent = new Scorer().analyze();
check(silent.enough === false && silent.score === null, 'silêncio => sem nota (não inventa pontuação)');

console.log(`\nParâmetros: ${JSON.stringify(PARAMS)}`);
console.log(failures ? `\n${failures} teste(s) falharam` : '\nTodos os testes passaram');
process.exit(failures ? 1 : 0);
