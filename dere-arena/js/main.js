// Меню, управление, ход матча и всё, что связывает правила, картинку и звук.
(function (G) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const { clamp } = G, body = document.body, H = G.HEROES;
  // старые движки WebView не знают roundRect
  if (!CanvasRenderingContext2D.prototype.roundRect) CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); this.moveTo(x + r, y); this.arcTo(x + w, y, x + w, y + h, r); this.arcTo(x + w, y + h, x, y + h, r); this.arcTo(x, y + h, x, y, r); this.arcTo(x, y, x + w, y, r); this.closePath(); };
  const pick = (a) => a[(Math.random() * a.length) | 0];

  // ---------- сохранение ----------
  const KEY = 'dere-arena-v1';
  let save = { hero: 'akane', cups: {}, level: 'easy', sound: true, seen: 0, fast: false, big: false, assist: true, auto: false, buzz: true, left: false, mode: 'hearts', build: {}, pos: {} };
  try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* без сохранений тоже играем */ }
  if (!H[save.hero]) save.hero = 'akane';
  if (!G.LEVELS[save.level]) save.level = 'normal';
  if (!G.MODES[save.mode]) save.mode = 'hearts';
  const buildOf = (id) => { const b = save.build[id] || {}; return { g: b.g ? 1 : 0, s: b.s ? 1 : 0 }; };
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(save)); } catch (e) { /* нет доступа */ } };

  // ---------- графика ----------
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, alpha: true, powerPreference: 'high-performance', preserveDrawingBuffer: false }); }
  catch (e) { $('load').textContent = 'Браузер не дал включить 3D (WebGL). Попробуй другой браузер или устройство.'; return; }
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const over = $('over'), og = over.getContext('2d');
  let quality = Math.min(window.devicePixelRatio || 1, 2), W = 0, HH = 0, world = null, match = null, state = 'menu';
  const stage = new G.Stage(renderer), faces = {}, cuts = {};

  function resize() {
    W = window.innerWidth; HH = window.innerHeight;
    renderer.setPixelRatio(quality); renderer.setSize(W, HH, false); renderer.setViewport(0, 0, W, HH);
    const q = Math.min(window.devicePixelRatio || 1, 2); over.width = W * q; over.height = HH * q; og.setTransform(q, 0, 0, q, 0, 0);
    if (world) world.resize(W, HH); place();
  }
  addEventListener('resize', resize);

  // ---------- меню ----------
  const LVL = Object.keys(G.LEVELS);
  function talk(text, mood) {
    const t = $('talk'); t.hidden = true; void t.offsetWidth; t.textContent = text; t.hidden = false;
    const a = stage.hero(save.hero); a.setMood(mood || G.LOOK[save.hero].talk, 2.4); stage.jump = 0.35;
    G.audio.voice(save.hero, text);
    clearTimeout(talk.t); talk.t = setTimeout(() => (t.hidden = true), 3200);
  }
  function choose(id, speak) {
    save.hero = id; store(); const h = H[id], r = document.documentElement.style;
    r.setProperty('--c', h.color); r.setProperty('--d', h.dark); r.setProperty('--l', h.light);
    $('hname').textContent = h.name; $('dere').textContent = `${h.dere}, ${h.role.toLowerCase()}`; $('bio').textContent = h.bio;
    $('stats').innerHTML = ['Здоровье', 'Урон', 'Дальность'].map((n, i) => `<dt>${n}</dt><dd>${[1, 2, 3, 4, 5].map((k) => `<i class="${k <= h.stats[i] ? 'on' : ''}"></i>`).join('')}</dd>`).join('');
    skills();
    document.querySelectorAll('#cards button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
    stage.show(id); G.warmFaces(id); $('talk').hidden = true;
    if (speak) talk(pick(h.lines.spawn));
  }
  // умения: атака и супер постоянные, гаджет и характер можно менять
  function skills() {
    const h = H[save.hero], b = buildOf(save.hero);
    const pair = (title, key, list) => `<div class="pick"><h4>${title}</h4>${list.map((q, i) => `<button data-k="${key}" data-v="${i}" aria-pressed="${b[key] === i}"><b>${q.name}</b><small>${q.text}</small></button>`).join('')}</div>`;
    $('skills').innerHTML = `<article><h3>${h.attack.name}</h3><span>Атака</span><p>${h.attack.text}</p></article><article class="sup"><h3>${h.sup.name}</h3><span>Супер</span><p>${h.sup.text}</p></article>`
      + pair('Гаджет: выбери один', 'g', h.gadgets) + pair('Характер: выбери один', 's', h.stars) + '<button class="chip" id="skillsok">Готово</button>';
  }
  function modes() {
    const m = G.MODES[save.mode]; $('modename').textContent = m.name; $('mode').innerHTML = `${ICON[save.mode]}<span>Режим</span>`;
    $('modelist').innerHTML = Object.entries(G.MODES).map(([k, q]) => `<button data-m="${k}" aria-pressed="${k === save.mode}">${ICON[k]}<b>${q.name}</b><small>${q.text}</small></button>`).join('');
  }
  const ICON = {
    hearts: '<svg viewBox="0 0 24 24"><path d="M12 21C3 15 2 10 3 7c1.5-4 7-4 9 0 2-4 7.5-4 9 0 1 3 0 8-9 14z"/></svg>',
    zone: '<svg viewBox="0 0 24 24"><path d="M12 2l3 6.3 6.9.9-5 4.8 1.2 6.9L12 17.6 5.900 20.900l1.200-6.900-5-4.800 6.900-.9z"/></svg>',
    knockout: '<svg viewBox="0 0 24 24"><path d="M4 9a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v5a4 4 0 0 1-3 3.900V20H7v-3H6a2 2 0 0 1-2-2zM8 8v3h2V8zm4 0v3h2V8z"/></svg>',
    training: '<svg viewBox="0 0 24 24"><path d="M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20zm0 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm0 4a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/></svg>',
  };
  $('mode').onclick = () => { $('modes').hidden = false; G.audio.play('click'); };
  $('modes').onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) { save.mode = b.dataset.m; store(); modes(); G.audio.play('click'); } if (b || e.target === $('modes')) $('modes').hidden = true; };
  function cups() { $('cups').textContent = G.HERO_IDS.reduce((s, id) => s + (save.cups[id] || 0), 0); document.querySelectorAll('#cards button').forEach((b) => { const n = save.cups[b.dataset.id] || 0; b.setAttribute('aria-label', `${H[b.dataset.id].name}, кубков: ${n}`); b.querySelector('em').textContent = n || ''; }); }
  function chips() {
    $('level').textContent = G.LEVELS[save.level].name; $('level').title = 'Сложность соперниц';
    $('snd').innerHTML = `<svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9z"/><path d="${save.sound ? 'M15 8a5 5 0 0 1 0 8zM17 4a9 9 0 0 1 0 16l-1-2a7 7 0 0 0 0-12z' : 'M15 9l2-2 5 8-2 2zM20 7l2 2-5 8-2-2z'}"/></svg>`;
    $('snd').setAttribute('aria-pressed', save.sound);
  }
  $('level').onclick = () => { save.level = LVL[(LVL.indexOf(save.level) + 1) % 3]; store(); chips(); G.audio.play('click'); };
  $('snd').onclick = () => { save.sound = !save.sound; store(); G.audio.setOn(save.sound); chips(); };
  // ---------- настройки ----------
  const OPTS = [
    ['fast', 'Темп боя', ['Спокойный', 'Быстрый']],
    ['big', 'Размер кнопок', ['Обычный', 'Крупный'], () => isTouch],
    ['left', 'Кнопка атаки', ['Справа', 'Слева'], () => isTouch],
    ['assist', 'Помощь в прицеле', ['Выкл', 'Вкл']],
    ['auto', 'Автоатака', ['Выкл', 'Вкл']],
    ['buzz', 'Вибрация', ['Выкл', 'Вкл'], () => isTouch && !!navigator.vibrate],
  ];
  function opts() {
    $('opts').innerHTML = OPTS.filter((o) => !o[3] || o[3]()).map(([k, n, v]) => `<div><span>${n}</span><p>${v.map((t, i) => `<button data-k="${k}" data-v="${i}" aria-pressed="${save[k] === !!i}">${t}</button>`).join('')}</p></div>`).join('');
    body.classList.toggle('big', save.big); body.classList.toggle('lefty', save.left); $('move').hidden = !isTouch; place();
  }
  $('opts').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save[b.dataset.k] = b.dataset.v === '1'; if (b.dataset.k === 'left') save.pos = {}; store(); opts(); G.audio.play('click'); };
  const settings = (v) => { $('settings').hidden = !v; if (v) { opts(); $('full').hidden = !document.fullscreenEnabled; } G.audio.play('click'); };
  $('gear').onclick = $('gear2').onclick = () => settings(true); $('done').onclick = () => settings(false);
  $('full').onclick = () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => ($('full').hidden = true)); };
  const buzz = (ms) => { if (save.buzz && isTouch && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* не умеет */ } };
  $('info').onclick = () => { $('skills').classList.add('open'); G.audio.play('click'); };
  $('skills').onclick = (e) => {
    const b = e.target.closest('[data-k]');
    if (b) { const q = buildOf(save.hero); q[b.dataset.k] = +b.dataset.v; save.build[save.hero] = q; store(); skills(); G.audio.play('gadget'); } else if (e.target === $('skills') || e.target.id === 'skillsok') $('skills').classList.remove('open');
  };
  $('play').onclick = () => begin();
  addEventListener('pointerdown', () => { G.audio.start(); G.audio.setOn(save.sound); }, true);

  // героиню в меню можно крутить и дёргать
  let drag = null;
  $('stage').addEventListener('pointerdown', (e) => { drag = { x: e.clientX, s: stage.spin, m: 0 }; $('stage').setPointerCapture(e.pointerId); });
  $('stage').addEventListener('pointermove', (e) => { if (drag) { const d = e.clientX - drag.x; drag.m = Math.max(drag.m, Math.abs(d)); stage.spin = drag.s + d * 0.012; } });
  $('stage').addEventListener('pointerup', () => { if (drag && drag.m < 8) talk(pick(H[save.hero].lines.tap)); drag = null; });
  $('stage').addEventListener('pointercancel', () => (drag = null));

  // ---------- управление ----------
  const keys = {}, mouse = { x: 0, y: 0, down: false, sup: false, seen: false };
  const touch = { L: null, R: null, S: null }, pad = { on: false, aim: null, fire: false, sup: false, prev: {} };
  let isTouch = matchMedia('(pointer:coarse)').matches;
  const setTouch = (v) => { isTouch = v; body.classList.toggle('touch', v); };
  setTouch(isTouch);
  const playing = () => state === 'play' && match && !match.over;

  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && (state === 'play' || state === 'paused')) { pause(state === 'play'); return; }
    if (!playing()) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return; keys[e.code] = true; if (e.code === 'Space') mouse.sup = true; if (e.code === 'KeyQ' || e.code === 'KeyF') fireGadget();
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; if (e.code === 'Space' && mouse.sup) { mouse.sup = false; fireSuper(); } });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.down = mouse.sup = false; });
  addEventListener('contextmenu', (e) => e.preventDefault());

  const gl = $('gl');
  const mouseDir = () => { const p = world.ground(mouse.x, mouse.y), a = world.actors.get(match.player.id), x = p.x - a.x, z = p.z - a.z; return { x, z, d: Math.hypot(x, z) }; };
  const helped = (a, sup) => (save.assist ? G.assist(match, match.player, a, sup) : a);
  // атака из любого управления: чуть раннее нажатие ждёт перезарядки, пустая обойма мигает
  function fire(q) {
    const u = match.player; if (u.dead) return;
    if (u.ammo < 0.75) { world.empty = 0.25; G.audio.play('tick'); return; }
    u.input.attack = { x: q.x, z: q.z, d: q.d, until: match.t + 0.5 };
  }
  // ближайшая соперница, до которой атака правда достанет
  function reachable() {
    const u = match.player; if (u.dead) return null; const q = G.autoAim(match, u);
    return q.o && G.dist(q.o, u) <= u.def.attack.range && (u.def.attack.kind === 'lob' || match.clear(u.x, u.z, q.o.x, q.o.z, 0)) ? q : null;
  }
  function fireSuper(a) { if (!playing()) return; const u = match.player; if (u.sup < 1 || u.dead) return; const q = helped(a || mouseDir(), true); u.input.sup = { x: q.x, z: q.z, d: q.d }; }
  // направление гаджета: рывки — куда бежишь, остальное — в ближайшую соперницу или по мыши
  function fireGadget() {
    if (!playing()) return; const u = match.player; if (u.dead) return;
    if (u.gcd > 0) { G.audio.play('tick'); return; }
    const I = u.input, run = Math.hypot(I.mx, I.mz) > 0.1, mv = run ? { x: I.mx, z: I.mz } : { x: Math.sin(u.dir), z: Math.cos(u.dir) };
    const q = u.gadget.aim === 'move' ? mv : !isTouch && mouse.seen ? mouseDir() : G.autoAim(match, u);
    I.gad = { x: q.x, z: q.z };
  }
  const sticks = { L: $('stickL'), R: $('stickR'), S: $('stickS'), G: $('stickG') };
  // своя раскладка: доли экрана, отдельно для вертикального и горизонтального положения
  const orient = () => (W > HH ? 'land' : 'port');
  function place() { const p = save.pos[orient()] || {}; for (const k in sticks) { const s = sticks[k].style, q = p[k]; if (q && isTouch) { s.left = `calc(${q[0] * 100}% - ${sticks[k].offsetWidth / 2 || 60}px)`; s.top = `calc(${q[1] * 100}% - ${sticks[k].offsetHeight / 2 || 60}px)`; s.right = s.bottom = 'auto'; } else s.left = s.top = s.right = s.bottom = ''; } }
  let edit = null;
  function editing(v) {
    body.classList.toggle('editing', v); $('settings').hidden = v; $('hud').hidden = !v && state !== 'paused'; $('editor').hidden = !v; if (state === 'paused') $('paused').hidden = v; if (v) place(); edit = null; G.audio.play('click');
  }
  $('move').onclick = () => editing(true); $('editok').onclick = () => { store(); editing(false); }; $('editreset').onclick = () => { delete save.pos[orient()]; store(); place(); };
  $('hud').addEventListener('pointerdown', (e) => {
    if (!body.classList.contains('editing')) return; const el = e.target.closest('.stick'); if (!el) return; const r = el.getBoundingClientRect();
    edit = { k: Object.keys(sticks).find((k) => sticks[k] === el), dx: r.left + r.width / 2 - e.clientX, dy: r.top + r.height / 2 - e.clientY, w: r.width / 2 }; el.setPointerCapture(e.pointerId);
  });
  $('hud').addEventListener('pointermove', (e) => {
    if (!edit) return; const p = (save.pos[orient()] = save.pos[orient()] || {}); p[edit.k] = [clamp(e.clientX + edit.dx, edit.w, W - edit.w) / W, clamp(e.clientY + edit.dy, edit.w + 50, HH - edit.w) / HH]; place();
  });
  $('hud').addEventListener('pointerup', () => (edit = null));

  gl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (isTouch) setTouch(false);
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true;
      if (e.button === 0) mouse.down = true; if (e.button === 2) mouse.sup = true; return;
    }
    if (!isTouch) setTouch(true);
    if (!playing()) return;
    e.preventDefault(); try { gl.setPointerCapture(e.pointerId); } catch (q) { /* уже отпущен */ }
    // кнопки ловят палец с запасом, остальной экран делится между бегом и атакой
    const mid = (q) => { const r = q.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width / 2]; };
    const far = (q) => { const [x, y, w] = mid(q); return Math.hypot(e.clientX - x, e.clientY - y) / w; };
    const fS = far(sticks.S), fG = far(sticks.G), fR = far(sticks.R);
    if (fG < 1.35 && fG < fS && fG < fR) { fireGadget(); sticks.G.classList.add('held'); setTimeout(() => sticks.G.classList.remove('held'), 120); return; }
    const k = fS < 1.3 && fS < fR ? 'S' : Math.abs(e.clientX - mid(sticks.L)[0]) < Math.abs(e.clientX - mid(sticks.R)[0]) ? 'L' : 'R';
    if (k === 'S' && match.player.sup < 1) { G.audio.play('tick'); return; }
    if (touch[k]) return;
    const r = sticks[k].getBoundingClientRect(); let cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (k !== 'S' && Math.hypot(e.clientX - cx, e.clientY - cy) > r.width * 0.55) { // стик приезжает под палец
      cx = clamp(e.clientX, 60, W - 60); cy = clamp(e.clientY, 60, HH - 60);
    }
    touch[k] = { id: e.pointerId, cx, cy, bx: r.left + r.width / 2, by: r.top + r.height / 2, R: r.width * 0.36, sx: e.clientX, sy: e.clientY, x: 0, y: 0, far: 0, t: performance.now() };
    if (k !== 'L') { touch[k].cx = e.clientX; touch[k].cy = e.clientY; } // прицел считается от места касания
    sticks[k].classList.add('held'); moveStick(k, e);
  });
  function moveStick(k, e) {
    const s = touch[k], R = s.R; let x = e.clientX - s.cx, y = e.clientY - s.cy; const d = Math.hypot(x, y); s.far = Math.max(s.far, Math.hypot(e.clientX - s.sx, e.clientY - s.sy));
    if (d > R) { // палец ушёл за край: стик бега едет за ним, и разворот остаётся коротким
      if (k === 'L') { s.cx += x * (1 - R / d); s.cy += y * (1 - R / d); }
      x *= R / d; y *= R / d;
    }
    s.x = x / R; s.y = y / R; sticks[k].firstElementChild.style.transform = `translate(${x}px,${y}px)`;
    if (k === 'L') sticks.L.style.transform = `translate(${s.cx - s.bx}px,${s.cy - s.by}px)`;
  }
  gl.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true; return; }
    for (const k in touch) if (touch[k] && touch[k].id === e.pointerId) moveStick(k, e);
  });
  const stickAim = (k) => { const s = touch[k], m = Math.hypot(s.x, s.y), d = k === 'S' ? match.player.def.sup : match.player.def.attack; return { x: s.x, z: s.y, d: Math.max(0.6, m * d.range), m }; };
  function up(e) {
    if (e.pointerType === 'mouse') { if (e.button === 0) mouse.down = false; if (e.button === 2 && mouse.sup) { mouse.sup = false; if (e.type === 'pointerup') fireSuper(); } return; }
    for (const k in touch) if (touch[k] && touch[k].id === e.pointerId) {
      if (k !== 'L' && playing() && e.type === 'pointerup') {
        const u = match.player, s = touch[k], a = stickAim(k), tap = s.far < 16;
        if (tap ? !s.held : a.m > 0.3) { const q = tap ? G.autoAim(match, u, k === 'S') : k === 'S' ? a : helped(a); if (k === 'S') fireSuper(q); else fire(q); }
      }
      dropStick(k);
    }
  }
  function dropStick(k) { touch[k] = null; sticks[k].classList.remove('held'); sticks[k].style.transform = ''; sticks[k].firstElementChild.style.transform = ''; }
  addEventListener('pointerup', up); addEventListener('pointercancel', up);

  // геймпад: левый стик — бег, правый — прицел, RT — атака, LT — супер, LB или X — гаджет
  function readPad() {
    const P = navigator.getGamepads ? [...navigator.getGamepads()].find((q) => q && q.connected && q.axes.length > 3) : null; if (!P) { pad.on = false; return; }
    const b = (i) => !!(P.buttons[i] && P.buttons[i].pressed), hit = (i) => b(i) && !pad.prev[i], ax = P.axes, ml = Math.hypot(ax[0], ax[1]), mr = Math.hypot(ax[2], ax[3]);
    if (ml > 0.25 || mr > 0.3 || P.buttons.some((q) => q.pressed)) { pad.on = true; mouse.seen = false; }
    if (hit(9)) pause(state === 'play');
    if (pad.on && playing()) {
      pad.mx = ml > 0.22 ? ax[0] / Math.max(ml, 0.01) : 0; pad.mz = ml > 0.22 ? ax[1] / Math.max(ml, 0.01) : 0; pad.aim = mr > 0.3 ? { x: ax[2], z: ax[3], m: Math.min(1, mr) } : null; pad.fire = b(7) || b(5) || b(0);
      if (hit(4) || hit(2)) fireGadget(); const u = match.player, S = b(6) || b(3);
      if (pad.sup && !S) { const a = pad.aim; fireSuper(a ? { x: a.x, z: a.z, d: a.m * u.def.sup.range } : G.autoAim(match, u, true)); } pad.sup = S;
    }
    pad.prev = {}; P.buttons.forEach((q, i) => (pad.prev[i] = q.pressed));
  }

  function readInput(dt) {
    const u = match.player; let x = 0, z = 0;
    if (keys.KeyW || keys.ArrowUp) z--; if (keys.KeyS || keys.ArrowDown) z++; if (keys.KeyA || keys.ArrowLeft) x--; if (keys.KeyD || keys.ArrowRight) x++;
    if (touch.L) { x = touch.L.x; z = touch.L.y; const m = Math.hypot(x, z); if (m > 0.22) { x /= m; z /= m; } else x = z = 0; } // сразу полный ход, без «ползучки»
    if (pad.on && (pad.mx || pad.mz)) { x = pad.mx; z = pad.mz; }
    u.input.mx = x; u.input.mz = z;
    const ready = u.ammo >= 1 && match.t - u.attackT >= G.RULES.attackGap && !u.input.attack;
    const hold = touch.R && touch.R.far < 16 && performance.now() - touch.R.t > 260; // держишь кнопку — бьёт ближайшую
    const near1 = reachable(); let target = near1 && near1.o; u.aimId = target ? target.id : 0;
    const pa = pad.on && pad.aim ? { x: pad.aim.x, z: pad.aim.z, d: Math.max(0.6, pad.aim.m * (pad.sup ? u.def.sup : u.def.attack).range) } : null;
    if (hold) touch.R.held = true;
    if (ready) {
      if (mouse.down && !mouse.sup) fire(helped(mouseDir()));
      else if (pad.on && pad.fire) fire(pa ? helped(pa) : near1 || G.autoAim(match, u));
      else if (near1 && (hold || keys.KeyE || (save.auto && !(touch.R && touch.R.far >= 16) && !touch.S && !mouse.sup))) fire(near1);
    }
    // показываем прицел
    let aim = null;
    if (touch.S && u.sup >= 1) { const a = stickAim('S'); if (a.m > 0.3) { aim = Object.assign(helped(a, true), { sup: true }); if (aim.o) target = aim.o; } }
    else if (touch.R) { const a = stickAim('R'); if (a.m > 0.3) { aim = helped(a); target = aim.o || null; } }
    else if (pa) { const S = pad.sup && u.sup >= 1; aim = Object.assign(helped(pa, S), { sup: S }); target = aim.o || null; }
    else if (!isTouch && mouse.seen) aim = Object.assign(helped(mouseDir(), mouse.sup && u.sup >= 1), { sup: mouse.sup && u.sup >= 1, soft: !(mouse.sup && u.sup >= 1) });
    if (!isTouch && aim && !pa) target = aim.o || null;
    world.showAim(u, aim); world.lockOn(target, dt);
  }

  // ---------- матч ----------
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let timers = [];
  const later = (f, ms) => timers.push(setTimeout(f, ms));
  function begin() {
    G.audio.start(); G.audio.play('sup'); timers.forEach(clearTimeout); timers = [];
    const mode = save.mode, train = mode === 'training', M = G.MODES[mode], r2 = () => (Math.random() * 2) | 0, bd = () => ({ g: r2(), s: r2() });
    let map = pick(M.maps); if (M.maps.length > 1) while (map === begin.last) map = pick(M.maps); begin.last = map;
    const a = train ? [save.hero] : [save.hero, ...shuffle(G.HERO_IDS.filter((h) => h !== save.hero)).slice(0, 2)], b = shuffle(G.HERO_IDS).slice(0, 3);
    if (world) world.dispose();
    match = new G.Match({ teams: [a, b], builds: [a.map((h, i) => (i ? bd() : buildOf(h))), b.map(bd)], mode, map, level: save.level, seed: (Math.random() * 1e9) | 0 });
    const fig = (id, me) => `<figure class="${me ? 'me' : ''}" style="--k:${H[id].color}"><img src="${faces[id]}" alt=""><figcaption>${me ? 'Ты: ' : ''}${H[id].name}<br>${H[id].dere}</figcaption></figure>`;
    document.querySelector('#vs .a').innerHTML = (train ? a : [a[1], a[0], a[2]]).map((h) => fig(h, h === a[0])).join(''); document.querySelector('#vs .b').innerHTML = b.map((h) => fig(h)).join('');
    $('vsmap').textContent = `${M.name}. ${G.MAPS[map].name}`; body.dataset.mode = mode;
    $('vs').hidden = false; $('end').hidden = true; body.className = body.className.replace(/menu|fight|ended/g, '') + ' fight'; state = 'vs'; $('hud').hidden = true; $('skills').classList.remove('open');
    for (const k in touch) dropStick(k); mouse.down = mouse.sup = false; $('feed').innerHTML = '';
    later(() => { renderer.setClearColor(0, 0); world = new G.World(match, renderer); world.resize(W, HH); renderer.setViewport(0, 0, W, HH); [...a, ...b].forEach(G.warmFaces); world.frame(1, 0.016); }, 450);
    later(() => {
      $('vs').hidden = true; $('hud').hidden = false; state = 'play'; acc = 0; slow = 0; G.audio.mode('fight', { hearts: 0, zone: 3, knockout: -2, training: 0 }[mode]); G.audio.play('go'); banner(mode === 'knockout' ? 'Раунд 1' : train ? 'Тренировка' : 'В бой!'); place(); document.querySelector('#stickG b').textContent = isTouch ? 'Гаджет' : 'Q';
      const t = isTouch ? 'Держи красную, чтобы бить ближайшую' : 'WASD — бег, мышь — прицел и атака, E — бить ближайшую, Q — гаджет, пробел — супер';
      $('hint').innerHTML = `${M.short}<br>${t}`; $('hint').style.opacity = 1; later(() => ($('hint').style.opacity = 0), save.seen < 3 ? 6000 : 3500); save.seen++; store();
      later(() => say(match.player, 'spawn', 1), 500); if (!train) later(() => say(match.units[1 + ((Math.random() * 2) | 0)], 'spawn', 1), 2000);
      hudLast = '';
    }, train ? 1500 : 2700);
  }
  function banner(t) { const b = $('banner'); b.className = ''; void b.offsetWidth; b.textContent = t; b.className = 'on'; }

  // реплики: не чаще раза в несколько секунд на героиню
  function say(u, key, chance = 1, loud) {
    if (!u || u.kind !== 'hero' || !world || Math.random() > chance) return;
    const now = match.t; if (!loud && now < (u.talkT || 0)) return;
    if (u.dead ? key !== 'death' : !match.visible(0, u)) return;
    const list = u.def.lines[key]; if (!list) return; u.talkT = now + 3.5;
    const t = pick(list); world.say(u, t, loud);
    if (key === 'heal' || key === 'heart') { const a = world.actors.get(u.id); if (a) a.setMood(key === 'heal' ? G.LOOK[u.hero].heal : G.LOOK[u.hero].talk, 1.4); }
    G.audio.voice(u.hero, t, near(u) * 0.9);
  }
  const near = (u) => { const p = match.player; return u === p ? 1 : clamp(1.15 - Math.hypot(u.x - p.x, u.z - p.z) / 15, 0.12, 0.75); };

  function onEvent(e) {
    world.onEvent(e); const u = e.u, A = G.audio, p = match.player;
    switch (e.type) {
      case 'attack': if (u === p) buzz(12); A.play(u.def.attack.fx, near(u)); if (e.strong) A.play('sun', near(u) * 0.6); break;
      case 'hit': if (u === p) buzz(25); if (e.src === p) { if (e.dmg > 700) { A.play('boom', 0.45); stop = 0.05; } } A.play(u === p ? 'ouch' : 'hit', e.src === p ? 1 : near(u) * 0.7); break;
      case 'gadget': A.play({ stealth: 'dash', blink: 'dash', behind: 'dash', rush: 'dash', sprint: 'dash', wall: 'freeze', hop: 'freeze', cheer: 'charged', tea: 'heal', triple: 'ball' }[e.g.kind] || 'gadget', near(u)); if (u === p) buzz(20); break;
      case 'nope': if (u === p) { A.play('tick'); u.gcd = 0.3; } break;
      case 'jump': A.play('jump', near(u)); break;
      case 'landed': A.play(e.land === 'dunk' ? 'boom' : 'pop', near(u)); if (u === p && e.land === 'dunk') buzz(40); break;
      case 'bounce': A.play('bounce', near(e.s) * 0.7); break;
      case 'reflect': A.play('reflect', near(u)); break;
      case 'block': A.play('reflect', near(u) * 0.5); break;
      case 'guard': A.play('charged', near(u) * 0.4); break;
      case 'trapped': case 'rooted': A.play('crack', near(u)); if (u === p) buzz(50); break;
      case 'took': A.play('heart', near(u)); break;
      case 'streak': if (u === p) { banner(['', '', 'Двойной удар!', 'Тройной удар!', 'Неудержимая!'][Math.min(4, e.n)]); A.play('win', 0.5); } break;
      case 'hold': if (e.team === 1) A.play('alarm', 0.6); else if (e.team === 0) A.play('charged', 0.6); break;
      case 'round': banner(e.team === 0 ? 'Раунд ваш!' : e.team === 1 ? 'Раунд проигран' : 'Ничья в раунде'); A.play(e.team === 0 ? 'kill' : 'dead'); break;
      case 'newround': banner(`Раунд ${e.n}`); A.play('go'); hudLast = ''; break;
      case 'heal': if (u === p) { A.play('heal'); if (e.src !== p) say(u, 'heal', 0.25); } break;
      case 'low': say(u, 'low', 0.6); break;
      case 'mark': if (e.u.team === 1 && e.target === p) say(u, 'mark', 0.8); else say(u, 'mark', 0.25); break;
      case 'pickup': A.play('heart', near(u)); say(u, 'heart', u === p ? 0.3 : 0.2); break;
      case 'heartspawn': A.play('pop', 0.6); break;
      case 'charged': if (u === p) A.play('charged'); break;
      case 'land': A.play(e.l.type === 'freeze' ? 'freeze' : e.l.type === 'hole' ? 'hole' : e.l.type === 'zone' ? 'charged' : 'boom', near(e.l) * (e.l.type === 'book' ? 0.6 : 0.9)); break;
      case 'dash': A.play('dash', near(u)); break;
      case 'break': A.play('crack', near(e)); break;
      case 'bite': A.play('hit', near(u)); break;
      case 'super':
        say(u, 'sup', 1, true); A.play('sup', near(u)); if (u.hero === 'akane' || u.hero === 'reika') A.play('boom', near(u));
        if (u === p) { const c = $('cut'); c.className = ''; void c.offsetWidth; c.querySelector('img').src = cuts[u.hero]; c.querySelector('span').textContent = u.def.sup.name; c.className = 'on'; slow = 0.45; buzz(60); }
        break;
      case 'kill':
        u.talkT = 0; say(u, 'death', 0.8); if (e.src && e.src.hero) say(e.src, 'kill', 0.75);
        A.play(e.src === p ? 'kill' : u === p ? 'dead' : 'pop', e.src === p || u === p ? 1 : 0.5);
        feed(e.src, u); if (u === p) { mouse.sup = false; }
        break;
      case 'lead': hudLast = ''; if (e.team >= 0) { A.play('alarm'); banner(e.team ? 'Отбери сердца!' : 'Держи сердца!'); } break;
      case 'over': finish(); break;
    }
  }
  function feed(src, u) {
    const d = document.createElement('div'), im = (q) => `<img class="${q.team ? 'b' : 'a'}" src="${faces[q.hero]}" alt="${q.def.name}">`;
    d.innerHTML = (src && src.hero ? im(src) : '') + '<svg viewBox="0 0 24 24"><path d="M3 11h11V6l8 6-8 6v-5H3z"/></svg>' + im(u); $('feed').append(d); while ($('feed').children.length > 3) $('feed').firstChild.remove(); setTimeout(() => d.remove(), 4000);
  }

  let hudLast = '', tickN = 0;
  function hud() {
    const m = match, u = m.player, md = m.mode, ko = md === 'knockout', zone = md === 'zone', a = md === 'hearts' ? m.teamHearts(0) : Math.floor(m.points[0]), b = md === 'hearts' ? m.teamHearts(1) : Math.floor(m.points[1]);
    const left = Math.max(0, Math.ceil(ko ? G.STORM.from - m.roundT : m.rules.time - m.t)), c = Math.ceil(m.count), low = !u.dead && u.hp / u.max < 0.35;
    const key = [a, b, left, m.lead, c, u.dead && Math.ceil(u.respawn), low, Math.round(u.sup * 50), Math.round(u.ammo * 30), Math.ceil(u.gcd * 5)].join();
    if (key === hudLast) return; hudLast = key;
    const full = ko ? 2 : zone ? 100 : 10;
    $('sa').textContent = a; $('sb').textContent = b; $('ba').style.width = Math.min(100, (a / full) * 100) + '%'; $('bb').style.width = Math.min(100, (b / full) * 100) + '%';
    $('clock').textContent = ko && !left ? 'Буря' : `${(left / 60) | 0}:${String(left % 60).padStart(2, '0')}`;
    const k = $('count'); k.hidden = m.lead < 0; if (m.lead >= 0) { k.className = m.lead ? 'b' : 'a'; k.innerHTML = `<small>${m.lead ? 'Соперницы почти победили' : 'Продержитесь'}</small>${c}`; if (c !== tickN) { tickN = c; if (c <= 5) G.audio.play('tick'); } }
    $('dead').hidden = !u.dead || m.breakT > 0; if (u.dead) $('dead').textContent = ko ? 'Подруги ещё в бою. Болей за них!' : `Возвращаешься через ${Math.max(1, Math.ceil(u.respawn))}`;
    $('low').classList.toggle('on', low);
    const s = $('stickS'); s.style.setProperty('--p', u.sup * 100 + '%'); s.classList.toggle('on', u.sup >= 1);
    const g = $('stickG'); g.style.setProperty('--p', (1 - u.gcd / u.gadget.cd) * 100 + '%'); g.classList.toggle('on', u.gcd <= 0); g.querySelector('u').textContent = u.gcd > 0.3 ? Math.ceil(u.gcd) : '';
    const r = $('stickR'); r.style.setProperty('--a', (u.ammo / 3) * 100 + '%'); r.classList.toggle('dry', u.ammo < 1);
  }

  function finish() {
    const win = match.over.team === 0, draw = match.over.team < 0, best = match.mvp(), id = save.hero;
    banner(draw ? 'Ничья!' : win ? 'Победа!' : 'Поражение'); G.audio.play(win ? 'win' : 'lose'); G.audio.mode('menu'); world.showAim(match.player, null); world.lockOn(null, 0); $('low').classList.remove('on');
    match.units.forEach((u) => { const a = world.actors.get(u.id); if (a && !a.bear) a.setMood(u.team === match.over.team ? G.LOOK[u.hero].win : 'hurt', 9); });
    const was = save.cups[id] || 0, d = draw ? 0 : win ? 8 + (best === match.player ? 2 : 0) : -Math.min(was, 3); save.cups[id] = was + d; store();
    later(() => {
      state = 'end'; $('hud').hidden = true; $('end').hidden = false; body.className = body.className.replace('fight', 'ended'); $('banner').className = '';
      const r = document.documentElement.style; r.setProperty('--c', best.def.color); r.setProperty('--d', best.def.dark); r.setProperty('--l', best.def.light);
      $('verdict').textContent = draw ? 'Ничья' : win ? 'Победа!' : 'Поражение'; stage.show(best.hero); stage.hero(best.hero).setMood(G.LOOK[best.hero].win, 0);
      const line = pick(best.def.lines.win); $('mvpsay').textContent = `Звезда матча ${best.def.name}: «${line}»`; G.audio.voice(best.hero, line);
      const row = (u) => `<div class="${u.team ? 'b' : 'a'} ${u === match.player ? 'me' : ''}"><img src="${faces[u.hero]}" alt=""><span>${u === match.player ? 'Ты' : u.def.name}</span><span>${u.stats.kills}/${u.stats.deaths}</span><span>${(u.stats.dmg / 1000).toFixed(1)}к</span><span>${(u.stats.heal / 1000).toFixed(1)}к</span><span>${match.mode === 'zone' ? Math.round(u.stats.zone) + ' с' : match.mode === 'knockout' ? u.stats.gad : u.stats.hearts}</span></div>`;
      const hs = match.units.filter((u) => u.kind === 'hero'); $('board').innerHTML = '<div class="h"><span></span><span></span><span>Уб./см.</span><span>Урон</span><span>Лечение</span><span>' + ({ hearts: 'Сердца', zone: 'На сцене' }[match.mode] || 'Гаджеты') + '</span></div>' + hs.map(row).join('');
      $('gain').textContent = `Кубки ${H[id].name}: ${save.cups[id]} (${d >= 0 ? '+' : '−'}${Math.abs(d)})`; cups();
    }, 1900);
  }
  $('again').onclick = () => begin();
  function toMenu(key) { timers.forEach(clearTimeout); timers = []; state = 'menu'; body.className = body.className.replace(/fight|ended/g, '') + ' menu'; $('low').classList.remove('on'); ['end', 'hud', 'paused', 'vs'].forEach((i) => ($(i).hidden = true)); stage.hero(save.hero).setMood('idle'); choose(save.hero); G.audio.mode('menu'); if (key) talk(pick(H[save.hero].lines[key])); }
  $('menu').onclick = () => toMenu(match.over.team === 0 ? 'win' : 'lose');
  function pause(v) { if (v && state !== 'play') return; if (v && match.over) return; state = v ? 'paused' : 'play'; $('paused').hidden = !v; for (const k in keys) keys[k] = false; for (const k in touch) dropStick(k); mouse.down = mouse.sup = false; $('keys').textContent = isTouch ? 'Стик — бег. Красная кнопка: тапни или держи, чтобы бить ближайшую; потяни и отпусти, чтобы прицелиться. Чтобы отменить выстрел, верни палец в центр. Супер работает так же. Зелёная кнопка — гаджет.' : 'WASD — бег, мышь — прицел, левая кнопка — атака, E — бить ближайшую, Q — гаджет. Пробел: зажми, прицелься и отпусти — супер. Геймпад тоже работает.'; if (v) { $('rules').textContent = match.rules.text; $('pbuild').textContent = `Гаджет: ${match.player.gadget.name}. ${match.player.gadget.text}`; } }
  $('pause').onclick = () => pause(true); $('resume').onclick = () => pause(false); $('leave').onclick = () => toMenu();
  document.addEventListener('visibilitychange', () => { G.audio.suspend(document.hidden); if (document.hidden && state === 'play') pause(true); });

  // кнопка «Назад» в приложении для Android; false — можно закрывать
  window.gameBack = () => {
    if (body.classList.contains('editing')) $('editok').onclick(); else if (!$('settings').hidden) settings(false); else if (!$('modes').hidden) $('modes').hidden = true;
    else if ($('skills').classList.contains('open')) $('skills').classList.remove('open');
    else if (state === 'play') pause(true); else if (state === 'paused') pause(false); else if (state === 'end') $('menu').onclick(); else return state !== 'menu';
    return true;
  };

  // ---------- кадр ----------
  let last = performance.now(), acc = 0, slow = 0, stop = 0, slowFrames = 0, frames = 0;
  const STEP = 1 / 60;
  function loop(now) {
    requestAnimationFrame(loop);
    const raw = Math.min(0.1, (now - last) / 1000); last = now;
    if (state === 'menu' || state === 'end') {
      renderer.setClearColor(0, 0); renderer.setScissorTest(false); renderer.clear(); og.clearRect(0, 0, W, HH); stage.render(raw, (state === 'menu' ? $('stage') : $('mvpstage')).getBoundingClientRect(), HH); return;
    }
    readPad();
    if (state !== 'play' || !world) return;
    // замедление на вставке супера
    slow = Math.max(0, slow - raw); stop = Math.max(0, stop - raw);
    const dt = raw * (slow > 0 ? 0.3 : stop > 0 ? 0.15 : 1) * (save.fast ? 1.3 : 1);
    if (!match.over) { readInput(dt); acc += dt; let n = 0; while (acc >= STEP && n++ < 7) { acc -= STEP; match.step(STEP); const ev = match.events; match.events = []; ev.forEach(onEvent); } if (n >= 7) acc = 0; }
    world.frame(match.over ? 1 : clamp(acc / STEP, 0, 1), dt); world.overlay(og, dt); hud();
    // если устройство не тянет, убираем чёткость, потом тени
    frames++; if (raw > 0.026) slowFrames++;
    if (frames >= 90) { if (slowFrames > 50) { if (quality > 1) { quality = Math.max(1, quality - 0.5); resize(); } else if (renderer.shadowMap.enabled) { renderer.shadowMap.enabled = false; world.sun.castShadow = false; world.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); } else if (quality > 0.65) { quality -= 0.15; resize(); } } frames = slowFrames = 0; }
  }

  // ---------- запуск ----------
  function boot() {
    for (const id of G.HERO_IDS) {
      faces[id] = stage.portrait(id, 'idle', 256, { y: 1.27, d: 2.9, turn: -0.18 });
      cuts[id] = stage.portrait(id, G.LOOK[id].attack, 512, { y: 1.12, d: 3.7, turn: 0.25 });
    }
    $('cards').innerHTML = G.HERO_IDS.map((id) => `<button data-id="${id}" style="--k:${H[id].color}"><img src="${faces[id]}" alt=""><em></em><span>${H[id].name}</span></button>`).join('');
    $('cards').onclick = (e) => { const b = e.target.closest('button'); if (b) { G.audio.play('click'); choose(b.dataset.id, true); } };
    resize(); cups(); chips(); opts(); modes(); choose(save.hero); $('load').remove(); requestAnimationFrame(loop);
    G.debug = { get match() { return match; }, get world() { return world; }, get state() { return state; }, begin };
  }
  const fonts = document.fonts ? Promise.race([Promise.all([document.fonts.load('20px "Dela Gothic One"', 'Дa'), document.fonts.load('800 16px "M PLUS Rounded 1c"', 'Дa')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => 0) : Promise.resolve();
  fonts.then(() => { try { boot(); } catch (e) { $('load').textContent = 'Не получилось запустить игру: ' + e.message; throw e; } });
})(window.G);
