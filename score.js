// score.js — transforma a sequência de tons detectados em uma nota de 1 a 100.
//
// COMO A NOTA É CALCULADA (sem precisar conhecer a música):
//  1. Os tons detectados são agrupados em NOTAS (trechos estáveis de ≥ 150 ms).
//  2. AFINAÇÃO (75%): distância de cada nota até a nota musical mais próxima
//     (em cents; 100 cents = 1 semitom). Notas mais longas pesam mais.
//     Há correção do "acaso": quem canta qualquer coisa fica perto de alguma
//     nota ~50% das vezes, então esse patamar vale zero.
//  3. ESTABILIDADE (10%): quão firme a nota é sustentada (vibrato suave é ok).
//  4. ESCALA (15%): as notas pertencem a uma mesma tonalidade? Cantar "em tom"
//     é o que diferencia a melodia de um monte de notas aleatórias afinadas.
//
// LIMITAÇÃO HONESTA: o app não sabe qual é a melodia da música, então não
// detecta quem canta outra melodia, mas afinada e dentro da escala.

export const NOTE_NAMES_PT = ['Dó', 'Dó#', 'Ré', 'Ré#', 'Mi', 'Fá', 'Fá#', 'Sol', 'Sol#', 'Lá', 'Lá#', 'Si'];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];

export const TIERS = [
  { id: 'pessimo', min: 1, max: 20, label: 'PÉSSIMO' },
  { id: 'ruim', min: 21, max: 40, label: 'RUIM' },
  { id: 'regular', min: 41, max: 60, label: 'REGULAR' },
  { id: 'bom', min: 61, max: 80, label: 'BOM' },
  { id: 'excelente', min: 81, max: 100, label: 'EXCELENTE' },
];

export function tierFor(score) {
  return TIERS.find((t) => score <= t.max) || TIERS[TIERS.length - 1];
}

export const freqToMidi = (f) => 69 + 12 * Math.log2(f / 440);

export function midiInfo(m) {
  const r = Math.round(m);
  const pc = ((r % 12) + 12) % 12;
  const oct = Math.floor(r / 12) - 1;
  return { nearest: r, cents: (m - r) * 100, name: NOTE_NAMES_PT[pc], octave: oct, label: `${NOTE_NAMES_PT[pc]} ${oct}` };
}

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function median(arr) {
  const a = Array.from(arr).sort((x, y) => x - y);
  const n = a.length;
  if (!n) return NaN;
  return n % 2 ? a[(n - 1) / 2] : (a[n / 2 - 1] + a[n / 2]) / 2;
}

// Parâmetros de calibração (ajustados por simulação em tests/test.mjs)
export const PARAMS = {
  minNote: 0.15, // s
  sigmaCents: 20, // largura da curva de acerto por nota
  chance: 0.5, // acerto médio de quem canta "qualquer nota" (vale zero)
  keyChance: 0.7, // cobertura de escala de quem canta notas aleatórias
  weights: { acc: 0.75, stab: 0.1, key: 0.15 },
  minNotesForScore: 5,
  minSecondsForScore: 3,
};

export class Scorer {
  constructor(opts = {}) {
    this.autoRef = opts.autoRef ?? true;
    this.reset();
  }

  reset() {
    this.pts = []; // { t, m } só quadros com voz
  }

  add(t, midi) {
    this.pts.push({ t, m: midi });
  }

  /** Agrupa quadros em notas estáveis. */
  segment() {
    const pts = this.pts;
    // Filtro de mediana (remove erros isolados, ex.: salto de oitava de 1 quadro)
    const sm = new Array(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const win = [];
      for (let k = Math.max(0, i - 2); k <= Math.min(pts.length - 1, i + 2); k++) {
        if (Math.abs(pts[k].t - pts[i].t) <= 0.1) win.push(pts[k].m);
      }
      sm[i] = median(win);
    }

    const segs = [];
    let cur = null;
    for (let i = 0; i < pts.length; i++) {
      const t = pts[i].t;
      const m = sm[i];
      if (cur && t - cur.last < 0.07 && Math.abs(m - cur.med) < 0.6) {
        cur.m.push(m);
        cur.t.push(t);
        cur.last = t;
        cur.med = median(cur.m.slice(-9));
      } else {
        if (cur) segs.push(cur);
        cur = { m: [m], t: [t], last: t, med: m };
      }
    }
    if (cur) segs.push(cur);

    const notes = [];
    for (const s of segs) {
      const n = s.m.length;
      const dur = s.t[n - 1] - s.t[0] + 0.02;
      if (dur < PARAMS.minNote || n < 6) continue;
      // Ignora o início (a voz "escorrega" até a nota) e o finalzinho
      const core = s.m.slice(Math.floor(n * 0.2), Math.ceil(n * 0.9));
      if (core.length < 4) continue;
      const med = median(core);
      const mad = median(core.map((v) => Math.abs(v - med)));
      notes.push({ t0: s.t[0], dur, m: med, spread: 1.4826 * mad * 100, w: Math.min(dur, 1.5) });
    }
    return notes;
  }

  analyze() {
    const notes = this.segment();
    const sumW = notes.reduce((a, n) => a + n.w, 0);
    const seconds = notes.reduce((a, n) => a + n.dur, 0);
    const enough = notes.length >= PARAMS.minNotesForScore && seconds >= PARAMS.minSecondsForScore;
    const base = { notes: notes.length, seconds, enough, score: null, parts: null };
    if (!notes.length) return base;

    // Referência de afinação: se a pessoa está firme porém consistentemente um
    // pouquinho acima/abaixo (música em outro diapasão), compensa até ±20 cents.
    let theta = 0;
    let R = 0;
    if (notes.length >= 4) {
      let sx = 0;
      let sy = 0;
      for (const n of notes) {
        const ph = 2 * Math.PI * (n.m - Math.round(n.m));
        sx += n.w * Math.cos(ph);
        sy += n.w * Math.sin(ph);
      }
      R = Math.hypot(sx, sy) / sumW;
      const th = Math.atan2(sy, sx) / (2 * Math.PI);
      if (this.autoRef && R > 0.6) theta = clamp(th, -0.2, 0.2);
    }

    // Afinação
    let acc = 0;
    let stab = 0;
    let devSum = 0;
    const pcW = new Array(12).fill(0);
    for (const n of notes) {
      const x = n.m - theta;
      const dev = Math.abs(x - Math.round(x)) * 100;
      devSum += n.w * dev;
      acc += n.w * Math.exp(-0.5 * (dev / PARAMS.sigmaCents) ** 2);
      stab += n.w * clamp(1 - (n.spread - 20) / 60, 0, 1);
      pcW[((Math.round(x) % 12) + 12) % 12] += n.w;
    }
    acc /= sumW;
    stab /= sumW;
    const accN = clamp((acc - PARAMS.chance) / (1 - PARAMS.chance), 0, 1);

    // Escala / tonalidade
    let keyN = null;
    let tonic = 0;
    let fit = 0;
    if (notes.length >= 8) {
      for (let t = 0; t < 12; t++) {
        let c = 0;
        for (const d of MAJOR) c += pcW[(d + t) % 12];
        if (c / sumW > fit) {
          fit = c / sumW;
          tonic = t;
        }
      }
      keyN = clamp((fit - PARAMS.keyChance) / (1 - PARAMS.keyChance), 0, 1);
    }

    const w = PARAMS.weights;
    let raw;
    if (keyN === null) raw = (w.acc * accN + w.stab * stab) / (w.acc + w.stab);
    else raw = w.acc * accN + w.stab * stab + w.key * keyN;
    const score = clamp(Math.round(1 + 99 * raw), 1, 100);

    const relMinor = NOTE_NAMES_PT[(tonic + 9) % 12];
    return {
      notes: notes.length,
      seconds,
      enough,
      score,
      parts: { afinacao: accN, estabilidade: stab, escala: keyN },
      meanDevCents: devSum / sumW,
      refOffsetCents: theta * 100,
      key: keyN === null ? null : `${NOTE_NAMES_PT[tonic]} maior / ${relMinor} menor`,
    };
  }
}
