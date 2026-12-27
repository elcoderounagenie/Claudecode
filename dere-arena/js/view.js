// Картинка: арена, снаряды, частицы, камера и подписи над головами.
(function (G) {
  'use strict';
  const T = THREE, PI = Math.PI, TAU = PI * 2, { clamp } = G;
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const TEAM = ['#29a8ff', '#ff3d5a'];
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const basic = (color, opacity = 1, o = {}) => new T.MeshBasicMaterial(Object.assign({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1 }, o));
  const vbasic = new T.MeshBasicMaterial({ vertexColors: true });
  const rnd = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));

  // Оформление арен: цвета земли, стен, кустов, деревьев и того, что летит в воздухе
  const THEMES = {
    garden: { out: '#79cf9f', g1: '#fbe3b4', g2: '#f4d6a0', edge: '#b98f68', w1: '#2f9fdc', w2: '#55c6f5', wall: ['#8a6a78', '#fff3e0', '#15707c', '#6fe0d2', '#249fa5'], bush: ['#ffc4d8', '#e0578b', '#ff8db5', '#ff9dc0'], bushInk: 0xa82f66, trees: [['#ffd6e4', '#ffa9c8', '#ee7ba6'], ['#a8eab0', '#5cc58a', '#3aa277']], leaf: ['rgba(255,150,185,.75)', 'rgba(255,200,215,.85)'], air: '#ffb0cb', curb: '#e85a6e', sun: 1 },
    sea: { out: '#35b5d6', g1: '#ffeec4', g2: '#fbe0a8', edge: '#d9a870', w1: '#1794cf', w2: '#48d2ef', wall: ['#a8763e', '#ffffff', '#d8543a', '#ff9d7a', '#ef6f4e'], bush: ['#c9f58e', '#2f9e5a', '#5cc866', '#74d66e'], bushInk: 0x1c6b45, trees: [['#d3f58a', '#68c95c', '#3a9e58'], ['#ffd98a', '#ffb347', '#e07f2a']], leaf: ['rgba(255,170,120,.6)', 'rgba(255,255,255,.7)'], air: '#ffffff', curb: '#ff8a4d', sun: 1 },
    night: { out: '#2b2f6b', g1: '#8f86cf', g2: '#8379c4', edge: '#4a3f86', w1: '#2a3f9c', w2: '#5a7be0', wall: ['#3b2a5e', '#f7e3ff', '#a02652', '#ff7f9d', '#d43f68'], bush: ['#c69cff', '#5b3aa8', '#8a5fdc', '#9a70e8'], bushInk: 0x35206e, trees: [['#ff9cc8', '#c95a9a', '#7a3580'], ['#8a8ff0', '#5358b8', '#343880']], leaf: ['rgba(255,190,110,.55)', 'rgba(255,150,200,.5)'], air: '#ffcf6a', curb: '#ffb347', sun: 0.86 },
    snow: { out: '#c4dcf2', g1: '#f7fbff', g2: '#e6f0fc', edge: '#9db7d6', w1: '#4a94d8', w2: '#8fd0f5', wall: ['#5f7396', '#fdf6ee', '#24508f', '#8fc4ff', '#4a86d0'], bush: ['#f4ffff', '#2f8f86', '#63bfae', '#86d3c2'], bushInk: 0x1d5f5c, trees: [['#ffffff', '#cfe4f5', '#8fb4d6'], ['#eafaf4', '#8cc7b5', '#4f9a8c']], leaf: ['rgba(170,205,240,.6)', 'rgba(255,255,255,.9)'], air: '#ffffff', curb: '#d8434f', sun: 0.96 },
  };

  G.lights = (scene, shadow) => {
    scene.add(new T.HemisphereLight(0xffffff, 0xffd2dc, shadow === null ? 1.65 : 1.3));
    const d = new T.DirectionalLight(0xffffff, 1.95);
    d.position.set(-5, 13, 7); if (shadow === null) { d.position.set(-3, 5, 11); d.intensity = 1.6; } scene.add(d, d.target);
    if (shadow) {
      d.castShadow = true; d.shadow.mapSize.set(2048, 2048); d.shadow.bias = -0.0006; d.shadow.normalBias = 0.03;
      Object.assign(d.shadow.camera, { left: -19, right: 19, top: 17, bottom: -17, near: 1, far: 45 });
    }
    return d;
  };

  // ---------- геометрия снарядов ----------
  const shotGeo = {};
  function shotGeometry(k) {
    if (shotGeo[k]) return shotGeo[k];
    const p = new G.Part(), S = (r, w = 12, h = 10) => new T.SphereGeometry(r, w, h);
    if (k === 'fire') p.add(S(0.22), '#ff6a1a').add(S(0.17), '#ffd23f', { p: [0, 0.09, 0.05] }).add(new T.ConeGeometry(0.2, 0.55, 10), '#ff3b1f', { p: [0, 0, -0.26], r: [-PI / 2, 0, 0] });
    if (k === 'sun') { for (let i = 0; i < 10; i++) { const a = i / 10 * TAU; p.add(S(0.13, 8, 6), '#ffc81f', { p: [Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27], s: [1, 0.5, 1] }); } p.add(S(0.22), '#ff7a2f', { s: [1, 0.6, 1] }); }
    if (k === 'dagger') p.add(new T.ConeGeometry(0.09, 0.62, 6), '#ff8fd0', { p: [0, 0, 0.2], r: [PI / 2, 0, 0], s: [1, 1, 0.45] }).add(new T.BoxGeometry(0.3, 0.07, 0.07), '#ffd23f', { p: [0, 0, -0.12] }).add(new T.CylinderGeometry(0.04, 0.04, 0.22, 8), '#4a0a3c', { p: [0, 0, -0.24], r: [PI / 2, 0, 0] });
    if (k === 'ice') p.add(new T.OctahedronGeometry(0.17), '#8fe3ff', { s: [0.8, 0.8, 4] }).add(new T.OctahedronGeometry(0.12), '#e9fbff', { p: [0, 0.06, 0.1], s: [0.8, 0.8, 3] });
    if (k === 'book') p.add(new T.BoxGeometry(0.5, 0.05, 0.62), '#8a2f4a', { p: [0, 0.09, 0] }).add(new T.BoxGeometry(0.5, 0.05, 0.62), '#8a2f4a', { p: [0, -0.09, 0] }).add(new T.BoxGeometry(0.46, 0.14, 0.58), '#fff6df').add(G.heartGeo(0.1, 0.2), '#ffd23f', { p: [0, 0.13, 0], r: [-PI / 2, 0, 0] });
    if (k === 'fan') { for (let i = 0; i < 9; i++) { const a = -1.1 + i * 0.275; p.add(new T.BoxGeometry(0.11, 0.03, 0.42), i % 2 ? '#fff0c0' : '#ff5f9c', { p: [Math.sin(a) * 0.25, i * 0.004, Math.cos(a) * 0.25 - 0.12], r: [0, a, 0] }).add(new T.BoxGeometry(0.12, 0.05, 0.06), '#ffcf3a', { p: [Math.sin(a) * 0.45, i * 0.004, Math.cos(a) * 0.45 - 0.12], r: [0, a, 0] }); } p.add(S(0.06), '#c21f57', { p: [0, 0, -0.12] }); }
    if (k === 'ball') p.add(S(0.26, 18, 14), (v) => (Math.abs(v.x) < 0.03 || Math.abs(v.y) < 0.03 ? '#7a2a06' : '#ff8a2a'));
    if (k === 'orb') p.add(S(0.3, 18, 14), '#3a1a80').add(S(0.17, 12, 10), '#b98aff', { p: [0, 0.2, 0.04] }).add(new T.TorusGeometry(0.42, 0.04, 6, 28), '#a06bff', { r: [1.2, 0.3, 0] }).add(new T.TorusGeometry(0.48, 0.028, 6, 28), '#ff5f9c', { r: [1.9, -0.4, 0] });
    if (k === 'hole') p.add(S(0.3), '#26124f').add(new T.TorusGeometry(0.4, 0.05, 6, 24), '#a06bff', { r: [1.3, 0, 0] });
    if (k === 'food') { p.add(new T.CylinderGeometry(0.34, 0.34, 0.22, 3, 1).toNonIndexed(), '#ffffff', { r: [PI / 2, 0, 0], p: [0, 0.02, 0] }).add(new T.BoxGeometry(0.26, 0.2, 0.25), '#1f3a2c', { p: [0, -0.1, 0] }); for (const q of [-1, 1]) p.add(S(0.028, 6, 5), '#2b1230', { p: [q * 0.08, 0.09, 0.12] }).add(S(0.03, 6, 5), '#ff9db8', { p: [q * 0.13, 0.03, 0.12] }); }
    if (k === 'soda') p.add(new T.CylinderGeometry(0.15, 0.17, 0.4, 14), '#5fd6ff').add(new T.CylinderGeometry(0.08, 0.13, 0.14, 12), '#d9f7ff', { p: [0, 0.26, 0] }).add(S(0.085, 10, 8), '#ff5f9c', { p: [0, 0.36, 0] }).add(new T.CylinderGeometry(0.172, 0.178, 0.16, 14), '#ffffff', { p: [0, -0.02, 0] });
    if (k === 'star') { const q = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * TAU + PI / 2, r = i % 2 ? 0.17 : 0.36; i ? q.lineTo(Math.cos(a) * r, Math.sin(a) * r) : q.moveTo(Math.cos(a) * r, Math.sin(a) * r); } p.add(new T.ExtrudeGeometry(q, { depth: 0.1, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 1 }), '#ffd23f', { p: [0, 0, -0.05] }); }
    if (k === 'zone') p.add(S(0.3), '#ffd23f');
    if (k === 'freeze') p.add(new T.IcosahedronGeometry(0.32), '#bff0ff');
    if (k === 'bear') p.add(S(0.3), '#d99a5b').add(S(0.12), '#d99a5b', { p: [0.2, 0.25, 0] }).add(S(0.12), '#d99a5b', { p: [-0.2, 0.25, 0] });
    if (k === 'heart') p.add(G.heartGeo(0.27, 0.45), '#ff3d72').add(S(0.05, 8, 6), '#ffd0dc', { p: [-0.13, 0.12, 0.13], s: [1.3, 1, 0.5] });
    return (shotGeo[k] = p.build());
  }

  // ---------- земля ----------
  function groundTexture(map, th, mode) {
    const S = 56, cv = document.createElement('canvas'), W = G.W, H = G.H; cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d'); let seed = 5; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) { g.fillStyle = (x + z) % 2 ? th.g1 : th.g2; g.fillRect(x * S, z * S, S, S); }
    // половины команд
    for (const [y0, y1, c] of [[0, 6 * S, '255,61,90'], [H * S, (H - 6) * S, '41,168,255']]) { const q = g.createLinearGradient(0, y0, 0, y1); q.addColorStop(0, `rgba(${c},.42)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(0, Math.min(y0, y1), W * S, 6 * S); }
    // алтарь
    const cx = W * S / 2, cy = H * S / 2;
    const disc = (rad, c) => { g.fillStyle = c; g.beginPath(); g.arc(cx, cy, rad * S, 0, 7); g.fill(); };
    if (mode === 'zone') { // сцена
      const R = G.ZONE.r; disc(R + 0.12, '#2b1230'); disc(R, '#ffd76a'); disc(R - 0.18, '#a8325e'); g.save(); g.beginPath(); g.arc(cx, cy, (R - 0.18) * S, 0, 7); g.clip(); g.fillStyle = 'rgba(255,255,255,.09)'; for (let i = 0; i < 12; i += 2) { g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, R * S, i / 12 * TAU, (i + 1) / 12 * TAU); g.fill(); } g.restore(); disc(1.1, '#c9447a');
    } else if (mode !== 'hearts') { disc(1.6, 'rgba(255,255,255,.35)'); disc(1.35, th.g2); } else {
    disc(2.15, '#c99a6b'); disc(2.05, '#fff4dc'); disc(1.75, '#ffb3c8'); disc(1.62, '#fff4dc');
    g.strokeStyle = '#ffb3c8'; g.lineWidth = 5; for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; g.beginPath(); g.moveTo(cx + Math.cos(a) * 1.75 * S, cy + Math.sin(a) * 1.75 * S); g.lineTo(cx + Math.cos(a) * 2.05 * S, cy + Math.sin(a) * 2.05 * S); g.stroke(); } }
    if (mode === 'hearts' || mode === 'zone') { G.heartPath(g, cx, cy, 0.85 * S); g.fillStyle = '#ff5d86'; g.fill(); G.heartPath(g, cx, cy - 2, 0.55 * S); g.fillStyle = '#ffd0dc'; g.fill(); }
    // вода с каменным краем
    const cell = (x, z) => (map[z] ? map[z][x] : undefined);
    for (const [pad, c] of [[7, th.edge], [-3, th.w1], [-12, th.w2]]) { g.fillStyle = c; for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if (cell(x, z) === 'W') {
      const L = cell(x - 1, z) === 'W' || x === 0 ? 0 : pad, R = cell(x + 1, z) === 'W' || x === W - 1 ? 0 : pad, U = cell(x, z - 1) === 'W' ? 0 : pad, D = cell(x, z + 1) === 'W' ? 0 : pad;
      g.fillRect(x * S - L, z * S - U, S + L + R + 0.5, S + U + D + 0.5); } }
    // мягкая тень у стен
    g.fillStyle = 'rgba(120,60,60,.16)'; for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) if ('#K'.includes(cell(x, z))) g.fillRect(x * S - 7, z * S - 7, S + 14, S + 14);
    // лепестки
    for (let i = 0; i < 260; i++) { g.save(); g.translate(r() * W * S, r() * H * S); g.rotate(r() * 7); g.fillStyle = th.leaf[r() < 0.5 ? 0 : 1]; g.beginPath(); g.ellipse(0, 0, 7, 4, 0, 0, 7); g.fill(); g.restore(); }
    const t = new T.CanvasTexture(cv); t.anisotropy = 4; return t;
  }

  const SHOTC = { fire: ['#ff6a1a', '#ffd23f'], sun: ['#ffc81f', '#fff3a8'], dagger: ['#ff8fd0', '#e0218a'], ice: ['#c8f3ff', '#6fcdf5'], fan: ['#ff5f9c', '#ffe08a'], ball: ['#ff8a2a', '#bff7ee'], orb: ['#a06bff', '#ff5f9c'], book: ['#fff6df', '#c2607e'] };
  const spot = new T.CircleGeometry(1, 20).rotateX(-PI / 2), spotR = basic(TEAM[1], 0.5), spotB = basic(TEAM[0], 0.38);
  const sharedOl = G.outlineMat(0.03);
  const shotOl = G.outlineMat(0.035);

  class World {
    constructor(match, renderer) {
      this.m = match; this.r = renderer; this.th = THEMES[match.map.theme]; this.map = match.map.rows;
      const s = (this.scene = new T.Scene()); s.background = new T.Color(this.th.out);
      this.cam = new T.PerspectiveCamera(30, 1, 1, 90);
      this.sun = G.lights(s, renderer.shadowMap.enabled); if (match.map.theme === 'night') { this.sun.color.set('#cdd3ff'); s.children[0].groundColor.set('#ffb0c8'); } this.sun.intensity *= this.th.sun;
      this.focus = V(match.player.x, 0, match.player.z); this.shakeT = 0; this.shakeK = 0; this.zoom = 1;
      this.actors = new Map(); this.shots = new Map(); this.hearts = new Map(); this.zones = new Map(); this.items = new Map(); this.look = { x: 0, z: 0 }; this.fx = []; this.pops = []; this.bubbles = [];
      this.toon = G.toon({ vertexColors: true });
      this.buildMap(); this.buildDecor(); this.buildParticles(); this.buildAim(); this.buildMode();
      match.units.forEach((u) => this.actor(u));
    }

    mesh(geo, mat, ol, shadow) {
      const m = new T.Mesh(geo, mat); if (shadow) m.castShadow = true;
      if (ol) m.add(new T.Mesh(geo, ol)); return m;
    }

    buildMap() {
      const { W, H } = G, s = this.scene;
      const ground = new T.Mesh(new T.PlaneGeometry(W, H), G.toon({ map: groundTexture(this.map, this.th, this.m.mode) }));
      ground.rotation.x = -PI / 2; ground.position.set(W / 2, 0, H / 2); ground.receiveShadow = true; s.add(ground);
      const box = (x, y, z) => new T.BoxGeometry(x, y, z);
      const [wa, wb, wc, wd, we] = this.th.wall, bc = this.th.bush;
      const wall = new G.Part().add(box(1, 0.2, 1), wa, { p: [0, 0.1, 0] }).add(box(0.94, 0.55, 0.94), wb, { p: [0, 0.45, 0] });
      const roof = new T.CylinderGeometry(0.1, 0.75, 0.4, 4).toNonIndexed(); roof.rotateY(PI / 4); roof.computeVertexNormals();
      wall.add(box(1.06, 0.09, 1.06), wc, { p: [0, 0.75, 0] }).add(roof, (v) => (v.y > 1 ? wd : we), { p: [0, 0.98, 0] }).add(new T.SphereGeometry(0.11, 12, 8), '#ffd23f', { p: [0, 1.2, 0] });
      const crate = new G.Part().add(box(0.92, 0.86, 0.92), '#e8a457', { p: [0, 0.43, 0] });
      for (const a of [-1, 1]) { crate.add(box(0.98, 0.12, 0.12), '#a8622c', { p: [0, 0.86, a * 0.43] }).add(box(0.12, 0.12, 0.98), '#a8622c', { p: [a * 0.43, 0.86, 0] }); for (const b of [-1, 1]) crate.add(box(0.13, 0.9, 0.13), '#a8622c', { p: [a * 0.43, 0.45, b * 0.43] }); }
      crate.add(G.heartGeo(0.2, 0.2), '#ff5d86', { p: [0, 0.88, 0], r: [-PI / 2, 0, 0] });
      const blob = new T.IcosahedronGeometry(1, 1), bush = new G.Part();
      [[0, 0.42, 0, 0.44], [0.27, 0.3, 0.24, 0.34], [-0.29, 0.31, 0.2, 0.33], [0.24, 0.32, -0.26, 0.34], [-0.25, 0.3, -0.27, 0.33]].forEach(([x, y, z, r], i) =>
        bush.add(blob, (v) => (v.y > y + r * 0.45 ? bc[0] : v.y < 0.25 ? bc[1] : i % 2 ? bc[2] : bc[3]), { p: [x, y, z], s: r }));
      this.cells = { '#': [], K: [], B: [], I: [] };
      const iceP = new G.Part(); for (const [x, z, h, r] of [[0, 0, 0.62, 0.4], [0.3, 0.22, 0.42, 0.24], [-0.28, 0.24, 0.48, 0.26], [0.26, -0.26, 0.5, 0.25], [-0.3, -0.22, 0.4, 0.24]]) iceP.add(new T.OctahedronGeometry(1), (v) => (v.y > h ? '#ffffff' : '#8fdcff'), { p: [x, h * 0.8, z], s: [r, h, r], r: [z * 0.4, x * 3, -x * 0.4] });
      this.map.forEach((row, z) => [...row].forEach((c, x) => this.cells[c] && this.cells[c].push({ x, z })));
      const inst = (geo, list, mat, ol, order = 0) => {
        const out = []; for (const q of [mat, ol]) { if (!q) continue; const m = new T.InstancedMesh(geo, q, Math.max(1, typeof list === 'number' ? list : list.length)); m.frustumCulled = false; if (q === mat) { m.castShadow = true; m.receiveShadow = c0(mat); } m.renderOrder = order; s.add(m); out.push(m); } return out;
      };
      const c0 = (m) => !m.transparent;
      this.inst = { '#': inst(wall.build(), this.cells['#'], this.toon, sharedOl), K: inst(crate.build(), this.cells.K, this.toon, sharedOl) };
      this.ice = inst(iceP.build(), 40, this.toon, G.outlineMat(0.03, 0x2f7fc0)); this.ice.forEach((q) => (q.count = 0));
      const bg = bush.build();
      this.bushOp = inst(bg, this.cells.B.length + 40, this.toon, G.outlineMat(0.025, this.th.bushInk));
      this.bushTr = inst(bg, this.cells.B.length + 40, G.toon({ vertexColors: true, transparent: true, opacity: 0.42, depthWrite: false }), null, 2);
      this.bushTr.forEach((m) => (m.castShadow = false));
      this.M = new T.Matrix4(); this.gridV = -1; this.bushKey = '';
      // блики на воде
      const wg = []; this.map.forEach((row, z) => [...row].forEach((c, x) => c === 'W' && wg.push([x + 0.5, z + 0.5])));
      this.water = wg.map(([x, z], i) => { const m = new T.Mesh(new T.PlaneGeometry(0.42, 0.06), basic('#e6fbff', 0.8)); m.rotation.x = -PI / 2; m.position.set(x, 0.02, z); m.userData.k = i * 1.7; s.add(m); return m; });
    }

    syncCells() {
      const m = this.m, M = this.M, zero = new T.Matrix4().makeScale(0, 0, 0);
      if (this.gridV !== m.gridVersion) {
        for (const k of ['#', 'K']) this.cells[k].forEach((c, i) => {
          const alive = m.grid[c.z][c.x] === k; if (alive) M.makeTranslation(c.x + 0.5, 0, c.z + 0.5);
          this.inst[k].forEach((q) => q.setMatrixAt(i, alive ? M : zero));
        });
        for (const k of ['#', 'K']) this.inst[k].forEach((q) => (q.instanceMatrix.needsUpdate = true));
        // кусты и лёд могут вырасти посреди боя
        this.cells.B = []; this.cells.I = []; m.grid.forEach((row, z) => row.forEach((c, x) => { if (c === 'B' || c === 'I') this.cells[c].push({ x, z }); }));
        this.cells.I.slice(0, 40).forEach((c, i) => { M.makeTranslation(c.x + 0.5, 0, c.z + 0.5); this.ice.forEach((q) => q.setMatrixAt(i, M)); }); this.ice.forEach((q) => { q.count = Math.min(40, this.cells.I.length); q.instanceMatrix.needsUpdate = true; });
      }
      // куст прозрачен, если рядом кто-то из видимых
      let key = m.gridVersion + ':';
      const seen = m.units.filter((u) => !u.dead && m.visible(0, u));
      const state = this.cells.B.map((c) => {
        if (m.grid[c.z][c.x] !== 'B') return 0;
        return seen.some((u) => Math.abs(u.x - c.x - 0.5) < 1.25 && u.z - c.z - 0.5 > -1.25 && u.z - c.z - 0.5 < 1.1) ? 2 : 1;
      });
      key += state.join('');
      if (key !== this.bushKey) {
        this.bushKey = key;
        const q = new T.Quaternion(), sc = V(1, 1, 1);
        const n = [0, 0, 0], sets = [null, this.bushOp, this.bushTr];
        this.cells.B.forEach((c, i) => {
          if (!state[i]) return;
          q.setFromAxisAngle(V(0, 1, 0), ((c.x * 7 + c.z * 13) % 4) * PI / 2); M.compose(V(c.x + 0.5, 0, c.z + 0.5), q, sc);
          const k = n[state[i]]++; sets[state[i]].forEach((b) => b.setMatrixAt(k, M));
        });
        for (const j of [1, 2]) sets[j].forEach((b) => { b.count = n[j]; b.visible = n[j] > 0; b.instanceMatrix.needsUpdate = true; });
      }
      this.gridV = m.gridVersion;
    }

    buildDecor() {
      const { W, H } = G, s = this.scene, p = new G.Part(), blob = new T.IcosahedronGeometry(1, 2);
      const grass = new T.Mesh(new T.PlaneGeometry(90, 90), G.toon({ color: this.th.out })); grass.rotation.x = -PI / 2; grass.position.set(W / 2, -0.06, H / 2); grass.receiveShadow = true; s.add(grass);
      // бордюр арены
      const curb = (x, z, w, d) => p.add(new T.BoxGeometry(w, 0.34, d), this.th.wall[1], { p: [x, 0.1, z] }).add(new T.BoxGeometry(w + 0.06, 0.1, d + 0.06), this.th.curb, { p: [x, 0.3, z] });
      curb(W / 2, -0.2, W + 0.8, 0.4); curb(W / 2, H + 0.2, W + 0.8, 0.4); curb(-0.2, H / 2, 0.4, H); curb(W + 0.2, H / 2, 0.4, H);
      const tree = (x, z, k, c) => {
        p.add(new T.CylinderGeometry(0.14 * k, 0.24 * k, 1.5 * k, 8), '#8a5a48', { p: [x, 0.7 * k, z] });
        [[0, 2, 0, 0.95], [0.6, 1.7, 0.3, 0.7], [-0.62, 1.75, 0.2, 0.72], [0.1, 1.7, -0.6, 0.7]].forEach(([a, y, b, r]) => p.add(blob, (v) => (v.y > (y + r * 0.35) * k ? c[0] : v.y < (y - r * 0.3) * k ? c[2] : c[1]), { p: [x + a * k, y * k, z + b * k], s: r * k }));
      };
      const [pink, green] = this.th.trees;
      let i = 0;
      for (let z = -1; z <= H + 1; z += 3.1) for (const side of [-1, 1]) { const x = side < 0 ? -2.1 - (i % 3) * 0.7 : W + 2.1 + (i % 3) * 0.7; tree(x, z + (i % 2) * 0.8, 0.85 + (i % 4) * 0.1, i % 3 === 1 ? green : pink); i++; }
      for (let x = -5; x <= W + 5; x += 3.4) { if (Math.abs(x - W / 2) < 3.4) continue; tree(x, -2.6 - (i % 2), 0.95, i % 2 ? pink : green); tree(x, H + 2.8 + (i % 2), 0.8, i % 2 ? green : pink); i++; }
      // тории за каждой базой
      for (const z of [-1.4]) {
        for (const a of [-1, 1]) p.add(new T.CylinderGeometry(0.17, 0.21, 3, 12), '#e8403f', { p: [W / 2 + a * 1.9, 1.5, z] }).add(new T.CylinderGeometry(0.25, 0.27, 0.3, 12), '#2b1230', { p: [W / 2 + a * 1.9, 0.12, z] });
        p.add(new T.BoxGeometry(5.6, 0.26, 0.42), '#e8403f', { p: [W / 2, 3.05, z] }).add(new T.BoxGeometry(6, 0.14, 0.52), '#2b1230', { p: [W / 2, 3.25, z] }).add(new T.BoxGeometry(4.3, 0.2, 0.26), '#e8403f', { p: [W / 2, 2.4, z] }).add(new T.BoxGeometry(0.5, 0.5, 0.3), '#ffd23f', { p: [W / 2, 2.72, z] });
      }
      // фонари
      for (const z of [3, 11, 20, 28]) for (const x of [-0.9, W + 0.9]) p.add(new T.CylinderGeometry(0.06, 0.08, 1.2, 8), '#6a4a58', { p: [x, 0.6, z] }).add(new T.SphereGeometry(0.27, 14, 10), '#ff5a4d', { p: [x, 1.35, z], s: [1, 1.15, 1] }).add(new T.CylinderGeometry(0.15, 0.15, 0.06, 10), '#ffd23f', { p: [x, 1.66, z] }).add(new T.CylinderGeometry(0.15, 0.15, 0.06, 10), '#ffd23f', { p: [x, 1.05, z] });
      s.add(this.mesh(p.build(), this.toon, sharedOl, true));
      this.beam = new T.Mesh(new T.RingGeometry(1.8, 2.05, 48), basic('#ff5d86', 0.6)); this.beam.rotation.x = -PI / 2; this.beam.position.set(W / 2, 0.03, H / 2); this.beam.visible = this.m.mode === 'hearts'; s.add(this.beam);
    }

    // батуты, сцена и буря
    buildMode() {
      const s = this.scene, m = this.m, cx = G.W / 2, cz = G.H / 2;
      this.pads = m.map.pads.map((p) => {
        const g = new T.Group(), q = new G.Part().add(new T.CylinderGeometry(0.46, 0.54, 0.16, 24), '#2b1230', { p: [0, 0.08, 0] }).add(new T.CylinderGeometry(0.4, 0.42, 0.1, 24), '#ff5f9c', { p: [0, 0.17, 0] }).add(new T.CylinderGeometry(0.27, 0.27, 0.03, 24), '#fff', { p: [0, 0.23, 0] });
        for (let i = 0; i < 2; i++) q.add(new T.ConeGeometry(0.14, 0.17, 3), '#ff5f9c', { p: [0, 0.25, 0.09 - i * 0.16], r: [PI / 2, 0, 0], s: [1, 1, 0.2] });
        g.add(this.mesh(q.build(), this.toon, sharedOl, true)); g.position.set(p.x, 0, p.z); g.rotation.y = Math.atan2(p.tx - p.x, p.tz - p.z); s.add(g); return g;
      });
      const flat = (geo, c, o, y = 0.05) => { geo.rotateX(-PI / 2); const q = new T.Mesh(geo, basic(c, o)); q.position.set(cx, y, cz); q.renderOrder = 1; s.add(q); return q; };
      if (m.mode === 'zone') { this.stage = flat(new T.CircleGeometry(G.ZONE.r, 56), '#ffffff', 0.25); this.stageRim = flat(new T.RingGeometry(G.ZONE.r - 0.12, G.ZONE.r + 0.06, 56), '#ffffff', 0.95, 0.055); }
      if (m.mode === 'knockout') { // буря: тёмное кольцо снаружи безопасного круга
        this.storm = flat(new T.RingGeometry(1, 30, 72, 1), '#5a1f8a', 0.42, 0.9); this.storm.renderOrder = 5; this.stormRim = flat(new T.RingGeometry(0.985, 1.0, 96), '#ff5fd0', 0.95, 0.92); this.stormRim.renderOrder = 6; this.storm.visible = this.stormRim.visible = false;
      }
    }
    syncMode(dt) {
      const m = this.m, t = m.t; this.pads.forEach((g, i) => (g.children[0].scale.y = 1 + Math.sin(t * 5 + i) * 0.08));
      if (this.stage) { const c = m.holder === 0 ? TEAM[0] : m.holder === 1 ? TEAM[1] : m.holder === 2 ? '#ffd23f' : '#ffffff'; this.stage.material.color.set(c); this.stageRim.material.color.set(c); this.stage.material.opacity = (m.holder >= 0 ? 0.3 : 0.12) + Math.sin(t * 4) * 0.05; if (m.holder >= 0 && m.holder < 2 && Math.random() < dt * 14) { const a = rnd(TAU); this.puff(G.W / 2 + Math.cos(a) * G.ZONE.r, 0.1, G.H / 2 + Math.sin(a) * G.ZONE.r, 1, { color: c, speed: 0.1, up: 3, g: 0, size: 0.13, life: 0.8 }); } }
      if (this.storm) {
        const on = m.roundT > G.STORM.from - 2; this.storm.visible = this.stormRim.visible = on;
        if (on) { const r = Math.max(0.05, m.storm); this.stormR = this.stormR ? this.stormR + (r - this.stormR) * Math.min(1, dt * 6) : r; const k = this.stormR; this.storm.scale.set(k, 1, k); this.stormRim.scale.set(k, 1, k); this.storm.material.opacity = 0.4 + Math.sin(t * 3) * 0.05; for (let i = 0; i < 2; i++) if (Math.random() < dt * 40) { const a = rnd(TAU), q = k + rnd(0.2, 3); this.puff(G.W / 2 + Math.cos(a) * q, 0.4, G.H / 2 + Math.sin(a) * q, 1, { colors: ['#b05cff', '#ff5fd0', '#5a1f8a'], dir: a + PI / 2, fan: 0.3, speed: 4, up: 1.5, g: 0, size: 0.24, life: 0.8 }); } } else this.stormR = 0;
      }
    }

    // ---------- частицы ----------
    buildParticles() {
      const N = 520; this.pn = N; this.parts = []; this.pi = 0;
      const mk = (geo) => { const m = new T.InstancedMesh(geo, new T.MeshBasicMaterial({ color: 0xffffff }), N); m.frustumCulled = false; m.count = 0; m.setColorAt(0, new T.Color(1, 1, 1)); m.renderOrder = 3; this.scene.add(m); return m; };
      const hs = new T.Shape(); hs.moveTo(0, -1); hs.bezierCurveTo(-1.7, 0.1, -0.8, 1.35, 0, 0.45); hs.bezierCurveTo(0.8, 1.35, 1.7, 0.1, 0, -1);
      this.pm = { dot: mk(new T.CircleGeometry(1, 14)), heart: mk(new T.ShapeGeometry(hs, 8)), petal: mk(new T.CircleGeometry(1, 6).scale(1, 0.55, 1)) };
      this.petals = calm.matches ? [] : Array.from({ length: 46 }, () => ({ x: rnd(30), y: rnd(7), z: rnd(24), r: rnd(TAU), s: rnd(0.07, 0.12), v: rnd(0.6, 1.2) }));
    }
    puff(x, y, z, n, o = {}) {
      for (let i = 0; i < n; i++) {
        const a = o.dir === undefined ? rnd(TAU) : o.dir + rnd(-1, 1) * (o.fan || 0.5), sp = (o.speed || 3) * rnd(0.4, 1);
        this.parts.push({ x, y, z, vx: Math.sin(a) * sp, vz: Math.cos(a) * sp, vy: rnd(0.3, 1) * (o.up === undefined ? 2.5 : o.up), g: o.g === undefined ? 6 : o.g, t: 0, life: (o.life || 0.5) * rnd(0.7, 1.2), s: (o.size || 0.14) * rnd(0.6, 1.25), c: new T.Color(o.colors ? o.colors[(Math.random() * o.colors.length) | 0] : o.color || '#fff'), k: o.shape || 'dot', drag: o.drag || 2.5 });
      }
      if (this.parts.length > this.pn) this.parts.splice(0, this.parts.length - this.pn);
    }
    stepParticles(dt) {
      const q = this.cam.quaternion, M = this.M, P = V(0, 0, 0), S = V(1, 1, 1), n = { dot: 0, heart: 0, petal: 0 };
      this.parts = this.parts.filter((p) => (p.t += dt) < p.life);
      for (const p of this.parts) {
        const f = Math.max(0, 1 - p.drag * dt); p.vx *= f; p.vz *= f; p.vy -= p.g * dt;
        p.x += p.vx * dt; p.z += p.vz * dt; p.y = Math.max(0.05, p.y + p.vy * dt);
        const k = p.t / p.life, s = p.s * (k < 0.15 ? k / 0.15 : 1 - Math.pow((k - 0.15) / 0.85, 2)); S.set(s, s, s); P.set(p.x, p.y, p.z);
        const m = this.pm[p.k], i = n[p.k]++; m.setMatrixAt(i, M.compose(P, q, S)); m.setColorAt(i, p.c);
      }
      const e = new T.Euler(), Q = new T.Quaternion(), pc = new T.Color(this.th.air);
      for (const p of this.petals) {
        p.y -= p.v * dt; p.x += dt * (0.5 + Math.sin(p.r) * 0.5); p.r += dt * 2; if (p.y < 0) { p.y = 7; p.x = rnd(30); }
        const x = this.focus.x - 15 + ((p.x - this.focus.x) % 30 + 30) % 30, z = this.focus.z - 13 + ((p.z - this.focus.z) % 24 + 24) % 24;
        Q.setFromEuler(e.set(p.r, p.r * 0.7, p.r * 0.4)); S.set(p.s, p.s, p.s); const i = n.petal++; this.pm.petal.setMatrixAt(i, M.compose(P.set(x, p.y, z), Q, S)); this.pm.petal.setColorAt(i, pc);
      }
      for (const k in n) { const m = this.pm[k]; m.count = n[k]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    }
    addFx(mesh, dur, fn) { this.scene.add(mesh); this.fx.push({ mesh, dur, fn, t: 0 }); fn(0, mesh); }
    ring(x, z, r, color, dur = 0.45, w = 0.16) {
      const m = new T.Mesh(new T.RingGeometry(1 - w, 1, 48), basic(color, 0.9)); m.rotation.x = -PI / 2; m.position.set(x, 0.06, z); m.renderOrder = 2;
      this.addFx(m, dur, (k) => { const s = r * (1 - Math.pow(1 - k, 3)) + 0.05; m.scale.set(s, s, 1); m.material.opacity = 0.9 * (1 - k); });
    }
    disc(x, z, r, color, dur = 0.3) {
      const m = new T.Mesh(new T.CircleGeometry(r, 40), basic(color, 0.7)); m.rotation.x = -PI / 2; m.position.set(x, 0.05, z); m.renderOrder = 2;
      this.addFx(m, dur, (k) => (m.material.opacity = 0.7 * (1 - k)));
    }
    shake(k) { if (!calm.matches) { this.shakeK = Math.max(this.shakeK, k); } }

    // ---------- персонажи ----------
    actor(u) {
      let a = this.actors.get(u.id);
      if (a) return a;
      a = new G.Actor(u.kind === 'bear' ? 'bear' : u.hero);
      const c = u.isPlayer ? '#4dff88' : TEAM[u.team];
      a.ring = new T.Mesh(new T.RingGeometry(0.42, u.isPlayer ? 0.56 : 0.52, 36), basic(c, 0.9)); a.ring.rotation.x = -PI / 2; a.ring.position.y = 0.035; a.ring.renderOrder = 1; a.root.add(a.ring); a.kx = a.kz = 0; a.punch = 0;
      a.bubble = new T.Mesh(new T.SphereGeometry(0.95, 24, 18), basic(TEAM[u.team], 0.28)); a.bubble.position.y = 0.85; a.bubble.renderOrder = 4; a.root.add(a.bubble);
      const ice = new G.Part(); for (let i = 0; i < 7; i++) { const q = i / 7 * TAU; ice.add(new T.OctahedronGeometry(0.3), i % 2 ? '#a5e8ff' : '#dff8ff', { p: [Math.sin(q) * 0.42, 0.35, Math.cos(q) * 0.42], s: [0.7, 2.1 + (i % 3) * 0.5, 0.7], r: [Math.cos(q) * 0.25, 0, -Math.sin(q) * 0.25] }); }
      a.ice = new T.Mesh(ice.build(), new T.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.78, depthWrite: false })); a.ice.renderOrder = 4; a.root.add(a.ice);
      a.guard = new T.Mesh(new T.IcosahedronGeometry(0.98, 1), basic('#ffd76a', 0.4, { wireframe: false })); a.guard.position.y = 0.85; a.guard.renderOrder = 4; a.root.add(a.guard);
      const chain = new G.Part(); for (let i = 0; i < 12; i++) { const q = i / 12 * TAU; chain.add(new T.TorusGeometry(0.1, 0.034, 6, 12), i % 2 ? '#ffcf3a' : '#ff7fb0', { p: [Math.sin(q) * 0.52, 0.14 + (i % 2) * 0.05, Math.cos(q) * 0.52], r: [i % 2 ? PI / 2 : 0, q + PI / 2, 0], s: [1, 1, 1] }); }
      a.chain = new T.Mesh(chain.build(), vbasic); a.root.add(a.chain);
      a.shade = new T.Mesh(new T.CircleGeometry(0.4, 20), basic('#2b1230', 0.4)); a.shade.rotation.x = -PI / 2; a.shade.visible = false; this.scene.add(a.shade);
      a.mark = new T.Mesh(shotGeometry('heart'), vbasic); a.mark.scale.setScalar(0.8); a.mark.visible = false; a.root.add(a.mark);
      a.root.scale.setScalar(u.kind === 'bear' ? 1.15 : 1.06);
      this.scene.add(a.root); this.actors.set(u.id, a);
      return a;
    }

    syncUnits(alpha, dt) {
      const m = this.m, live = new Set();
      for (const u of m.units) {
        live.add(u.id);
        const a = this.actor(u), seen = !u.dead && m.visible(0, u);
        a.seen = seen; a.root.visible = seen; if (!seen) a.shade.visible = false;
        a.x = u.px + (u.x - u.px) * alpha; a.z = u.pz + (u.z - u.pz) * alpha;
        if (!seen) continue;
        const kf = Math.exp(-11 * dt); a.kx *= kf; a.kz *= kf; a.punch = Math.max(0, a.punch - dt * 5);
        const fly = u.air ? Math.sin(Math.min(1, u.air.t / u.air.dur) * PI) * u.air.h : 0; a.y = fly; a.shade.visible = fly > 0.05; a.shade.position.set(a.x, 0.04, a.z);
        a.root.position.set(a.x + a.kx, fly, a.z + a.kz); a.rig.rotation.y = 0;
        const pq = Math.sin(a.punch * PI) * 0.13; a.rig.scale.set(1 + pq, 1 - pq, 1 + pq);
        let d = ((u.dir - a.root.rotation.y + PI) % TAU + TAU) % TAU - PI; a.root.rotation.y += d * Math.min(1, dt * 22);
        const act = m.t - u.attackT < 0.38 ? (m.t - u.attackT) / 0.38 : -1;
        a.animate(dt, { speed: u.moving ? 1 : 0, act, stop: u.frozen > 0 });
        a.flash = Math.max(0, a.flash - dt * 6); const f = a.flash; a.mat.emissive.setRGB(f * 0.9, f * 0.35, f * 0.35);
        a.setAlpha(u.stealth > 0 ? 0.32 : m.inBush(u) ? 0.62 : 1);
        a.rig.rotation.x = u.air && u.air.land === 'dunk' ? Math.min(1, u.air.t / u.air.dur) * TAU : u.rush ? 0.5 : 0; a.rig.position.z = 0;
        a.bubble.visible = u.shield > 0; if (u.shield > 0) a.bubble.material.opacity = 0.16 + 0.12 * Math.sin(m.t * 9);
        a.ice.visible = u.frozen > 0; a.chain.visible = u.root > 0; if (u.root > 0) a.chain.rotation.y = m.t * 1.5;
        a.guard.visible = u.armor > 0 || u.reflect > 0; if (a.guard.visible) { a.guard.material.color.set(u.reflect > 0 ? '#ff7fd0' : '#ffd76a'); a.guard.material.opacity = 0.3 + 0.14 * Math.sin(m.t * 10); a.guard.rotation.y = m.t * (u.reflect > 0 ? 9 : 1.5); }
        const fxr = (rate) => Math.random() < dt * rate;
        if (u.burnT > 0 && fxr(26)) this.puff(a.x + rnd(-0.3, 0.3), 0.4, a.z + rnd(-0.3, 0.3), 1, { colors: ['#ff3b1f', '#ff9a2f', '#ffd23f'], speed: 0.5, up: 3, g: -1, size: 0.2, life: 0.5 });
        if (u.ignite && fxr(18)) this.puff(a.x, 1, a.z, 1, { colors: ['#ff7a1f', '#ffd23f'], speed: 1.4, up: 2, g: 0, size: 0.14 });
        if (u.weak > 0 && fxr(10)) this.puff(a.x, 1.5, a.z, 1, { color: '#8a5cff', speed: 0.7, up: -0.6, g: 1, size: 0.13, life: 0.7 });
        if (u.power > 0 && fxr(10)) this.puff(a.x, 0.3, a.z, 1, { color: '#ffd23f', speed: 0.8, up: 3, g: 0, size: 0.11, life: 0.6 });
        if ((u.sprint > 0 || u.rush) && fxr(60)) this.puff(a.x, 0.6, a.z, 1, { colors: [u.def.color, u.def.light], speed: 0.4, up: 0.4, g: 0, size: 0.26, life: 0.35 });
        if (u.star === 'runner' && u.runT >= 2 && fxr(14)) this.puff(a.x, 0.15, a.z, 1, { color: '#ff8a2a', speed: 0.8, up: 1.4, g: 0, size: 0.12 });
        if (u.star === 'focus' && u.still >= 1 && !u.moving && fxr(12)) this.puff(a.x + rnd(-0.5, 0.5), 0.1, a.z + rnd(-0.5, 0.5), 1, { color: '#8fe3ff', speed: 0.1, up: 2.4, g: 0, size: 0.09, life: 0.6 });
        a.mark.visible = m.units.some((o) => o.star === 'mark' && !o.dead && o.mark === u.id && o.markT > 0);
        if (a.mark.visible) { a.mark.position.set(0.62, 1.95 + Math.sin(m.t * 5) * 0.06, 0); a.mark.rotation.y = m.t * 3 - a.root.rotation.y; }
        if (u.slow > 0 && Math.random() < dt * 14) this.puff(a.x, 0.4, a.z, 1, { color: '#bdeeff', speed: 0.8, up: 1, size: 0.09 });
        if (u.haste > 0 && Math.random() < dt * 14) this.puff(a.x, 0.2, a.z, 1, { color: '#ffd23f', speed: 0.6, up: 2, g: 0, size: 0.09 });
        if (u.moving && Math.random() < dt * 9) this.puff(a.x, 0.06, a.z, 1, { color: '#fff3d8', speed: 0.6, up: 0.7, g: 1, size: 0.13, life: 0.4 });
      }
      for (const [id, a] of this.actors) if (!live.has(id)) { this.scene.remove(a.root, a.shade); this.actors.delete(id); }
    }

    keyed(store, list, make, upd) {
      const live = new Set();
      for (const o of list) { live.add(o.id); let g = store.get(o.id); if (!g) { g = make(o); this.scene.add(g); store.set(o.id, g); } upd(o, g); }
      for (const [id, g] of store) if (!live.has(id)) { this.scene.remove(g); store.delete(id); }
    }

    syncThings(alpha, dt) {
      const m = this.m, t = m.t;
      this.keyed(this.shots, [...m.shots, ...m.lobs], (o) => {
        if (o.time) {
          const g = new T.Group(), r = o.type === 'book' ? o.u.def.attack.radius * (o.u.star === 'epic' ? 1.3 : 1) : o.u.def.sup.radius || 0.8;
          g.body = this.mesh(shotGeometry(o.type), vbasic, shotOl); g.add(g.body);
          g.tele = new T.Mesh(new T.CircleGeometry(r, 36), basic(TEAM[o.team], 0.22)); g.tele.rotation.x = -PI / 2; g.tele.position.set(o.x, 0.04, o.z);
          g.rim = new T.Mesh(new T.RingGeometry(r - 0.07, r, 40), basic(TEAM[o.team], 0.85)); g.rim.rotation.x = -PI / 2; g.rim.position.set(o.x, 0.045, o.z); g.add(g.tele, g.rim); return g;
        }
        const g = this.mesh(shotGeometry(o.a.fx), vbasic, shotOl); g.rotation.y = o.dir; g.scale.setScalar(1.35 * o.big);
        // светлый хвост и пятно цвета команды: сразу видно, чей выстрел
        const c = SHOTC[o.a.fx], h = new T.Group(); h.add(g); g.inner = 1; h.spin = g; const L = o.a.fx === 'orb' ? 0.9 : 1.25, w = 0.17 * o.big, tg = new T.BufferGeometry(); tg.setAttribute('position', new T.Float32BufferAttribute([-w, 0, 0, w, 0, 0, 0, 0, -L], 3)); tg.setIndex([0, 1, 2, 0, 2, 1]);
        h.tail = new T.Mesh(tg, basic(c[1], 0.62)); h.tail.renderOrder = 2; h.add(h.tail); const d = new T.Mesh(spot, o.team ? spotR : spotB); d.position.y = -0.67; d.scale.setScalar(o.r + 0.12); h.add(d); h.disc = d; return h;
      }, (o, g) => {
        if (o.time) {
          const k = Math.min(1, (o.t + alpha / 60) / o.time); g.body.position.set(o.fx + (o.x - o.fx) * k, 0.8 + Math.sin(k * PI) * 2.6 - k * 0.6, o.fz + (o.z - o.fz) * k); g.body.rotation.set(k * 9, k * 4, 0);
          if (o.type !== 'book' && Math.random() < dt * 40) this.puff(g.body.position.x, g.body.position.y, g.body.position.z, 1, { color: { zone: '#ffd23f', freeze: '#c8f3ff', hole: '#a06bff' }[o.type] || '#d99a5b', speed: 0.5, up: 0.5 });
          return;
        }
        g.position.set(o.px + (o.x - o.px) * alpha, 0.72, o.pz + (o.z - o.pz) * alpha);
        const f = o.a.fx, q = g.spin; g.tail.rotation.y = Math.atan2(o.vx, o.vz); g.disc.material = o.team ? spotR : spotB;
        if (f === 'sun') q.rotation.y += dt * 12; else if (f === 'fan') q.rotation.y += dt * 20; else if (f === 'ball') { q.rotation.y = o.dir; q.rotation.x += dt * 14; q.position.y = Math.abs(Math.sin(t * 9)) * 0.22; } else if (f === 'orb') { q.rotation.y += dt * 3; q.rotation.z += dt * 2; } else { q.rotation.y = o.dir; if (f === 'ice') q.rotation.z += dt * 9; }
        if (Math.random() < dt * 45) this.puff(g.position.x, 0.72, g.position.z, 1, { color: o.burn ? '#ff3b1f' : SHOTC[f][Math.random() < 0.5 ? 0 : 1], speed: 0.4, up: 0.6, g: 0, size: 0.11, life: 0.32 });
      });
      this.keyed(this.hearts, m.hearts, () => { const g = this.mesh(shotGeometry('heart'), this.toon, shotOl, true); return g; }, (h, g) => {
        const k = Math.min(1, (t - h.born) / 0.5), y = 0.42 + Math.sin(t * 4 + h.id) * 0.07 + Math.sin(k * PI) * 1.4;
        g.position.set(h.fx + (h.x - h.fx) * k, y, h.fz + (h.z - h.fz) * k); g.rotation.y = Math.sin(t * 2 + h.id) * 0.7; g.rotation.x = -0.35;
      });
      this.keyed(this.items, m.items, (i) => { const g = this.mesh(shotGeometry(i.type), this.toon, shotOl, true); g.scale.setScalar(1.25); const d = new T.Mesh(new T.RingGeometry(0.42, 0.54, 28).rotateX(-PI / 2), basic('#ffffff', 0.8)); const h = new T.Group(); h.add(g, d); d.position.y = 0.04; h.body = g; h.ringM = d; return h; }, (i, g) => {
        const k = Math.min(1, (t - i.born) / 0.4); g.position.set(i.x, 0, i.z); g.body.position.y = 0.6 + Math.sin(t * 3 + i.id) * 0.08; g.body.rotation.y = Math.sin(t * 1.6 + i.id) * 0.7; g.body.rotation.x = -0.35; g.scale.setScalar(k); g.ringM.scale.setScalar(1 + Math.sin(t * 5) * 0.08);
      });
      this.keyed(this.zones, m.zones, (z) => {
        const g = new T.Group(); g.position.set(z.x, 0.05, z.z);
        const lay = (geo, c, o, y, par = g) => { const q = new T.Mesh(geo.rotateX(-PI / 2), basic(c, o)); q.position.y = y; q.renderOrder = 1; par.add(q); return q; };
        if (z.type === 'hole') {
          lay(new T.CircleGeometry(z.r, 48), '#3a1f73', 0.55, 0); lay(new T.CircleGeometry(z.r * 0.36, 36), '#0d0518', 0.96, 0.03); g.rays = new T.Group(); g.add(g.rays);
          for (let i = 0; i < 5; i++) { const sh = new T.Shape(); for (let k = 0; k <= 14; k++) { const a = k * 0.2, r = z.r * (1 - k / 14 * 0.72); k ? sh.lineTo(Math.cos(a) * r, Math.sin(a) * r) : sh.moveTo(r, 0); } for (let k = 14; k >= 0; k--) { const a = k * 0.2 + 0.34 * (1 - k / 18), r = z.r * (1 - k / 14 * 0.72); sh.lineTo(Math.cos(a) * r, Math.sin(a) * r); } const q = lay(new T.ShapeGeometry(sh), i % 2 ? '#ff5fd0' : '#a06bff', 0.6, 0.02, g.rays); q.rotation.y = i / 5 * TAU; }
          lay(new T.RingGeometry(z.r - 0.1, z.r, 48), '#c79bff', 0.95, 0.03); return g;
        }
        if (z.type === 'frost') { lay(new T.CircleGeometry(z.r, 7), '#dff8ff', 0.75, 0); lay(new T.CircleGeometry(z.r * 0.7, 6), '#a5e8ff', 0.7, 0.01); g.rays = new T.Group(); return g; }
        if (z.type === 'trap') { const o = z.team ? 0.4 : 0.9; g.rays = new T.Group(); g.add(g.rays); lay(new T.RingGeometry(z.r - 0.09, z.r, 36), '#a06bff', o, 0); lay(new T.RingGeometry(z.r * 0.52, z.r * 0.6, 5), '#ff5f9c', o, 0.01, g.rays); lay(new T.RingGeometry(z.r * 0.72, z.r * 0.79, 3), '#a06bff', o, 0.01, g.rays); lay(new T.RingGeometry(z.r * 0.72, z.r * 0.79, 3, 1, PI), '#a06bff', o, 0.01, g.rays); return g; }
        const d = new T.Mesh(new T.CircleGeometry(z.r, 48), basic('#ffe05a', 0.4)); d.rotation.x = -PI / 2;
        g.rays = new T.Group(); for (let i = 0; i < 12; i++) { const c = new T.Mesh(new T.CircleGeometry(z.r, 3, i / 12 * TAU, TAU / 24), basic('#fff3a8', 0.5)); c.rotation.x = -PI / 2; c.position.y = 0.01; g.rays.add(c); }
        const e = new T.Mesh(new T.RingGeometry(z.r - 0.1, z.r, 48), basic('#ff9a2f', 0.95)); e.rotation.x = -PI / 2; e.position.y = 0.02; g.add(d, g.rays, e); return g;
      }, (z, g) => {
        if (z.type === 'hole') { g.rays.rotation.y -= dt * 5; const s = Math.min(1, z.left * 3, (z.u.def.sup.time - z.left) * 4 + 0.1); g.scale.set(s, 1, s); if (Math.random() < dt * 60) { const a = rnd(TAU), r = z.r * 1.1; this.puff(z.x + Math.cos(a) * r, 0.5, z.z + Math.sin(a) * r, 1, { colors: ['#a06bff', '#ff5fd0', '#26124f'], dir: Math.atan2(-Math.cos(a), -Math.sin(a)), fan: 0.5, speed: 6, up: 0.4, g: 0, size: 0.18, life: 0.5, drag: 0.5 }); } return; }
        if (z.type === 'trap') { g.rays.rotation.y += dt * 1.4; return; }
        if (z.type === 'frost') { const s = Math.min(1, z.left * 3); g.scale.set(s, 1, s); return; }
        g.rays.rotation.y += dt * 0.7; const s = Math.min(1, z.left * 4); g.scale.set(s, 1, s); if (Math.random() < dt * 20) { const a = rnd(TAU), r = Math.sqrt(Math.random()) * z.r; this.puff(z.x + Math.cos(a) * r, 0.1, z.z + Math.sin(a) * r, 1, { color: '#ffb52e', speed: 0.1, up: 2, g: -1, size: 0.13, life: 0.9 }); } });
      for (const w of this.water) { const k = Math.sin(t * 1.5 + w.userData.k); w.scale.x = 0.6 + k * 0.4; w.material.opacity = 0.35 + k * 0.3; }
      const b = 1 + (t * 0.8 % 1) * 0.16; this.beam.scale.set(b, b, 1); this.beam.material.opacity = 0.7 * (1 - (t * 0.8 % 1));
    }

    // ---------- прицел ----------
    buildAim() {
      this.aim = new T.Group(); this.aim.position.y = 0.055; this.aim.visible = false; this.scene.add(this.aim);
      this.aimMat = basic('#ffffff', 0.4); this.aimEdge = basic('#ffffff', 0.85); this.aimKey = '';
    }
    showAim(u, a) { // a: {x,z,d,sup} или null
      this.aim.visible = !!a && !u.dead && !u.air; if (!this.aim.visible) return;
      { const e = Math.hypot(a.x, a.z) || 1, k = a.soft ? 0.7 : 1.5; this.aimV = { x: a.x / e * k, z: a.z / e * k }; }
      const d = a.sup ? u.def.sup : u.def.attack, key = u.hero + u.star + (a.sup ? 's' : 'a'), g = this.aim;
      if (key !== this.aimKey) {
        this.aimKey = key; g.clear(); const flat = (geo, m = this.aimMat, order = 1) => { geo.rotateX(-PI / 2); const q = new T.Mesh(geo, m); q.renderOrder = order; g.add(q); return q; };
        g.spot = null; g.seg = null;
        if (d.kind === 'cone' || d.kind === 'shock') { const h = d.kind === 'cone' ? d.spread / 2 + 0.05 : d.half; flat(new T.RingGeometry(0.5, d.range, 32, 1, -PI / 2 - h, h * 2)); flat(new T.RingGeometry(d.range - 0.08, d.range, 32, 1, -PI / 2 - h, h * 2), this.aimEdge); }
        else if (d.kind === 'court') { flat(new T.CircleGeometry(d.radius, 48)); flat(new T.RingGeometry(d.radius - 0.08, d.radius, 48), this.aimEdge); }
        else if (d.kind === 'dash') { flat(new T.PlaneGeometry(1.5, d.range - 0.4).translate(0, -(d.range + 0.4) / 2, 0)); flat(new T.PlaneGeometry(1.5, 0.08).translate(0, -d.range, 0), this.aimEdge); }
        else if (['bolt', 'burst', 'boomerang', 'bounce', 'orb'].includes(d.kind)) { // полоса до стены, с отскоками
          const w = d.r * 2 + 0.24; g.seg = []; for (let i = 0; i <= (d.bounce || 0); i++) g.seg.push(flat(new T.PlaneGeometry(w, 1).translate(0, -0.5, 0))); g.tip = flat(new T.PlaneGeometry(w + 0.1, 0.1), this.aimEdge);
        }
        else { flat(new T.RingGeometry(d.range - 0.06, d.range, 64), this.aimMat); g.spot = new T.Group(); g.add(g.spot); const r = (d.radius || 0.7) * (!a.sup && u.star === 'epic' ? 1.3 : 1); for (const q of [flat(new T.CircleGeometry(r, 40)), flat(new T.RingGeometry(r - 0.08, r, 40), this.aimEdge)]) g.spot.add(q); }
      }
      this.aimMat.color.set(a.sup ? '#ffd23f' : a.o ? '#ffb0b8' : '#ffffff'); this.aimEdge.color.set(a.sup ? '#ffae00' : a.o ? '#ff4662' : '#ffffff'); this.aimMat.opacity = a.soft ? 0.18 : 0.42; this.aimEdge.opacity = a.soft ? 0.4 : 0.9;
      const w = this.actors.get(u.id); g.position.x = w.x; g.position.z = w.z; g.rotation.y = g.seg ? 0 : Math.atan2(a.x, a.z);
      if (g.seg) {
        const path = G.trace(this.m, { x: w.x, z: w.z }, a.x, a.z, d); let ang = 0, e = null;
        g.seg.forEach((q, i) => { const p = path[i]; q.visible = !!p; if (!p) return; const L = Math.hypot(p[2] - p[0], p[3] - p[1]); ang = Math.atan2(p[2] - p[0], p[3] - p[1]); const st = i ? 0 : Math.min(0.45, L * 0.5); q.position.set(p[0] - w.x + Math.sin(ang) * st, 0, p[1] - w.z + Math.cos(ang) * st); q.rotation.y = ang; q.scale.z = Math.max(0.01, L - st); e = p; });
        g.tip.position.set(e[2] - w.x, 0.001, e[3] - w.z); g.tip.rotation.y = ang;
      }
      if (g.spot) g.spot.position.z = clamp(a.d, 0.5, d.range);
    }

    // ---------- события боя ----------
    onEvent(e) {
      const u = e.u, see = (q) => q && this.m.visible(0, q);
      const A = u && this.actors.get(u.id), look = u && u.hero && G.LOOK[u.hero];
      const mood = (k, t) => A && look && A.setMood(look[k] || k, t);
      if (e.type === 'hit') {
        if (A) { A.flash = 1; A.punch = 1; if (e.src) { const q = Math.hypot(u.x - e.src.x, u.z - e.src.z) || 1, f = Math.min(0.3, e.dmg / 4500); A.kx = ((u.x - e.src.x) / q) * f; A.kz = ((u.z - e.src.z) / q) * f; } if (!A.bear && (e.dmg > 300)) A.setMood('hurt', 0.35); }
        if (see(u)) {
          this.puff(u.x, 0.9, u.z, 7, { colors: ['#fff', '#ffe27a'], speed: 4.2, size: 0.16, life: 0.34 }); if (e.dmg > 700) this.ring(u.x, u.z, 1.05, '#ffffff', 0.25, 0.22);
          const last = this.pops.find((p) => p.id === u.id && p.t < 0.25 && !p.heal && !p.label);
          if (last && !e.dot) { last.n += e.dmg; last.t = 0; last.k = Math.min(1.6, last.k + 0.12); } else this.pops.push({ id: u.id, n: e.dmg, t: 0, x: u.x, z: u.z, k: e.crit ? 1.35 : e.dot ? 0.75 : 1, bad: u.team === 0, crit: e.crit });
        }
        if (u.isPlayer) this.shake(Math.min(0.22, e.dmg / 5000));
      } else if (e.type === 'heal') {
        if (see(u)) { this.puff(u.x, 0.6, u.z, 3, { color: '#ff8fb0', shape: 'heart', speed: 1, up: 2.4, g: 0, size: 0.1, life: 0.7 }); this.pops.push({ id: u.id, n: Math.round(e.amount), t: 0, x: u.x, z: u.z, k: 0.8, heal: true }); }
      } else if (e.type === 'attack') {
        if (A && !A.bear) mood('attack', 0.6);
        if (A && see(u)) { // отдача и вспышка у руки
          const sx = Math.sin(u.dir), sz = Math.cos(u.dir); A.kx = -sx * 0.16; A.kz = -sz * 0.16; A.punch = 0.7;
          this.puff(u.x + sx * 0.7, 0.75, u.z + sz * 0.7, 9, { colors: [u.def.color, u.def.light, '#ffffff'], dir: u.dir, fan: 0.6, speed: 5.5, up: 1, g: 1, size: 0.17, life: 0.32 });
          const g = new T.RingGeometry(0.55, 0.95, 20, 1, -PI / 2 - 0.55, 1.1); g.rotateX(-PI / 2); const m = new T.Mesh(g, basic(u.def.light, 0.9)); m.position.set(u.x, 0.7, u.z); m.rotation.y = u.dir; m.renderOrder = 3;
          this.addFx(m, 0.18, (k) => { m.scale.setScalar(0.8 + k * 0.7); m.material.opacity = 0.9 * (1 - k); });
        }
      }
      else if (e.type === 'pop') {
        const c = SHOTC[e.s.a.fx];
        this.puff(e.s.x, 0.7, e.s.z, e.fade ? 3 : 7, { colors: c, speed: e.fade ? 1.2 : 3.6, size: 0.14, life: 0.35 });
      } else if (e.type === 'land') {
        const l = e.l, s = l.u.def.sup;
        if (l.type === 'book') { const r = l.u.def.attack.radius * (l.u.star === 'epic' ? 1.3 : 1); this.disc(l.x, l.z, r, '#fff6df'); this.ring(l.x, l.z, r * 1.15, '#8a2f4a'); this.puff(l.x, 0.3, l.z, 12, { colors: ['#fff6df', '#ffffff', '#c2607e'], speed: 5, size: 0.17, shape: 'petal' }); }
        if (l.type === 'zone') { this.ring(l.x, l.z, s.radius * 1.2, '#ffd23f', 0.6); this.puff(l.x, 0.4, l.z, 22, { colors: ['#ffd23f', '#ff9a2f', '#fff3a8'], speed: 6, up: 4 }); }
        if (l.type === 'freeze') {
          this.disc(l.x, l.z, s.radius, '#dff8ff', 0.6); this.ring(l.x, l.z, s.radius * 1.2, '#4cc3f0', 0.6); this.shake(0.15);
          const p = new G.Part(); for (let i = 0; i < 16; i++) { const a = i * 2.4, r = Math.sqrt((i + 0.5) / 16) * s.radius; p.add(new T.OctahedronGeometry(0.24), i % 2 ? '#a5e8ff' : '#e6faff', { p: [Math.cos(a) * r, 0.2, Math.sin(a) * r], s: [0.8, 2 + (i % 3) * 0.7, 0.8], r: [Math.sin(a) * 0.3, 0, -Math.cos(a) * 0.3] }); }
          const m = this.mesh(p.build(), vbasic, shotOl); m.position.set(l.x, 0, l.z); this.addFx(m, 1.4, (k) => (m.scale.y = k < 0.08 ? k / 0.08 : k > 0.75 ? Math.max(0.01, 1 - (k - 0.75) * 4) : 1));
          this.puff(l.x, 0.5, l.z, 24, { colors: ['#ffffff', '#c8f3ff', '#7fd8fa'], speed: 6, up: 4 });
        }
        if (l.type === 'hole') { this.ring(l.x, l.z, s.radius * 1.25, '#a06bff', 0.5); this.shake(0.2); this.puff(l.x, 0.5, l.z, 24, { colors: ['#a06bff', '#ff5fd0', '#26124f'], speed: 7, up: 3, size: 0.22 }); }
        if (l.type === 'bear') { this.ring(l.x, l.z, 1.4, '#ffd9a0'); this.puff(l.x, 0.4, l.z, 18, { colors: ['#fff', '#ffe2b8', '#ff9db8'], speed: 4, up: 3, size: 0.2 }); }
      } else if (e.type === 'super') {
        mood('attack', 1.2);
        if (u.hero === 'reika') { const r = u.def.sup.radius; this.shake(0.28); this.disc(u.x, u.z, r, '#ffe08a', 0.45); for (let i = 0; i < 3; i++) this.ring(u.x, u.z, r * (1.1 - i * 0.22), ['#ffcf3a', '#ff7fb0', '#ffffff'][i], 0.5 + i * 0.12, 0.12); this.puff(u.x, 0.4, u.z, 30, { colors: ['#ffcf3a', '#ff7fb0', '#fff'], speed: 8, up: 4, size: 0.2 }); }
        if (u.hero === 'akane') {
          const s = u.def.sup, d = Math.atan2(e.dx, e.dz); this.shake(0.35);
          for (let i = 0; i < 3; i++) { const g = new T.RingGeometry(0.72, 1, 32, 1, -PI / 2 - s.half, s.half * 2); g.rotateX(-PI / 2); const m = new T.Mesh(g, basic(['#ff3b1f', '#ff9a2f', '#fff0a0'][i], 0.95)); m.position.set(u.x, 0.5 + i * 0.08, u.z); m.rotation.y = d; m.renderOrder = 3; this.addFx(m, 0.4 + i * 0.08, (k) => { const q = 0.4 + s.range * (1 - (1 - k) ** 2) * (1 - i * 0.12); m.scale.set(q, 1, q); m.material.opacity = 0.95 * (1 - k); }); }
          this.puff(u.x + e.dx, 0.7, u.z + e.dz, 34, { colors: ['#ff3b1f', '#ff8a1f', '#ffd23f'], dir: d, fan: s.half, speed: 13, up: 3, size: 0.26, life: 0.6 });
        }
      } else if (e.type === 'dash') {
        const dx = e.bx - e.ax, dz = e.bz - e.az, L = Math.hypot(dx, dz) || 0.1, d = Math.atan2(dx, dz); this.shake(0.2);
        for (const [w, c, y] of [[1.5, '#4a0a3c', 0.5], [0.8, '#e0218a', 0.55], [0.25, '#ffe3f4', 0.6]]) { const s = new T.Shape(); s.moveTo(0, 0); s.quadraticCurveTo(w, L * 0.5, 0, L); s.quadraticCurveTo(-w, L * 0.5, 0, 0); const g = new T.ShapeGeometry(s, 12); g.rotateX(PI / 2); const m = new T.Mesh(g, basic(c, 0.92, { side: T.DoubleSide })); m.position.set(e.ax, y, e.az); m.rotation.y = d; m.renderOrder = 3; this.addFx(m, 0.4, (k) => { m.scale.x = 1 - k; m.material.opacity = 0.92 * (1 - k * k); }); }
        for (let i = 0; i < 9; i++) this.puff(e.ax + dx * i / 8, 0.8, e.az + dz * i / 8, 3, { colors: ['#ff2d78', '#e0218a', '#ffb3d9'], shape: 'heart', speed: 2, up: 2, size: 0.15, life: 0.7 });
        if (A) { A.x = e.bx; A.z = e.bz; }
      } else if (e.type === 'blink') {
        const c = [u.def.color, u.def.dark, '#ffffff']; for (const [x, z] of [[e.ax, e.az], [e.bx, e.bz]]) { this.ring(x, z, 1.1, u.def.color, 0.35); this.puff(x, 0.8, z, 16, { colors: c, speed: 3.4, up: 2.5, g: 0, size: 0.2, life: 0.5 }); } if (A) { A.x = e.bx; A.z = e.bz; }
      } else if (e.type === 'jump') { this.ring(u.x, u.z, 1, '#ffffff', 0.35); this.puff(u.x, 0.1, u.z, 12, { color: '#fff3d8', speed: 3, up: 1.5, size: 0.2 }); if (A) A.punch = 1; }
      else if (e.type === 'landed') {
        if (A) A.punch = 1; const big = e.land === 'dunk'; this.ring(u.x, u.z, big ? u.def.sup.radius * 1.2 : 0.9, big ? '#ffd23f' : '#ffffff', 0.4); this.puff(u.x, 0.1, u.z, big ? 30 : 10, { colors: big ? ['#2fd0d0', '#ff8a2a', '#fff'] : ['#fff3d8'], speed: big ? 8 : 3, up: 2, size: 0.22 }); if (big) { this.disc(u.x, u.z, u.def.sup.radius, '#c9fff4', 0.35); this.shake(0.35); }
      } else if (e.type === 'gadget') {
        const g = e.g; if (!see(u)) return; mood('talk', 0.8); this.ring(u.x, u.z, 1.15, '#6dffb0', 0.4);
        this.pops.push({ id: u.id, n: g.name, t: -0.35, x: u.x, z: u.z, k: 0.72, label: true });
        if (g.kind === 'cheer' || g.kind === 'tea') { this.ring(u.x, u.z, g.r || 1.6, '#ff8fb0', 0.5); this.puff(u.x, 0.5, u.z, 20, { colors: ['#ff8fb0', '#ffd23f'], shape: 'heart', speed: 4, up: 4, size: 0.16, life: 0.8 }); }
        if (g.kind === 'flash') { this.disc(u.x, u.z, g.r, '#fffbd0', 0.4); this.ring(u.x, u.z, g.r * 1.1, '#ffd23f', 0.4); this.shake(0.12); }
        if (g.kind === 'stealth') this.puff(u.x, 0.7, u.z, 26, { colors: ['#4a0a3c', '#8f63ae', '#e0218a'], speed: 3, up: 2, g: -1, size: 0.34, life: 0.7 });
        if (g.kind === 'guard') this.ring(u.x, u.z, 1.8, '#ffcf3a', 0.4);
      } else if (e.type === 'guard') this.puff(u.x, 0.9, u.z, 12, { colors: ['#ffcf3a', '#fff'], speed: 3, up: 3 });
      else if (e.type === 'block') { if (see(u)) this.puff(u.x, 0.9, u.z, 5, { colors: ['#ffd76a', '#fff'], speed: 4 }); if (A) A.punch = 0.6; }
      else if (e.type === 'reflect') { this.ring(u.x, u.z, 1.3, '#ff7fd0', 0.25); this.puff(e.s.x, 0.8, e.s.z, 8, { colors: ['#ff7fd0', '#fff'], speed: 5 }); }
      else if (e.type === 'bounce') { e.s.k > 1 && this.puff(e.s.x, 0.6, e.s.z, 6, { colors: ['#ffd23f', '#fff'], speed: 3.5, size: 0.14 }); }
      else if (e.type === 'rooted') { this.ring(u.x, u.z, 0.9, '#ffcf3a', 0.4); }
      else if (e.type === 'trapped') { this.ring(e.x, e.z, 1.4, '#a06bff', 0.45); this.puff(e.x, 0.3, e.z, 18, { colors: ['#a06bff', '#ff5f9c'], speed: 3.5, up: 5 }); }
      else if (e.type === 'melt') this.puff(e.x, 0.4, e.z, 5, { colors: e.cell === 'I' ? ['#dff8ff', '#8fdcff'] : this.th.bush, speed: 2, up: 2 });
      else if (e.type === 'item') { this.ring(e.x, e.z, 1.2, '#ffffff', 0.5); }
      else if (e.type === 'took') { this.ring(u.x, u.z, 1.2, '#ffffff', 0.35); this.puff(u.x, 0.8, u.z, 14, { colors: ['#ffd23f', '#5fd6ff', '#fff'], speed: 3, up: 4 }); this.pops.push({ id: u.id, n: G.ITEMS[e.item.type].name, t: -0.2, x: u.x, z: u.z, k: 0.72, label: true }); }
      else if (e.type === 'kill') {
        if (see(u) || u.team === 0) { this.ring(u.x, u.z, 1.6, '#ffffff'); this.puff(u.x, 0.8, u.z, 26, { colors: [u.def.color, u.def.light, '#ffffff', '#ffa9c8'], speed: 5.5, up: 5, size: 0.2, life: 0.8, shape: 'petal' }); this.puff(u.x, 0.8, u.z, 8, { color: '#fff', speed: 3, up: 2, size: 0.32, life: 0.4 }); }
        const S = e.src && this.actors.get(e.src.id); if (S && !S.bear && e.src.hero) S.setMood(G.LOOK[e.src.hero].kill, 1.6);
        if (u.isPlayer) this.shake(0.3);
      } else if (e.type === 'petdeath') this.puff(u.x, 0.6, u.z, 22, { colors: ['#fff', '#ffe2b8', '#d99a5b'], speed: 4, up: 3, size: 0.2 });
      else if (e.type === 'respawn') { this.ring(u.x, u.z, 1.4, TEAM[u.team]); this.puff(u.x, 0.4, u.z, 12, { color: '#fff', up: 4, speed: 2 }); if (A) A.setMood('idle'); }
      else if (e.type === 'pickup') { this.puff(u.x, 1, u.z, 7, { color: '#ff5d86', shape: 'heart', speed: 2.4, up: 3, g: 3, size: 0.13, life: 0.6 }); }
      else if (e.type === 'heartspawn') { this.ring(G.W / 2, G.H / 2, 2.2, '#ff5d86', 0.6); this.puff(G.W / 2, 0.3, G.H / 2, 12, { colors: ['#ff5d86', '#ffd0dc'], speed: 3, up: 5 }); }
      else if (e.type === 'break') { this.puff(e.x, 0.5, e.z, 7, { colors: e.cell === 'B' ? this.th.bush : e.cell === 'I' ? ['#dff8ff', '#8fdcff'] : e.cell === 'K' ? ['#e8a457', '#a8622c'] : this.th.wall, speed: 5, up: 5, g: 14, size: 0.22, life: 0.7 }); }
      else if (e.type === 'charged' && u.isPlayer) this.puff(u.x, 0.4, u.z, 16, { color: '#ffd23f', speed: 2, up: 5, g: 3 });
      else if (e.type === 'bite' && see(u)) this.puff(u.x + Math.sin(u.dir) * 0.7, 0.8, u.z + Math.cos(u.dir) * 0.7, 5, { color: '#ffe2b8', speed: 3 });
      else if (e.type === 'frozen') this.puff(u.x, 0.8, u.z, 8, { color: '#dff8ff', speed: 2 });
    }
    // четыре уголка под соперницей, в которую полетит атака
    lockOn(u, dt) {
      if (!this.lock) {
        this.lock = new T.Group();
        for (let i = 0; i < 4; i++) { const g = new T.RingGeometry(0.62, 0.78, 10, 1, (i * PI) / 2 + 0.35, PI / 2 - 0.7); g.rotateX(-PI / 2); const q = new T.Mesh(g, basic('#ffffff', 0.95)); q.renderOrder = 2; this.lock.add(q); }
        this.scene.add(this.lock);
      }
      const a = u && this.actors.get(u.id); this.lock.visible = !!(a && a.seen);
      if (this.lock.visible) { this.lock.position.set(a.x, 0.06, a.z); this.lock.rotation.y += dt * 1.6; this.lock.scale.setScalar(1.05 + Math.sin(this.m.t * 7) * 0.05); }
    }
    say(u, text, loud) {
      this.bubbles = this.bubbles.filter((b) => b.id !== u.id);
      this.bubbles.push({ id: u.id, text, t: 0, dur: 1.5 + text.length * 0.035, loud, dead: u.dead, x: u.x, z: u.z });
      if (this.bubbles.length > 2) this.bubbles.shift();
    }

    // ---------- кадр ----------
    resize(w, h) { this.w = w; this.h = h; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    ground(px, py) { // точка на земле под курсором
      const v = V((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1, 0.5).unproject(this.cam).sub(this.cam.position), k = (0.5 - this.cam.position.y) / v.y;
      return { x: this.cam.position.x + v.x * k, z: this.cam.position.z + v.z * k };
    }
    frame(alpha, dt) {
      let p = this.m.player; if (p.dead && this.m.mode === 'knockout') p = this.m.units.find((u) => u.team === 0 && u.kind === 'hero' && !u.dead) || p; this.syncUnits(alpha, dt); this.syncThings(alpha, dt); this.syncCells(); this.syncMode(dt);
      this.fx = this.fx.filter((f) => { f.t += dt; const k = f.t / f.dur; if (k >= 1) { this.scene.remove(f.mesh); return false; } f.fn(k, f.mesh); return true; });
      // камера: в альбомной видно ~17 клеток по высоте, в портретной ~11 по ширине
      const a = this.w / this.h, tan = Math.tan(15 * PI / 180), dist = Math.max(this.h < 480 ? 20.5 : 22, Math.min(36, 11.6 / (2 * tan * a))) * this.zoom;
      const vis = tan * dist * a, me = this.actors.get(p.id);
      // камера чуть смотрит туда, куда бежишь или целишься
      const L = this.look, q = this.aim.visible && this.aimV ? this.aimV : { x: p.vx * 0.28, z: p.vz * 0.28 }, lk = Math.min(1, dt * 3); L.x += (q.x - L.x) * lk; L.z += (q.z - L.z) * lk; const mx = me.x + L.x, mz = me.z + L.z;
      const tx = vis * 2 > G.W + 5 ? G.W / 2 + (mx - G.W / 2) * 0.25 : clamp(mx, vis - 2.2, G.W - vis + 2.2), tz = clamp(mz - (a < 1 ? 0 : 0.8), 6, G.H - (a < 1 ? 3.2 : 5)) + (a < 1 ? 1.6 : 0);
      const k = Math.min(1, dt * 7); this.focus.x += (tx - this.focus.x) * k; this.focus.z += (tz - this.focus.z) * k;
      this.shakeK *= Math.exp(-7 * dt); const sh = this.shakeK, jx = rnd(-sh, sh), jz = rnd(-sh, sh), pitch = 57 * PI / 180;
      this.cam.position.set(this.focus.x + jx, Math.sin(pitch) * dist, this.focus.z + Math.cos(pitch) * dist + jz); this.cam.lookAt(this.focus.x + jx, 0, this.focus.z + jz); this.cam.updateMatrixWorld();
      this.sun.position.set(this.focus.x - 6, 15, this.focus.z + 6); this.sun.target.position.copy(this.focus);
      this.stepParticles(dt);
      this.r.render(this.scene, this.cam);
    }

    // подписи: здоровье, урон, реплики — обычный 2D-холст поверх
    overlay(g, dt) {
      const m = this.m, U = clamp(Math.min(this.w, this.h) / 620, 0.72, 1.25), v = V(0, 0, 0);
      const at = (x, y, z) => { v.set(x, y, z).project(this.cam); return [(v.x * 0.5 + 0.5) * this.w, (-v.y * 0.5 + 0.5) * this.h]; };
      const text = (s, x, y, size, fill, font = 'Dela Gothic One') => { g.font = `${size}px "${font}", "M PLUS Rounded 1c", sans-serif`; g.lineWidth = Math.max(3, size * 0.28); g.strokeStyle = '#2b1230'; g.strokeText(s, x, y); g.fillStyle = fill; g.fillText(s, x, y); };
      this.empty = Math.max(0, (this.empty || 0) - dt); g.clearRect(0, 0, this.w, this.h); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      const order = m.units.filter((u) => { const a = this.actors.get(u.id); return a && a.seen; }).sort((a, b) => a.z - b.z);
      for (const u of order) {
        const a = this.actors.get(u.id), [x, y] = at(a.x, (u.kind === 'bear' ? 1.75 : 1.98) + (u.hero === 'kuro' || u.hero === 'reika' ? 0.22 : 0) + (a.y || 0), a.z), w = (u.isPlayer ? 66 : 58) * U, h = 10 * U, c = u.isPlayer ? '#4be07d' : u.team ? '#ff4662' : '#3fb1ff';
        g.fillStyle = '#2b1230'; g.beginPath(); g.roundRect(x - w / 2 - 2.5, y - h / 2 - 2.5, w + 5, h + 5, 6); g.fill();
        a.hpShow = a.hpShow === undefined ? u.hp : a.hpShow + (u.hp - a.hpShow) * Math.min(1, dt * 8);
        g.fillStyle = '#ffffff'; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w * clamp(a.hpShow / u.max, 0, 1), h, 3.5); g.fill();
        g.fillStyle = c; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w * clamp(u.hp / u.max, 0, 1), h, 3.5); g.fill();
        if (u.armor > 0) { g.fillStyle = '#ffd23f'; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w * clamp(u.armor / u.max, 0, 1), h * 0.45, 3); g.fill(); }
        text(String(Math.ceil(u.hp)), x, y - 0.5, 10.5 * U, '#fff');
        if (u.isPlayer) for (let i = 0; i < 3; i++) { const q = (w - 6) / 3, x0 = x - w / 2 + i * (q + 3), k = clamp(u.ammo - i, 0, 1); g.fillStyle = this.empty > 0 ? '#ff2f4e' : '#2b1230'; g.beginPath(); g.roundRect(x0 - 1.5, y + h / 2 + 3, q + 3, 7 * U, 3); g.fill(); g.fillStyle = k >= 1 ? '#ffb02e' : '#a87a4a'; if (k > 0) { g.beginPath(); g.roundRect(x0, y + h / 2 + 4.5, q * k, 7 * U - 3, 2); g.fill(); } }
        if (u.kind === 'hero') { text(u.isPlayer ? 'Ты' : u.def.name, x, y - 15 * U, 12 * U, c); }
        if (u.hearts > 0) { const hx = x, hy = y - 36 * U, r = 13 * U; G.heartPath(g, hx, hy, r + 3.5); g.fillStyle = '#2b1230'; g.fill(); G.heartPath(g, hx, hy, r); g.fillStyle = '#ff3d72'; g.fill(); text(String(u.hearts), hx, hy - 1, 14 * U, '#fff'); }
      }
      this.pops = this.pops.filter((p) => (p.t += dt) < 0.85);
      for (const p of this.pops) { const [x, y] = at(p.x, 1.6 + p.t * 1.3, p.z); g.globalAlpha = p.t > 0.55 ? (0.85 - p.t) / 0.3 : 1; if (p.label) { text(p.n, x, y - 26 * U, 17 * U, '#8dffc4'); continue; } text((p.heal ? '+' : '') + p.n, x + ((p.id % 3) - 1) * 16, y, (p.heal ? 15 : 19) * p.k * U * (p.t < 0.1 ? 1.3 - p.t * 3 : 1), p.heal ? '#7dff9e' : p.crit ? '#ffd23f' : p.bad ? '#ff8f9d' : '#fff'); } g.globalAlpha = 1;
      // стрелки по краям: кто несёт много сердец и где подруги, если их не видно
      for (const u of m.units) {
        if (u.kind !== 'hero' || u.dead || u.isPlayer) continue; const foe = u.team === 1; if (foe && !(u.hearts >= 3)) continue;
        const a = this.actors.get(u.id); if (!a) continue; const [x, y] = at(a.x, 0.6, a.z), M = 30 * U; if (x > 0 && x < this.w && y > 0 && y < this.h) continue;
        const X = clamp(x, M, this.w - M), Y = clamp(y, 84 * U, this.h - M), q = Math.atan2(y - Y, x - X); g.save(); g.translate(X, Y); g.rotate(q); g.fillStyle = foe ? '#ff4662' : '#3fb1ff'; g.strokeStyle = '#2b1230'; g.lineWidth = 5; g.beginPath(); g.moveTo(15 * U, 0); g.lineTo(-8 * U, 11 * U); g.lineTo(-3 * U, 0); g.lineTo(-8 * U, -11 * U); g.closePath(); g.stroke(); g.fill(); g.restore(); if (foe) text(String(u.hearts), X - Math.cos(q) * 20 * U, Y - Math.sin(q) * 20 * U, 14 * U, '#ff8fb0');
      }
      this.bubbles = this.bubbles.filter((b) => (b.t += dt) < b.dur);
      const placed = [];
      for (const b of this.bubbles) {
        const a = this.actors.get(b.id), u = m.units.find((q) => q.id === b.id); if (!a || (u && !u.dead && !a.seen)) continue;
        if (!u || !u.dead) { b.x = a.x; b.z = a.z; }
        let [x, y] = at(b.x, 1.98, b.z); y -= (u && u.hearts > 0 ? 62 : 40) * U;
        for (const q of placed) if (Math.abs(q[0] - x) < 130 * U && Math.abs(q[1] - y) < 36 * U) y = q[1] - 40 * U;
        placed.push([x, y]);
        const pop = Math.min(1, b.t / 0.12), fs = (b.loud ? 17 : 14) * U; g.font = `800 ${fs}px "M PLUS Rounded 1c", sans-serif`; const w = g.measureText(b.text).width + 22 * U, h = fs * 1.9;
        x = clamp(x, w / 2 + 6, this.w - w / 2 - 6); y = Math.max(y, 70 * U);
        g.save(); g.translate(x, y); g.scale(pop, pop); g.beginPath();
        if (b.loud) { const n = 22; for (let i = 0; i <= n; i++) { const q = i / n * TAU, k = i % 2 ? 1.25 : 0.98; g.lineTo(Math.cos(q) * w * 0.58 * k, -h / 2 + Math.sin(q) * h * 0.72 * k); } } else { g.roundRect(-w / 2, -h, w, h, h / 2.2); g.moveTo(-7, -2); g.lineTo(0, 11 * U); g.lineTo(9, -2); }
        g.lineWidth = 6; g.strokeStyle = '#2b1230'; g.stroke(); g.fillStyle = b.loud ? '#ffe14d' : '#fff'; g.fill(); g.fillStyle = '#2b1230'; g.fillText(b.text, 0, -h / 2 + 1); g.restore();
      }
    }
    dispose() {
      this.scene.traverse((o) => { if (o.isInstancedMesh) o.dispose(); if (o.material && o.material.map && o.material.map.image && o.material.map.image.width > 900) o.material.map.dispose(); });
    }
  }

  // ---------- сцена для меню, портретов и победы ----------
  class Stage {
    constructor(renderer) {
      this.r = renderer; this.scene = new T.Scene(); G.lights(this.scene, null); this.cam = new T.PerspectiveCamera(24, 1, 0.1, 50); this.cache = {};
      const p = new G.Part().add(new T.CylinderGeometry(0.95, 1.05, 0.2, 48), '#fffaf0', { p: [0, -0.1, 0] }); this.base = new T.Mesh(p.build(), G.toon({ vertexColors: true })); this.base.add(new T.Mesh(this.base.geometry, G.outlineMat(0.022)));
      this.rim = new T.Mesh(new T.RingGeometry(0.66, 0.8, 48), new T.MeshBasicMaterial()); this.rim.rotation.x = -PI / 2; this.rim.position.y = 0.006; this.scene.add(this.base, this.rim); this.spin = 0; this.ol = G.outlineMat(0.012);
    }
    hero(id) {
      if (!this.cache[id]) { const a = new G.Actor(id, { outline: this.ol }); a.pose = G.SHOWPOSE[id]; a.root.visible = false; this.scene.add(a.root); this.cache[id] = a; for (let i = 0; i < 60; i++) a.animate(1 / 60); }
      return this.cache[id];
    }
    show(id) { for (const k in this.cache) this.cache[k].root.visible = false; this.a = this.hero(id); this.a.root.visible = true; this.a.hop = 0; this.jump = 0.35; this.spin = 0; this.rim.material.color.set(G.HEROES[id].color); }
    portrait(id, mood, size, cam) {
      this.show(id); this.a.setMood(mood); this.a.root.rotation.y = cam.turn || 0; this.base.visible = this.rim.visible = false; this.r.setPixelRatio(1); this.r.setSize(size, size, false); this.r.setViewport(0, 0, size, size);
      this.cam.aspect = 1; this.cam.position.set(0, cam.y, cam.d); this.cam.lookAt(0, cam.y - 0.02, 0); this.cam.updateProjectionMatrix(); this.r.render(this.scene, this.cam);
      const url = this.r.domElement.toDataURL('image/png'); this.a.setMood('idle'); this.base.visible = this.rim.visible = true; return url;
    }
    render(dt, rect, H) {
      if (!this.a || rect.width < 4) return; const a = this.a;
      this.jump = Math.max(0, this.jump - dt); a.hop = Math.sin((this.jump / 0.35) * PI) * 0.16; a.animate(dt); a.root.rotation.y += (this.spin - a.root.rotation.y) * Math.min(1, dt * 10);
      const r = this.r, asp = rect.width / rect.height, need = Math.max(2.45, 2.3 / asp); this.cam.aspect = asp; this.cam.position.set(0, 1.25, need / (2 * Math.tan(12 * PI / 180)) + 0.6); this.cam.lookAt(0, 0.83, 0); this.cam.updateProjectionMatrix();
      r.setViewport(rect.left, H - rect.bottom, rect.width, rect.height); r.setScissor(rect.left, H - rect.bottom, rect.width, rect.height); r.setScissorTest(true); r.render(this.scene, this.cam); r.setScissorTest(false);
    }
  }
  G.World = World; G.Stage = Stage; G.TEAM = TEAM;
})(window.G);
