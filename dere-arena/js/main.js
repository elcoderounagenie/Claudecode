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
  let save = { hero: 'akane', cups: {}, level: 'easy', sound: true, seen: 0, fast: false, big: false, assist: true, auto: false, buzz: true };
  try { Object.assign(save, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* без сохранений тоже играем */ }
  if (!H[save.hero]) save.hero = 'akane';
  if (!G.LEVELS[save.level]) save.level = 'normal';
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
    if (world) world.resize(W, HH);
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
    $('skills').innerHTML = [['Атака', h.attack, ''], ['Супер', h.sup, 'sup'], ['Характер', h.passive, '']].map(([k, a, c]) => `<article class="${c}"><span>${k}</span><h3>${a.name}</h3><p>${a.text}</p></article>`).join('');
    document.querySelectorAll('#cards button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
    stage.show(id); G.warmFaces(id); $('talk').hidden = true;
    if (speak) talk(pick(h.lines.spawn));
  }
  function cups() { $('cups').textContent = G.HERO_IDS.reduce((s, id) => s + (save.cups[id] || 0), 0); document.querySelectorAll('#cards button').forEach((b) => { const n = save.cups[b.dataset.id] || 0; b.setAttribute('aria-label', `${H[b.dataset.id].name}, кубков: ${n}`); }); }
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
    ['assist', 'Помощь в прицеле', ['Выкл', 'Вкл']],
    ['auto', 'Автоатака', ['Выкл', 'Вкл']],
    ['buzz', 'Вибрация', ['Выкл', 'Вкл'], () => isTouch && !!navigator.vibrate],
  ];
  function opts() {
    $('opts').innerHTML = OPTS.filter((o) => !o[3] || o[3]()).map(([k, n, v]) => `<div><span>${n}</span><p>${v.map((t, i) => `<button data-k="${k}" data-v="${i}" aria-pressed="${save[k] === !!i}">${t}</button>`).join('')}</p></div>`).join('');
    body.classList.toggle('big', save.big);
  }
  $('opts').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; save[b.dataset.k] = b.dataset.v === '1'; store(); opts(); G.audio.play('click'); };
  const settings = (v) => { $('settings').hidden = !v; if (v) { opts(); $('full').hidden = !document.fullscreenEnabled; } G.audio.play('click'); };
  $('gear').onclick = $('gear2').onclick = () => settings(true); $('done').onclick = () => settings(false);
  $('full').onclick = () => { const p = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen(); if (p && p.catch) p.catch(() => ($('full').hidden = true)); };
  const buzz = (ms) => { if (save.buzz && isTouch && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* не умеет */ } };
  $('info').onclick = () => { $('skills').classList.add('open'); G.audio.play('click'); };
  $('skills').onclick = () => $('skills').classList.remove('open');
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
  const touch = { L: null, R: null, S: null };
  let isTouch = matchMedia('(pointer:coarse)').matches;
  const setTouch = (v) => { isTouch = v; body.classList.toggle('touch', v); };
  setTouch(isTouch);
  const playing = () => state === 'play' && match && !match.over;

  addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && (state === 'play' || state === 'paused')) { pause(state === 'play'); return; }
    if (!playing()) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return; keys[e.code] = true; if (e.code === 'Space') mouse.sup = true;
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
  const sticks = { L: $('stickL'), R: $('stickR'), S: $('stickS') };

  gl.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse') {
      if (isTouch) setTouch(false);
      mouse.x = e.clientX; mouse.y = e.clientY; mouse.seen = true;
      if (e.button === 0) mouse.down = true; if (e.button === 2) mouse.sup = true; return;
    }
    if (!isTouch) setTouch(true);
    if (!playing()) return;
    e.preventDefault(); try { gl.setPointerCapture(e.pointerId); } catch (q) { /* уже отпущен */ }
    let k = 'L';
    if (e.clientX > W * 0.45) {
      const far = (q) => { const s = q.getBoundingClientRect(); return Math.hypot(e.clientX - s.left - s.width / 2, e.clientY - s.top - s.height / 2) / (s.width / 2); };
      k = far(sticks.S) < 1.3 && far(sticks.S) < far(sticks.R) ? 'S' : 'R';
    }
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

  function readInput(dt) {
    const u = match.player; let x = 0, z = 0;
    if (keys.KeyW || keys.ArrowUp) z--; if (keys.KeyS || keys.ArrowDown) z++; if (keys.KeyA || keys.ArrowLeft) x--; if (keys.KeyD || keys.ArrowRight) x++;
    if (touch.L) { x = touch.L.x; z = touch.L.y; const m = Math.hypot(x, z); if (m > 0.22) { x /= m; z /= m; } else x = z = 0; } // сразу полный ход, без «ползучки»
    u.input.mx = x; u.input.mz = z;
    const ready = u.ammo >= 1 && match.t - u.attackT >= G.RULES.attackGap && !u.input.attack;
    const hold = touch.R && touch.R.far < 16 && performance.now() - touch.R.t > 260; // держишь кнопку — бьёт ближайшую
    const near1 = reachable(); let target = near1 && near1.o;
    if (hold) touch.R.held = true;
    if (ready) {
      if (mouse.down && !mouse.sup) fire(helped(mouseDir()));
      else if (near1 && (hold || keys.KeyE || (save.auto && !(touch.R && touch.R.far >= 16) && !touch.S && !mouse.sup))) fire(near1);
    }
    // показываем прицел
    let aim = null;
    if (touch.S && u.sup >= 1) { const a = stickAim('S'); if (a.m > 0.3) { aim = Object.assign(helped(a, true), { sup: true }); if (aim.o) target = aim.o; } }
    else if (touch.R) { const a = stickAim('R'); if (a.m > 0.3) { aim = helped(a); target = aim.o || null; } }
    else if (!isTouch && mouse.seen) aim = Object.assign(helped(mouseDir(), mouse.sup && u.sup >= 1), { sup: mouse.sup && u.sup >= 1, soft: !(mouse.sup && u.sup >= 1) });
    if (!isTouch && aim) target = aim.o || null;
    world.showAim(u, aim); world.lockOn(target, dt);
  }

  // ---------- матч ----------
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let timers = [];
  const later = (f, ms) => timers.push(setTimeout(f, ms));
  function begin() {
    G.audio.start(); G.audio.play('sup'); timers.forEach(clearTimeout); timers = [];
    const a = [save.hero, ...shuffle(G.HERO_IDS.filter((h) => h !== save.hero)).slice(0, 2)], b = shuffle(G.HERO_IDS).slice(0, 3);
    if (world) world.dispose();
    match = new G.Match({ teams: [a, b], level: save.level, seed: (Math.random() * 1e9) | 0 });
    const fig = (id, me) => `<figure class="${me ? 'me' : ''}" style="--k:${H[id].color}"><img src="${faces[id]}" alt=""><figcaption>${me ? 'Ты: ' : ''}${H[id].name}<br>${H[id].dere}</figcaption></figure>`;
    document.querySelector('#vs .a').innerHTML = [a[1], a[0], a[2]].map((h) => fig(h, h === a[0])).join(''); document.querySelector('#vs .b').innerHTML = b.map((h) => fig(h)).join('');
    $('vs').hidden = false; $('end').hidden = true; body.className = body.className.replace(/menu|fight|ended/g, '') + ' fight'; state = 'vs'; $('hud').hidden = true; $('skills').classList.remove('open');
    for (const k in touch) dropStick(k); mouse.down = mouse.sup = false; $('feed').innerHTML = '';
    later(() => { renderer.setClearColor(0, 0); world = new G.World(match, renderer); world.resize(W, HH); renderer.setViewport(0, 0, W, HH); [...a, ...b].forEach(G.warmFaces); world.frame(1, 0.016); }, 450);
    later(() => {
      $('vs').hidden = true; $('hud').hidden = false; state = 'play'; acc = 0; slow = 0; G.audio.mode('fight'); G.audio.play('go'); banner('В бой!');
      const t = isTouch ? 'Слева бег. Красная кнопка: держи, и героиня бьёт ближайшую, или потяни и отпусти, чтобы прицелиться.' : 'WASD — бег, мышь — прицел, левая кнопка — атака, E — бить ближайшую, пробел — супер';
      $('hint').innerHTML = `Собери 10 сердец и удержи 15 секунд.<br>${t}`; $('hint').style.opacity = 1; later(() => ($('hint').style.opacity = 0), save.seen < 3 ? 9000 : 4000); save.seen++; store();
      later(() => say(match.player, 'spawn', 1), 500); later(() => say(match.units[1 + ((Math.random() * 2) | 0)], 'spawn', 1), 2000);
      hudLast = '';
    }, 2700);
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
      case 'attack': if (u === p) buzz(12); A.play({ akane: 'fire', himari: 'sun', ayame: 'dagger', yuki: 'ice', midori: 'book' }[u.hero], near(u)); break;
      case 'hit': if (u === p) buzz(25); if (e.src === p) { if (e.dmg > 700) { A.play('boom', 0.45); stop = 0.05; } } A.play(u === p ? 'ouch' : 'hit', e.src === p ? 1 : near(u) * 0.7); break;
      case 'heal': if (u === p) { A.play('heal'); if (e.src !== p) say(u, 'heal', 0.25); } break;
      case 'low': say(u, 'low', 0.6); break;
      case 'mark': if (e.u.team === 1 && e.target === p) say(u, 'mark', 0.8); else say(u, 'mark', 0.25); break;
      case 'pickup': A.play('heart', near(u)); say(u, 'heart', u === p ? 0.3 : 0.2); break;
      case 'heartspawn': A.play('pop', 0.6); break;
      case 'charged': if (u === p) A.play('charged'); break;
      case 'land': A.play(e.l.type === 'freeze' ? 'freeze' : e.l.type === 'zone' ? 'charged' : 'boom', near(e.l) * (e.l.type === 'book' ? 0.6 : 0.9)); break;
      case 'dash': A.play('dash', near(u)); break;
      case 'break': A.play('crack', near(e)); break;
      case 'bite': A.play('hit', near(u)); break;
      case 'super':
        say(u, 'sup', 1, true); A.play('sup', near(u)); if (u.hero === 'akane') A.play('boom', near(u));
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
    const a = match.teamHearts(0), b = match.teamHearts(1), left = Math.max(0, Math.ceil(G.RULES.matchTime - match.t)), u = match.player, c = Math.ceil(match.count);
    const key = [a, b, left, match.lead, c, u.dead && Math.ceil(u.respawn), Math.round(u.sup * 50), Math.round(u.ammo * 30)].join();
    if (key === hudLast) return; hudLast = key;
    $('sa').textContent = a; $('sb').textContent = b; $('ba').style.width = Math.min(100, a * 10) + '%'; $('bb').style.width = Math.min(100, b * 10) + '%';
    $('clock').textContent = `${(left / 60) | 0}:${String(left % 60).padStart(2, '0')}`;
    const k = $('count'); k.hidden = match.lead < 0; if (match.lead >= 0) { k.className = match.lead ? 'b' : 'a'; k.innerHTML = `<small>${match.lead ? 'Соперницы почти победили' : 'Продержитесь'}</small>${c}`; if (c !== tickN) { tickN = c; if (c <= 5) G.audio.play('tick'); } }
    $('dead').hidden = !u.dead; if (u.dead) $('dead').textContent = `Возвращаешься через ${Math.max(1, Math.ceil(u.respawn))}`;
    const s = $('stickS'); s.style.setProperty('--p', u.sup * 100 + '%'); s.classList.toggle('on', u.sup >= 1);
    const r = $('stickR'); r.style.setProperty('--a', (u.ammo / 3) * 100 + '%'); r.classList.toggle('dry', u.ammo < 1);
  }

  function finish() {
    const win = match.over.team === 0, draw = match.over.team < 0, best = match.mvp(), id = save.hero;
    banner(draw ? 'Ничья!' : win ? 'Победа!' : 'Поражение'); G.audio.play(win ? 'win' : 'lose'); G.audio.mode('menu'); world.showAim(match.player, null); world.lockOn(null, 0);
    match.units.forEach((u) => { const a = world.actors.get(u.id); if (a && !a.bear) a.setMood(u.team === match.over.team ? G.LOOK[u.hero].win : 'hurt', 9); });
    const was = save.cups[id] || 0, d = draw ? 0 : win ? 8 + (best === match.player ? 2 : 0) : -Math.min(was, 3); save.cups[id] = was + d; store();
    later(() => {
      state = 'end'; $('hud').hidden = true; $('end').hidden = false; body.className = body.className.replace('fight', 'ended'); $('banner').className = '';
      const r = document.documentElement.style; r.setProperty('--c', best.def.color); r.setProperty('--d', best.def.dark); r.setProperty('--l', best.def.light);
      $('verdict').textContent = draw ? 'Ничья' : win ? 'Победа!' : 'Поражение'; stage.show(best.hero); stage.hero(best.hero).setMood(G.LOOK[best.hero].win, 0);
      const line = pick(best.def.lines.win); $('mvpsay').textContent = `Звезда матча ${best.def.name}: «${line}»`; G.audio.voice(best.hero, line);
      const row = (u) => `<div class="${u.team ? 'b' : 'a'} ${u === match.player ? 'me' : ''}"><img src="${faces[u.hero]}" alt=""><span>${u === match.player ? 'Ты' : u.def.name}</span><span>${u.stats.kills}/${u.stats.deaths}</span><span>${(u.stats.dmg / 1000).toFixed(1)}к</span><span>${(u.stats.heal / 1000).toFixed(1)}к</span><span>${u.stats.hearts}</span></div>`;
      const hs = match.units.filter((u) => u.kind === 'hero'); $('board').innerHTML = '<div class="h"><span></span><span></span><span>Уб./см.</span><span>Урон</span><span>Лечение</span><span>Сердца</span></div>' + hs.map(row).join('');
      $('gain').textContent = `Кубки ${H[id].name}: ${save.cups[id]} (${d >= 0 ? '+' : '−'}${Math.abs(d)})`; cups();
    }, 1900);
  }
  $('again').onclick = () => begin();
  function toMenu(key) { timers.forEach(clearTimeout); timers = []; state = 'menu'; body.className = body.className.replace(/fight|ended/g, '') + ' menu'; ['end', 'hud', 'paused', 'vs'].forEach((i) => ($(i).hidden = true)); stage.hero(save.hero).setMood('idle'); choose(save.hero); G.audio.mode('menu'); if (key) talk(pick(H[save.hero].lines[key])); }
  $('menu').onclick = () => toMenu(match.over.team === 0 ? 'win' : 'lose');
  function pause(v) { if (v && state !== 'play') return; if (v && match.over) return; state = v ? 'paused' : 'play'; $('paused').hidden = !v; for (const k in keys) keys[k] = false; for (const k in touch) dropStick(k); mouse.down = mouse.sup = false; $('keys').textContent = isTouch ? 'Левый стик — бег. Красная кнопка: тапни или держи, чтобы бить ближайшую; потяни и отпусти, чтобы прицелиться. Чтобы отменить выстрел, верни палец в центр. Супер работает так же.' : 'WASD — бег, мышь — прицел, левая кнопка — атака, E — бить ближайшую. Пробел: зажми, прицелься и отпусти — супер.'; }
  $('pause').onclick = () => pause(true); $('resume').onclick = () => pause(false); $('leave').onclick = () => toMenu();
  document.addEventListener('visibilitychange', () => { G.audio.suspend(document.hidden); if (document.hidden && state === 'play') pause(true); });

  // кнопка «Назад» в приложении для Android; false — можно закрывать
  window.gameBack = () => {
    if (!$('settings').hidden) settings(false);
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
    $('cards').innerHTML = G.HERO_IDS.map((id) => `<button data-id="${id}" style="--k:${H[id].color}"><img src="${faces[id]}" alt=""><span>${H[id].name}</span></button>`).join('');
    $('cards').onclick = (e) => { const b = e.target.closest('button'); if (b) { G.audio.play('click'); choose(b.dataset.id, true); } };
    resize(); cups(); chips(); opts(); choose(save.hero); $('load').remove(); requestAnimationFrame(loop);
    G.debug = { get match() { return match; }, get world() { return world; }, get state() { return state; }, begin };
  }
  const fonts = document.fonts ? Promise.race([Promise.all([document.fonts.load('20px "Dela Gothic One"', 'Дa'), document.fonts.load('800 16px "M PLUS Rounded 1c"', 'Дa')]), new Promise((r) => setTimeout(r, 2500))]).catch(() => 0) : Promise.resolve();
  fonts.then(() => { try { boot(); } catch (e) { $('load').textContent = 'Не получилось запустить игру: ' + e.message; throw e; } });
})(window.G);
