// Мозги ботов. У каждой героини свои привычки: см. поле ai в data.js и блок «характер» ниже.
(function (G) {
  'use strict';
  const { clamp, dist } = G;
  const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // Поиск в ширину от цели: возвращает точку, к которой идти прямо сейчас
  function route(m, u, tx, tz) {
    if (m.clear(u.x, u.z, tx, tz, 0.34)) return [tx, tz];
    const W = G.W, H = G.H;
    const idx = (x, z) => z * W + x;
    const sx = clamp(Math.floor(u.x), 0, W - 1), sz = clamp(Math.floor(u.z), 0, H - 1);
    let gx = clamp(Math.floor(tx), 0, W - 1), gz = clamp(Math.floor(tz), 0, H - 1);
    const open = (x, z) => x >= 0 && z >= 0 && x < W && z < H && !m.solid(x + 0.5, z + 0.5);
    if (!open(gx, gz)) {
      let bd = 1e9, bx = gx, bz = gz;
      for (let z = gz - 3; z <= gz + 3; z++) for (let x = gx - 3; x <= gx + 3; x++)
        if (open(x, z)) { const d = (x - gx) ** 2 + (z - gz) ** 2; if (d < bd) { bd = d; bx = x; bz = z; } }
      gx = bx; gz = bz;
    }
    const D = new Int16Array(W * H).fill(-1), Q = [idx(gx, gz)];
    D[Q[0]] = 0;
    for (let i = 0; i < Q.length; i++) {
      const c = Q[i], x = c % W, z = (c / W) | 0;
      if (x === sx && z === sz) break;
      for (const [ax, az] of N8) {
        const nx = x + ax, nz = z + az;
        if (!open(nx, nz) || D[idx(nx, nz)] >= 0) continue;
        if (ax && az && (!open(x + ax, z) || !open(x, z + az))) continue;
        D[idx(nx, nz)] = D[c] + 1; Q.push(idx(nx, nz));
      }
    }
    if (D[idx(sx, sz)] < 0) return [tx, tz];
    let x = sx, z = sz, out = [sx + 0.5, sz + 0.5];
    for (let k = 0; k < 7 && D[idx(x, z)] > 0; k++) {
      let b = null, bd = D[idx(x, z)];
      for (const [ax, az] of N8) {
        const nx = x + ax, nz = z + az;
        if (!open(nx, nz)) continue;
        if (ax && az && (!open(x + ax, z) || !open(x, z + az))) continue;
        const d = D[idx(nx, nz)];
        if (d >= 0 && d < bd) { bd = d; b = [nx, nz]; }
      }
      if (!b) break;
      [x, z] = b;
      if (k > 0 && !m.clear(u.x, u.z, x + 0.5, z + 0.5, 0.34)) break;
      out = [x + 0.5, z + 0.5];
    }
    return out;
  }
  G.route = route;

  function steer(m, u, tx, tz) {
    const [x, z] = route(m, u, tx, tz);
    const dx = x - u.x, dz = z - u.z, d = Math.hypot(dx, dz);
    if (d < 0.12) { u.input.mx = u.input.mz = 0; return; }
    u.input.mx = dx / d; u.input.mz = dz / d;
  }

  const lobber = (u) => u.def.attack.kind === 'lob';

  G.think = function (m, u, dt) {
    const s = u.ai, L = u.level, p = u.def.ai;
    s.next = (s.next || 0) - dt;
    if (s.next > 0) return;
    s.next = L.think * (0.7 + m.rand() * 0.6);
    const home = u.team === 0 ? G.H - 1.5 : 1.5;
    const hpk = u.hp / u.max;
    const foes = [], pals = [];
    for (const o of m.units) if (!o.dead && !o.air && o !== u) (o.team === u.team ? pals : foes).push(o);
    const seen = foes.filter((o) => m.visible(u.team, o));

    // ---- кого бьём ----
    const range = u.def.attack.range;
    let target = null, best = 1e9;
    for (const o of seen) {
      let v = dist(o, u) + (o.hp / o.max) * 2.2 - Math.min(o.hearts || 0, 8) * 0.5;
      if (o.kind === 'bear') v += 2;
      // характер: яндере не отпускает выбранную, цундере злится на обидчицу поблизости
      if (u.hero === 'ayame' && u.mark === o.id) v -= 5;
      if (u.hero === 'akane' && dist(o, u) < 3) v -= 1.5;
      if (v < best) { best = v; target = o; }
    }
    const td = target ? dist(target, u) : 99;
    const sight = target && (lobber(u) || m.clear(u.x, u.z, target.x, target.z, 0));

    // ---- отступление ----
    if (s.flee && hpk > 0.75) s.flee = false;
    const threatened = seen.some((o) => dist(o, u) < 8.5);
    if (hpk < p.retreat && threatened) s.flee = true;
    const mine = m.teamHearts(u.team), theirs = m.teamHearts(1 - u.team);
    const holding = m.lead === u.team, losing = m.lead === 1 - u.team;
    const zone = m.mode === 'zone', ko = m.mode === 'knockout', cx = G.W / 2, cz = G.H / 2;
    const outside = ko && Math.hypot(u.x - cx, u.z - cz) > m.storm - 1.2 && m.roundT > G.STORM.from - 3;
    if (losing && hpk > 0.3) s.flee = false;

    // ---- куда идём ----
    let gx = G.W / 2, gz = G.H / 2, mode = 'mid';
    let heart = null, hd = 1e9;
    for (const h of m.hearts) {
      let d = dist(h, u);
      if (pals.some((o) => o.kind === 'hero' && dist(o, h) + 0.5 < d)) d += 5;
      if (d < hd) { hd = d; heart = h; }
    }
    // бонус рядом: подойти, если нужен
    let item = null;
    for (const i of m.items) { const d = dist(i, u); if (d < 6 && (i.type !== 'food' || hpk < 0.8) && !(target && td < 3)) item = i; }
    if (outside) { mode = 'storm'; gx = cx + (u.x - cx) * 0.2; gz = cz + (u.z - cz) * 0.2; }
    else if (item && (hpk < 0.6 || !zone)) { mode = 'item'; gx = item.x; gz = item.z; }
    else if (s.flee) {
      mode = 'flee'; gx = u.x + (target ? Math.sign(u.x - target.x) * 2 : 0); gz = home;
    } else if (holding && u.hearts > 0) {
      mode = 'hold'; gx = 7 + u.slot * 3; gz = home + (u.team === 0 ? -5 : 5);
      if (target && td < range) mode = 'fight';
    } else if (heart && hd < 9 * p.greed + 2 && !(target && td < 3)) {
      mode = 'heart'; gx = heart.x; gz = heart.z;
    } else if (zone) { // держим сцену: дальнобойные у края, остальные в середине
      const inside = dist(u, { x: cx, z: cz }) < G.ZONE.r - 0.3, k = p.pref > 5 ? 1.7 : 0.7, a = u.slot * 2.1 + (u.team ? 0 : Math.PI);
      mode = 'stage'; gx = cx + Math.cos(a) * k; gz = cz + Math.sin(a) * k;
      if (target && td < range && (inside || p.pref > 5)) mode = 'fight';
    } else if (losing) {
      const c = foes.filter((o) => o.hearts > 0).sort((a, b) => b.hearts - a.hearts)[0];
      if (c) { mode = 'hunt'; gx = c.x; gz = c.z; }
    }
    if (target && td < range + 2.5 && ((mode === 'stage' && td < 3.5) || mode === 'mid' || mode === 'fight' || (mode === 'hunt' && td < range))) mode = 'fight';

    if (mode === 'fight') {
      // держим свою любимую дистанцию и ходим боком
      if (!s.strafeT || m.t > s.strafeT) { s.strafe = m.rand() < 0.5 ? -1 : 1; s.strafeT = m.t + 0.5 + m.rand() * 1.1; }
      let want = p.pref;
      if (u.ammo < 1 && p.pref < 4) want += 2.2;
      if (target.hp / target.max < 0.3 && hpk > 0.4) want *= 0.65;
      const nx = (u.x - target.x) / (td || 1), nz = (u.z - target.z) / (td || 1);
      gx = target.x + nx * want - nz * s.strafe * 1.6;
      gz = target.z + nz * want + nx * s.strafe * 1.6;
      if (!sight) { gx = target.x; gz = target.z; }
      if (zone) { const d = Math.hypot(gx - cx, gz - cz), k = G.ZONE.r - 0.5; if (d > k) { gx = cx + (gx - cx) / d * k; gz = cz + (gz - cz) / d * k; } }
      if (!m.free(clamp(gx, 0.5, G.W - 0.5), clamp(gz, 0.5, G.H - 0.5), 0.34)) { s.strafe *= -1; }
    } else if (mode === 'mid') {
      // дандере и кудере ждут в стороне, остальные стоят у алтаря
      const side = u.team === 0 ? 1 : -1;
      gx += (u.slot - 1) * 3; gz += side * (p.push < 0.6 ? 4 : 1.6 * (2 - p.push));
      if (u.hero === 'midori' && m.mode === 'hearts' && m.mapId === 'garden') { gx = u.slot === 2 ? 15.5 : 5.5; gz = G.H / 2 + side * 0.6; }
    }
    gx = clamp(gx, 0.5, G.W - 0.5); gz = clamp(gz, 0.5, G.H - 0.5);
    steer(m, u, gx, gz);

    // ---- уклонение ----
    if (m.rand() < L.dodge) for (const q of m.shots) {
      if (q.team === u.team) continue;
      const rx = u.x - q.x, rz = u.z - q.z, sp = Math.hypot(q.vx, q.vz), al = (rx * q.vx + rz * q.vz) / sp;
      if (al < 0 || al > 5) continue;
      const side = (rx * q.vz - rz * q.vx) / sp;
      if (Math.abs(side) < 0.8) { const k = side >= 0 ? 1 : -1; u.input.mx = (q.vz / sp) * k; u.input.mz = (-q.vx / sp) * k; s.next = 0.18; break; }
    }
    if (m.rand() < L.dodge) for (const l of m.lobs) if (l.team !== u.team && l.type !== 'zone' && dist(l, u) < 2.2) {
      const d = dist(l, u) || 1; u.input.mx = (u.x - l.x) / d; u.input.mz = (u.z - l.z) / d; s.next = 0.25; break;
    }

    if (u.root > 0) u.input.mx = u.input.mz = 0;

    // ---- стрельба ----
    const jitter = (o) => { const a = (m.rand() + m.rand() - 1) * L.aim, c = Math.cos(a), q = Math.sin(a); return { x: o.x * c - o.z * q, z: o.x * q + o.z * c, d: o.d * (1 + (m.rand() - 0.5) * L.aim) }; };
    if (target && sight && td < range * 0.97 && !(u.shield > 0.4 && td > range * 0.8)) {
      const patient = u.hero === 'yuki' ? u.ammo >= 1 : u.ammo >= (td < range * 0.6 ? 1 : 1.6);
      if (patient) u.input.attack = jitter(G.aimAt(m, u, target, u.def.attack));
    }
    if (u.gcd <= 0) gadgetLogic(m, u, target, td, sight, hpk, pals, seen, mode);
    if (u.sup >= 1) superLogic(m, u, target, td, sight, hpk, pals, seen, jitter);
  };

  function superLogic(m, u, target, td, sight, hpk, pals, seen, jitter) {
    const S = u.def.sup;
    if (S.kind === 'healzone') {
      const team = pals.filter((o) => o.kind === 'hero').concat(u);
      let best = null, need = 0;
      for (const o of team) {
        if (dist(o, u) > S.range) continue;
        const n = team.reduce((k, q) => k + (dist(q, o) < S.radius ? (q.max - q.hp) / q.max : 0), 0);
        if (n > need) { need = n; best = o; }
      }
      if (best && need > 0.6) u.input.sup = { x: best.x - u.x || 0.01, z: best.z - u.z, d: dist(best, u) };
      return;
    }
    if (!target) return;
    if (S.kind === 'shock' && td < S.range * 0.8) u.input.sup = jitter(G.aimAt(m, u, target, S));
    if (S.kind === 'dash' && td < S.range && (target.hp <= S.dmg * 1.3 || (hpk < 0.5 && hpk > 0.15) || target.hearts > 3)) {
      const a = G.aimAt(m, u, target, S); u.input.sup = { x: a.x, z: a.z, d: a.d + 1 };
    }
    if (S.kind === 'court') { const n = seen.filter((o) => dist(o, u) < S.radius).length; if (n > 1 || (n && (hpk < 0.55 || target.hp < target.max * 0.5))) u.input.sup = { x: 0, z: 1, d: 1 }; }
    if (S.kind === 'leap' && td < S.range && (target.hp <= S.dmg * 1.4 || target.hearts > 3 || (hpk > 0.5 && td > 3))) u.input.sup = jitter(G.aimAt(m, u, target, S));
    if ((S.kind === 'freeze' || S.kind === 'hole') && td < S.range) {
      const n = seen.filter((o) => dist(o, target) < S.radius).length;
      if (n > 1 || td < 5 || target.hearts > 3) u.input.sup = jitter(G.aimAt(m, u, target, S));
    }
    if (S.kind === 'bear' && td < 8) { const a = G.aimAt(m, u, target, S); u.input.sup = { x: a.x, z: a.z, d: Math.min(S.range, td * 0.6) }; }
  }

  // Когда нажимать гаджет. Не идеально вовремя: на лёгком уровне боты часто про него забывают.
  function gadgetLogic(m, u, target, td, sight, hpk, pals, seen, mode) {
    const g = u.gadget, L = u.level;
    if (m.rand() > (L.dodge < 0.1 ? 0.15 : 0.45)) return;
    const go = (x, z) => (u.input.gad = { x, z });
    const tx = target ? target.x - u.x : 0, tz = target ? target.z - u.z : 0;
    const hot = target && td < u.def.attack.range, close = target && td < 3;
    switch (g.kind) {
      case 'rush': if (target && td < 4 && td > 1 && hpk > 0.35 && m.clear(u.x, u.z, target.x, target.z, 0.3)) go(tx, tz); break;
      case 'ignite': if (hot && u.ammo >= 1 && td < 3.8) go(0, 0); break;
      case 'cheer': if (pals.concat(u).filter((o) => o.kind === 'hero' && dist(o, u) < g.r).reduce((k, o) => k + Math.min(g.heal, o.max - o.hp), 0) > 1500) go(0, 0); break;
      case 'flash': if (seen.filter((o) => dist(o, u) < 3).length > 1 || (close && hpk < 0.5)) go(0, 0); break;
      case 'stealth': if ((mode === 'flee' && td < 6) || (target && td > 5 && td < 9 && hpk > 0.6)) go(0, 0); break;
      case 'behind': if (target && td < g.range && td > 2 && u.ammo >= 2 && hpk > 0.45) go(tx, tz); break;
      case 'wall': if (target && sight && td < 5 && hpk < 0.65) go(tx, tz); break;
      case 'hop': if (close) go(tx, tz); break;
      case 'tea': if (u.max - u.hp > g.heal * 0.9 || (hpk < 0.7 && m.units.some((o) => o.owner === u))) go(0, 0); break;
      case 'hedge': if (hot && hpk < 0.6) go(0, 0); break;
      case 'reflect': if (m.shots.some((s) => s.team !== u.team && dist(s, u) < 3 && (u.x - s.x) * s.vx + (u.z - s.z) * s.vz > 0)) go(0, 0); break;
      case 'guard': if (hot && hpk < 0.75) go(0, 0); break;
      case 'sprint': if (mode === 'flee' || mode === 'heart' || mode === 'hunt') go(0, 0); break;
      case 'triple': if (hot && td < 5.5) go(tx, tz); break;
      case 'blink': if (mode === 'flee' && target) go(-tx, -tz); break;
      case 'trap': if (close || mode === 'hold' || (mode === 'stage' && m.rand() < 0.2)) go(0, 0); break;
    }
  }

  G.thinkBear = function (m, b, dt) {
    b.life -= dt; b.bite -= dt;
    if (b.life <= 0) { m.kill(b); return; }
    let t = null, bd = 10;
    for (const o of m.units) if (!o.dead && !o.air && o.team !== b.team && m.visible(b.team, o)) { const d = dist(o, b); if (d < bd) { bd = d; t = o; } }
    b.ai.next = (b.ai.next || 0) - dt;
    if (t && bd < 1.05) {
      b.input.mx = b.input.mz = 0; b.dir = Math.atan2(t.x - b.x, t.z - b.z);
      if (b.bite <= 0 && b.frozen <= 0) { b.bite = 0.75; b.attackT = m.t; m.emit('bite', { u: b }); m.hurt(t, b.owner.def.sup.dmg, b.owner, { sup: true }); }
    } else if (b.ai.next <= 0) {
      b.ai.next = 0.2;
      if (t) steer(m, b, t.x, t.z);
      else if (dist(b, b.owner) > 1.6 && !b.owner.dead) steer(m, b, b.owner.x, b.owner.z);
      else b.input.mx = b.input.mz = 0;
    }
  };
})(typeof window !== 'undefined' ? window.G : globalThis.G);
