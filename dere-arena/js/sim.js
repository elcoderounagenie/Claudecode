// Правила боя без графики и звука: можно гонять в тестах через node.
(function (G) {
  'use strict';
  const R = G.RULES;
  const W = G.MAP[0].length, H = G.MAP.length;
  G.W = W; G.H = H;
  const UR = 0.36; // радиус героини
  const TAU = Math.PI * 2;

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  G.clamp = clamp; G.dist = dist;

  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  class Match {
    // teams: [[id,id,id],[id,id,id]]; первая в команде 0 — игрок (если player)
    constructor({ teams, level = 'normal', seed = 1, player = true }) {
      this.rand = rng(seed);
      this.grid = G.MAP.map((r) => r.split(''));
      this.gridVersion = 0;
      this.t = 0;
      this.over = null;
      this.hearts = []; this.shots = []; this.lobs = []; this.zones = []; this.pending = [];
      this.events = [];
      this.heartT = 1.5;
      this.lead = -1; this.count = R.countdown; // какая команда держит отсчёт
      this.nextId = 1;
      this.level = G.LEVELS[level];
      this.units = [];
      teams.forEach((ids, team) => ids.forEach((id, i) => {
        const u = this.makeUnit(id, team, i);
        u.isPlayer = player && team === 0 && i === 0;
        u.level = team === 0 ? G.LEVELS.normal : this.level;
        this.units.push(u);
      }));
      this.player = this.units[0];
    }

    makeUnit(id, team, slot) {
      const def = G.HEROES[id];
      const [x, z] = G.SPAWNS[team][slot];
      return {
        id: this.nextId++, kind: 'hero', hero: id, def, team, slot, x, z, px: x, pz: z,
        dir: team === 0 ? Math.PI : 0, hp: def.hp, max: def.hp, speed: def.speed,
        ammo: R.ammoMax, sup: 0, hearts: 0, dead: false, respawn: 0,
        lastHurt: -9, lastShot: -9, reveal: -9, slow: 0, frozen: 0, haste: 0, shield: R.spawnShield,
        kx: 0, kz: 0, mark: 0, markT: 0, burst: 0, attackT: -9, moving: false,
        input: { mx: 0, mz: 0, attack: null, sup: null }, ai: {},
        stats: { dmg: 0, heal: 0, kills: 0, deaths: 0, hearts: 0 },
      };
    }

    emit(type, data) { this.events.push(Object.assign({ type }, data)); }

    // ---------- карта ----------
    cell(x, z) {
      const cx = Math.floor(x), cz = Math.floor(z);
      return cx < 0 || cz < 0 || cx >= W || cz >= H ? '#' : this.grid[cz][cx];
    }
    solid(x, z) { const c = this.cell(x, z); return c === '#' || c === 'K' || c === 'W'; }
    wall(x, z) { const c = this.cell(x, z); return c === '#' || c === 'K'; }
    inBush(u) { return this.cell(u.x, u.z) === 'B'; }

    free(x, z, r) {
      if (x < r || z < r || x > W - r || z > H - r) return false;
      for (let cz = Math.floor(z - r); cz <= Math.floor(z + r); cz++)
        for (let cx = Math.floor(x - r); cx <= Math.floor(x + r); cx++)
          if (this.solid(cx + 0.5, cz + 0.5)) {
            const dx = x - clamp(x, cx, cx + 1), dz = z - clamp(z, cz, cz + 1);
            if (dx * dx + dz * dz < r * r) return false;
          }
      return true;
    }

    // Свободна ли прямая для ходьбы (r > 0) или для выстрела (walls)
    clear(ax, az, bx, bz, r) {
      const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.25) || 1;
      for (let i = 1; i <= n; i++) {
        const x = ax + ((bx - ax) * i) / n, z = az + ((bz - az) * i) / n;
        if (r ? !this.free(x, z, r) : this.wall(x, z)) return false;
      }
      return true;
    }

    pushOut(u) {
      const r = UR;
      u.x = clamp(u.x, r, W - r); u.z = clamp(u.z, r, H - r);
      if (this.solid(u.x, u.z)) { // оказались внутри стены: ближайшее свободное место
        search: for (let d = 0.2; d < 6; d += 0.2) for (let a = 0; a < 16; a++) {
          const x = u.x + Math.cos((a / 16) * TAU) * d, z = u.z + Math.sin((a / 16) * TAU) * d;
          if (this.free(x, z, r)) { u.x = x; u.z = z; break search; }
        }
      }
      for (let k = 0; k < 2; k++)
        for (let cz = Math.floor(u.z - r); cz <= Math.floor(u.z + r); cz++)
          for (let cx = Math.floor(u.x - r); cx <= Math.floor(u.x + r); cx++) {
            if (cx < 0 || cz < 0 || cx >= W || cz >= H || !this.solid(cx + 0.5, cz + 0.5)) continue;
            const nx = clamp(u.x, cx, cx + 1), nz = clamp(u.z, cz, cz + 1);
            let dx = u.x - nx, dz = u.z - nz, d = Math.hypot(dx, dz);
            if (d >= r) continue;
            if (d > 1e-6) { u.x = nx + (dx / d) * r; u.z = nz + (dz / d) * r; }
          }
      u.x = clamp(u.x, r, W - r); u.z = clamp(u.z, r, H - r);
    }

    breakWalls(test) {
      let n = 0;
      for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
        const c = this.grid[z][x];
        if ((c === '#' || c === 'K' || c === 'B') && test(x + 0.5, z + 0.5)) {
          this.grid[z][x] = '.'; n++;
          this.emit('break', { x: x + 0.5, z: z + 0.5, cell: c });
        }
      }
      if (n) this.gridVersion++;
    }

    // ---------- видимость ----------
    visible(team, u) {
      if (u.team === team || u.kind !== 'hero') return true;
      if (!this.inBush(u) || this.t - u.reveal < 0.8) return true;
      const r = u.hero === 'midori' ? 1 : R.bushReveal;
      for (const o of this.units) {
        if (o.dead || o.team !== team) continue;
        if (dist(o, u) < r) return true;
        if (o.hero === 'ayame' && o.mark === u.id && o.markT > 0) return true;
      }
      return false;
    }

    teamHearts(team) {
      let n = 0;
      for (const u of this.units) if (u.team === team && !u.dead) n += u.hearts;
      return n;
    }

    // ---------- урон и лечение ----------
    hurt(u, dmg, src, opt = {}) {
      if (u.dead || u.shield > 0 || this.over) return 0;
      if (src) {
        if (src.team === 1 && src.level) dmg *= src.level.dmg;
        if (src.hero === 'ayame' && src.mark === u.id && src.markT > 0) dmg *= 1.2;
      }
      dmg = Math.round(dmg);
      const real = Math.min(dmg, u.hp);
      u.hp -= dmg; u.lastHurt = this.t; u.reveal = this.t;
      this.emit('hit', { u, dmg, src });
      if (src && src.stats) {
        src.stats.dmg += real;
        if (!opt.sup && u.kind === 'hero') this.charge(src, dmg);
        if (src.hero === 'ayame' && u.kind === 'hero') {
          if (src.mark !== u.id || src.markT <= 0) this.emit('mark', { u: src, target: u });
          src.mark = u.id; src.markT = 6;
        }
      }
      if (u.hp <= 0) this.kill(u, src);
      else if (u.kind === 'hero' && u.hp / u.max < 0.35 && !u.wasLow) { u.wasLow = true; this.emit('low', { u }); }
      return real;
    }

    charge(u, dmg) {
      const was = u.sup;
      u.sup = Math.min(1, u.sup + dmg / u.def.sup.cost);
      if (was < 1 && u.sup >= 1) this.emit('charged', { u });
    }

    heal(u, amount, src) {
      if (u.dead || u.hp >= u.max) return 0;
      const real = Math.min(amount, u.max - u.hp);
      u.hp += real;
      if (u.hp / u.max > 0.6) u.wasLow = false;
      if (src && src.stats) src.stats.heal += real;
      return real;
    }

    kill(u, src) {
      u.hp = 0; u.dead = true;
      if (u.kind !== 'hero') { this.emit('petdeath', { u }); return; }
      u.respawn = R.respawn; u.stats.deaths++; u.burst = 0; u.frozen = 0; u.slow = 0; u.kx = u.kz = 0;
      if (src && src.stats) src.stats.kills++;
      for (let i = 0; i < u.hearts; i++) this.dropHeart(u.x, u.z, 1.4);
      const lost = u.hearts; u.hearts = 0;
      this.emit('kill', { u, src, lost });
    }

    dropHeart(x, z, spread) {
      let tx = x, tz = z;
      for (let k = 0; k < 14; k++) {
        const a = this.rand() * TAU, d = 0.5 + this.rand() * spread;
        const nx = x + Math.cos(a) * d, nz = z + Math.sin(a) * d;
        if (this.free(nx, nz, 0.3)) { tx = nx; tz = nz; break; }
      }
      this.hearts.push({ id: this.nextId++, x: tx, z: tz, fx: x, fz: z, born: this.t });
    }

    // ---------- атаки ----------
    attack(u, dx, dz, d) {
      if (u.dead || u.frozen > 0 || u.ammo < 1 || this.over || this.t - u.attackT < R.attackGap) return false;
      const a = u.def.attack, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      u.ammo -= 1; u.attackT = this.t; u.lastShot = this.t; u.reveal = this.t; u.shield = 0;
      u.dir = Math.atan2(dx, dz);
      this.emit('attack', { u });
      if (a.kind === 'cone') {
        for (let i = 0; i < a.n; i++) this.shoot(u, u.dir + (i / (a.n - 1) - 0.5) * a.spread);
      } else if (a.kind === 'bolt') this.shoot(u, u.dir);
      else if (a.kind === 'burst') { this.shoot(u, u.dir); u.burst = a.n - 1; u.burstT = a.gap; u.burstDir = u.dir; }
      else if (a.kind === 'lob') this.lob(u, dx, dz, clamp(d || a.range, 1, a.range), a.time, 'book');
      return true;
    }

    shoot(u, ang) {
      const a = u.def.attack, vx = Math.sin(ang), vz = Math.cos(ang);
      this.shots.push({ id: this.nextId++, u, team: u.team, x: u.x + vx * 0.3, z: u.z + vz * 0.3, px: u.x, pz: u.z,
        vx: vx * a.speed, vz: vz * a.speed, left: a.range, range: a.range, a, dir: ang });
    }

    lob(u, dx, dz, d, time, type) {
      this.lobs.push({ id: this.nextId++, u, team: u.team, type, fx: u.x, fz: u.z,
        x: clamp(u.x + dx * d, 0.3, W - 0.3), z: clamp(u.z + dz * d, 0.3, H - 0.3), t: 0, time });
    }

    useSuper(u, dx, dz, d) {
      if (u.dead || u.frozen > 0 || u.sup < 1 || this.over) return false;
      const s = u.def.sup, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len; d = clamp(d === undefined ? s.range : d, 0.5, s.range);
      u.sup = 0; u.attackT = this.t; u.lastShot = this.t; u.reveal = this.t; u.shield = 0;
      u.dir = Math.atan2(dx, dz);
      this.emit('super', { u, dx, dz });
      const foes = this.units.filter((o) => !o.dead && o.team !== u.team);
      if (s.kind === 'shock') {
        const inCone = (x, z, pad) => {
          const ex = x - u.x, ez = z - u.z, e = Math.hypot(ex, ez);
          if (e > s.range + pad) return false;
          return e < 0.8 || Math.acos(clamp((ex * dx + ez * dz) / e, -1, 1)) < s.half + pad / e;
        };
        for (const o of foes) if (inCone(o.x, o.z, UR)) {
          const e = dist(o, u) || 1;
          this.hurt(o, s.dmg, u, { sup: true });
          if (!o.dead) { o.kx = ((o.x - u.x) / e) * s.knock; o.kz = ((o.z - u.z) / e) * s.knock; }
        }
        this.breakWalls((x, z) => inCone(x, z, 0.1));
      } else if (s.kind === 'healzone') this.lob(u, dx, dz, d, 0.45, 'zone');
      else if (s.kind === 'freeze') this.lob(u, dx, dz, d, 0.5, 'freeze');
      else if (s.kind === 'dash') {
        let bx = u.x, bz = u.z;
        for (let k = d; k > 0; k -= 0.2) {
          const x = u.x + dx * k, z = u.z + dz * k;
          if (this.free(x, z, UR)) { bx = x; bz = z; break; }
        }
        const ax = u.x, az = u.z, L2 = (bx - ax) ** 2 + (bz - az) ** 2 || 1;
        let got = 0;
        for (const o of foes) {
          const k = clamp(((o.x - ax) * (bx - ax) + (o.z - az) * (bz - az)) / L2, 0, 1);
          if (Math.hypot(o.x - ax - (bx - ax) * k, o.z - az - (bz - az) * k) < 1.15) got += this.hurt(o, s.dmg, u, { sup: true });
        }
        this.emit('dash', { u, ax, az, bx, bz });
        u.x = u.px = bx; u.z = u.pz = bz; u.kx = u.kz = 0;
        if (got) this.heal(u, got * s.leech, u);
      } else if (s.kind === 'bear') this.lob(u, dx, dz, d, 0.45, 'bear');
      return true;
    }

    land(l) {
      const u = l.u;
      const foes = this.units.filter((o) => !o.dead && o.team !== l.team);
      const s = u.def.sup, a = u.def.attack;
      this.emit('land', { l });
      if (l.type === 'book') {
        for (const o of foes) if (dist(o, l) < a.radius + UR * 0.6) this.hurt(o, a.dmg, u);
      } else if (l.type === 'freeze') {
        for (const o of foes) if (dist(o, l) < s.radius + UR * 0.6) {
          this.hurt(o, s.dmg, u, { sup: true });
          if (!o.dead && o.shield <= 0) { o.frozen = s.time; this.emit('frozen', { u: o }); }
        }
      } else if (l.type === 'zone') {
        this.zones.push({ id: this.nextId++, u, team: l.team, x: l.x, z: l.z, r: s.radius, left: s.time, tick: 0, heal: s.heal });
      } else if (l.type === 'bear') {
        for (const o of this.units) if (o.kind === 'bear' && o.owner === u && !o.dead) this.kill(o);
        const b = { id: this.nextId++, kind: 'bear', team: l.team, owner: u, x: l.x, z: l.z, px: l.x, pz: l.z, dir: u.dir,
          hp: s.hp, max: s.hp, speed: s.speed, dead: false, shield: 0, slow: 0, frozen: 0, haste: 0, kx: 0, kz: 0,
          life: s.time, bite: 0, attackT: -9, lastHurt: -9, reveal: -9, ai: {}, input: { mx: 0, mz: 0 }, level: u.level };
        this.pushOut(b); b.px = b.x; b.pz = b.z;
        this.units.push(b);
      }
    }

    // ---------- шаг ----------
    step(dt) {
      if (this.over) return;
      this.t += dt;
      const R2 = R;
      this.tick = (this.tick || 0) + 1; // очередь ходов чередуется, чтобы ни одна команда не была всегда первой
      const order = this.tick % 2 ? this.units.slice() : this.units.slice().reverse();
      for (const u of order) {
        u.px = u.x; u.pz = u.z;
        if (u.dead) {
          if (u.kind === 'hero' && (u.respawn -= dt) <= 0) this.respawn(u);
          continue;
        }
        if (u.kind === 'hero') { if (!u.isPlayer) G.think(this, u, dt); }
        else G.thinkBear(this, u, dt);
        this.move(u, dt);
        if (u.kind === 'hero') this.upkeep(u, dt);
      }
      this.units = this.units.filter((u) => u.kind === 'hero' || !u.dead);
      this.separate();
      this.stepShots(dt);
      for (const l of this.lobs) { l.t += dt; if (l.t >= l.time) { l.done = true; this.land(l); } }
      this.lobs = this.lobs.filter((l) => !l.done);
      for (const z of this.zones) {
        z.left -= dt; z.tick -= dt;
        const pulse = z.tick <= 0; if (pulse) z.tick += 0.5;
        for (const o of this.units) if (!o.dead && o.team === z.team && dist(o, z) < z.r + 0.2) {
          o.haste = 0.3;
          if (pulse) { const h = this.heal(o, z.heal / 2, z.u); if (h > 0) this.emit('heal', { u: o, amount: h, src: z.u }); }
        }
      }
      this.zones = this.zones.filter((z) => z.left > 0);
      this.stepHearts(dt);
      this.stepScore(dt);
      if (!this.over && this.t >= R2.matchTime) {
        const a = this.teamHearts(0), b = this.teamHearts(1);
        this.finish(a > b ? 0 : b > a ? 1 : -1, 'time');
      }
    }

    respawn(u) {
      const [x, z] = G.SPAWNS[u.team][u.slot];
      Object.assign(u, { x, z, px: x, pz: z, hp: u.max, ammo: R.ammoMax, dead: false, shield: R.spawnShield,
        frozen: 0, slow: 0, haste: 0, wasLow: false, dir: u.team === 0 ? Math.PI : 0, ai: {} });
      this.emit('respawn', { u });
    }

    move(u, dt) {
      u.shield = Math.max(0, u.shield - dt); u.slow = Math.max(0, u.slow - dt);
      u.frozen = Math.max(0, u.frozen - dt); u.haste = Math.max(0, u.haste - dt);
      let { mx, mz } = u.input;
      const m = Math.hypot(mx, mz);
      u.moving = false;
      if (u.frozen <= 0 && m > 0.12) {
        const k = Math.min(1, m) / m;
        let sp = u.speed;
        if (u.slow > 0) sp *= 0.65;
        if (u.haste > 0) sp *= 1.2;
        if (u.hero === 'akane' && u.hp / u.max < 0.4) sp *= 1.18;
        u.x += mx * k * sp * dt; u.z += mz * k * sp * dt;
        u.moving = true;
        if (this.t - u.attackT > 0.42) {
          const want = Math.atan2(mx, mz);
          let d = ((want - u.dir + Math.PI) % TAU + TAU) % TAU - Math.PI;
          u.dir += d * Math.min(1, dt * 14);
        }
      }
      if (u.kx || u.kz) {
        u.x += u.kx * dt; u.z += u.kz * dt;
        const f = Math.max(0, 1 - 5 * dt); u.kx *= f; u.kz *= f;
        if (Math.hypot(u.kx, u.kz) < 0.3) u.kx = u.kz = 0;
      }
      this.pushOut(u);
    }

    upkeep(u, dt) {
      const flustered = u.hero === 'akane' && u.hp / u.max < 0.4;
      u.ammo = Math.min(R.ammoMax, u.ammo + (dt / u.def.reload) * (flustered ? 1.35 : 1));
      u.markT = Math.max(0, u.markT - dt);
      if (u.mark) { const o = this.units.find((q) => q.id === u.mark); if (!o || o.dead) { u.mark = 0; u.markT = 0; } }
      if (u.burst > 0 && u.frozen <= 0 && (u.burstT -= dt) <= 0) { u.burst--; u.burstT += u.def.attack.gap; this.shoot(u, u.burstDir); }
      const delay = u.hero === 'midori' ? 1.8 : R.regenDelay;
      if (this.t - Math.max(u.lastHurt, u.lastShot) > delay) this.heal(u, u.max * R.regenRate * dt);
      if (u.hero === 'himari')
        for (const o of this.units) if (o !== u && !o.dead && o.team === u.team && dist(o, u) < 3) this.heal(o, 110 * dt, u);
      const inp = u.input;
      if (inp.sup) { const s = inp.sup; inp.sup = null; this.useSuper(u, s.x, s.z, s.d); }
      if (inp.attack) {
        const a = inp.attack;
        const done = this.attack(u, a.x, a.z, a.d);
        // нажатие чуть раньше времени не пропадает, а ждёт до a.until
        if (done || !(a.until > this.t)) inp.attack = null;
      }
    }

    separate() {
      const L = this.units;
      for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
        const a = L[i], b = L[j];
        if (a.dead || b.dead) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), min = 0.6;
        if (d >= min || d < 1e-5) continue;
        const k = ((min - d) / d) * 0.25;
        a.x -= dx * k; a.z -= dz * k; b.x += dx * k; b.z += dz * k;
        this.pushOut(a); this.pushOut(b);
      }
    }

    stepShots(dt) {
      for (const s of this.shots) {
        s.px = s.x; s.pz = s.z;
        const sp = Math.hypot(s.vx, s.vz), n = Math.ceil((sp * dt) / 0.15);
        for (let i = 0; i < n && !s.done; i++) {
          s.x += (s.vx * dt) / n; s.z += (s.vz * dt) / n; s.left -= (sp * dt) / n;
          if (this.wall(s.x, s.z)) { s.done = true; this.emit('pop', { s, wall: true }); break; }
          for (const o of this.units) {
            if (o.dead || o.team === s.team || Math.hypot(o.x - s.x, o.z - s.z) > s.a.r + UR) continue;
            s.done = true;
            const far = s.a.far ? 1 + s.a.far * (1 - Math.max(0, s.left) / s.range) : 1;
            if (s.a.slow && o.shield <= 0) o.slow = s.a.slow;
            this.hurt(o, s.a.dmg * far, s.u);
            if (s.a.healOnHit) for (const f of this.units)
              if (!f.dead && f.team === s.team && (f === s.u || dist(f, s.u) < s.a.healR)) {
                const h = this.heal(f, s.a.healOnHit, s.u);
                if (h > 0) this.emit('heal', { u: f, amount: h, src: s.u });
              }
            this.emit('pop', { s });
            break;
          }
          if (!s.done && s.left <= 0) { s.done = true; this.emit('pop', { s, fade: true }); }
        }
      }
      this.shots = this.shots.filter((s) => !s.done);
    }

    stepHearts(dt) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = R.heartEvery;
        if (this.hearts.length < 12) { this.dropHeart(W / 2, H / 2, 1.3); this.emit('heartspawn', {}); }
      }
      for (const h of this.hearts) {
        if (this.t - h.born < 0.5) continue;
        let best = null, bd = 0.75;
        for (const u of this.units) if (u.kind === 'hero' && !u.dead) { const d = dist(u, h); if (d < bd) { bd = d; best = u; } }
        if (best) { h.done = true; best.hearts++; best.stats.hearts++; this.emit('pickup', { u: best, h }); }
      }
      this.hearts = this.hearts.filter((h) => !h.done);
    }

    stepScore(dt) {
      const a = this.teamHearts(0), b = this.teamHearts(1);
      const lead = a >= R.heartsToWin && a > b ? 0 : b >= R.heartsToWin && b > a ? 1 : -1;
      if (lead !== this.lead) { this.lead = lead; this.count = R.countdown; this.emit('lead', { team: lead }); }
      if (lead >= 0 && (this.count -= dt) <= 0) this.finish(lead, 'hearts');
    }

    finish(team, why) { this.over = { team, why }; this.emit('over', { team, why }); }

    // Лучшая в матче: урон, лечение, убийства и сердца в одной сумме
    mvp() {
      const score = (u) => u.stats.dmg + u.stats.heal * 0.8 + u.stats.kills * 1500 + u.stats.hearts * 500 - u.stats.deaths * 400;
      const pool = this.units.filter((u) => u.kind === 'hero' && (this.over.team < 0 || u.team === this.over.team));
      return pool.sort((x, y) => score(y) - score(x))[0];
    }
  }

  // Автоприцел: ближайший видимый враг с упреждением
  G.autoAim = function (m, u, useSuper) {
    const a = useSuper ? u.def.sup : u.def.attack;
    let best = null, bd = 1e9;
    for (const o of m.units) {
      if (o.dead || o.team === u.team || !m.visible(u.team, o)) continue;
      let d = dist(o, u) + (o.kind === 'bear' ? 1.5 : 0);
      if (!useSuper && a.kind !== 'lob' && !m.clear(u.x, u.z, o.x, o.z, 0)) d += 5; // за стеной — в последнюю очередь
      if (d < bd) { bd = d; best = o; }
    }
    if (useSuper && a.kind === 'healzone') return { x: 0, z: u.team ? -1 : 1, d: 0.5 };
    if (!best || dist(best, u) > a.range + 0.6) return { x: Math.sin(u.dir), z: Math.cos(u.dir), d: a.range * 0.7 };
    return Object.assign(G.aimAt(m, u, best, a), { o: best });
  };

  // Помощь в прицеле: если целишься почти во врага, доводит до него
  G.assist = function (m, u, aim, useSuper) {
    const a = useSuper ? u.def.sup : u.def.attack, spot = a.kind === 'lob' || a.kind === 'freeze';
    if (a.kind === 'healzone' || a.kind === 'bear') return aim;
    let best = null, bd = 1;
    for (const o of m.units) {
      if (o.dead || o.team === u.team || !m.visible(u.team, o) || dist(o, u) > a.range + 0.8) continue;
      const q = G.aimAt(m, u, o, a);
      let d = Math.abs(Math.atan2(aim.x * q.z - aim.z * q.x, aim.x * q.x + aim.z * q.z)) / 0.24;
      if (spot) { const k = aim.d / (Math.hypot(aim.x, aim.z) || 1); d = Math.hypot(aim.x * k - q.x, aim.z * k - q.z) / 1.7; }
      if (d < bd) { bd = d; best = Object.assign(q, { o }); }
    }
    return best ? Object.assign({}, aim, best) : aim;
  };

  G.aimAt = function (m, u, o, a) {
    const vx = (o.x - o.px) * 60, vz = (o.z - o.pz) * 60, d0 = dist(o, u);
    const t = a.time && (a.kind === 'lob' || a.kind === 'freeze') ? (a.kind === 'freeze' ? 0.5 : a.time) : a.speed && a.kind !== 'bear' ? d0 / a.speed : 0;
    const x = o.x + vx * t * 0.85 - u.x, z = o.z + vz * t * 0.85 - u.z;
    return { x, z, d: Math.hypot(x, z) };
  };

  G.Match = Match;
})(typeof window !== 'undefined' ? window.G : globalThis.G);
