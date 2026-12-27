// Чиби-героини из кода: лица рисуются на холсте, волосы собираются из прядей, контур — вывернутая оболочка.
(function (G) {
  'use strict';
  const T = THREE, PI = Math.PI;
  T.ColorManagement.enabled = false; // цвета ровно такие, как заданы
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const INK = 0x2b1230, SKIN = '#ffe3d0', SKIN2 = '#ffc9b3';

  const ramp = new T.DataTexture(new Uint8Array([165, 225, 255, 255]), 4, 1, T.RedFormat);
  ramp.minFilter = ramp.magFilter = T.NearestFilter; ramp.needsUpdate = true;
  G.toon = (o) => new T.MeshToonMaterial(Object.assign({ gradientMap: ramp }, o));

  G.outlineMat = (w, color = INK) => {
    const m = new T.MeshBasicMaterial({ color, side: T.BackSide });
    m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${w.toFixed(4)};`); };
    m.customProgramCacheKey = () => 'ol' + w;
    return m;
  };

  // ---------- сборка геометрии с цветом в вершинах ----------
  class Part {
    constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
    add(geo, color, o = {}) {
      geo = geo.clone();
      const m = new T.Matrix4().compose(V(...(o.p || [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...(o.r || [0, 0, 0]))),
        typeof o.s === 'number' ? V(o.s, o.s, o.s) : V(...(o.s || [1, 1, 1])));
      geo.applyMatrix4(m);
      const P = geo.attributes.position, N = geo.attributes.normal, base = this.p.length / 3, c = new T.Color(), v = V(0, 0, 0);
      for (let k = 0; k < P.count; k++) {
        v.fromBufferAttribute(P, k);
        this.p.push(v.x, v.y, v.z); this.n.push(N.getX(k), N.getY(k), N.getZ(k));
        c.set(typeof color === 'function' ? color(v) : color); this.c.push(c.r, c.g, c.b);
      }
      const I = geo.index;
      if (I) for (let k = 0; k < I.count; k++) this.i.push(base + I.getX(k));
      else for (let k = 0; k < P.count; k++) this.i.push(base + k);
      return this;
    }
    build() {
      const g = new T.BufferGeometry();
      g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3));
      g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3));
      g.setAttribute('color', new T.Float32BufferAttribute(this.c, 3));
      g.setIndex(this.i);
      return g;
    }
  }
  G.Part = Part;

  const ball = (r, w = 18, h = 14) => new T.SphereGeometry(r, w, h);
  const cyl = (a, b, h, n = 14) => new T.CylinderGeometry(a, b, h, n);
  const box = (x, y, z) => new T.BoxGeometry(x, y, z);
  const lathe = (pts, n = 28) => new T.LatheGeometry(pts.map(([r, y]) => new T.Vector2(r, y)), n);

  // Прядь: изогнутый сужающийся жгут. c — точка, «от» которой прядь развёрнута плоской стороной
  function lock(pts, w, { flat = 0.5, c = V(0, 0, 0), start = 0.75, seg = 12, tip = 0, bulge = 0.35 } = {}) {
    const curve = new T.CatmullRomCurve3(pts.map((p) => (p.isVector3 ? p : V(...p))));
    const n = 8, pos = [], idx = [], P = V(0, 0, 0), t = V(0, 0, 0), o = V(0, 0, 0), s = V(0, 0, 0);
    for (let i = 0; i <= seg; i++) {
      const k = i / seg;
      curve.getPoint(k, P); curve.getTangent(k, t);
      o.copy(P).sub(c); o.addScaledVector(t, -o.dot(t));
      if (o.lengthSq() < 1e-6) o.set(0, 0, 1);
      o.normalize(); s.crossVectors(t, o).normalize();
      let r = k < bulge ? start + (1 - start) * Math.sin((k / bulge) * PI / 2) : tip + (1 - tip) * Math.pow(Math.cos(((k - bulge) / (1 - bulge)) * PI / 2), 0.8);
      r = Math.max(r, 0.02) * w;
      for (let j = 0; j < n; j++) {
        const a = (j / n) * PI * 2, x = Math.cos(a) * r, y = Math.sin(a) * r * flat;
        pos.push(P.x + s.x * x + o.x * y, P.y + s.y * x + o.y * y, P.z + s.z * x + o.z * y);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + (j + 1) % n;
      idx.push(a, b, a + n, b, b + n, a + n);
    }
    // крышки
    for (const e of [0, seg]) {
      const q = pos.length / 3; curve.getPoint(e / seg, P); pos.push(P.x, P.y, P.z);
      for (let j = 0; j < n; j++) { const a = e * n + j, b = e * n + (j + 1) % n; e ? idx.push(q, a, b) : idx.push(q, b, a); }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    // грани наружу: проверяем знак объёма
    let vol = 0; const A = V(0, 0, 0), B = V(0, 0, 0), C = V(0, 0, 0);
    for (let i = 0; i < idx.length; i += 3) { A.fromArray(pos, idx[i] * 3); B.fromArray(pos, idx[i + 1] * 3); C.fromArray(pos, idx[i + 2] * 3); vol += A.dot(B.cross(C)); }
    if (vol < 0) { for (let i = 0; i < idx.length; i += 3) { const q = idx[i]; idx[i] = idx[i + 1]; idx[i + 1] = q; } g.setIndex(idx); }
    g.computeVertexNormals();
    return g;
  }

  // ---------- голова ----------
  const HR = 0.4;
  function chin(g) { // сужаем низ сферы к подбородку
    const P = g.attributes.position;
    for (let i = 0; i < P.count; i++) {
      let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
      const t = Math.max(0, -y / HR);
      x *= 1.02 - 0.3 * t * t; z *= 0.96 - 0.1 * t; y *= y < 0 ? 0.9 : 0.97;
      if (z > 0) y -= 0.03 * t * z / HR;
      P.setXYZ(i, x, y, z);
    }
    g.computeVertexNormals();
    return g;
  }
  // точка на голове: азимут и высота в градусах, k — множитель радиуса
  const hp = (az, el, k = 1.08) => {
    const a = az * PI / 180, e = el * PI / 180, r = HR * k;
    return V(Math.sin(a) * Math.cos(e) * r, Math.sin(e) * r * 0.97, Math.cos(a) * Math.cos(e) * r);
  };

  const FW = 640, FH = 448, PX = FW / 1.96;
  const TH0 = PI / 2 - 0.62, THL = FH / PX;
  function facePatch() {
    return chin(new T.SphereGeometry(HR * 1.008, 40, 30, PI / 2 - 0.98, 1.96, TH0, THL));
  }

  // ---------- лица ----------
  function drawFace(id, mood) {
    const st = LOOK[id], cv = document.createElement('canvas'); cv.width = FW; cv.height = FH;
    const g = cv.getContext('2d');
    const X = (az) => FW / 2 + az * PX, Y = (el) => (0.62 - el) * PX;
    const ink = st.lash;
    g.lineCap = g.lineJoin = 'round';

    const blush = (a) => {
      for (const s of [-1, 1]) {
        const x = X(0.6 * s), y = Y(-0.33), q = g.createRadialGradient(x, y, 4, x, y, 58);
        q.addColorStop(0, `rgba(255,95,110,${a})`); q.addColorStop(1, 'rgba(255,95,110,0)');
        g.save(); g.translate(x, y); g.scale(1, 0.6); g.translate(-x, -y); g.fillStyle = q; g.fillRect(x - 70, y - 70, 140, 140); g.restore();
        if (a > 0.6) { g.strokeStyle = 'rgba(225,50,80,.75)'; g.lineWidth = 5; for (let i = -1; i < 2; i++) { g.beginPath(); g.moveTo(x + i * 19 + 5, y - 11); g.lineTo(x + i * 19 - 5, y + 11); g.stroke(); } }
      }
    };
    const brow = (tilt, h = 0) => {
      g.strokeStyle = st.brow; g.lineWidth = 9;
      for (const s of [-1, 1]) {
        const x = X(0.42 * s), y = Y(0.37 + h);
        g.beginPath(); g.moveTo(x - s * 44, y + tilt * 24); g.quadraticCurveTo(x, y - 12, x + s * 46, y - tilt * 16 + 4); g.stroke();
      }
    };
    const eye = (s, o = {}) => {
      const cx = X(0.42 * s), cy = Y(-0.06), w = 58, h = (o.h || 1) * 74, lid = o.lid || 0;
      const sl = st.slant * s; // наклон внешнего уголка
      g.save(); g.translate(cx, cy); g.scale(1.14, 1.14);
      const shape = () => {
        g.beginPath();
        g.moveTo(-w * s, -h * 0.28 + lid * h * 0.5);
        g.bezierCurveTo(-w * 0.75 * s, -h * 1.05 + lid * h, w * 0.55 * s, -h * 1.1 + lid * h, w * 1.02 * s, -h * 0.3 - sl * s * 16 + lid * h * 0.5);
        g.bezierCurveTo(w * 1.02 * s, h * 0.45, w * 0.6 * s, h * 0.93, 0, h * 0.95);
        g.bezierCurveTo(-w * 0.65 * s, h * 0.93, -w * 0.98 * s, h * 0.4, -w * s, -h * 0.28 + lid * h * 0.5);
        g.closePath();
      };
      shape(); g.fillStyle = '#fff'; g.fill(); g.save(); shape(); g.clip();
      g.fillStyle = 'rgba(120,80,140,.22)'; g.fillRect(-w * 1.2, -h * 1.1 + lid * h * 0.8, w * 2.4, h * 0.45);
      // радужка
      const iw = 46 * (o.iris || 1), ih = 66 * (o.iris || 1) * (o.h || 1), ix = -4 * s + (o.look || 0), iy = 4;
      const q = g.createLinearGradient(0, iy - ih, 0, iy + ih);
      q.addColorStop(0, st.eye[0]); q.addColorStop(0.5, st.eye[1]); q.addColorStop(1, st.eye[2]);
      g.beginPath(); g.ellipse(ix, iy, iw, ih, 0, 0, 7); g.fillStyle = q; g.fill(); g.lineWidth = 6; g.strokeStyle = st.eye[0]; g.stroke();
      if (o.crazy) { // пустой взгляд с кольцами
        g.strokeStyle = 'rgba(255,190,230,.75)'; g.lineWidth = 4;
        for (const k of [0.68, 0.38]) { g.beginPath(); g.ellipse(ix, iy, iw * k, ih * k, 0, 0, 7); g.stroke(); }
        g.fillStyle = '#ff7ac0'; g.beginPath(); g.ellipse(ix, iy, 5, 8, 0, 0, 7); g.fill();
      } else if (o.heart) {
        heartPath(g, ix, iy + 4, 30); g.fillStyle = '#fff'; g.fill(); heartPath(g, ix, iy + 4, 23); g.fillStyle = '#ff2d78'; g.fill();
      } else {
        g.fillStyle = st.eye[0]; g.beginPath(); g.ellipse(ix, iy - 2, iw * 0.42, ih * 0.44, 0, 0, 7); g.fill();
        g.fillStyle = 'rgba(255,255,255,.45)'; g.beginPath(); g.ellipse(ix, iy + ih * 0.62, iw * 0.55, ih * 0.22, 0, 0, 7); g.fill();
      }
      g.fillStyle = '#fff';
      const sh = o.dull ? 0.6 : 1;
      g.beginPath(); g.ellipse(ix - 17, iy - ih * 0.42 + lid * 28, 16 * sh, 20 * sh, -0.3, 0, 7); g.fill();
      if (!o.dull) { g.beginPath(); g.arc(ix + 19, iy + ih * 0.36, 8, 0, 7); g.fill(); }
      if (o.wet) { g.fillStyle = 'rgba(190,235,255,.9)'; g.beginPath(); g.ellipse(0, h * 0.82, w * 0.7, 13, 0, 0, 7); g.fill(); }
      g.restore();
      // ресницы
      g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 15;
      g.beginPath(); g.moveTo(-w * 1.02 * s, -h * 0.24 + lid * h * 0.5);
      g.bezierCurveTo(-w * 0.75 * s, -h * 1.05 + lid * h, w * 0.55 * s, -h * 1.12 + lid * h, w * 1.05 * s, -h * 0.32 - sl * s * 16 + lid * h * 0.5); g.stroke();
      g.beginPath(); g.moveTo(w * 0.8 * s, -h * 0.62 - sl * s * 10 + lid * h * 0.7); g.lineTo(w * 1.42 * s, -h * 0.5 - sl * s * 30 + lid * h * 0.5); g.lineTo(w * 1.02 * s, -h * 0.05 + lid * h * 0.3); g.fill();
      g.lineWidth = 5; g.beginPath(); g.moveTo(-w * 0.4 * s, h * 0.97); g.quadraticCurveTo(w * 0.35 * s, h * 1.0, w * 0.82 * s, h * 0.62); g.stroke();
      g.restore();
    };
    const arc = (s, up) => { // закрытые глаза дугой
      const x = X(0.42 * s), y = Y(-0.08); g.strokeStyle = ink; g.lineWidth = 14;
      g.beginPath(); g.moveTo(x - 54, y + up * 18); g.quadraticCurveTo(x, y - up * 46, x + 54, y + up * 18); g.stroke();
    };
    const mouth = (k) => {
      const x = X(0), y = Y(-0.5);
      g.strokeStyle = '#8c2f3f'; g.lineWidth = 7;
      const open = (w, h) => {
        g.beginPath(); g.moveTo(x - w, y - 6); g.quadraticCurveTo(x, y + 4, x + w, y - 6); g.quadraticCurveTo(x + w * 0.8, y + h, x, y + h); g.quadraticCurveTo(x - w * 0.8, y + h, x - w, y - 6);
        g.closePath(); g.fillStyle = '#9b2242'; g.fill(); g.save(); g.clip(); g.fillStyle = '#ff8fa0'; g.beginPath(); g.ellipse(x, y + h, w * 0.7, h * 0.5, 0, 0, 7); g.fill(); g.restore(); g.stroke();
      };
      if (k === 'open') open(38, 44);
      else if (k === 'big') open(50, 56);
      else if (k === 'grin') { open(56, 46); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - 46, y - 1); g.quadraticCurveTo(x, y + 8, x + 46, y - 1); g.lineTo(x + 40, y + 13); g.quadraticCurveTo(x, y + 21, x - 40, y + 13); g.fill(); }
      else if (k === 'wave') { g.beginPath(); g.moveTo(x - 34, y + 4); g.bezierCurveTo(x - 20, y - 14, x - 10, y + 18, x + 2, y + 2); g.bezierCurveTo(x + 14, y - 14, x + 22, y + 16, x + 34, y); g.stroke(); }
      else if (k === 'frown') { g.beginPath(); g.moveTo(x - 28, y + 12); g.quadraticCurveTo(x, y - 12, x + 28, y + 12); g.stroke(); }
      else if (k === 'cat') { g.beginPath(); g.moveTo(x - 32, y - 5); g.quadraticCurveTo(x - 16, y + 17, x, y); g.quadraticCurveTo(x + 16, y + 17, x + 32, y - 5); g.stroke(); }
      else if (k === 'line') { g.beginPath(); g.moveTo(x - 16, y + 2); g.lineTo(x + 16, y + 2); g.stroke(); }
      else if (k === 'o') { g.beginPath(); g.ellipse(x, y + 8, 13, 16, 0, 0, 7); g.fillStyle = '#9b2242'; g.fill(); g.stroke(); }
      else { g.beginPath(); g.moveTo(x - 26, y - 2); g.quadraticCurveTo(x, y + 18, x + 26, y - 2); g.stroke(); }
      if (st.fang && (k === 'open' || k === 'big' || k === 'frown')) { g.fillStyle = '#fff'; g.beginPath(); const a = k === 'frown' ? 8 : 24, b = k === 'frown' ? 2 : 0; g.moveTo(x + a, y + b - 3); g.lineTo(x + a + 13, y + b); g.lineTo(x + a + 7, y + b + 17); g.fill(); }
    };
    const both = (o) => { eye(-1, o); eye(1, o); };

    g.fillStyle = 'rgba(214,110,100,.7)'; g.beginPath(); g.ellipse(X(0), Y(-0.28), 6, 4, 0, 0, 7); g.fill();
    const m = mood === 'idle' ? st.idle : mood;
    blush(m === 'shy' ? 0.95 : st.blush);
    if (m === 'angry') { both({ lid: 0.12 }); brow(1); mouth('open'); }
    else if (m === 'pout') { both({ lid: 0.1, look: 14 }); brow(0.7); mouth('frown'); }
    else if (m === 'joy') { arc(-1, 1); arc(1, 1); brow(-0.2, 0.04); mouth('big'); }
    else if (m === 'smile') { both(); brow(-0.1, 0.03); mouth('open'); }
    else if (m === 'sweet') { both(); brow(-0.3, 0.02); mouth('smile'); }
    else if (m === 'shy') { both({ look: -14, wet: 1 }); brow(-0.8, 0.03); mouth('wave'); }
    else if (m === 'timid') { both({ look: 10 }); brow(-0.8, 0.02); mouth('o'); }
    else if (m === 'crazy') { both({ crazy: 1, dull: 1, iris: 0.86 }); brow(-0.35, 0.05); mouth('grin'); }
    else if (m === 'love') { both({ heart: 1, iris: 1.06, dull: 1 }); brow(-0.3, 0.04); mouth('open'); }
    else if (m === 'calm') { both({ lid: 0.34 }); brow(0.05, -0.04); mouth('line'); }
    else if (m === 'soft') { arc(-1, -0.8); arc(1, -0.8); brow(-0.2); mouth('smile'); }
    else if (m === 'proud') { both({ lid: 0.26 }); brow(0.25, 0.04); mouth('cat'); }
    else if (m === 'laugh') { arc(-1, 1); arc(1, 1); brow(0.5, 0.05); mouth('big'); }
    else if (m === 'smug') { both({ lid: 0.2 }); brow(0.6, 0.02); mouth('grin'); }
    else if (m === 'spark') { both({ iris: 1.1 }); brow(0.35, 0.04); mouth('big'); }
    else if (m === 'hurt') {
      g.strokeStyle = ink; g.lineWidth = 14;
      for (const s of [-1, 1]) { const x = X(0.42 * s), y = Y(-0.08); g.beginPath(); g.moveTo(x + s * 44, y - 36); g.lineTo(x - s * 34, y); g.lineTo(x + s * 44, y + 36); g.stroke(); }
      brow(-0.7); mouth('wave');
    }
    if (st.patch) { // повязка с печатью
      const x = X(0.42), y = Y(-0.05);
      g.strokeStyle = '#1c1030'; g.lineWidth = 13; g.beginPath(); g.moveTo(x - 60, y - 40); g.lineTo(X(-0.9), Y(0.6)); g.moveTo(x + 60, y - 30); g.lineTo(X(1), Y(0.2)); g.stroke();
      g.fillStyle = '#1c1030'; g.beginPath(); g.moveTo(x - 82, y - 62); g.quadraticCurveTo(x, y - 92, x + 80, y - 56); g.quadraticCurveTo(x + 78, y + 66, x, y + 92); g.quadraticCurveTo(x - 82, y + 62, x - 82, y - 62); g.fill();
      g.strokeStyle = '#a97bff'; g.lineWidth = 6; g.beginPath(); for (let i = 0; i <= 5; i++) { const a = -PI / 2 + i * PI * 0.8; g.lineTo(x + Math.cos(a) * 42, y + Math.sin(a) * 42); } g.stroke(); g.beginPath(); g.arc(x, y, 50, 0, 7); g.stroke();
    }
    const tex = new T.CanvasTexture(cv); tex.anisotropy = 4; tex.generateMipmaps = true;
    return tex;
  }
  function heartPath(g, x, y, r) {
    g.beginPath(); g.moveTo(x, y + r); g.bezierCurveTo(x - r * 1.7, y - r * 0.1, x - r * 0.8, y - r * 1.35, x, y - r * 0.4);
    g.bezierCurveTo(x + r * 0.8, y - r * 1.35, x + r * 1.7, y - r * 0.1, x, y + r); g.closePath();
  }
  G.heartPath = heartPath;
  G.heartGeo = (s = 1, d = 0.35) => {
    const h = new T.Shape(); h.moveTo(0, -1); h.bezierCurveTo(-1.7, 0.1, -0.8, 1.35, 0, 0.45); h.bezierCurveTo(0.8, 1.35, 1.7, 0.1, 0, -1);
    const g = new T.ExtrudeGeometry(h, { depth: d, bevelEnabled: true, bevelSize: 0.16, bevelThickness: 0.16, bevelSegments: 3, curveSegments: 12 });
    g.translate(0, 0, -d / 2); g.scale(s, s, s);
    return g;
  };

  // ---------- внешность ----------
  const LOOK = {
    akane: { hair: ['#f0263c', '#a80f38', '#ff8a7a'], lash: '#4a0a1c', brow: '#a3152a', eye: ['#7a1206', '#f0641e', '#ffd45e'], slant: 1, blush: 0.5, idle: 'pout', fang: true,
      win: 'shy', kill: 'angry', attack: 'angry', talk: 'angry', heal: 'shy' },
    himari: { hair: ['#ffc23a', '#f08a1c', '#fff0a0'], lash: '#5a2a0a', brow: '#c47514', eye: ['#0c5c3a', '#33b45a', '#d5f77a'], slant: -0.6, blush: 0.5, idle: 'smile',
      win: 'joy', kill: 'joy', attack: 'smile', talk: 'joy', heal: 'joy' },
    ayame: { hair: ['#3b2150', '#7d1d68', '#8f63ae'], lash: '#1d0a26', brow: '#2c1238', eye: ['#5a0438', '#e0218a', '#ffa3d6'], slant: 0.5, blush: 0.55, idle: 'sweet',
      win: 'love', kill: 'crazy', attack: 'crazy', talk: 'love', heal: 'love', low: 'crazy' },
    yuki: { hair: ['#cfe4fa', '#86b4ea', '#ffffff'], lash: '#1b2c57', brow: '#7a9ccc', eye: ['#0f2f6e', '#3a8ff0', '#b8f0ff'], slant: 0.4, blush: 0.22, idle: 'calm',
      win: 'soft', kill: 'calm', attack: 'calm', talk: 'calm', heal: 'shy' },
    midori: { hair: ['#62cf95', '#22936c', '#c8f7cf'], lash: '#0c3a30', brow: '#2b8c66', eye: ['#5c3210', '#d18a2c', '#ffe59a'], slant: -0.8, blush: 0.65, idle: 'timid',
      win: 'joy', kill: 'shy', attack: 'timid', talk: 'shy', heal: 'shy' },
    reika: { hair: ['#ff9cc2', '#d9457f', '#ffe3ee'], lash: '#5a1233', brow: '#b8386c', eye: ['#5a3a00', '#e8a51c', '#fff0a0'], slant: 0.9, blush: 0.4, idle: 'proud',
      win: 'laugh', kill: 'laugh', attack: 'angry', talk: 'proud', heal: 'shy' },
    sora: { hair: ['#2fd0d0', '#0f7f9c', '#c9fff4'], lash: '#0b3346', brow: '#14788c', eye: ['#7a2a06', '#ff8a2a', '#ffe08a'], slant: 0.2, blush: 0.45, idle: 'smile', fang: true,
      win: 'joy', kill: 'joy', attack: 'spark', talk: 'spark', heal: 'joy' },
    kuro: { hair: ['#efe6ff', '#9b73ff', '#ffffff'], lash: '#26124f', brow: '#8a6cc9', eye: ['#5a0a1e', '#e8264a', '#ffb0a0'], slant: 0.7, blush: 0.4, idle: 'smug', patch: true,
      win: 'laugh', kill: 'smug', attack: 'angry', talk: 'smug', heal: 'shy' },
  };
  G.LOOK = LOOK;

  const faceCache = {};
  const face = (id, mood) => (faceCache[id + mood] = faceCache[id + mood] || drawFace(id, mood));
  G.warmFaces = (id) => ['idle', 'hurt', LOOK[id].win, LOOK[id].kill, LOOK[id].attack, LOOK[id].talk].forEach((m) => face(id, m));

  const geoCache = {};
  // Все детали одной героини: имя части -> геометрия. Кэшируется.
  function geometry(id) {
    if (geoCache[id]) return geoCache[id];
    const L = LOOK[id], P = {};
    const part = (n) => (P[n] = P[n] || new Part());
    const [h1, h2, h3] = L.hair, c1 = new T.Color(h1), c2 = new T.Color(h2), c3 = new T.Color(h3), out = new T.Color();
    // цвет волос: блик-«нимб», тёмные кончики
    const hairC = (low = -0.75, base = 0.05) => (v) => {
      const r = v.length(), el = Math.asin(T.MathUtils.clamp(v.y / (r || 1), -1, 1));
      out.copy(c1).lerp(c2, T.MathUtils.clamp((base - v.y) / (base - low), 0, 1));
      const az = Math.atan2(v.x, v.z), band = el - 0.8 - Math.sin(az * 9) * 0.05;
      if (r < HR * 1.35 && Math.abs(band) < 0.085) out.lerp(c3, 0.9);
      return out;
    };
    const head = part('head'), tail = part('tail'), torso = part('torso');
    const H = (g, o, low, base) => head.add(g, hairC(low, base), o);

    head.add(chin(new T.SphereGeometry(HR, 32, 24)), SKIN);
    for (const s of [-1, 1]) head.add(ball(0.07, 10, 8), SKIN2, { p: [s * 0.395, -0.05, -0.01], s: [0.55, 1, 0.8] });
    const cap = new T.SphereGeometry(HR * 1.09, 48, 30, 0, PI * 2, 0, PI * 0.6); cap.rotateX(-0.55); H(cap);
    const bang = (az, w, tipEl, tipAz = az, k = 1.13) => H(lock([hp(az * 0.35, 78, 1.06), hp(az * 0.8, 52, k), hp(az, 30, k), hp(tipAz, tipEl, k - 0.02)], w, { flat: 0.42, start: 0.7 }), {}, -0.6, 0.1);

    // тело: общие заготовки
    const lx = 0.09;
    const legs = (sock, shoe, { sockTop = 0.3, knee = SKIN, sole = '#ffffff' } = {}) => {
      for (const n of ['legL', 'legR']) {
        part(n).add(cyl(0.075, 0.068, 0.24), knee, { p: [0, -0.1, 0] })
          .add(cyl(0.074, 0.072, sockTop), sock, { p: [0, -0.4 + sockTop / 2, 0] })
          .add(ball(0.1, 14, 10), shoe, { p: [0, -0.42, 0.035], s: [0.95, 0.75, 1.35] })
          .add(cyl(0.1, 0.1, 0.035), sole, { p: [0, -0.475, 0.035], s: [0.95, 1, 1.38] });
      }
    };
    const arms = (sleeve, { r = 0.06, cuff = sleeve, hand = SKIN, wide = 1 } = {}) => {
      for (const n of ['L', 'R']) {
        part('armU' + n).add(ball(r * 1.15, 12, 10), sleeve).add(cyl(r, r * 0.95, 0.17), sleeve, { p: [0, -0.085, 0] }).add(ball(r * 0.95, 12, 10), sleeve, { p: [0, -0.17, 0] });
        part('armL' + n).add(cyl(r * 0.95, r * wide, 0.14), sleeve, { p: [0, -0.07, 0] }).add(cyl(r * wide * 1.06, r * wide * 1.1, 0.04), cuff, { p: [0, -0.14, 0] })
          .add(ball(0.06, 12, 10), hand, { p: [0, -0.19, 0] });
      }
    };
    const skirt = (r1, r2, y1, y2, color, pleats = 12, amp = 0.018) => {
      const g = new T.CylinderGeometry(r1, r2, y1 - y2, 48, 4, true), A = g.attributes.position;
      for (let i = 0; i < A.count; i++) {
        const x = A.getX(i), z = A.getZ(i), a = Math.atan2(x, z), r = Math.hypot(x, z), k = (r - r1) / (r2 - r1);
        const q = r + Math.cos(a * pleats) * amp * k * 1.6; A.setX(i, Math.sin(a) * q); A.setZ(i, Math.cos(a) * q);
      }
      g.computeVertexNormals();
      torso.add(g, color, { p: [0, (y1 + y2) / 2, 0] });
      const inner = new T.CircleGeometry(r2 * 0.97, 24); inner.rotateX(PI / 2);
      torso.add(inner, new T.Color(typeof color === 'string' ? color : INK).multiplyScalar(0.55).getHex(), { p: [0, y2 + 0.015, 0] });
    };
    const chest = (color, w = 0.15) => torso.add(lathe([[0.01, 0.44], [w * 0.9, 0.42], [w * 1.02, 0.3], [w * 0.86, 0.12], [w * 0.95, 0]].reverse()), color);
    const bow = (P2, color, p, s, r = [0, 0, 0]) => {
      const e = new T.Euler(...r), at = (x, y, z) => { const v = V(x * s, y * s, z * s).applyEuler(e); return [v.x + p[0], v.y + p[1], v.z + p[2]]; };
      for (const q of [-1, 1]) {
        P2.add(ball(1, 12, 10), color, { p: at(q * 0.62, 0.12, 0), s: [s * 0.55, s * 0.4, s * 0.24], r: [r[0], r[1], r[2] + q * 0.35] });
        P2.add(lock([at(0, 0, 0), at(q * 0.35, -0.5, 0.04), at(q * 0.5, -1.1, 0)], s * 0.2, { flat: 0.4, tip: 0.6, c: V(p[0], p[1], p[2] - 1) }), color);
      }
      P2.add(ball(s * 0.22, 10, 8), color, { p });
    };

    if (id === 'akane') {
      // два высоких хвоста, алая куртка, огненные перчатки
      [[-62, 0.12, 2], [-38, 0.12, 9], [-15, 0.115, 13, -20], [8, 0.115, 15, 2], [30, 0.12, 11, 34], [55, 0.12, 4]].forEach((b) => bang(...b));
      for (const s of [-1, 1]) {
        H(lock([hp(s * 72, 40), hp(s * 78, 5, 1.12), [s * 0.41, -0.22, 0.1], [s * 0.35, -0.42, 0.13]], 0.075));
        bow(head, '#2b1230', [s * 0.36, 0.27, -0.1], 0.13, [0, s * 0.9, -s * 0.5]);
        const a = [s * 0.4, 0.27, -0.12];
        [[0.62, 0.42, -0.3, 0.8, -0.05, -0.3, 0.72, -0.55, -0.2], [0.55, 0.32, -0.42, 0.66, -0.1, -0.5, 0.54, -0.6, -0.42], [0.66, 0.2, -0.16, 0.86, -0.1, -0.14, 0.9, -0.42, -0.02]]
          .forEach((q, i) => tail.add(lock([a, [s * q[0], q[1], q[2]], [s * q[3], q[4], q[5]], [s * q[6], q[7], q[8]]], i ? 0.12 : 0.15, { flat: 0.7, start: 0.45, c: V(s * 0.5, 0, 0.1) }), hairC(-0.55, 0.2)));
      }
      H(lock([hp(0, 86, 1.05), [0.02, 0.58, 0.06], [0.14, 0.62, 0.1], [0.2, 0.52, 0.12]], 0.035, { flat: 0.6 }));
      legs('#2b1230', '#f0263c', { sockTop: 0.3 });
      skirt(0.15, 0.27, 0.16, -0.05, '#2b1230', 10);
      chest('#ffffff');
      torso.add(new T.CylinderGeometry(0.158, 0.178, 0.32, 28, 1, true, 0.45, PI * 2 - 0.9), '#e8283a', { p: [0, 0.28, 0] });
      torso.add(new T.TorusGeometry(0.115, 0.035, 8, 20), '#ffd23f', { p: [0, 0.42, 0], r: [PI / 2, 0, 0] });
      bow(torso, '#ffd23f', [0, 0.34, 0.15], 0.075);
      arms('#e8283a', { cuff: '#ffd23f', hand: '#2b1230', r: 0.062 });
      for (const n of ['armLL', 'armLR']) part(n).add(ball(0.095, 14, 12), '#2b1230', { p: [0, -0.21, 0.01] }).add(new T.TorusGeometry(0.075, 0.022, 8, 16), '#ff8a1f', { p: [0, -0.16, 0], r: [PI / 2, 0, 0] })
        .add(ball(0.04, 10, 8), '#ffd23f', { p: [0, -0.23, 0.085], s: [1, 1, 0.5] });
    }
    if (id === 'himari') {
      // пышное каре, хвостик сбоку, подсолнух, платье-солнышко, жезл
      [[-60, 0.13, 0], [-34, 0.13, 8, -40], [-10, 0.12, 14, -14], [14, 0.13, 13, 22], [38, 0.13, 7, 46], [62, 0.13, -2]].forEach((b) => bang(...b));
      for (let a = 78; a <= 282; a += 24) { const q = a * PI / 180; H(lock([hp(a, 72, 1.0), hp(a, 35, 1.11), hp(a, 0, 1.18), [Math.sin(q) * 0.5, -0.24, Math.cos(q) * 0.46], [Math.sin(q) * 0.56, -0.4, Math.cos(q) * 0.52]], 0.13, { flat: 0.6 })); }
      [[0.6, 0.36, 0, 0.72, 0.05, 0.02, 0.6, -0.25, 0.1], [0.52, 0.4, -0.12, 0.66, 0.1, -0.16, 0.64, -0.2, -0.1]].forEach((q) =>
        tail.add(lock([[0.34, 0.3, 0], [q[0], q[1], q[2]], [q[3], q[4], q[5]], [q[6], q[7], q[8]]], 0.13, { flat: 0.75, start: 0.4, c: V(0.4, 0, 0) }), hairC(-0.4, 0.2)));
      const F = V(-0.31, 0.24, 0.23), n = F.clone().normalize();
      const q = new T.Quaternion().setFromUnitVectors(V(0, 0, 1), n);
      for (let i = 0; i < 9; i++) { const a = i / 9 * PI * 2, v = V(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.02).applyQuaternion(q).add(F); head.add(ball(0.055, 8, 6), '#fff6d8', { p: v.toArray(), s: [1, 1, 0.7] }); }
      head.add(ball(0.06, 12, 8), '#ff7a2f', { p: F.clone().addScaledVector(n, 0.045).toArray() });
      legs('#ffffff', '#ff8a2a', { sockTop: 0.16 });
      skirt(0.145, 0.33, 0.2, -0.08, '#ffd23f', 9, 0.022);
      skirt(0.15, 0.36, 0.14, -0.11, '#fffaf0', 9, 0.024);
      chest('#ffd23f');
      torso.add(ball(0.15, 20, 8), '#fffaf0', { p: [0, 0.38, 0], s: [1.08, 0.35, 0.95] });
      bow(torso, '#ff7a2f', [0, 0.34, 0.15], 0.085); bow(torso, '#ff7a2f', [0, 0.2, -0.16], 0.17, [0, PI, 0]);
      arms(SKIN, { r: 0.05, cuff: '#ff8a2a' });
      for (const n2 of ['armUL', 'armUR']) part(n2).add(ball(0.09, 14, 10), '#fffaf0', { p: [0, -0.02, 0], s: [1, 0.9, 1] });
      const w = part('weapon'); w.add(cyl(0.022, 0.022, 0.62, 10), '#fffaf0', { p: [0, 0.18, 0] });
      for (let i = 0; i < 10; i++) { const a = i / 10 * PI * 2; w.add(ball(0.06, 8, 6), '#ffc81f', { p: [Math.cos(a) * 0.14, 0.58 + Math.sin(a) * 0.14, 0], s: [Math.abs(Math.cos(a)) * 0.6 + 0.7, Math.abs(Math.sin(a)) * 0.6 + 0.7, 0.4] }); }
      w.add(ball(0.11, 16, 12), '#ff7a2f', { p: [0, 0.58, 0], s: [1, 1, 0.55] });
    }
    if (id === 'ayame') {
      // ровная чёлка «химэ», длинные тёмные волосы, алая лента, кинжалы
      for (let a = -50; a <= 50; a += 14) H(lock([hp(a * 0.4, 78, 1.06), hp(a * 0.85, 50, 1.12), hp(a, 28, 1.13), hp(a, 9, 1.11)], 0.082, { flat: 0.4, tip: 0.55, start: 0.7 }), {}, -0.5, 0.1);
      for (const s of [-1, 1]) for (const a of [68, 86]) H(lock([hp(s * a, 45), hp(s * a, 5, 1.13), [s * 0.42 * Math.sin(a * PI / 180), -0.2, 0.4 * Math.cos(a * PI / 180) + 0.04], [s * 0.4 * Math.sin(a * PI / 180), -0.36, 0.38 * Math.cos(a * PI / 180) + 0.06]], 0.085, { flat: 0.4, tip: 0.5 }), {}, -0.5, 0.1);
      for (let a = 100; a <= 260; a += 16) { const q = a * PI / 180, x = Math.sin(q), z = Math.cos(q); tail.add(lock([hp(a, 72, 1.0), hp(a, 38, 1.1), hp(a, 0, 1.13), [x * 0.44, -0.4, z * 0.42 - 0.03], [x * 0.5, -0.8 - 0.04 * Math.sin(a), z * 0.46 - 0.06]], 0.115, { flat: 0.45, start: 0.7, tip: 0.12, bulge: 0.6, seg: 16 }), hairC(-0.8, -0.1)); }
      const band = new T.TorusGeometry(HR * 1.11, 0.03, 8, 40, PI); head.add(band, '#e0218a', { r: [-0.15, 0, 0] });
      bow(head, '#e0218a', [-0.27, 0.36, 0.06], 0.15, [0, -0.5, 0.6]);
      legs('#2c1238', '#7a0f45', { sockTop: 0.36 });
      skirt(0.145, 0.31, 0.18, -0.12, '#6d0f45', 14, 0.014);
      skirt(0.15, 0.24, 0.17, -0.02, '#2c1238', 14, 0.012);
      chest('#6d0f45'); torso.add(ball(0.135, 20, 8), '#ffffff', { p: [0, 0.4, 0.01], s: [1.06, 0.32, 0.98] });
      torso.add(new T.TorusGeometry(0.085, 0.018, 8, 20), '#e0218a', { p: [0, 0.46, 0], r: [PI / 2, 0, 0] });
      bow(torso, '#e0218a', [0, 0.34, 0.14], 0.085);
      arms('#6d0f45', { cuff: '#ffffff', wide: 1.25 });
      for (const n of ['weapon', 'weapon2']) part(n).add(cyl(0.022, 0.026, 0.12, 10), '#2c1238').add(box(0.12, 0.025, 0.05), '#ffd23f', { p: [0, 0.07, 0] })
        .add(lock([[0, 0.07, 0], [0, 0.22, 0], [0.02, 0.42, 0]], 0.05, { flat: 0.3, c: V(0, 0.2, -1), start: 0.9 }), '#ff8fd0')
        .add(G.heartGeo(0.034, 0.5), '#ff2d78', { p: [0, -0.085, 0] });
    }
    if (id === 'yuki') {
      // серебряное каре с длинной косой, шарф, белое пальто, ледяное копьё
      [[-56, 0.12, 1], [-32, 0.12, 6, -34], [-9, 0.11, 8, -10], [12, 0.12, 16, 24], [36, 0.12, 8, 44], [60, 0.12, 0]].forEach((b) => bang(...b));
      for (const s of [-1, 1]) H(lock([hp(s * 74, 45), hp(s * 80, 5, 1.14), [s * 0.43, -0.2, 0.1], [s * 0.36, -0.44, 0.16]], 0.1, { flat: 0.5 }));
      for (let a = 96; a <= 264; a += 21) { const q = a * PI / 180; H(lock([hp(a, 72, 1.0), hp(a, 35, 1.1), hp(a, -2, 1.13), [Math.sin(q) * 0.42, -0.24, Math.cos(q) * 0.4], [Math.sin(q) * 0.34, -0.38, Math.cos(q) * 0.34]], 0.115, { flat: 0.5, tip: 0.2 })); }
      for (let i = 0; i < 6; i++) tail.add(ball(0.105 - i * 0.008, 14, 10), hairC(-1, -0.2), { p: [(i % 2 ? 0.02 : -0.02), -0.28 - i * 0.115, -0.42 - Math.sin(i * 0.5) * 0.04], s: [1.1, 0.75, 0.85], r: [0, 0, i % 2 ? 0.4 : -0.4] });
      tail.add(cyl(0.05, 0.05, 0.05), '#2f6fe0', { p: [0, -0.96, -0.44] }).add(lock([[0, -0.97, -0.44], [0, -1.05, -0.45], [0, -1.16, -0.42]], 0.07), h2);
      const sf = [-0.33, 0.2, 0.27], fl = V(...sf).normalize(), sq = new T.Quaternion().setFromUnitVectors(V(0, 0, 1), fl);
      for (let i = 0; i < 6; i++) { const a = i / 6 * PI * 2, v = V(Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.03).applyQuaternion(sq).add(V(...sf)); head.add(new T.OctahedronGeometry(0.045), '#3fa9ff', { p: v.toArray() }); }
      legs('#1d3c78', '#ffffff', { sockTop: 0.34, sole: '#2f6fe0' });
      skirt(0.15, 0.29, 0.2, -0.13, '#f7fbff', 6, 0.012);
      torso.add(new T.TorusGeometry(0.285, 0.018, 8, 40), '#2f6fe0', { p: [0, -0.12, 0], r: [PI / 2, 0, 0] });
      chest('#f7fbff', 0.158);
      for (const y of [0.1, 0.2]) torso.add(ball(0.02, 8, 6), '#2f6fe0', { p: [0, y, 0.165] });
      torso.add(new T.TorusGeometry(0.125, 0.062, 10, 24), '#2f6fe0', { p: [0, 0.42, 0], r: [PI / 2, 0, 0] });
      torso.add(lock([[0.08, 0.42, -0.13], [0.16, 0.3, -0.26], [0.2, 0.05, -0.34], [0.16, -0.15, -0.36]], 0.075, { flat: 0.35, tip: 0.8, c: V(0, 0.2, 0) }), '#2f6fe0');
      arms('#f7fbff', { cuff: '#2f6fe0', wide: 1.1 });
      const w = part('weapon'); w.add(cyl(0.02, 0.02, 0.8, 10), '#1d3c78', { p: [0, 0.05, 0] })
        .add(new T.OctahedronGeometry(0.1), '#9fe6ff', { p: [0, 0.62, 0], s: [0.75, 2.4, 0.75] }).add(new T.OctahedronGeometry(0.06), '#d8f7ff', { p: [0.09, 0.48, 0], s: [0.6, 1.6, 0.6], r: [0, 0, -0.6] })
        .add(new T.OctahedronGeometry(0.06), '#d8f7ff', { p: [-0.09, 0.48, 0], s: [0.6, 1.6, 0.6], r: [0, 0, 0.6] });
    }
    if (id === 'midori') {
      // чёлка на один глаз, пушистые волны, огромный кардиган, книга
      [[-58, 0.13, -4], [-34, 0.135, -12, -30], [-14, 0.13, -14, -18], [12, 0.12, 12, 20], [36, 0.12, 6, 42], [60, 0.12, -2]].forEach((b) => bang(...b));
      for (const s of [-1, 1]) H(lock([hp(s * 74, 45), hp(s * 80, 5, 1.16), [s * 0.47, -0.22, 0.12], [s * 0.38, -0.42, 0.2], [s * 0.42, -0.58, 0.2]], 0.105, { flat: 0.6 }));
      for (let a = 100; a <= 260; a += 20) { const q = a * PI / 180, x = Math.sin(q), z = Math.cos(q), o = a % 40 ? 1 : -1; tail.add(lock([hp(a, 72, 1.0), hp(a, 35, 1.1), hp(a, -5, 1.18), [x * 0.42 + 0.03 * o, -0.28, z * 0.4], [x * 0.56, -0.48, z * 0.5 - 0.04], [x * 0.44 + 0.04 * o, -0.7, z * 0.42 - 0.04]], 0.135, { flat: 0.65, bulge: 0.55, seg: 16 }), hairC(-0.7, 0)); }
      H(lock([hp(10, 86, 1.05), [0.0, 0.55, 0.02], [-0.1, 0.56, 0.06], [-0.13, 0.47, 0.08]], 0.032, { flat: 0.6 }));
      // листики-заколка
      for (const [x, r] of [[0.27, -0.5], [0.33, 0.6]]) head.add(ball(0.07, 10, 8), '#ff9db8', { p: [x, 0.27, 0.22], s: [1.1, 0.55, 0.4], r: [0, 0.6, r] });
      legs('#f6ecd9', '#7a4a2a', { sockTop: 0.24, sole: '#4a2a18' });
      skirt(0.15, 0.27, 0.08, -0.12, '#2a7f5c', 11);
      chest('#fffdf5');
      torso.add(new T.CylinderGeometry(0.162, 0.235, 0.4, 28, 1, true, 0.38, PI * 2 - 0.76), '#f3d9ae', { p: [0, 0.22, 0] });
      torso.add(new T.TorusGeometry(0.13, 0.04, 8, 20), '#f3d9ae', { p: [0, 0.42, -0.01], r: [PI / 2, 0, 0] });
      bow(torso, '#ff9db8', [0, 0.36, 0.145], 0.08);
      arms('#f3d9ae', { r: 0.068, cuff: '#e3bd84', wide: 1.4 });
      part('weapon').add(box(0.36, 0.46, 0.05), '#8a2f4a', { p: [0, 0.05, 0.055] }).add(box(0.36, 0.46, 0.03), '#8a2f4a', { p: [0, 0.05, -0.05] }).add(box(0.34, 0.43, 0.09), '#fff6df', { p: [-0.012, 0.05, 0] })
        .add(box(0.04, 0.46, 0.13), '#6d1f38', { p: [0.17, 0.05, 0] }).add(G.heartGeo(0.07, 0.2), '#ffd23f', { p: [0, 0.06, 0.09] });
    }
    if (id === 'reika') {
      // розовые локоны-спирали, корона, бальное платье, золотой веер
      [[-60, 0.12, 0], [-36, 0.125, 8, -42], [-12, 0.12, 15, -20], [12, 0.12, 15, 20], [36, 0.125, 8, 42], [60, 0.12, 0]].forEach((b) => bang(...b));
      for (let a = 96; a <= 264; a += 21) { const q = a * PI / 180; H(lock([hp(a, 72, 1.0), hp(a, 35, 1.1), hp(a, 0, 1.14), [Math.sin(q) * 0.43, -0.22, Math.cos(q) * 0.4]], 0.115, { flat: 0.5, tip: 0.3 })); }
      const drill = (x, y, z, k) => { for (let i = 0; i < 6; i++) tail.add(ball((0.135 - i * 0.015) * k, 16, 10), (v) => (Math.sin(v.y * 40) > 0.35 ? h3 : hairC(-0.7, 0.1)(v)), { p: [x * (1 + i * 0.05), y - i * 0.105 * k, z + Math.sin(i * 1.2) * 0.015], s: [1.12, 0.62, 1.05], r: [0, 0, (x > 0 ? 1 : -1) * 0.42] }); };
      for (const q of [-1, 1]) { H(lock([hp(q * 72, 45), hp(q * 80, 8, 1.12), [q * 0.42, -0.16, 0.12]], 0.085)); drill(q * 0.46, 0.06, -0.02, 1.08); drill(q * 0.36, -0.02, -0.26, 0.9); }
      // корона
      head.add(new T.CylinderGeometry(0.17, 0.15, 0.09, 24, 1, true), '#ffcf3a', { p: [0.06, 0.47, 0.02], r: [0.06, 0, -0.14] }).add(new T.TorusGeometry(0.152, 0.022, 8, 24), '#e8a51c', { p: [0.054, 0.43, 0.02], r: [PI / 2 + 0.06, 0.14, 0] });
      for (let i = 0; i < 7; i++) { const a = i / 7 * PI * 2; head.add(new T.ConeGeometry(0.045, 0.13, 6), '#ffcf3a', { p: [0.07 + Math.sin(a) * 0.165, 0.55 - Math.sin(a) * 0.022, 0.02 + Math.cos(a) * 0.165], r: [0.06, 0, -0.14] }).add(ball(0.024, 8, 6), i % 2 ? '#ff4f7f' : '#ffffff', { p: [0.08 + Math.sin(a) * 0.168, 0.62 - Math.sin(a) * 0.022, 0.02 + Math.cos(a) * 0.168] }); }
      legs('#ffffff', '#c21f57', { sockTop: 0.3, sole: '#ffcf3a' });
      skirt(0.145, 0.4, 0.18, -0.14, '#c21f57', 10, 0.026); skirt(0.15, 0.35, 0.18, -0.05, '#ffffff', 10, 0.024);
      torso.add(new T.TorusGeometry(0.41, 0.02, 8, 48), '#ffcf3a', { p: [0, -0.14, 0], r: [PI / 2, 0, 0] });
      chest('#c21f57'); torso.add(ball(0.145, 20, 8), '#ffffff', { p: [0, 0.39, 0], s: [1.08, 0.34, 0.96] });
      for (const y of [0.1, 0.18, 0.26]) torso.add(ball(0.018, 8, 6), '#ffcf3a', { p: [0, y, 0.155] });
      bow(torso, '#ffcf3a', [0, 0.34, 0.15], 0.075); bow(torso, '#ff9cc2', [0, 0.2, -0.17], 0.19, [0, PI, 0]);
      arms('#ffffff', { cuff: '#ffcf3a', hand: '#ffffff', r: 0.055 }); for (const n of ['armUL', 'armUR']) part(n).add(ball(0.1, 14, 10), '#c21f57', { p: [0, -0.02, 0], s: [1, 0.9, 1] });
      const w = part('weapon'); for (let i = 0; i < 9; i++) { const a = -0.95 + i * 0.2375; w.add(box(0.085, 0.36, 0.014), i % 2 ? '#ffe9b0' : '#ff7fb0', { p: [Math.sin(a) * 0.23, Math.cos(a) * 0.23, i * 0.003], r: [0, 0, -a] }).add(box(0.09, 0.05, 0.02), '#ffcf3a', { p: [Math.sin(a) * 0.41, Math.cos(a) * 0.41, i * 0.003], r: [0, 0, -a] }); }
      w.add(ball(0.03, 8, 6), '#c21f57');
    }
    if (id === 'sora') {
      // растрёпанная стрижка, козырёк, спортивная куртка, мяч
      [[-62, 0.12, -2, -72], [-40, 0.12, 8, -50], [-18, 0.115, 16, -30], [4, 0.11, 17, -8], [26, 0.12, 11, 38], [50, 0.12, 5, 62]].forEach((b) => bang(...b));
      for (let a = 75; a <= 285; a += 17) { const q = a * PI / 180, o = Math.round(a / 17) % 2; H(lock([hp(a, 70, 1.02), hp(a, 32, 1.12), hp(a, 2, 1.2), [Math.sin(q) * (0.5 + o * 0.08), -0.2 - o * 0.06, Math.cos(q) * (0.46 + o * 0.08)]], 0.115, { flat: 0.55 })); }
      for (const [x, y, z] of [[0.05, 0.62, -0.1], [-0.16, 0.56, -0.16], [0.2, 0.56, -0.18]]) H(lock([[x * 0.5, 0.36, z * 0.5], [x * 0.9, 0.5, z], [x * 1.4, y, z * 1.5]], 0.07));
      const band = new T.TorusGeometry(HR * 1.13, 0.034, 8, 44); head.add(band, '#ff8a2a', { p: [0, 0.13, -0.03], r: [PI / 2 - 0.28, 0, 0] });
      head.add(G.heartGeo(0.05, 0.3), '#ffffff', { p: [-0.18, 0.3, 0.36], r: [-0.3, -0.45, 0] });
      tail.add(lock([[-0.05, 0.02, -0.45], [-0.2, -0.05, -0.56], [-0.3, -0.28, -0.6]], 0.05, { flat: 0.35, tip: 0.7 }), '#ff8a2a').add(lock([[0, 0.02, -0.45], [-0.03, -0.12, -0.58], [-0.08, -0.34, -0.58]], 0.05, { flat: 0.35, tip: 0.7 }), '#ff8a2a');
      legs('#ffffff', '#ff8a2a', { sockTop: 0.12, sole: '#ffffff' });
      for (const n of ['legL', 'legR']) part(n).add(cyl(0.1, 0.105, 0.17), '#0f7f9c', { p: [0, -0.06, 0] }).add(cyl(0.085, 0.085, 0.05), '#ff8a2a', { p: [0, -0.25, 0] });
      torso.add(cyl(0.15, 0.17, 0.14, 24), '#0f7f9c', { p: [0, 0, 0] });
      chest('#ffffff', 0.155); torso.add(new T.CylinderGeometry(0.162, 0.2, 0.33, 28, 1, true, 0.5, PI * 2 - 1), '#14bfc4', { p: [0, 0.27, 0] });
      torso.add(new T.TorusGeometry(0.19, 0.022, 8, 28, PI * 2), '#ffffff', { p: [0, 0.11, 0], r: [PI / 2, 0, 0] }).add(new T.TorusGeometry(0.115, 0.04, 8, 20), '#ff8a2a', { p: [0, 0.42, 0], r: [PI / 2, 0, 0] });
      torso.add(box(0.13, 0.13, 0.01), '#ff8a2a', { p: [0, 0.24, 0.158], r: [-0.05, 0, 0] });
      arms('#14bfc4', { cuff: '#ffffff', r: 0.064, wide: 1.12 }); for (const n of ['armUL', 'armUR']) part(n).add(cyl(0.07, 0.07, 0.04), '#ffffff', { p: [0, -0.1, 0] });
      const w = part('weapon'); w.add(ball(0.17, 22, 16), (v) => (Math.abs(v.x) < 0.016 || Math.abs(v.y - 0.16) < 0.016 ? '#7a2a06' : '#ff8a2a'), { p: [0, 0.16, 0] });
    }
    if (id === 'kuro') {
      // колдовская шляпа, повязка, плащ-крылья, посох
      [[-58, 0.12, -2], [-34, 0.125, 6, -44], [-10, 0.12, 13, -26], [14, 0.12, 9, 6], [38, 0.125, 4, 50], [62, 0.12, -4]].forEach((b) => bang(...b));
      for (const q of [-1, 1]) H(lock([hp(q * 72, 45), hp(q * 80, 5, 1.14), [q * 0.45, -0.24, 0.12], [q * 0.36, -0.5, 0.2]], 0.1, { flat: 0.55 }));
      for (let a = 100; a <= 260; a += 20) { const q = a * PI / 180, x = Math.sin(q), z = Math.cos(q), o = a % 40 ? 1 : -1; tail.add(lock([hp(a, 72, 1.0), hp(a, 35, 1.1), hp(a, -2, 1.15), [x * 0.48, -0.34, z * 0.46], [x * 0.58 + o * 0.03, -0.62 - o * 0.05, z * 0.54]], 0.125, { flat: 0.5, bulge: 0.5 }), hairC(-0.62, 0)); }
      const hat = '#3a1f73', tl = [-0.1, 0, 0.13];
      head.add(lathe([[0.62, 0], [0.6, 0.035], [0.36, 0.06], [0.01, 0.08]], 40), hat, { p: [0.02, 0.27, -0.03], r: tl }).add(lathe([[0.01, -0.03], [0.6, -0.015], [0.62, 0]], 40), '#26124f', { p: [0.02, 0.27, -0.03], r: tl });
      head.add(lock([[0.0, 0.26, -0.03], [-0.03, 0.46, -0.05], [-0.05, 0.62, -0.09], [0.02, 0.76, -0.17], [0.2, 0.78, -0.24]], 0.36, { flat: 0.96, start: 1, bulge: 0.02, seg: 18, c: V(0, 0.5, -3) }), hat);
      head.add(new T.TorusGeometry(0.345, 0.04, 8, 36), '#ffcf3a', { p: [0, 0.345, -0.03], r: [PI / 2 - 0.1, -0.13, 0] });
      const star5 = new T.Shape(); for (let i = 0; i < 10; i++) { const a = i / 10 * PI * 2 + PI / 2, r = i % 2 ? 0.045 : 0.1; i ? star5.lineTo(Math.cos(a) * r, Math.sin(a) * r) : star5.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
      head.add(new T.ExtrudeGeometry(star5, { depth: 0.03, bevelEnabled: false }), '#ffcf3a', { p: [-0.2, 0.42, 0.29], r: [-0.35, -0.5, 0.2] });
      legs('#26124f', '#7a4dff', { sockTop: 0.36, sole: '#26124f' });
      skirt(0.145, 0.28, 0.16, -0.08, '#26124f', 8, 0.02); chest('#ffffff');
      torso.add(new T.CylinderGeometry(0.155, 0.17, 0.2, 28, 1, true, 0.35, PI * 2 - 0.7), '#26124f', { p: [0, 0.18, 0] });
      const cape = new T.CylinderGeometry(0.17, 0.43, 0.66, 40, 4, true, PI * 0.5 - 0.2, PI + 0.4), CP = cape.attributes.position;
      for (let i = 0; i < CP.count; i++) { const y = CP.getY(i), a = Math.atan2(CP.getX(i), CP.getZ(i)); if (y < -0.3) CP.setY(i, y + Math.abs(Math.cos(a * 4)) * 0.1); }
      cape.computeVertexNormals(); torso.add(cape, '#3a1f73', { p: [0, 0.1, -0.02] });
      const inC = cape.clone(); inC.scale(0.97, 1, 0.97); const ix = inC.index.array, iN = inC.attributes.normal; for (let i = 0; i < iN.count; i++) iN.setXYZ(i, -iN.getX(i), -iN.getY(i), -iN.getZ(i)); for (let i = 0; i < ix.length; i += 3) { const q = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = q; } torso.add(inC, '#e8264a', { p: [0, 0.1, -0.02] });
      torso.add(new T.TorusGeometry(0.135, 0.045, 8, 22), '#3a1f73', { p: [0, 0.42, 0], r: [PI / 2, 0, 0] }).add(ball(0.045, 12, 8), '#e8264a', { p: [0, 0.38, 0.16], s: [1, 1.2, 0.6] });
      arms('#ffffff', { cuff: '#7a4dff', r: 0.058 }); part('armLR').add(cyl(0.066, 0.066, 0.12), '#f3ecff', { p: [0, -0.08, 0] });
      const w = part('weapon'); w.add(cyl(0.022, 0.026, 0.86, 10), '#4a2a18', { p: [0, 0.06, 0] }).add(new T.TorusGeometry(0.12, 0.024, 8, 24, PI * 1.5), '#ffcf3a', { p: [0, 0.6, 0], r: [0, 0, -PI * 0.25] }).add(ball(0.08, 16, 12), '#a06bff', { p: [0, 0.6, 0] }).add(ball(0.03, 8, 6), '#ffffff', { p: [-0.03, 0.64, 0.055] });
    }
    const res = {};
    for (const k in P) res[k] = P[k].build();
    return (geoCache[id] = res);
  }

  function bearGeometry() {
    if (geoCache.bear) return geoCache.bear;
    const F = '#d99a5b', F2 = '#ffe2b8', D = '#3a1c18', P = { torso: new Part(), head: new Part(), armUL: new Part(), armUR: new Part(), legL: new Part(), legR: new Part() };
    P.torso.add(ball(0.33, 22, 18), F, { p: [0, 0.2, 0], s: [1, 1.05, 0.9] }).add(ball(0.24, 18, 14), F2, { p: [0, 0.18, 0.13], s: [1, 1.05, 0.8] }).add(ball(0.09, 10, 8), F2, { p: [0, 0.08, -0.31] });
    P.head.add(ball(0.34, 24, 18), F, { p: [0, 0.26, 0], s: [1.08, 0.95, 0.95] }).add(ball(0.15, 16, 12), F2, { p: [0, 0.17, 0.27], s: [1.1, 0.8, 0.7] }).add(ball(0.05, 10, 8), D, { p: [0, 0.23, 0.38], s: [1.2, 0.8, 0.8] });
    for (const s of [-1, 1]) {
      P.head.add(ball(0.12, 14, 10), F, { p: [s * 0.26, 0.5, 0], s: [1, 1, 0.6] }).add(ball(0.07, 12, 8), '#ffb0a0', { p: [s * 0.26, 0.5, 0.045], s: [1, 1, 0.6] })
        .add(ball(0.045, 10, 8), D, { p: [s * 0.13, 0.32, 0.3], s: [1, 1.25, 0.6] }).add(ball(0.05, 8, 6), '#ff9d9d', { p: [s * 0.24, 0.2, 0.26], s: [1, 0.6, 0.4] })
        .add(ball(1, 12, 10), '#e0486a', { p: [s * 0.09, -0.02, 0.27], s: [0.09, 0.07, 0.045], r: [0, 0, s * 0.35] });
      const a = P[s < 0 ? 'armUR' : 'armUL'], l = P[s < 0 ? 'legR' : 'legL'];
      a.add(ball(0.12, 14, 12), F, { p: [0, -0.1, 0], s: [0.9, 1.5, 0.9] }).add(ball(0.07, 10, 8), F2, { p: [0, -0.24, 0.05] });
      l.add(ball(0.13, 14, 12), F, { p: [0, -0.13, 0.03], s: [1, 1.1, 1.25] }).add(ball(0.08, 10, 8), F2, { p: [0, -0.13, 0.15], s: [1, 1, 0.4] });
    }
    const res = {}; for (const k in P) res[k] = P[k].build();
    return (geoCache.bear = res);
  }

  // ---------- персонаж ----------
  const olBattle = G.outlineMat(0.016);
  const HOP = { sora: 1.35 };
  class Actor {
    constructor(id, { outline = olBattle } = {}) {
      this.id = id; this.bear = id === 'bear';
      const geo = this.bear ? bearGeometry() : geometry(id);
      this.mat = G.toon({ vertexColors: true });
      const g = (this.root = new T.Group());
      this.rig = new T.Group(); g.add(this.rig);
      const J = (this.j = {});
      const joint = (name, parent, x, y, z, ...parts) => {
        const q = (J[name] = new T.Group()); q.position.set(x, y, z); q.userData.y = y; parent.add(q);
        for (const p of parts.length ? parts : [name]) if (geo[p]) {
          const m = new T.Mesh(geo[p], this.mat); m.castShadow = true; q.add(m);
          const o = new T.Mesh(geo[p], outline); q.add(o);
        }
        return q;
      };
      if (this.bear) {
        const b = joint('torso', this.rig, 0, 0.28, 0);
        joint('head', b, 0, 0.42, 0); joint('armUL', b, 0.31, 0.36, 0); joint('armUR', b, -0.31, 0.36, 0);
        joint('legL', this.rig, 0.17, 0.24, 0); joint('legR', this.rig, -0.17, 0.24, 0);
        return;
      }
      const b = joint('torso', this.rig, 0, 0.5, 0);
      const h = joint('head', b, 0, 0.8, 0);
      joint('tail', h, 0, 0, 0);
      this.face = new T.Mesh(facePatch(), new T.MeshBasicMaterial({ transparent: true, map: face(id, 'idle'), depthWrite: false }));
      this.face.renderOrder = 1; h.add(this.face);
      joint('armUL', b, 0.175, 0.385, 0); joint('armUR', b, -0.175, 0.385, 0);
      joint('armLL', J.armUL, 0, -0.17, 0); joint('armLR', J.armUR, 0, -0.17, 0);
      joint('legL', this.rig, 0.085, 0.5, 0); joint('legR', this.rig, -0.085, 0.5, 0);
      if (geo.weapon) { joint('weapon', J.armLR, 0, -0.2, 0.02); J.weapon.rotation.x = PI / 2; }
      if (geo.weapon2) { joint('weapon2', J.armLL, 0, -0.2, 0.02); J.weapon2.rotation.x = PI / 2; }
      this.sway = 0; this.t = Math.random() * 9; this.mood = 'idle'; this.flash = 0;
      this.pose = null;
    }
    setMood(m, time = 0) { // настроение на время, потом обычное лицо
      if (this.bear) return;
      this.moodLeft = time;
      if (m !== this.mood) { this.mood = m; this.face.material.map = face(this.id, m); }
    }
    setAlpha(a) {
      const tr = a < 0.99;
      if (this.mat.transparent !== tr) { this.mat.transparent = tr; this.mat.needsUpdate = true; }
      this.mat.opacity = a; if (this.face) this.face.material.opacity = a;
    }
    // speed 0..1, act: доля анимации удара 0..1 (или <0)
    animate(dt, { speed = 0, act = -1, stop = false } = {}) {
      if (stop) return;
      const J = this.j; this.t += dt;
      const t = this.t, lerp = (o, k, v, s = 14) => { o[k] += (v - o[k]) * Math.min(1, dt * s); };
      this.run = (this.run || 0) + (speed - (this.run || 0)) * Math.min(1, dt * 12);
      const r = this.run, ph = t * 10.5, sw = Math.sin(ph) * r;
      J.legL.rotation.x = sw * 0.95; J.legR.rotation.x = -sw * 0.95;
      this.rig.position.y = Math.abs(Math.cos(ph)) * 0.07 * r + (this.hop || 0);
      J.torso.rotation.x = r * 0.14 + (this.lean || 0);
      J.torso.position.y = J.torso.userData.y + Math.sin(t * 2.6) * 0.008 * (1 - r);
      if (this.bear) {
        const hit = act >= 0 ? Math.sin(act * PI) : 0;
        J.armUL.rotation.x = -sw * 0.8 - hit * 2.4; J.armUR.rotation.x = sw * 0.8 - hit * 2.4; J.armUL.rotation.z = 0.35; J.armUR.rotation.z = -0.35;
        J.head.rotation.z = Math.sin(ph) * 0.06 * r;
        return;
      }
      if (this.moodLeft > 0 && (this.moodLeft -= dt) <= 0) this.setMood('idle');
      J.tail.rotation.x = 0.05 + r * 0.3 + Math.sin(t * 2.1) * 0.03 + Math.abs(sw) * 0.07;
      J.tail.rotation.z = Math.sin(t * 1.7) * 0.03 + sw * 0.05;
      const pose = this.pose || POSE[this.id];
      const p = pose(t, act);
      const bounce = HOP[this.id] || 1; if (bounce > 1) this.rig.position.y *= bounce;
      const run = [-sw * 1.0, 0.16, -0.9, sw * 1.0, -0.16, -0.9];
      const hit = act >= 0 ? Math.sin(Math.min(1, act * 1.25) * PI) : 0;
      const mix = (a, b) => a + (b - a) * r;
      const s = 16;
      lerp(J.armUL.rotation, 'x', mix(p.L[0], run[0]) - hit * (p.both ? 1.7 : 0.2), s); lerp(J.armUL.rotation, 'z', mix(p.L[1], run[1]), s); lerp(J.armLL.rotation, 'x', mix(p.L[2], run[2]) * (1 - hit * (p.both ? 1 : 0)), s);
      lerp(J.armUR.rotation, 'x', mix(p.R[0], run[3]) - hit * 1.9, hit ? 40 : s); lerp(J.armUR.rotation, 'z', mix(p.R[1], run[4]), s); lerp(J.armLR.rotation, 'x', mix(p.R[2], run[5]) * (1 - hit), hit ? 40 : s);
      lerp(J.armLL.rotation, 'z', p.L[3] ? p.L[3] * (1 - r) : 0, s); lerp(J.armLR.rotation, 'z', p.R[3] ? p.R[3] * (1 - r) : 0, s);
      if (J.weapon) J.weapon.rotation.z = hit ? 0 : (p.w || 0) * (1 - r);
      const hd = p.head || [0, 0, 0];
      lerp(J.head.rotation, 'x', hd[0] - r * 0.1, 8); lerp(J.head.rotation, 'y', hd[1] * (1 - r), 8); lerp(J.head.rotation, 'z', hd[2] * (1 - r), 8);
      this.rig.rotation.y = hit * 0.25 + (p.turn || 0) * (1 - r);
    }
  }
  // Позы по характеру: руки [плечо вперёд, плечо вбок, локоть, локоть внутрь], голова [x, y, z]
  const s = Math.sin;
  const POSE = {
    akane: (t) => ({ both: true, L: [-0.45, 0.35, -1.5 + s(t * 3) * 0.05], R: [-0.35, -0.35, -1.6 - s(t * 3) * 0.05], head: [0, 0, 0] }),
    himari: (t) => ({ L: [-0.2, 0.55 + s(t * 3) * 0.05, -0.5], R: [-0.5, -0.4, -0.7], head: [0, 0, s(t * 2) * 0.06] }),
    ayame: (t) => ({ both: true, L: [0.1, 0.4, -0.5], R: [0.1, -0.4, -0.5], head: [0.04, 0, 0.13 + s(t * 1.2) * 0.04] }),
    yuki: () => ({ L: [0.05, 0.14, -0.15], R: [-0.3, -0.3, -0.6], head: [0, 0, 0] }),
    midori: (t) => ({ both: true, L: [-0.95, -0.1, -0.9, -0.5], R: [-0.95, 0.1, -0.9, 0.5], head: [0.1, 0, -0.05 + s(t * 2.3) * 0.03] }),
    reika: (t) => ({ L: [0.15, 0.5, -1.2, -0.9], R: [-0.5, -0.35, -1.0], head: [-0.08, 0, 0.05 + s(t * 1.4) * 0.03] }),
    sora: (t) => ({ L: [-0.3, 0.45, -1.0], R: [-0.45, -0.3, -1.0 + s(t * 6) * 0.12], head: [0, 0, s(t * 3) * 0.05] }),
    kuro: (t) => ({ L: [-1.0, -0.15, -1.6, -0.6], R: [-0.35, -0.35, -0.75], head: [0.02, 0, -0.06 + s(t * 1.1) * 0.03] }),
  };
  G.SHOWPOSE = { // меню и экран победы
    akane: (t) => ({ both: true, L: [-0.62, -0.1, -1.55, -1.1], R: [-0.62, 0.1, -1.4, 1.1], head: [-0.05, 0.42 + s(t * 0.7) * 0.06, 0.05], turn: -0.12 }),
    himari: (t) => ({ L: [-0.25, 2.0 + s(t * 7) * 0.2, -0.35], R: [-0.2, -0.5, -1.25], w: 0.85, head: [-0.04, 0, 0.12 + s(t * 3.5) * 0.05] }),
    ayame: (t) => ({ L: [-1.5, -0.25, -1.75, -0.35], R: [-0.05, -0.6, -1.3], w: 0.9, head: [0.06, 0.1, 0.24 + s(t * 0.9) * 0.05], turn: 0.1 }),
    yuki: (t) => ({ L: [0.05, 0.18, -0.2], R: [-0.1, -0.45, -1.4], w: 0.7, head: [0, -0.22 + s(t * 0.5) * 0.05, 0], turn: 0.25 }),
    midori: (t) => ({ L: [-1.05, -0.12, -1.2, -0.6], R: [-1.05, 0.12, -1.2, 0.6], head: [0.14, -0.12, -0.1 + s(t * 1.9) * 0.04], turn: s(t * 1.3) * 0.08 }),
    reika: (t) => ({ L: [0.35, 0.75, -1.5, -1.2], R: [-0.85, -0.25, -1.75, 0.5], w: 0.35, head: [-0.12, -0.2, -0.1 + s(t * 1.2) * 0.04], turn: 0.15 }),
    sora: (t) => ({ L: [-0.3, 2.5 + s(t * 6) * 0.12, -0.4], R: [-0.35, -0.55, -1.2], head: [-0.05, 0, 0.1 + s(t * 4) * 0.05], turn: -0.1 }),
    kuro: (t) => ({ L: [-1.35, -0.3, -1.75, -0.3], R: [-0.15, -0.65, -1.15], w: 0.75, head: [0.05, 0.25, 0.1 + s(t * 0.9) * 0.03], turn: -0.15 }),
  };
  G.Actor = Actor;
})(window.G);
