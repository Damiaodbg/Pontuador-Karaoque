// worklet.js — roda na thread de áudio (não sofre com a throttling de abas em segundo plano).
// Recebe o microfone, detecta o tom a cada ~20 ms e manda {t, f, c, l} para a página.
import { createYin, rms } from './yin.js';

class PitchProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.yin = createYin(sampleRate);
    this.size = this.yin.inputSize;
    this.hop = Math.round(sampleRate * 0.02);
    this.ring = new Float32Array(this.size);
    this.win = new Float32Array(this.size);
    this.write = 0;
    this.filled = 0;
    this.since = 0;
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const size = this.size;
    for (let i = 0; i < ch.length; i++) {
      this.ring[this.write] = ch[i];
      this.write = (this.write + 1) % size;
      if (this.filled < size) this.filled++;
      this.since++;
    }
    if (this.since >= this.hop && this.filled >= size) {
      this.since = 0;
      // Linearizar o buffer circular (mais antigo -> mais novo)
      const w = this.write;
      this.win.set(this.ring.subarray(w), 0);
      this.win.set(this.ring.subarray(0, w), size - w);
      const level = rms(this.win);
      const r = this.yin(this.win);
      this.port.postMessage({ t: currentTime, f: r.freq, c: r.clarity, l: level });
    }
    return true;
  }
}

registerProcessor('pitch-processor', PitchProcessor);
