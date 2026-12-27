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

  // Временные состояния: обнуляются при возрождении
  const fresh = () => ({ slow: 0, frozen: 0, haste: 0, root: 0, armor: 0, armorT: 0, stealth: 0, burnT: 0, burnDps: 0, burnSrc: null,
    weak: 0, power: 0, reflect: 0, sprint: 0, runT: 0, still: 0, ignite: false, air: null, rush: null });

  class Match {
    // teams: [[id,id,id],[id,id,id]]; первая в команде 0 — игрок (если player)
    // builds: такая же раскладка, у каждой {g, s}: какой гаджет и какой характер выбран (0 или 1)
    constructor({ teams, level = 'normal', seed = 1, player = true, mode = 'hearts', map, builds }) {
      this.rand = rng(seed);
      this.mode = mode; this.rules = G.MODES[mode];
      this.mapId = map || this.rules.maps[0]; this.map = G.MAPS[this.mapId];
      this.grid = this.map.rows.map((r) => r.split(''));
      this.gridVersion = 0; this.temps = [];
      this.t = 0;
      this.over = null;
      this.hearts = []; this.shots = []; this.lobs = []; this.zones = []; this.items = [];
      this.events = [];
      this.heartT = 1.5; this.itemT = 9;
      this.lead = -1; this.count = R.countdown; // какая команда держит отсчёт
      this.points = [0, 0]; this.holder = -1; // захват
      this.round = 1; this.roundT = 0; this.breakT = 0; this.storm = G.STORM.max; // нокаут
      this.nextId = 1;
      this.level = G.LEVELS[level];
      this.units = [];
      teams.forEach((ids, team) => ids.forEach((id, i) => {
        const u = this.makeUnit(id, team, i, (builds && builds[team] && builds[team][i]) || { g: 0, s: 0 });
        u.isPlayer = player && team === 0 && i === 0;
        u.level = team === 0 ? G.LEVELS.normal : this.level;
        if (mode === 'training' && team === 1) { u.dummy = true; u.x = u.px = 6.5 + i * 4; u.z = u.pz = i === 1 ? 20.5 : 22.5; u.home = [u.x, u.z]; u.dir = 0; u.shield = 0; }
        this.units.push(u);
      }));
      this.player = this.units[0];
    }

    makeUnit(id, team, slot, build) {
      const def = G.HEROES[id];
      const [x, z] = G.SPAWNS[team][slot];
      return {
        id: this.nextId++, kind: 'hero', hero: id, def, team, slot, x, z, px: x, pz: z,
        star: def.stars[build.s].id, build, gadget: def.gadgets[build.g], gcd: 3,
        dir: team === 0 ? Math.PI : 0, hp: def.hp, max: def.hp, speed: def.speed,
        ammo: R.ammoMax, sup: 0, hearts: 0, dead: false, respawn: 0,
        lastHurt: -9, lastShot: -9, reveal: -9, shield: R.spawnShield, attackT: -9, moving: false, vx: 0, vz: 0,
        kx: 0, kz: 0, mark: 0, markT: 0, lastFoe: 0, burst: 0, streak: 0, streakT: -9, casts: 0, hitBy: {},
        ...fresh(),
        input: { mx: 0, mz: 0, attack: null, sup: null, gad: null }, ai: {},
        stats: { dmg: 0, heal: 0, kills: 0, deaths: 0, hearts: 0, zone: 0, gad: 0 },
      };
    }

    emit(type, data) { this.events.push(Object.assign({ type }, data)); }

    // ---------- карта ----------
    cell(x, z) {
      const cx = Math.floor(x), cz = Math.floor(z);
      return cx < 0 || cz < 0 || cx >= W || cz >= H ? '#' : this.grid[cz][cx];
    }
    solid(x, z) { const c = this.cell(x, z); return c === '#' || c === 'K' || c === 'W' || c === 'I'; }
    wall(x, z) { const c = this.cell(x, z); return c === '#' || c === 'K' || c === 'I'; }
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
        if ((c === '#' || c === 'K' || c === 'B' || c === 'I') && test(x + 0.5, z + 0.5)) {
          this.grid[z][x] = '.'; n++;
          this.emit('break', { x: x + 0.5, z: z + 0.5, cell: c });
        }
      }
      if (n) this.gridVersion++;
    }

    // стена или куст на время: на свободные клетки
    grow(cells, type, time) {
      let n = 0;
      for (const [x, z] of cells) {
        if (x < 0 || z < 0 || x >= W || z >= H || this.grid[z][x] !== '.') continue;
        if (type === 'I' && this.units.some((o) => !o.dead && Math.abs(o.x - x - 0.5) < 0.5 + UR && Math.abs(o.z - z - 0.5) < 0.5 + UR)) continue;
        this.grid[z][x] = type; this.temps.push({ x, z, type, left: time }); n++;
      }
      if (n) this.gridVersion++;
      return n;
    }
    stepTemps(dt) {
      if (!this.temps.length) return;
      let ch = false;
      for (const q of this.temps) if ((q.left -= dt) <= 0) { if (this.grid[q.z][q.x] === q.type) { this.grid[q.z][q.x] = '.'; ch = true; this.emit('melt', { x: q.x + 0.5, z: q.z + 0.5, cell: q.type }); } }
      this.temps = this.temps.filter((q) => q.left > 0);
      if (ch) this.gridVersion++;
    }

    // ---------- видимость ----------
    visible(team, u) {
      if (u.team === team || u.kind !== 'hero') return true;
      if (this.t - u.reveal < 0.8 || u.air) return true;
      const ghost = u.stealth > 0;
      if (!ghost && !this.inBush(u)) return true;
      const r = ghost ? 1.3 : u.star === 'hidden' ? 1 : R.bushReveal;
      for (const o of this.units) {
        if (o.dead || o.team !== team) continue;
        if (dist(o, u) < r) return true;
        if (o.star === 'mark' && o.mark === u.id && o.markT > 0) return true;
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
      if (u.dead || u.shield > 0 || u.air || this.over || this.breakT > 0) return 0;
      if (src) {
        if (src.team === 1 && src.level) dmg *= src.level.dmg;
        if (src.star === 'mark' && src.mark === u.id && src.markT > 0) dmg *= 1.2;
        if (src.star === 'royal' && src.hp / src.max > 0.7) dmg *= 1.15;
        if (src.power > 0) dmg *= 1.18;
        if (src.weak > 0) dmg *= 0.8;
      }
      if (u.star === 'solo' && this.near(u, 5) === 0) dmg *= 0.78;
      if (u.star === 'suite') dmg *= 1 - 0.14 * this.near(u, 5);
      dmg = Math.round(dmg);
      if (u.armor > 0) { // щит принимает урон первым
        const a = Math.min(u.armor, dmg); u.armor -= a; dmg -= a; this.emit('block', { u, dmg: a });
        if (src && src.stats) src.stats.dmg += a;
        if (dmg <= 0) { u.lastHurt = this.t; return a; }
      }
      const real = Math.min(dmg, u.hp);
      u.hp -= dmg; u.lastHurt = this.t; if (!opt.dot) u.reveal = this.t;
      this.emit('hit', { u, dmg, src, dot: opt.dot, crit: opt.crit });
      if (src && src.stats) {
        src.stats.dmg += real; if (u.hitBy) u.hitBy[src.id] = this.t;
        if (!opt.sup && u.kind === 'hero') this.charge(src, dmg);
        if (u.kind === 'hero') {
          src.lastFoe = u.id;
          if (src.star === 'mark') {
            if (src.mark !== u.id || src.markT <= 0) this.emit('mark', { u: src, target: u });
            src.mark = u.id; src.markT = 6;
          }
          if (src.star === 'curse' && !opt.dot) u.weak = 3;
        }
      }
      if (u.hp <= 0) this.kill(u, src);
      else if (u.kind === 'hero' && u.hp / u.max < 0.35 && !u.wasLow) { u.wasLow = true; this.emit('low', { u }); }
      return real;
    }
    near(u, r) { let n = 0; for (const o of this.units) if (o !== u && !o.dead && o.kind === 'hero' && o.team === u.team && dist(o, u) < r) n++; return n; }
    foes(u, r = 1e9) { return this.units.filter((o) => !o.dead && !o.air && o.team !== u.team && dist(o, u) < r); }
    guard(u, amount, time = 5) { if (u.dead) return; u.armor = Math.max(u.armor, amount); u.armorT = time; this.emit('guard', { u }); }

    charge(u, dmg) {
      const was = u.sup;
      u.sup = Math.min(1, u.sup + dmg / u.def.sup.cost);
      if (was < 1 && u.sup >= 1) this.emit('charged', { u });
    }

    heal(u, amount, src) {
      if (u.dead || u.hp >= u.max || (u.weak > 0 && src !== 'food')) return 0;
      const real = Math.min(amount, u.max - u.hp);
      u.hp += real;
      if (u.hp / u.max > 0.6) u.wasLow = false;
      if (src && src.stats) src.stats.heal += real;
      if (src && src.star === 'sunny' && u !== src && amount > 100) u.power = 3;
      return real;
    }

    kill(u, src) {
      u.hp = 0; u.dead = true;
      if (u.kind !== 'hero') { this.emit('petdeath', { u }); return; }
      u.respawn = R.respawn; u.stats.deaths++; u.burst = 0; u.kx = u.kz = u.vx = u.vz = 0; u.streak = 0; Object.assign(u, fresh());
      for (const o of this.units) if (o.star === 'wind' && !o.dead && o.team !== u.team && (o === src || this.t - (u.hitBy[o.id] || -9) < 4)) { o.gcd = 0; o.ammo = R.ammoMax; }
      u.hitBy = {};
      if (src && src.stats) {
        src.stats.kills++;
        if (src.star === 'jealous' && !src.dead) { src.ammo = R.ammoMax; const h = this.heal(src, src.max * 0.3, src); if (h) this.emit('heal', { u: src, amount: h, src }); }
        src.streak = this.t - src.streakT < 7 ? src.streak + 1 : 1; src.streakT = this.t;
        if (src.streak > 1) this.emit('streak', { u: src, n: src.streak });
      }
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
      if (u.dead || u.frozen > 0 || u.air || u.ammo < 1 || this.over || this.t - u.attackT < R.attackGap) return false;
      const a = u.def.attack, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      u.ammo -= 1; u.attackT = this.t; u.lastShot = this.t; u.reveal = this.t; u.shield = 0; u.stealth = 0; u.casts++;
      u.dir = Math.atan2(dx, dz);
      // усиления от характера и гаджетов
      const mod = {};
      if (u.star === 'focus' && u.still >= 1) Object.assign(mod, { pierce: true, k: 1.2, big: 1.35 });
      if (u.star === 'runner' && u.runT >= 2) { Object.assign(mod, { k: 1.35, big: 1.3 }); u.runT = 0; }
      if (u.star === 'seal' && u.casts % 3 === 0) Object.assign(mod, { k: 1.4, big: 1.7 });
      if (u.ignite) { mod.burn = true; u.ignite = false; }
      this.emit('attack', { u, strong: !!mod.k || !!mod.burn });
      if (a.kind === 'cone') {
        for (let i = 0; i < a.n; i++) this.shoot(u, u.dir + (i / (a.n - 1) - 0.5) * a.spread, mod);
      } else if (a.kind === 'burst') { this.shoot(u, u.dir, mod); u.burst = a.n - 1; u.burstT = a.gap; u.burstDir = u.dir; }
      else if (a.kind === 'lob') this.lob(u, dx, dz, clamp(d || a.range, 1, a.range), a.time, 'book');
      else this.shoot(u, u.dir, mod);
      return true;
    }

    shoot(u, ang, mod = {}) {
      const a = u.def.attack, vx = Math.sin(ang), vz = Math.cos(ang);
      this.shots.push({ id: this.nextId++, u, team: u.team, x: u.x + vx * 0.3, z: u.z + vz * 0.3, px: u.x, pz: u.z,
        vx: vx * a.speed, vz: vz * a.speed, left: a.range, range: a.range, a, dir: ang, k: mod.k || 1, big: mod.big || 1, burn: mod.burn,
        r: a.r * (mod.big || 1), pierce: a.pierce || mod.pierce || a.kind === 'boomerang', bounce: a.bounce || 0, hits: new Set() });
    }

    lob(u, dx, dz, d, time, type) {
      this.lobs.push({ id: this.nextId++, u, team: u.team, type, fx: u.x, fz: u.z,
        x: clamp(u.x + dx * d, 0.3, W - 0.3), z: clamp(u.z + dz * d, 0.3, H - 0.3), t: 0, time });
    }

    useSuper(u, dx, dz, d) {
      if (u.dead || u.frozen > 0 || u.air || u.sup < 1 || this.over) return false;
      const s = u.def.sup, len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len; d = clamp(d === undefined ? s.range : d, 0.5, s.range);
      u.sup = 0; u.attackT = this.t; u.lastShot = this.t; u.reveal = this.t; u.shield = 0; u.stealth = 0;
      u.dir = Math.atan2(dx, dz);
      this.emit('super', { u, dx, dz });
      const foes = this.foes(u);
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
      else if (s.kind === 'hole') this.lob(u, dx, dz, d, 0.5, 'hole');
      else if (s.kind === 'leap') this.jump(u, u.x + dx * d, u.z + dz * d, s.time, 2.8, 'dunk');
      else if (s.kind === 'court') {
        for (const o of foes) if (dist(o, u) < s.radius + UR) { this.hurt(o, s.dmg, u, { sup: true }); if (!o.dead && o.shield <= 0) { o.root = s.root; this.emit('rooted', { u: o }); } }
        for (const o of this.units) if (o.team === u.team && dist(o, u) < s.radius + 1) this.guard(o, s.armor);
      }
      return true;
    }

    // ---------- прыжки ----------
    jump(u, tx, tz, dur, h, land) {
      u.air = { fx: u.x, fz: u.z, tx: clamp(tx, UR, W - UR), tz: clamp(tz, UR, H - UR), t: 0, dur, h, land };
      u.kx = u.kz = u.vx = u.vz = 0; u.rush = null; u.root = 0; this.emit('jump', { u, land });
    }
    fly(u, dt) {
      const a = u.air; a.t += dt; const k = Math.min(1, a.t / a.dur);
      u.x = a.fx + (a.tx - a.fx) * k; u.z = a.fz + (a.tz - a.fz) * k; u.moving = false;
      if (k < 1) return;
      u.air = null; this.pushOut(u); this.emit('landed', { u, land: a.land });
      if (a.land === 'dunk') { const s = u.def.sup; for (const o of this.foes(u, s.radius + UR)) { this.hurt(o, s.dmg, u, { sup: true }); this.push(o, u, s.knock); } }
      u.padT = this.t + 1.2;
    }
    push(o, from, k) { if (o.dead || o.shield > 0) return; const e = dist(o, from) || 1; o.kx = ((o.x - from.x) / e) * k; o.kz = ((o.z - from.z) / e) * k; }

    // ---------- гаджеты ----------
    useGadget(u, dx, dz) {
      const g = u.gadget;
      if (u.dead || u.frozen > 0 || u.air || u.gcd > 0 || this.over || this.breakT > 0) return false;
      const len = Math.hypot(dx, dz); if (len < 0.01) { dx = Math.sin(u.dir); dz = Math.cos(u.dir); } else { dx /= len; dz /= len; }
      const hurtR = (r, dmg) => this.foes(u, r + UR).forEach((o) => this.hurt(o, dmg, u, { sup: true }));
      const blink = (x, z) => { const ax = u.x, az = u.z; u.x = clamp(x, UR, W - UR); u.z = clamp(z, UR, H - UR); this.pushOut(u); u.px = u.x; u.pz = u.z; u.kx = u.kz = 0; this.emit('blink', { u, ax, az, bx: u.x, bz: u.z }); };
      switch (g.kind) {
        case 'rush': u.rush = { dx, dz, left: 0.3, hit: new Set() }; u.root = 0; u.dir = Math.atan2(dx, dz); break;
        case 'ignite': u.ignite = true; break;
        case 'cheer': for (const o of this.units) if (o.team === u.team && !o.dead && dist(o, u) < g.r) { const h = this.heal(o, g.heal, u); if (h > 0) this.emit('heal', { u: o, amount: h, src: u }); } break;
        case 'flash': for (const o of this.foes(u, g.r)) if (o.shield <= 0) { o.slow = 2.5; o.reveal = this.t + 2; this.push(o, u, 6); } break;
        case 'stealth': u.stealth = g.time; u.reveal = -9; break;
        case 'behind': {
          const L = this.foes(u, g.range).filter((o) => this.visible(u.team, o)).sort((a, b) => (b.id === u.lastFoe) - (a.id === u.lastFoe) || dist(a, u) - dist(b, u)), o = L[0];
          if (!o) { u.gcd = 0.4; this.emit('nope', { u }); return false; }
          const e = dist(o, u) || 1; blink(o.x + ((o.x - u.x) / e) * 1.1, o.z + ((o.z - u.z) / e) * 1.1); u.dir = Math.atan2(o.x - u.x, o.z - u.z); break;
        }
        case 'wall': {
          const cx = u.x + dx * 1.7, cz = u.z + dz * 1.7, C = new Map(); u.dir = Math.atan2(dx, dz);
          for (let k = -1.5; k <= 1.5; k += 0.5) { const x = Math.floor(cx - dz * k), z = Math.floor(cz + dx * k); C.set(x + ',' + z, [x, z]); }
          this.grow([...C.values()], 'I', g.time); break;
        }
        case 'hop': this.zones.push({ id: this.nextId++, type: 'frost', u, team: u.team, x: u.x, z: u.z, r: 1.7, left: 3, tick: 0 }); this.jump(u, u.x - dx * 3.4, u.z - dz * 3.4, 0.36, 1, 'hop'); break;
        case 'tea': for (const o of this.units) if (o === u || (o.kind === 'bear' && o.owner === u)) { const h = this.heal(o, g.heal, u); if (o !== u) o.haste = 6; if (h > 0) this.emit('heal', { u: o, amount: h, src: u }); } break;
        case 'hedge': { const C = [], x = Math.floor(u.x), z = Math.floor(u.z); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) C.push([x + a, z + b]); this.grow(C, 'B', g.time); break; }
        case 'reflect': u.reflect = g.time; break;
        case 'guard': { this.guard(u, g.armor); const p = this.units.filter((o) => o !== u && !o.dead && o.kind === 'hero' && o.team === u.team && dist(o, u) < g.r).sort((a, b) => dist(a, u) - dist(b, u))[0]; if (p) this.guard(p, g.armor); break; }
        case 'sprint': u.sprint = g.time; u.slow = u.root = 0; break;
        case 'triple': u.dir = Math.atan2(dx, dz); u.attackT = this.t; for (const a of [-0.28, 0, 0.28]) this.shoot(u, u.dir + a); break;
        case 'blink': { u.dir = Math.atan2(dx, dz); let k = g.range; while (k > 0.4 && !this.free(u.x + dx * k, u.z + dz * k, UR)) k -= 0.2; blink(u.x + dx * k, u.z + dz * k); break; }
        case 'trap': this.zones = this.zones.filter((z) => !(z.type === 'trap' && z.u === u)); this.zones.push({ id: this.nextId++, type: 'trap', u, team: u.team, x: u.x, z: u.z, r: 0.95, left: 30, arm: 0.7, tick: 0 }); break;
      }
      u.gcd = this.mode === 'training' ? Math.min(2.5, g.cd) : g.cd;
      if (!['stealth', 'trap', 'hedge', 'ignite', 'tea'].includes(g.kind)) u.shield = 0;
      u.stats.gad++; this.emit('gadget', { u, g });
      return true;
    }
    stepRush(u, dt) { // таран
      const q = u.rush, g = u.gadget; q.left -= dt;
      for (let i = 0; i < 2; i++) { u.x += q.dx * 12.5 * dt / 2; u.z += q.dz * 12.5 * dt / 2; this.pushOut(u); }
      for (const o of this.foes(u, 0.95)) if (!q.hit.has(o.id)) { q.hit.add(o.id); this.hurt(o, g.dmg, u, { sup: true }); this.push(o, u, g.knock); }
      u.moving = true; if (q.left <= 0) u.rush = null;
    }

    land(l) {
      const u = l.u;
      const foes = this.units.filter((o) => !o.dead && !o.air && o.team !== l.team);
      const s = u.def.sup, a = u.def.attack;
      this.emit('land', { l });
      if (l.type === 'book') {
        const r = a.radius * (u.star === 'epic' ? 1.3 : 1); for (const o of foes) if (dist(o, l) < r + UR * 0.6) this.hurt(o, a.dmg, u);
      } else if (l.type === 'freeze') {
        for (const o of foes) if (dist(o, l) < s.radius + UR * 0.6) {
          this.hurt(o, s.dmg, u, { sup: true });
          if (!o.dead && o.shield <= 0) { o.frozen = s.time; this.emit('frozen', { u: o }); }
        }
      } else if (l.type === 'zone') {
        this.zones.push({ id: this.nextId++, type: 'heal', u, team: l.team, x: l.x, z: l.z, r: s.radius, left: s.time, tick: 0, heal: s.heal });
      } else if (l.type === 'hole') {
        this.zones.push({ id: this.nextId++, type: 'hole', u, team: l.team, x: l.x, z: l.z, r: s.radius, left: s.time, tick: 0.3 });
      } else if (l.type === 'bear') {
        for (const o of this.units) if (o.kind === 'bear' && o.owner === u && !o.dead) this.kill(o);
        const b = { id: this.nextId++, kind: 'bear', team: l.team, owner: u, x: l.x, z: l.z, px: l.x, pz: l.z, dir: u.dir,
          hp: s.hp, max: s.hp, speed: s.speed, dead: false, shield: 0, kx: 0, kz: 0, vx: 0, vz: 0, ...fresh(),
          life: s.time, bite: 0, attackT: -9, lastHurt: -9, reveal: -9, ai: {}, input: { mx: 0, mz: 0 }, level: u.level };
        this.pushOut(b); b.px = b.x; b.pz = b.z;
        this.units.push(b);
      }
    }

    // ---------- шаг ----------
    step(dt) {
      if (this.over) return;
      this.t += dt;
      this.tick = (this.tick || 0) + 1; // очередь ходов чередуется, чтобы ни одна команда не была всегда первой
      const order = this.tick % 2 ? this.units.slice() : this.units.slice().reverse();
      for (const u of order) {
        u.px = u.x; u.pz = u.z;
        if (u.dead) {
          if (u.kind === 'hero' && this.mode !== 'knockout' && (u.respawn -= dt) <= 0) this.respawn(u);
          continue;
        }
        if (u.kind === 'hero') { if (u.dummy) this.idle(u); else if (!u.isPlayer) G.think(this, u, dt); }
        else G.thinkBear(this, u, dt);
        if (u.dead) continue;
        if (u.air) { this.fly(u, dt); continue; }
        this.move(u, dt);
        if (u.kind === 'hero') this.upkeep(u, dt);
        this.status(u, dt);
      }
      this.units = this.units.filter((u) => u.kind === 'hero' || !u.dead);
      this.separate();
      this.stepShots(dt);
      for (const l of this.lobs) { l.t += dt; if (l.t >= l.time) { l.done = true; this.land(l); } }
      this.lobs = this.lobs.filter((l) => !l.done);
      this.stepZones(dt); this.stepTemps(dt); this.stepItems(dt);
      if (this.mode === 'hearts') { this.stepHearts(dt); this.stepScore(dt); }
      else if (this.mode === 'zone') this.stepStage(dt);
      else if (this.mode === 'knockout') this.stepRound(dt);
      if (!this.over && this.t >= this.rules.time) {
        const [a, b] = this.mode === 'hearts' ? [this.teamHearts(0), this.teamHearts(1)] : this.points;
        this.finish(a > b ? 0 : b > a ? 1 : -1, 'time');
      }
    }

    idle(u) { // кукла в тренировке: стоит или ходит туда-сюда
      u.input.mx = u.slot === 1 ? Math.sign(Math.sin(this.t * 0.9)) * 0.55 : 0; u.input.mz = 0;
      if (Math.abs(u.z - u.home[1]) > 0.2 || (u.slot !== 1 && Math.abs(u.x - u.home[0]) > 0.2)) if (this.t - u.lastHurt > 1.5) { u.input.mx = Math.sign(u.home[0] - u.x) * 0.5; u.input.mz = Math.sign(u.home[1] - u.z) * 0.5; }
    }

    stepZones(dt) {
      for (const z of this.zones) {
        z.left -= dt; z.tick -= dt;
        const pulse = z.tick <= 0; if (pulse) z.tick += 0.5;
        if (z.type === 'heal') {
          for (const o of this.units) if (!o.dead && o.team === z.team && dist(o, z) < z.r + 0.2) {
            o.haste = Math.max(o.haste, 0.3);
            if (pulse) { const h = this.heal(o, z.heal / 2, z.u); if (h > 0) this.emit('heal', { u: o, amount: h, src: z.u }); }
          }
          continue;
        }
        for (const o of this.units) {
          if (o.dead || o.air || o.team === z.team) continue;
          const d = dist(o, z); if (d > z.r + UR * 0.5) continue;
          if (z.type === 'frost') o.slow = Math.max(o.slow, 0.4);
          if (z.type === 'hole') {
            if (o.shield <= 0) { const k = Math.min(d, 2.3 * dt) / (d || 1); o.x += (z.x - o.x) * k; o.z += (z.z - o.z) * k; this.pushOut(o); }
            if (pulse) this.hurt(o, z.u.def.sup.dmg, z.u, { sup: true });
          }
          if (z.type === 'trap' && o.kind === 'hero' && o.shield <= 0 && z.arm <= 0) {
            const g = z.u.gadget; z.left = 0; this.hurt(o, g.dmg || 750, z.u, { sup: true }); if (!o.dead) { o.root = g.root || 1.3; o.reveal = this.t + 1; this.emit('rooted', { u: o }); }
            this.emit('trapped', { u: o, x: z.x, z: z.z }); break;
          }
        }
        if (z.arm > 0) z.arm -= dt;
      }
      this.zones = this.zones.filter((z) => z.left > 0);
    }

    // ---------- бонусы на карте ----------
    stepItems(dt) {
      if (!R.items || this.mode === 'training') return;
      if ((this.itemT -= dt) <= 0) {
        this.itemT = R.itemEvery;
        const type = ['food', 'soda', 'star'][(this.rand() * 3) | 0]; // с обеих сторон одинаковый, чтобы было честно
        for (const [x, z] of this.map.items) if (!this.items.some((i) => i.x === x && i.z === z)) { this.items.push({ id: this.nextId++, type, x, z, born: this.t }); this.emit('item', { x, z }); }
      }
      for (const i of this.items) for (const u of this.units) {
        if (i.done || u.dead || u.air || u.kind !== 'hero' || dist(u, i) > 0.8) continue;
        i.done = true; const q = G.ITEMS[i.type];
        if (q.heal) { const h = this.heal(u, q.heal, 'food'); if (h > 0) this.emit('heal', { u, amount: h, src: u }); }
        if (q.haste) { u.haste = q.haste; u.ammo = R.ammoMax; }
        if (q.sup) this.charge(u, q.sup * u.def.sup.cost);
        this.emit('took', { u, item: i });
      }
      this.items = this.items.filter((i) => !i.done);
    }

    // ---------- захват ----------
    stepStage(dt) {
      const n = [0, 0], c = { x: W / 2, z: H / 2 };
      for (const u of this.units) if (u.kind === 'hero' && !u.dead && !u.air && dist(u, c) < G.ZONE.r + 0.1) { n[u.team]++; u.stats.zone += dt; }
      const who = n[0] && !n[1] ? 0 : n[1] && !n[0] ? 1 : n[0] && n[1] ? 2 : -1;
      if (who !== this.holder) { this.holder = who; this.emit('hold', { team: who }); }
      if (who === 0 || who === 1) {
        this.points[who] = Math.min(100, this.points[who] + G.ZONE.rate * dt * (1 + 0.15 * (n[who] - 1)));
        if (this.points[who] >= 100) this.finish(who, 'zone');
      }
    }

    // ---------- нокаут ----------
    stepRound(dt) {
      if (this.breakT > 0) { if ((this.breakT -= dt) <= 0) this.nextRound(); return; }
      this.roundT += dt;
      const S = G.STORM, k = (this.roundT - S.from) / S.shrink;
      this.storm = k <= 0 ? S.max : k < 1 ? S.max * (1 - k) + S.min * k : Math.max(0, S.min - (k - 1) * 4);
      if (k > 0) {
        this.stormTick = (this.stormTick || 0) - dt;
        if (this.stormTick <= 0) { this.stormTick = 0.5; for (const u of this.units) if (!u.dead && Math.hypot(u.x - W / 2, u.z - H / 2) > this.storm) this.hurt(u, 260 + Math.max(0, k) * 300, null, { dot: true }); }
      }
      const alive = [0, 0]; for (const u of this.units) if (u.kind === 'hero' && !u.dead) alive[u.team]++;
      if (alive[0] && alive[1]) return;
      const win = alive[0] ? 0 : alive[1] ? 1 : -1; if (win >= 0) this.points[win]++;
      this.emit('round', { team: win, n: this.round });
      if (win >= 0 && this.points[win] >= 2) { this.finish(win, 'knockout'); return; }
      if (this.round >= 5) { this.finish(this.points[0] > this.points[1] ? 0 : this.points[1] > this.points[0] ? 1 : -1, 'knockout'); return; }
      this.breakT = 2.6;
    }
    nextRound() {
      this.round++; this.roundT = 0; this.breakT = 0; this.storm = G.STORM.max; this.shots = []; this.lobs = []; this.zones = []; this.items = []; this.itemT = 9; this.temps = [];
      this.grid = this.map.rows.map((r) => r.split('')); this.gridVersion++;
      this.units = this.units.filter((u) => u.kind === 'hero');
      for (const u of this.units) { this.respawn(u); u.gcd = Math.min(u.gcd, 3); }
      this.emit('newround', { n: this.round });
    }

    respawn(u) {
      const [x, z] = G.SPAWNS[u.team][u.slot];
      Object.assign(u, { x, z, px: x, pz: z, hp: u.max, ammo: R.ammoMax, dead: false, shield: R.spawnShield,
        wasLow: false, dir: u.team === 0 ? Math.PI : 0, ai: {}, kx: 0, kz: 0, vx: 0, vz: 0, mark: 0, markT: 0 }, fresh());
      if (u.dummy) { [u.x, u.z] = u.home; u.px = u.x; u.pz = u.z; u.shield = 0; u.dir = 0; }
      u.input.attack = u.input.sup = u.input.gad = null;
      this.emit('respawn', { u });
    }

    move(u, dt) {
      for (const k of ['shield', 'slow', 'frozen', 'haste', 'root', 'stealth', 'weak', 'power', 'reflect', 'sprint', 'armorT']) if (u[k] > 0) u[k] = Math.max(0, u[k] - dt);
      if (u.armorT <= 0) u.armor = 0;
      if (u.rush) { this.stepRush(u, dt); return; }
      let { mx, mz } = u.input;
      const m = Math.hypot(mx, mz);
      let tx = 0, tz = 0;
      u.moving = false;
      if (u.frozen <= 0 && u.root <= 0 && m > 0.12) {
        const k = Math.min(1, m) / m;
        let sp = u.speed;
        if (u.slow > 0 && u.sprint <= 0) sp *= 0.62;
        if (u.haste > 0) sp *= 1.25;
        if (u.sprint > 0) sp *= 1.45;
        if (u.star === 'blush' && u.hp / u.max < 0.4) sp *= 1.18;
        tx = mx * k * sp; tz = mz * k * sp;
        u.moving = true;
        if (this.t - u.attackT > 0.42) {
          const want = Math.atan2(mx, mz);
          let d = ((want - u.dir + Math.PI) % TAU + TAU) % TAU - Math.PI;
          u.dir += d * Math.min(1, dt * 14);
        }
      }
      // короткий разгон и остановка: движение мягкое, но без «льда»
      const f = u.frozen > 0 || u.root > 0 ? 1 : Math.min(1, dt * 20);
      u.vx += (tx - u.vx) * f; u.vz += (tz - u.vz) * f;
      u.x += u.vx * dt; u.z += u.vz * dt;
      if (u.moving) { u.runT += dt; u.still = 0; } else { u.still += dt; u.runT = Math.max(0, u.runT - dt * 3); }
      if (u.kx || u.kz) {
        u.x += u.kx * dt; u.z += u.kz * dt;
        const q = Math.max(0, 1 - 5 * dt); u.kx *= q; u.kz *= q;
        if (Math.hypot(u.kx, u.kz) < 0.3) u.kx = u.kz = 0;
      }
      this.pushOut(u);
      if (u.kind === 'hero' && !(u.padT > this.t)) for (const p of this.map.pads) if (Math.hypot(u.x - p.x, u.z - p.z) < 0.55) { this.jump(u, p.tx, p.tz, 0.72, 2.6, 'pad'); break; }
    }

    status(u, dt) { // горение
      if (u.burnT > 0) {
        u.burnT -= dt; u.burnTick = (u.burnTick || 0) - dt;
        if (u.burnTick <= 0) { u.burnTick = 0.5; this.hurt(u, u.burnDps * 0.5, u.burnSrc, { dot: true, sup: true }); }
      }
    }

    upkeep(u, dt) {
      const flustered = u.star === 'blush' && u.hp / u.max < 0.4;
      u.ammo = Math.min(R.ammoMax, u.ammo + (dt / u.def.reload) * (flustered ? 1.35 : 1));
      u.gcd = Math.max(0, u.gcd - dt);
      if (this.mode === 'training' && u.isPlayer) u.sup = Math.min(1, u.sup + dt / 5);
      u.markT = Math.max(0, u.markT - dt);
      if (u.mark) { const o = this.units.find((q) => q.id === u.mark); if (!o || o.dead) { u.mark = 0; u.markT = 0; } }
      if (u.burst > 0 && u.frozen <= 0 && (u.burstT -= dt) <= 0) { u.burst--; u.burstT += u.def.attack.gap; this.shoot(u, u.burstDir); }
      const delay = u.dummy ? 1.2 : u.star === 'hidden' ? 1.8 : R.regenDelay;
      if (this.t - Math.max(u.lastHurt, u.lastShot) > delay) this.heal(u, u.max * (u.dummy ? 1.5 : R.regenRate) * dt);
      if (u.star === 'hugs')
        for (const o of this.units) if (o !== u && !o.dead && o.team === u.team && dist(o, u) < 3) this.heal(o, 110 * dt, u);
      const inp = u.input;
      if (inp.gad) { const g = inp.gad; inp.gad = null; this.useGadget(u, g.x, g.z); }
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
        if (a.dead || b.dead || a.air || b.air || a.rush || b.rush) continue;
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
          if (s.back) { // веер возвращается к хозяйке
            const e = dist(s.u, s); if (s.u.dead || e < 0.55) { s.done = true; if (s.u.dead) this.emit('pop', { s, fade: true }); break; }
            s.vx = ((s.u.x - s.x) / e) * sp; s.vz = ((s.u.z - s.z) / e) * sp;
          }
          const ox = s.x, oz = s.z;
          s.x += (s.vx * dt) / n; s.z += (s.vz * dt) / n; s.left -= (sp * dt) / n;
          if (!s.back && this.wall(s.x, s.z)) {
            if (s.a.kind === 'boomerang') { s.x = ox; s.z = oz; this.turn(s); continue; }
            if (s.bounce > 0) {
              s.bounce--; s.k *= 1 + s.a.grow; const hx = this.wall(s.x, oz), hz = this.wall(ox, s.z);
              if (hx || !hz) s.vx *= -1; if (hz || !hx) s.vz *= -1;
              s.x = ox; s.z = oz; s.dir = Math.atan2(s.vx, s.vz); s.hits.clear(); this.emit('bounce', { s }); continue;
            }
            s.done = true; this.emit('pop', { s, wall: true }); break;
          }
          for (const o of this.units) {
            if (o.dead || o.air || o.team === s.team || s.hits.has(o.id) || Math.hypot(o.x - s.x, o.z - s.z) > s.r + UR) continue;
            if (o.reflect > 0) { // отбито: снаряд теперь чужой
              s.u = o; s.team = o.team; s.back = false; s.vx *= -1; s.vz *= -1; s.dir = Math.atan2(s.vx, s.vz); s.left = s.range; s.hits.clear(); this.emit('reflect', { u: o, s }); break;
            }
            s.hits.add(o.id); if (!s.pierce) s.done = true;
            const far = s.a.far && s.u.star === 'calm' ? 1 + s.a.far * (1 - Math.max(0, s.left) / s.range) : 1;
            if (s.a.slow && o.shield <= 0) o.slow = s.a.slow;
            this.hurt(o, s.a.dmg * far * s.k, s.u, { crit: far > 1.2 || s.k > 1.3 });
            if (s.burn && !o.dead && o.shield <= 0) { o.burnT = 3; o.burnDps = 500; o.burnSrc = s.u; }
            if (s.a.healOnHit) for (const f of this.units)
              if (!f.dead && f.team === s.team && (f === s.u || dist(f, s.u) < s.a.healR)) {
                const h = this.heal(f, s.a.healOnHit, s.u);
                if (h > 0) this.emit('heal', { u: f, amount: h, src: s.u });
              }
            this.emit('pop', { s });
            if (s.done) break;
          }
          if (!s.done && !s.back && s.left <= 0) { if (s.a.kind === 'boomerang') this.turn(s); else { s.done = true; this.emit('pop', { s, fade: true }); } }
        }
      }
      this.shots = this.shots.filter((s) => !s.done);
    }
    turn(s) { s.back = true; s.hits.clear(); }

    stepHearts(dt) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = R.heartEvery;
        if (this.hearts.length < 12) { this.dropHeart(W / 2, H / 2, 1.3); this.emit('heartspawn', {}); }
      }
      for (const h of this.hearts) {
        if (this.t - h.born < 0.5) continue;
        let best = null, bd = 0.75;
        for (const u of this.units) if (u.kind === 'hero' && !u.dead && !u.air) { const d = dist(u, h); if (d < bd) { bd = d; best = u; } }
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
      const score = (u) => u.stats.dmg + u.stats.heal * 0.8 + u.stats.kills * 1500 + u.stats.hearts * 500 + u.stats.zone * 350 - u.stats.deaths * 400;
      const pool = this.units.filter((u) => u.kind === 'hero' && (this.over.team < 0 || u.team === this.over.team));
      return pool.sort((x, y) => score(y) - score(x))[0];
    }
  }

  // Автоприцел: ближайший видимый враг с упреждением
  G.autoAim = function (m, u, useSuper) {
    const a = useSuper ? u.def.sup : u.def.attack;
    let best = null, bd = 1e9;
    for (const o of m.units) {
      if (o.dead || o.air || o.team === u.team || !m.visible(u.team, o)) continue;
      let d = dist(o, u) - (o.id === u.aimId ? 1.1 : 0) + (o.kind === 'bear' ? 1.5 : 0);
      if (!useSuper && a.kind !== 'lob' && !m.clear(u.x, u.z, o.x, o.z, 0)) d += 5; // за стеной — в последнюю очередь
      if (d < bd) { bd = d; best = o; }
    }
    if (useSuper && (a.kind === 'healzone' || a.kind === 'court')) return { x: 0, z: u.team ? -1 : 1, d: 0.5 };
    if (!best || dist(best, u) > a.range + 0.6) return { x: Math.sin(u.dir), z: Math.cos(u.dir), d: a.range * 0.7 };
    return Object.assign(G.aimAt(m, u, best, a), { o: best });
  };

  // Помощь в прицеле: если целишься почти во врага, доводит до него
  G.assist = function (m, u, aim, useSuper) {
    const a = useSuper ? u.def.sup : u.def.attack, spot = ['lob', 'freeze', 'hole', 'leap'].includes(a.kind);
    if (a.kind === 'healzone' || a.kind === 'bear' || a.kind === 'court') return aim;
    let best = null, bd = 1;
    for (const o of m.units) {
      if (o.dead || o.air || o.team === u.team || !m.visible(u.team, o) || dist(o, u) > a.range + 0.8) continue;
      const q = G.aimAt(m, u, o, a);
      let d = Math.abs(Math.atan2(aim.x * q.z - aim.z * q.x, aim.x * q.x + aim.z * q.z)) / 0.24;
      if (spot) { const k = aim.d / (Math.hypot(aim.x, aim.z) || 1); d = Math.hypot(aim.x * k - q.x, aim.z * k - q.z) / 1.7; }
      if (d < bd) { bd = d; best = Object.assign(q, { o }); }
    }
    return best ? Object.assign({}, aim, best) : aim;
  };

  // Куда долетит снаряд: ломаная из отрезков [x0, z0, x1, z1]
  G.trace = function (m, u, dx, dz, a) {
    const out = [], len = Math.hypot(dx, dz) || 1; let vx = dx / len, vz = dz / len, x = u.x, z = u.z, left = a.range, b = a.bounce || 0, sx = x, sz = z;
    while (left > 0) {
      const ox = x, oz = z; x += vx * 0.08; z += vz * 0.08; left -= 0.08;
      if (!m.wall(x, z)) continue;
      out.push([sx, sz, ox, oz]); if (b-- <= 0) return out;
      const hx = m.wall(x, oz), hz = m.wall(ox, z); if (hx || !hz) vx *= -1; if (hz || !hx) vz *= -1; x = sx = ox; z = sz = oz;
    }
    out.push([sx, sz, x, z]); return out;
  };

  G.aimAt = function (m, u, o, a) {
    const vx = (o.x - o.px) * 60, vz = (o.z - o.pz) * 60, d0 = dist(o, u);
    const t = a.kind === 'freeze' || a.kind === 'hole' ? 0.5 : a.kind === 'lob' || a.kind === 'leap' ? a.time : a.speed && a.kind !== 'bear' ? d0 / a.speed : 0;
    const x = o.x + vx * t * 0.85 - u.x, z = o.z + vz * t * 0.85 - u.z;
    return { x, z, d: Math.hypot(x, z) };
  };

  G.Match = Match;
})(typeof window !== 'undefined' ? window.G : globalThis.G);
