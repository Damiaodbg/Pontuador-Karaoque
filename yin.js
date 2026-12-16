// yin.js — detector de afinação (algoritmo YIN), JavaScript puro, sem dependências.
// Usado dentro do AudioWorklet (thread de áudio) e nos testes em Node.
//
// Referência: de Cheveigné & Kawahara (2002), "YIN, a fundamental frequency
// estimator for speech and music".

/** Raiz da média quadrática (volume) de um trecho do buffer. */
export function rms(buf, from = 0, to = buf.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += buf[i] * buf[i];
  return Math.sqrt(s / Math.max(1, to - from));
}

/**
 * Cria um detector de tom.
 * Para economizar CPU em celulares, o sinal é reduzido à metade da taxa
 * (24 kHz) antes da análise; a interpolação parabólica mantém a precisão
 * muito abaixo de 5 cents.
 *
 * Uso: const yin = createYin(sampleRate);
 *      const { freq, clarity } = yin(janela)  // janela.length === yin.inputSize
 */
export function createYin(sampleRate, opts = {}) {
  const fmin = opts.fmin ?? 70;
  const fmax = opts.fmax ?? 1100;
  const threshold = opts.threshold ?? 0.15;

  const dec = sampleRate >= 32000 ? 2 : 1;
  const sr = sampleRate / dec;
  const size = 1024; // amostras na taxa reduzida (~43 ms)
  const tauMin = Math.max(2, Math.floor(sr / fmax));
  const tauMax = Math.min(Math.floor(sr / fmin), size >> 1);
  const W = size - tauMax;

  const x = new Float32Array(size);
  const d = new Float32Array(tauMax + 2);
  const cm = new Float32Array(tauMax + 2);

  function detect(input) {
    // 1) Redução de taxa com filtro [1 3 3 1]/8 e remoção de DC
    const n = input.length;
    let mean = 0;
    for (let i = 0; i < size; i++) {
      const j = i * dec;
      let y;
      if (dec === 2) {
        const p = j > 0 ? input[j - 1] : input[j];
        const a = input[j];
        const b = j + 1 < n ? input[j + 1] : a;
        const c = j + 2 < n ? input[j + 2] : b;
        y = (p + 3 * a + 3 * b + c) / 8;
      } else {
        y = input[j];
      }
      x[i] = y;
      mean += y;
    }
    mean /= size;
    for (let i = 0; i < size; i++) x[i] -= mean;

    // 2) Função de diferença
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let j = 0; j < W; j++) {
        const e = x[j] - x[j + tau];
        sum += e * e;
      }
      d[tau] = sum;
    }

    // 3) Diferença média normalizada cumulativa
    cm[0] = 1;
    let run = 0;
    for (let tau = 1; tau <= tauMax; tau++) {
      run += d[tau];
      cm[tau] = run > 0 ? (d[tau] * tau) / run : 1;
    }

    // 4) Primeiro vale abaixo do limiar
    let tau = -1;
    for (let t = tauMin; t <= tauMax; t++) {
      if (cm[t] < threshold) {
        while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) {
      let best = tauMin;
      let bv = Infinity;
      for (let t = tauMin; t <= tauMax; t++) {
        if (cm[t] < bv) {
          bv = cm[t];
          best = t;
        }
      }
      if (bv > 0.35) return { freq: 0, clarity: Math.max(0, 1 - bv) };
      tau = best;
    }

    // 5) Interpolação parabólica (precisão de fração de amostra)
    let better = tau;
    if (tau > 1 && tau < tauMax) {
      const x0 = cm[tau - 1];
      const x1 = cm[tau];
      const x2 = cm[tau + 1];
      const den = x0 - 2 * x1 + x2;
      if (den !== 0) {
        const shift = (x0 - x2) / (2 * den);
        if (Math.abs(shift) <= 1) better = tau + shift;
      }
    }
    return { freq: sr / better, clarity: 1 - cm[tau] };
  }

  detect.inputSize = size * dec;
  return detect;
}
