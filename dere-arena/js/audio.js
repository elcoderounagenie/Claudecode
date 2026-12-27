// Весь звук синтезируется на лету: эффекты, «бормотание» героинь и музыка.
(function (G) {
  'use strict';
  let ctx, master, music, noiseBuf, on = true, timer = 0, step = 0, nextT = 0, mode = 'menu';
  const A = (G.audio = {});
  const f = (n) => 440 * Math.pow(2, (n - 69) / 12);

  A.start = function () {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    ctx = new C();
    const comp = ctx.createDynamicsCompressor(); comp.connect(ctx.destination);
    master = ctx.createGain(); master.gain.value = on ? 0.55 : 0; master.connect(comp);
    music = ctx.createGain(); music.gain.value = 0.3; music.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    nextT = ctx.currentTime + 0.1; timer = setInterval(sched, 60);
  };
  A.setOn = (v) => { on = v; if (master) master.gain.setTargetAtTime(v ? 0.55 : 0, ctx.currentTime, 0.05); };
  let key = 0;
  A.mode = (m, k = 0) => { mode = m; key = k; step = 0; };
  A.suspend = (v) => { if (ctx) v ? ctx.suspend() : ctx.resume(); };

  function tone(type, f0, f1, t, dur, vol, dest = master) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
  }
  function noise(t, dur, vol, freq, q = 1, type = 'bandpass', to = freq, dest = master) {
    const s = ctx.createBufferSource(), b = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noiseBuf; s.loop = true; b.type = type; b.Q.value = q; b.frequency.setValueAtTime(freq, t); b.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(b).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }
  const last = {};
  A.play = function (name, vol = 1) {
    if (!ctx || !on || vol < 0.03) return;
    const t = ctx.currentTime;
    if (t - (last[name] || -1) < 0.045) return; last[name] = t;
    const S = SFX[name]; if (S) S(t, vol);
  };
  const SFX = {
    fire: (t, v) => { noise(t, 0.22, 0.4 * v, 900, 0.8, 'bandpass', 250); tone('sawtooth', 260, 80, t, 0.14, 0.12 * v); },
    sun: (t, v) => { tone('triangle', 620, 1240, t, 0.16, 0.25 * v); tone('sine', 930, 1860, t + 0.04, 0.14, 0.12 * v); },
    dagger: (t, v) => { for (let i = 0; i < 3; i++) noise(t + i * 0.09, 0.08, 0.35 * v, 4200, 3, 'bandpass', 2200); },
    ice: (t, v) => { tone('sine', 1900, 700, t, 0.18, 0.2 * v); noise(t, 0.1, 0.2 * v, 6500, 2); },
    book: (t, v) => { noise(t, 0.24, 0.3 * v, 500, 1.2, 'bandpass', 1500); },
    fan: (t, v) => { noise(t, 0.3, 0.35 * v, 1800, 2, 'bandpass', 700); tone('triangle', 900, 620, t, 0.16, 0.14 * v); },
    ball: (t, v) => { tone('sine', 210, 110, t, 0.13, 0.5 * v); noise(t, 0.05, 0.2 * v, 1200); },
    bounce: (t, v) => { tone('sine', 330, 170, t, 0.1, 0.45 * v); },
    orb: (t, v) => { tone('sawtooth', 120, 260, t, 0.28, 0.13 * v); tone('sine', 480, 200, t, 0.3, 0.2 * v); },
    hole: (t, v) => { tone('sawtooth', 220, 34, t, 1.3, 0.2 * v); noise(t, 1.4, 0.35 * v, 900, 1.4, 'bandpass', 110); },
    jump: (t, v) => { tone('triangle', 300, 900, t, 0.2, 0.3 * v); noise(t, 0.2, 0.2 * v, 900, 1, 'bandpass', 3000); },
    reflect: (t, v) => { tone('triangle', 1700, 2300, t, 0.12, 0.22 * v); tone('square', 850, 1150, t, 0.08, 0.06 * v); },
    gadget: (t, v) => { tone('square', f(76), f(76), t, 0.06, 0.1 * v); tone('square', f(88), f(88), t + 0.05, 0.12, 0.1 * v); },
    hit: (t, v) => { noise(t, 0.08, 0.4 * v, 1500, 0.7, 'bandpass', 500); tone('square', 240, 110, t, 0.07, 0.1 * v); },
    ouch: (t, v) => { noise(t, 0.12, 0.5 * v, 700, 0.7, 'bandpass', 200); tone('square', 170, 70, t, 0.12, 0.16 * v); },
    boom: (t, v) => { noise(t, 0.35, 0.7 * v, 500, 0.6, 'lowpass', 90); tone('sine', 150, 42, t, 0.3, 0.5 * v); },
    crack: (t, v) => { noise(t, 0.25, 0.5 * v, 1200, 0.6, 'bandpass', 300); },
    freeze: (t, v) => { for (let i = 0; i < 5; i++) tone('sine', 1300 + i * 330, 2000 + i * 200, t + i * 0.035, 0.3, 0.1 * v); noise(t, 0.4, 0.2 * v, 7000, 2); },
    dash: (t, v) => { noise(t, 0.3, 0.6 * v, 400, 1.5, 'bandpass', 5200); tone('sawtooth', 110, 720, t, 0.16, 0.12 * v); },
    heart: (t, v) => { tone('triangle', f(79), f(79), t, 0.1, 0.25 * v); tone('triangle', f(84), f(84), t + 0.07, 0.2, 0.25 * v); },
    heal: (t, v) => { tone('sine', f(76), f(76), t, 0.12, 0.1 * v); tone('sine', f(83), f(83), t + 0.06, 0.16, 0.1 * v); },
    pop: (t, v) => tone('sine', 500, 900, t, 0.09, 0.15 * v),
    charged: (t, v) => [72, 76, 79, 84].forEach((n, i) => tone('triangle', f(n), f(n), t + i * 0.05, 0.22, 0.2 * v)),
    sup: (t, v) => { noise(t, 0.5, 0.35 * v, 300, 1, 'bandpass', 6000); [60, 67, 72, 79].forEach((n, i) => tone('sawtooth', f(n), f(n), t + i * 0.03, 0.5, 0.07 * v)); },
    kill: (t, v) => { [76, 79, 88].forEach((n, i) => tone('square', f(n), f(n), t + i * 0.07, 0.16, 0.12 * v)); },
    dead: (t, v) => [67, 63, 58, 51].forEach((n, i) => tone('triangle', f(n), f(n), t + i * 0.1, 0.22, 0.25 * v)),
    tick: (t, v) => tone('square', 880, 880, t, 0.05, 0.12 * v),
    alarm: (t, v) => { tone('square', f(81), f(81), t, 0.1, 0.12 * v); tone('square', f(81), f(81), t + 0.14, 0.1, 0.12 * v); },
    go: (t, v) => { [72, 79, 84].forEach((n) => tone('sawtooth', f(n), f(n), t, 0.5, 0.1 * v)); noise(t, 0.3, 0.3 * v, 3000); },
    click: (t, v) => tone('triangle', 700, 1000, t, 0.06, 0.2 * v),
    win: (t, v) => [72, 72, 72, 76, 79, 84].forEach((n, i) => tone('square', f(n), f(n), t + [0, 0.12, 0.24, 0.36, 0.5, 0.66][i], i > 4 ? 0.7 : 0.14, 0.13 * v)),
    lose: (t, v) => [67, 65, 63, 58].forEach((n, i) => tone('triangle', f(n), f(n), t + i * 0.2, 0.35, 0.25 * v)),
  };

  // Голос: слоги с высотой конкретной героини
  A.voice = function (hero, text, vol = 1) {
    if (!ctx || !on || vol < 0.05) return;
    const h = G.HEROES[hero], n = Math.min(9, Math.max(2, Math.round(text.length / 3)));
    let t = ctx.currentTime;
    const loud = text.includes('!') ? 1.18 : 1, slow = hero === 'yuki' || hero === 'ayame' ? 1.35 : 1;
    for (let i = 0; i < n; i++) {
      const p = h.pitch * loud * (0.86 + Math.random() * 0.32) * (i === n - 1 && text.endsWith('?') ? 1.35 : 1);
      tone(h.voice, p, p * (0.9 + Math.random() * 0.25), t, 0.075 * slow, 0.13 * vol * (h.voice === 'square' ? 0.55 : 1));
      t += 0.068 * slow;
    }
  };

  // Музыка: «королевская дорога» F–G–Em–Am
  const ROOT = [41, 43, 40, 45, 41, 43, 48, 48], CH = [[65, 69, 72], [67, 71, 74], [64, 67, 71], [69, 72, 76], [65, 69, 72], [67, 71, 74], [67, 72, 76], [67, 72, 76]];
  const MEL = [
    [81, 0, 79, 77, 0, 79, 81, 84], [83, 0, 79, 0, 74, 0, 79, 83], [79, 0, 83, 0, 88, 0, 83, 79], [84, 0, 83, 84, 0, 81, 0, 76],
    [77, 81, 84, 0, 89, 0, 88, 84], [86, 0, 83, 0, 79, 83, 86, 0], [88, 0, 0, 84, 0, 79, 84, 88], [91, 0, 88, 0, 84, 0, 0, 0],
  ];
  function sched() {
    if (!ctx || ctx.state !== 'running') return;
    if (nextT < ctx.currentTime - 0.5) nextT = ctx.currentTime + 0.05;
    const fast = mode !== 'menu', sp = 60 / (fast ? 146 : 112) / 2;
    while (nextT < ctx.currentTime + 0.18) {
      const bar = (step >> 3) % 8, i = step % 8, t = nextT, tr = fast ? key : 0, c = CH[bar].map((q) => q + tr), root = ROOT[bar] + tr;
      if (i % 2 === 0) tone('triangle', f(root + (i % 4 ? 12 : 0)), f(root + (i % 4 ? 12 : 0)), t, sp * 1.7, 0.42, music);
      tone('square', f(c[(i * 2) % 3]), f(c[(i * 2) % 3]), t, sp * 0.8, 0.05, music);
      const n = MEL[bar][i];
      if (n && (fast || i % 2 === 0)) tone(fast ? 'square' : 'triangle', f(n + tr), f(n + tr), t, sp * (fast ? 1.5 : 2.6), fast ? 0.09 : 0.17, music);
      if (fast) {
        if (i % 4 === 0) tone('sine', 140, 45, t, 0.13, 0.6, music);
        if (i % 4 === 2) noise(t, 0.12, 0.28, 2200, 0.7, 'bandpass', 1500, music);
        noise(t, 0.03, 0.09, 8500, 1, 'highpass', 8500, music);
      }
      step++; nextT += sp;
    }
  }
})(window.G);
