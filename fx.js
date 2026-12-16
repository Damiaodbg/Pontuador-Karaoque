// fx.js — animações engraçadas em canvas para cada faixa de nota.
const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function startFx(canvas, tier) {
  const ctx = canvas.getContext('2d');
  let W = 0;
  let H = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  const P = []; // partículas
  let acc = 0; // acumulador de spawn
  let last = performance.now();
  let elapsed = 0;
  let raf = 0;
  let alive = true;

  const emoji = (ch, x, y, o = {}) =>
    P.push({ kind: 'emoji', ch, x, y, vx: 0, vy: 0, ay: 0, rot: 0, vr: 0, size: 40, life: 99, age: 0, ...o });

  // ----- configurações por faixa
  const cfg = {
    pessimo: {
      init() {
        for (let i = 0; i < 26; i++) this.rain(-rand(0, H));
      },
      rain(y0 = -50) {
        emoji(pick(['🍅', '🍅', '🥚', '👎', '🍅', '🍌']), rand(0, W), y0, {
          vy: rand(380, 760), vr: rand(-6, 6), size: rand(34, 64), splat: true,
        });
      },
      rate: 12,
      tick(dt) {
        acc += dt * this.rate;
        while (acc >= 1) { acc--; this.rain(); }
      },
    },
    ruim: {
      init() {
        for (let i = 0; i < 3; i++) emoji('🐸', rand(40, W - 40), 0, { hop: true, size: 56, vx: rand(-60, 60), base: H - 50, phase: rand(0, 6) });
      },
      rate: 5,
      tick(dt) {
        acc += dt * this.rate;
        while (acc >= 1) {
          acc--;
          emoji(pick(['🎵', '🎶', '🎵', '💥']), rand(0, W), -40, { vy: rand(90, 190), vr: rand(-3, 3), size: rand(34, 56), sway: rand(20, 70), x0: rand(0, W), phase: rand(0, 6) });
        }
      },
    },
    regular: {
      init() {
        emoji('🍂', W + 40, H - 60, { vx: -90, vr: -4, size: 52, roll: true });
        emoji('🦗', rand(40, W - 40), 0, { hop: true, size: 40, vx: rand(-30, 30), base: H - 40, phase: 0 });
      },
      rate: 0.5,
      tick(dt) {
        acc += dt * this.rate;
        while (acc >= 1) {
          acc--;
          if (Math.random() < 0.5) emoji('🍂', W + 40, H - rand(40, 90), { vx: rand(-140, -80), vr: -5, size: rand(40, 58), roll: true });
          else emoji('💤', rand(0, W), H + 20, { vy: -rand(50, 90), size: rand(30, 48), sway: 18, x0: rand(0, W), phase: rand(0, 6) });
        }
      },
    },
    bom: {
      init() {
        this.burst(0, H);
        this.burst(W, H);
      },
      burst(x, y) {
        for (let i = 0; i < 70; i++) {
          const a = (x === 0 ? -Math.PI / 3 : -2 * Math.PI / 3) + rand(-0.5, 0.5);
          const sp = rand(500, 1100);
          P.push({ kind: 'conf', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ay: 900, rot: rand(0, 6), vr: rand(-9, 9), w: rand(8, 14), h: rand(5, 9), color: `hsl(${rand(0, 360)} 90% 60%)`, life: 4, age: 0, drag: 0.6 });
        }
      },
      rate: 4,
      tick(dt) {
        acc += dt * this.rate;
        while (acc >= 1) {
          acc--;
          if (Math.random() < 0.5) emoji(pick(['👏', '🎉', '👍']), rand(20, W - 20), H + 20, { vy: -rand(120, 260), vr: rand(-1, 1), size: rand(36, 60) });
          else this.burst(Math.random() < 0.5 ? 0 : W, H);
        }
      },
    },
    excelente: {
      init() {
        this.fw();
        emoji('🕺', W * 0.2, 0, { hop: true, size: 64, base: H - 56, phase: 0, fast: true });
        emoji('💃', W * 0.8, 0, { hop: true, size: 64, base: H - 56, phase: 1.5, fast: true });
      },
      fw() {
        P.push({ kind: 'rocket', x: rand(W * 0.15, W * 0.85), y: H, vx: rand(-40, 40), vy: -rand(520, 760), ay: 200, target: rand(H * 0.12, H * 0.45), life: 5, age: 0, hue: rand(0, 360) });
      },
      boom(x, y, hue) {
        const n = 70;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05);
          const sp = rand(80, 320);
          P.push({ kind: 'spark', x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, ay: 140, life: rand(1, 1.8), age: 0, color: `hsl(${hue + rand(-25, 25)} 100% ${rand(55, 75)}%)`, r: rand(1.8, 3.4), drag: 1.4 });
        }
      },
      rate: 2.6,
      tick(dt) {
        acc += dt * this.rate;
        while (acc >= 1) {
          acc--;
          this.fw();
          if (Math.random() < 0.4) emoji(pick(['⭐', '🌟', '✨', '👑']), rand(10, W - 10), -30, { vy: rand(80, 180), vr: rand(-2, 2), size: rand(28, 50) });
        }
      },
    },
  };

  const c = cfg[tier] || cfg.regular;
  c.init();

  function update(dt) {
    elapsed += dt;
    c.tick(dt);
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      p.age += dt;
      if (p.age > p.life) { P.splice(i, 1); continue; }
      if (p.kind === 'emoji') {
        if (p.hop) {
          p.phase += dt * (p.fast ? 7 : 3.4);
          p.y = p.base - Math.abs(Math.sin(p.phase)) * (p.fast ? 70 : 60);
          p.x += p.vx * dt;
          p.rot = Math.sin(p.phase * (p.fast ? 1 : 0.5)) * (p.fast ? 0.35 : 0.12);
          if (p.x < 30 || p.x > W - 30) p.vx *= -1;
        } else if (p.sway) {
          p.phase += dt * 2.2;
          p.y += p.vy * dt;
          p.x = p.x0 + Math.sin(p.phase) * p.sway;
          p.rot += p.vr * dt * 0.4;
        } else {
          p.vy += p.ay * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.rot += p.vr * dt;
        }
        if (p.splat && p.y > H - 10) {
          P.push({ kind: 'splat', x: p.x, y: H - 6, r: p.size * 0.4, life: 1.8, age: 0, color: p.ch === '🍅' ? '#c1121f' : p.ch === '🥚' ? '#f4d35e' : '#8a5a2b' });
          P.splice(i, 1);
          continue;
        }
        if (p.y > H + 100 || p.y < -140 || p.x < -140) P.splice(i, 1);
      } else if (p.kind === 'conf') {
        p.vx *= 1 - p.drag * dt;
        p.vy = (p.vy + p.ay * dt) * (1 - 0.3 * dt);
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
      } else if (p.kind === 'rocket') {
        p.vy += p.ay * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        P.push({ kind: 'spark', x: p.x, y: p.y, vx: rand(-20, 20), vy: rand(20, 60), ay: 0, life: 0.5, age: 0, color: `hsl(${p.hue} 100% 80%)`, r: 1.6, drag: 1 });
        if (p.y <= p.target || p.vy > -60) {
          c.boom(p.x, p.y, p.hue);
          P.splice(i, 1);
        }
      } else if (p.kind === 'spark') {
        p.vx *= 1 - p.drag * dt;
        p.vy = p.vy * (1 - p.drag * dt) + p.ay * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
    if (P.length > 900) P.splice(0, P.length - 900);
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);
    for (const p of P) {
      const fade = Math.max(0, Math.min(1, (p.life - p.age) / Math.min(1, p.life)));
      if (p.kind === 'emoji') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.font = `${p.size}px ${EMOJI_FONT}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.ch, 0, 0);
        ctx.restore();
      } else if (p.kind === 'conf') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = fade;
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.rot * 2)));
        ctx.restore();
      } else if (p.kind === 'spark') {
        ctx.globalAlpha = fade;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      } else if (p.kind === 'splat') {
        ctx.globalAlpha = Math.min(1, fade * 1.4) * 0.85;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y, p.r * 1.8, p.r * 0.7, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  function frame(now) {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return function stop() {
    alive = false;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', resize);
    ctx.clearRect(0, 0, W, H);
  };
}
