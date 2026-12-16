// app.js — liga microfone → detector de tom → pontuação → interface.
import { createYin, rms } from './yin.js';
import { Scorer, freqToMidi, midiInfo, tierFor } from './score.js';
import { initSounds, setMuted, playTier, playCrickets, tick, drumroll } from './sounds.js';
import { startFx } from './fx.js';
import { createPip } from './pip.js';

const $ = (s) => document.querySelector(s);
const CLARITY = 0.85; // quão "limpo" precisa ser o tom para contar como voz
const AUTO_FINISH_SECONDS = 20;

// ---------------------------------------------------------------- configurações
const defaults = { sens: 100, autoRef: true, autoFinish: true, sound: true };
const settings = { ...defaults, ...safeParse(localStorage.getItem('pk:settings'), {}) };
const history = safeParse(localStorage.getItem('pk:history'), []);
function safeParse(s, fb) { try { return s ? JSON.parse(s) : fb; } catch { return fb; } }
function saveSettings() { try { localStorage.setItem('pk:settings', JSON.stringify(settings)); } catch {} }

// ---------------------------------------------------------------- estado
const S = {
  running: false, ctx: null, stream: null, src: null, node: null, analyser: null, timer: 0,
  workletReady: false, wake: null, stopFx: null, pipOpen: false,
  scorer: null, calib: null, gate: 0.015, live: null, recent: [], trace: [],
  tNow: 0, lastVoiceT: null, lastAnalyze: 0, partial: null, partialRes: null, level: 0,
};
const pip = createPip(pipState);

// ---------------------------------------------------------------- telas
function show(id) {
  document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
}

// ---------------------------------------------------------------- início
function applySettingsToUI() {
  $('#optSens').value = settings.sens;
  $('#optRef').checked = settings.autoRef;
  $('#optAuto').checked = settings.autoFinish;
  $('#optSound').checked = settings.sound;
  updateSensLabel();
  setMuted(!settings.sound);
  $('#btnMute').textContent = settings.sound ? '🔊' : '🔇';
}
function updateSensLabel() {
  const v = settings.sens;
  $('#sensVal').textContent = v < 80 ? 'baixa (ambiente barulhento)' : v > 130 ? 'alta (voz baixinha)' : 'normal';
}
$('#optSens').addEventListener('input', (e) => { settings.sens = +e.target.value; updateSensLabel(); saveSettings(); });
$('#optRef').addEventListener('change', (e) => { settings.autoRef = e.target.checked; saveSettings(); });
$('#optAuto').addEventListener('change', (e) => { settings.autoFinish = e.target.checked; saveSettings(); });
$('#optSound').addEventListener('change', (e) => { settings.sound = e.target.checked; setMuted(!settings.sound); $('#btnMute').textContent = settings.sound ? '🔊' : '🔇'; saveSettings(); });
$('#btnMute').addEventListener('click', () => {
  settings.sound = !settings.sound;
  $('#optSound').checked = settings.sound;
  setMuted(!settings.sound);
  $('#btnMute').textContent = settings.sound ? '🔊' : '🔇';
  saveSettings();
});

function refreshBest() {
  const chip = $('#chipBest');
  if (!history.length) { chip.hidden = true; return; }
  const best = Math.max(...history.map((h) => h.score));
  chip.textContent = `🏆 Recorde: ${best} · Última: ${history[0].score}`;
  chip.hidden = false;
}

function homeMessage(text) {
  const el = $('#homeMsg');
  el.textContent = text || '';
  el.hidden = !text;
}

// ---------------------------------------------------------------- captura de áudio
async function start() {
  homeMessage('');
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    homeMessage('O microfone só funciona em página segura (https). Abra o app pelo endereço do GitHub Pages.');
    return;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!S.ctx) S.ctx = new AC({ latencyHint: 'interactive' });
    if (S.ctx.state === 'suspended') await S.ctx.resume();
    initSounds(S.ctx);
    S.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 },
    });
  } catch (err) {
    const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
    homeMessage(denied
      ? 'Sem permissão para o microfone. Libere nas configurações do navegador e tente de novo.'
      : 'Não consegui abrir o microfone (' + (err && err.name ? err.name : 'erro') + ').');
    return;
  }

  S.scorer = new Scorer({ autoRef: settings.autoRef });
  S.calib = { t0: null, levels: [], done: false };
  S.gate = 0.015;
  S.live = null; S.recent = []; S.trace = [];
  S.lastVoiceT = null; S.lastAnalyze = 0; S.partial = null; S.partialRes = null; S.tNow = 0;
  S.running = true;
  resetLiveUI();
  show('live');
  lockScreen();
  pip.supported ? ($('#btnPip').hidden = false) : ($('#btnPip').hidden = true);

  S.src = S.ctx.createMediaStreamSource(S.stream);
  try {
    if (!S.ctx.audioWorklet) throw new Error('sem worklet');
    if (!S.workletReady) { await S.ctx.audioWorklet.addModule('worklet.js'); S.workletReady = true; }
    S.node = new AudioWorkletNode(S.ctx, 'pitch-processor', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
    S.node.port.onmessage = (e) => onFrame(e.data);
    const mute = S.ctx.createGain();
    mute.gain.value = 0; // o worklet precisa estar ligado à saída para ser processado; sem som
    S.src.connect(S.node);
    S.node.connect(mute);
    mute.connect(S.ctx.destination);
    S.mute = mute;
  } catch (e) {
    startFallback(); // navegadores sem AudioWorklet
  }
  requestAnimationFrame(render);
}

function startFallback() {
  const yin = createYin(S.ctx.sampleRate);
  S.analyser = S.ctx.createAnalyser();
  S.analyser.fftSize = 2048;
  S.src.connect(S.analyser);
  const buf = new Float32Array(2048);
  S.timer = setInterval(() => {
    S.analyser.getFloatTimeDomainData(buf);
    const win = buf.subarray(2048 - yin.inputSize);
    const r = yin(win);
    onFrame({ t: S.ctx.currentTime, f: r.freq, c: r.clarity, l: rms(win) });
  }, 20);
}

function onFrame(d) {
  if (!S.running) return;
  S.tNow = d.t;
  S.level = d.l;
  const c = S.calib;

  // 1) Calibração do ruído de fundo (~1 s)
  if (!c.done) {
    c.levels.push(d.l);
    if (c.t0 === null) c.t0 = d.t;
    if (d.t - c.t0 >= 1.1) {
      const sorted = c.levels.slice().sort((a, b) => a - b);
      const noise = sorted[Math.floor(sorted.length * 0.25)] || 0;
      S.gate = Math.max(0.008, noise * 1.8) / (settings.sens / 100);
      c.done = true;
    }
    return;
  }

  // 2) Quadro com voz?
  const voiced = d.l >= S.gate && d.c >= CLARITY && d.f >= 75 && d.f <= 1000;
  if (voiced) {
    const m = freqToMidi(d.f);
    S.scorer.add(d.t, m);
    S.recent.push(m);
    if (S.recent.length > 5) S.recent.shift();
    const ms = S.recent.slice().sort((a, b) => a - b)[S.recent.length >> 1];
    S.live = { midi: ms, info: midiInfo(ms), freq: d.f };
    S.trace.push({ t: d.t, m: ms });
    S.lastVoiceT = d.t;
  } else {
    if (S.lastVoiceT === null || d.t - S.lastVoiceT > 0.25) { S.live = null; S.recent.length = 0; }
    S.trace.push({ t: d.t, m: null });
  }
  while (S.trace.length && d.t - S.trace[0].t > 8) S.trace.shift();

  // 3) Nota parcial (a cada ~0.8 s)
  if (d.t - S.lastAnalyze > 0.8 && S.scorer.pts.length) {
    S.lastAnalyze = d.t;
    const r = S.scorer.analyze();
    S.partialRes = r;
    S.partial = r.enough ? r.score : null;
  }

  // 4) Finalizar sozinho após silêncio
  if (settings.autoFinish && S.partialRes && S.partialRes.enough && S.lastVoiceT !== null && d.t - S.lastVoiceT > AUTO_FINISH_SECONDS) {
    finish();
  }
}

// ---------------------------------------------------------------- interface ao vivo
const roll = $('#roll');
const rctx = roll.getContext('2d');
let center = 60;

function resetLiveUI() {
  $('#noteBig').innerHTML = '—';
  $('#noteBig').style.color = '';
  $('#noteDetail').textContent = 'Fique em silêncio por 1 segundo…';
  $('#status').textContent = '⏳ Calibrando ambiente';
  $('#partial').textContent = '--';
  $('#partialBar').style.width = '0';
  $('#needle').style.opacity = '.25';
}

function centsColor(a) { return a < 15 ? '#4ade80' : a < 30 ? '#facc15' : '#f87171'; }

function render() {
  if (!S.running) return;
  const c = S.calib;
  $('#level').style.width = Math.min(100, S.level * 600) + '%';

  if (!c.done) {
    // aguardando calibração
  } else {
    $('#status').textContent = S.live ? '🎤 Cantando' : '🎧 Ouvindo';
    if (S.live) {
      const i = S.live.info;
      const col = centsColor(Math.abs(i.cents));
      $('#noteBig').innerHTML = `${i.name}<small>${i.octave}</small>`;
      $('#noteBig').style.color = col;
      const cents = Math.round(i.cents);
      $('#noteDetail').textContent = Math.abs(cents) < 10 ? `✔ Afinado (${cents > 0 ? '+' : ''}${cents} cents)`
        : cents > 0 ? `▲ ${cents} cents alto` : `▼ ${-cents} cents baixo`;
      const needle = $('#needle');
      needle.style.left = 50 + Math.max(-50, Math.min(50, i.cents)) + '%';
      needle.style.background = col;
      needle.style.opacity = '1';
    } else {
      $('#noteBig').innerHTML = '—';
      $('#noteBig').style.color = '';
      $('#noteDetail').textContent = 'Cante para começar';
      $('#needle').style.opacity = '.25';
    }
    const p = $('#partial');
    if (S.partial !== null) {
      p.textContent = S.partial;
      p.style.color = tierColor(tierFor(S.partial).id);
      $('#partialBar').style.width = S.partial + '%';
    } else {
      p.textContent = '--';
      p.style.color = '';
      $('#partialBar').style.width = '0';
    }
  }
  drawRoll();
  requestAnimationFrame(render);
}

function tierColor(id) {
  return { pessimo: '#ff5a5a', ruim: '#ffa24d', regular: '#ffe14d', bom: '#5cf08f', excelente: '#ffd84d' }[id];
}

function drawRoll() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = roll.clientWidth;
  const h = roll.clientHeight;
  if (roll.width !== Math.round(w * dpr) || roll.height !== Math.round(h * dpr)) {
    roll.width = Math.round(w * dpr);
    roll.height = Math.round(h * dpr);
  }
  rctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  rctx.clearRect(0, 0, w, h);
  const span = 6; // semitons para cada lado
  const win = 6; // segundos visíveis
  const tr = S.trace.filter((p) => p.m !== null && S.tNow - p.t <= win);
  if (tr.length) {
    const tgt = tr.reduce((a, p) => a + p.m, 0) / tr.length;
    center += (tgt - center) * 0.05;
  }
  const y = (m) => h / 2 - ((m - center) / span) * (h / 2);
  rctx.font = '11px system-ui, sans-serif';
  rctx.textBaseline = 'middle';
  for (let m = Math.ceil(center - span); m <= Math.floor(center + span); m++) {
    const yy = y(m);
    const nat = [0, 2, 4, 5, 7, 9, 11].includes(((m % 12) + 12) % 12);
    rctx.strokeStyle = nat ? 'rgba(255,255,255,.16)' : 'rgba(255,255,255,.06)';
    rctx.beginPath(); rctx.moveTo(30, yy); rctx.lineTo(w, yy); rctx.stroke();
    if (nat) { rctx.fillStyle = 'rgba(255,255,255,.5)'; rctx.fillText(midiInfo(m).name, 4, yy); }
  }
  const x = (t) => 30 + (1 - (S.tNow - t) / win) * (w - 36);
  let prev = null;
  for (const p of tr) {
    const dev = Math.abs(p.m - Math.round(p.m)) * 100;
    const col = centsColor(dev);
    if (prev && p.t - prev.t < 0.06 && Math.abs(p.m - prev.m) < 0.7) {
      rctx.strokeStyle = col; rctx.lineWidth = 3; rctx.lineCap = 'round';
      rctx.beginPath(); rctx.moveTo(x(prev.t), y(prev.m)); rctx.lineTo(x(p.t), y(p.m)); rctx.stroke();
    } else {
      rctx.fillStyle = col; rctx.beginPath(); rctx.arc(x(p.t), y(p.m), 2.5, 0, 7); rctx.fill();
    }
    prev = p;
  }
}

// ---------------------------------------------------------------- finalizar
function teardownAudio() {
  clearInterval(S.timer);
  try { if (S.node) { S.node.port.onmessage = null; S.node.disconnect(); } } catch {}
  try { if (S.mute) S.mute.disconnect(); } catch {}
  try { if (S.src) S.src.disconnect(); } catch {}
  try { if (S.analyser) S.analyser.disconnect(); } catch {}
  if (S.stream) S.stream.getTracks().forEach((t) => t.stop());
  S.node = S.src = S.analyser = S.stream = S.mute = null;
  if (S.wake) { S.wake.release().catch(() => {}); S.wake = null; }
  pip.close();
}

function finish() {
  if (!S.running) return;
  S.running = false;
  const res = S.scorer.analyze();
  teardownAudio();
  if (!res.enough) { showNoVoice(); return; }
  history.unshift({ score: res.score, at: Date.now() });
  history.length = Math.min(history.length, 20);
  try { localStorage.setItem('pk:history', JSON.stringify(history)); } catch {}
  refreshBest();
  showResult(res);
}

$('#btnStop').addEventListener('click', finish);
$('#btnStart').addEventListener('click', start);
$('#btnAgain').addEventListener('click', () => { resetResult(); start(); });
$('#btnHome').addEventListener('click', () => { resetResult(); show('home'); });

// ---------------------------------------------------------------- resultado
const MASCOT = { pessimo: '💀', ruim: '🐔', regular: '😐', bom: '😎', excelente: '🤩' };
const PHRASES = {
  pessimo: [
    'Os vizinhos já ligaram para a polícia. 🚓',
    'Até o cachorro uivou pedindo para parar. 🐶',
    'Nota tão baixa que passou por baixo da porta.',
    'O microfone pediu demissão. 🎤',
  ],
  ruim: [
    'Foi com muito sentimento! (a afinação ficou de fora)',
    'O gato da vizinha respondeu miando. 🐱',
    'Quase! Só faltou... a nota certa.',
    'Dá para melhorar. Bem, dá para tentar.',
  ],
  regular: [
    'Nem lá, nem cá. Cantou no meio do caminho. 🤷',
    'Passou raspando, igual prova de recuperação.',
    'Dá pra ouvir sem tapar os ouvidos. Quase sempre.',
    'Esse é o famoso "foi, né?". 🦗',
  ],
  bom: [
    'Mandou bem! Já pode cantar no chuveiro com orgulho. 🚿',
    'Que voz! O público pediu bis. 👏',
    'Afinado que dá gosto. Falta só o autógrafo. ✍️',
    'Os vizinhos estão até gravando. (de boa)',
  ],
  excelente: [
    'ARRASOU! Chama o empresário! 🌟',
    'Isso foi um show. Você é o próprio afinador humano!',
    'Até o Auto-Tune ficou desempregado. 😮',
    'Lenda! Vai ter fila para o autógrafo.',
  ],
};
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function resetResult() {
  if (S.stopFx) { S.stopFx(); S.stopFx = null; }
  clearTimeout(S.revealTimer);
  cancelAnimationFrame(S.countRaf);
  const el = $('#result');
  el.className = 'screen';
}

function showResult(res) {
  const tier = tierFor(res.score);
  const el = $('#result');
  if (S.stopFx) { S.stopFx(); S.stopFx = null; }
  el.className = `screen active t-${tier.id} counting`;
  show('result');
  $('#mascot').textContent = MASCOT[tier.id];
  $('#tierLabel').textContent = tier.label;
  $('#phrase').textContent = pick(PHRASES[tier.id]);
  $('#scoreNum').textContent = '0';
  fillDetails(res);
  $('#btnShare').hidden = !navigator.share;

  // contagem 0 → nota, com rufar de tambores
  drumroll(1.5);
  const t0 = performance.now();
  const dur = 1500;
  let lastShown = 0;
  const step = (now) => {
    const p = Math.min(1, (now - t0) / dur);
    const eased = 1 - Math.pow(1 - p, 3);
    const v = Math.max(1, Math.round(res.score * eased));
    if (v !== lastShown) {
      if (v - lastShown >= 2 || p === 1) tick(v);
      lastShown = v;
      $('#scoreNum').textContent = v;
    }
    if (p < 1) S.countRaf = requestAnimationFrame(step);
    else reveal(tier);
  };
  S.countRaf = requestAnimationFrame(step);
  S.lastShare = `Tirei ${res.score} (${tier.label}) no Pontuador Karaokê! 🎤`;
}

function reveal(tier) {
  const el = $('#result');
  el.classList.remove('counting');
  el.classList.add('revealed');
  playTier(tier.id);
  S.stopFx = startFx($('#fx'), tier.id);
  if (tier.id === 'pessimo') {
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 950);
  }
  if (navigator.vibrate) navigator.vibrate(tier.id === 'excelente' ? [80, 60, 80, 60, 160] : [90]);
}

function fillDetails(res) {
  const pct = (v) => (v === null ? null : Math.round(v * 100));
  const set = (bar, val, v) => {
    $(bar).style.width = v === null ? '0' : v + '%';
    $(val).textContent = v === null ? '–' : v + '%';
  };
  // reinicia largura para animar
  ['#dAcc', '#dStab', '#dKey'].forEach((b) => ($(b).style.width = '0'));
  setTimeout(() => {
    set('#dAcc', '#dAccV', pct(res.parts.afinacao));
    set('#dStab', '#dStabV', pct(res.parts.estabilidade));
    set('#dKey', '#dKeyV', pct(res.parts.escala));
  }, 1800);
  const ref = Math.abs(res.refOffsetCents) >= 3 ? ` Referência ajustada em ${res.refOffsetCents > 0 ? '+' : ''}${Math.round(res.refOffsetCents)} cents.` : '';
  $('#dFoot').textContent =
    `${res.notes} notas analisadas · ${res.seconds.toFixed(0)} s cantados · desvio médio ${res.meanDevCents.toFixed(0)} cents.` +
    (res.key ? ` Tom aproximado: ${res.key}.` : '') + ref;
}

function showNoVoice() {
  const el = $('#result');
  if (S.stopFx) { S.stopFx(); S.stopFx = null; }
  el.className = 'screen active t-silencio revealed';
  show('result');
  $('#mascot').textContent = '🦗';
  $('#scoreNum').textContent = '?';
  $('#tierLabel').textContent = 'NÃO OUVI NADA!';
  $('#phrase').textContent = 'Cante um pouquinho mais, chegue perto do microfone ou aumente a sensibilidade na tela inicial.';
  $('#dAccV').textContent = $('#dStabV').textContent = $('#dKeyV').textContent = '–';
  ['#dAcc', '#dStab', '#dKey'].forEach((b) => ($(b).style.width = '0'));
  $('#dFoot').textContent = 'Preciso de pelo menos 5 notas e uns 3 segundos de voz para dar uma nota justa.';
  $('#btnShare').hidden = true;
  playCrickets();
}

// Prévia das animações (não usa o microfone)
document.querySelectorAll('[data-demo]').forEach((b) =>
  b.addEventListener('click', async () => {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!S.ctx) S.ctx = new AC({ latencyHint: 'interactive' });
    if (S.ctx.state === 'suspended') await S.ctx.resume();
    initSounds(S.ctx);
    const score = +b.dataset.demo;
    showResult({
      score, notes: 32, seconds: 41, meanDevCents: Math.round((100 - score) / 3),
      refOffsetCents: 0, key: 'Sol maior / Mi menor',
      parts: { afinacao: score / 100, estabilidade: Math.min(1, score / 90), escala: Math.max(0, score / 100 - 0.05) },
    });
  })
);

$('#btnShare').addEventListener('click', () => {
  navigator.share({ title: 'Pontuador Karaokê', text: S.lastShare, url: location.href }).catch(() => {});
});

// ---------------------------------------------------------------- janela flutuante (experimental)
function pipState() {
  const l = S.live;
  const col = l ? centsColor(Math.abs(l.info.cents)) : '#ffffff';
  return {
    title: S.partial !== null ? `Nota parcial: ${S.partial}` : 'Pontuador Karaokê',
    big: l ? l.info.name : '—',
    small: l ? `${Math.round(l.info.cents) > 0 ? '+' : ''}${Math.round(l.info.cents)} cents` : 'cante…',
    cents: l ? l.info.cents : null,
    color: col,
  };
}
$('#btnPip').addEventListener('click', async () => {
  try {
    await pip.open();
  } catch (e) {
    $('#noteDetail').textContent = 'Janela flutuante indisponível neste navegador.';
  }
});

// ---------------------------------------------------------------- tela sempre ligada
async function lockScreen() {
  try { if ('wakeLock' in navigator) S.wake = await navigator.wakeLock.request('screen'); } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (S.running && document.visibilityState === 'visible') lockScreen();
});

// ---------------------------------------------------------------- instalação / offline
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e;
  $('#btnInstall').hidden = false;
});
$('#btnInstall').addEventListener('click', async () => {
  if (!deferredInstall) return;
  deferredInstall.prompt();
  await deferredInstall.userChoice.catch(() => {});
  deferredInstall = null;
  $('#btnInstall').hidden = true;
});
window.addEventListener('appinstalled', () => ($('#btnInstall').hidden = true));

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(() => {
    $('#chipOffline').hidden = false;
  }).catch(() => {});
}

applySettingsToUI();
refreshBest();
