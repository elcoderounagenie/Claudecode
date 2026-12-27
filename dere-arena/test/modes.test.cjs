const test = require('node:test');
const assert = require('node:assert');
const { G, DT, mk, lab, run } = require('./lab.cjs');

test('захват: очки идут, только пока на сцене одна команда', () => {
  const { m, p, q } = lab('akane', 'yuki', 0, 0, { mode: 'zone' }); p.x = 10.5; p.z = 15.5; q.z = 5;
  run(m, 5); const a = m.points[0]; assert.ok(a > 5); q.x = 11; q.z = 15.5; p.hp = q.hp = 1e6; run(m, 2); assert.ok(m.points[0] - a < 0.1); q.z = 5; run(m, 60); assert.deepEqual(m.over, { team: 0, why: 'zone' });
});
test('нокаут: без возрождений, до двух раундов, буря бьёт снаружи', () => {
  const { m, q, p } = lab('akane', 'yuki', 0, 0, { mode: 'knockout' });
  m.hurt(q, 99999, p); run(m, 1); assert.ok(q.dead); assert.equal(m.points[0], 1); run(m, 2.5); assert.ok(!q.dead && m.round === 2);
  q.shield = 0; m.hurt(q, 99999, p); run(m, 0.1); assert.deepEqual(m.over, { team: 0, why: 'knockout' });
  const b = lab('akane', 'yuki', 0, 0, { mode: 'knockout' }); b.p.x = 1; b.p.z = 29; b.q.x = 10.5; b.q.z = 15.5; b.m.roundT = 50; run(b.m, 2); assert.ok(b.p.hp < b.p.max && b.q.hp === b.q.max);
});
test('тренировка: куклы не бьют, встают снова, конца нет', () => {
  const m = mk(['akane'], ['yuki', 'sora', 'kuro'], { mode: 'training', player: true }); m.hurt(m.units[1], 99999, m.player); run(m, 5); assert.ok(!m.units[1].dead);
  run(m, 300); assert.ok(!m.over && m.player.hp === m.player.max && !m.shots.length);
});
test('бонусы: еда лечит, газировка ускоряет, звезда копит супер', () => {
  for (const [type, ok] of [['food', (p) => p.hp > 2000], ['soda', (p) => p.haste > 0 && p.ammo === 3], ['star', (p) => p.sup > 0.3]]) {
    const { m, p } = lab('akane', 'yuki'); p.hp = 1000; p.lastHurt = 0; p.ammo = 0; m.items.push({ id: 999, type, x: 10, z: 20, born: 0 }); run(m, 0.05); assert.ok(ok(p), type); assert.equal(m.items.length, 0);
  }
});
test('батут перекидывает на другое место', () => {
  const m = mk(['akane'], ['yuki'], { map: 'river' }), p = m.units[0], pad = m.map.pads[0]; m.units.forEach((u) => (u.isPlayer = true)); p.x = pad.x; p.z = pad.z; m.step(DT); assert.ok(p.air); run(m, 1); assert.ok(Math.hypot(p.x - pad.tx, p.z - pad.tz) < 1);
});

for (const mode of ['hearts', 'zone', 'knockout']) for (const map of G.MODES[mode].maps) test(`матчи ботов до конца: ${mode}, ${map}`, () => {
  const ids = G.HERO_IDS;
  for (let s = 1; s <= 3; s++) {
    const pick = (k) => [0, 1, 2].map((i) => ids[(s * k + i * 3) % 8]), bd = () => [0, 1, 2].map((i) => ({ g: (s + i) % 2, s: (s >> 1) % 2 }));
    const m = mk(pick(1), pick(5), { seed: s, mode, map, builds: [bd(), bd()] }), used = new Set();
    while (!m.over) {
      m.step(DT); for (const e of m.events) if (e.type === 'gadget') used.add(e.u.hero); m.events.length = 0;
      for (const u of m.units) {
        assert.ok(Number.isFinite(u.x + u.z + u.hp));
        if (!u.dead && !u.air) assert.ok(m.free(u.x, u.z, 0.25), `${u.hero} застряла ${u.x} ${u.z}`);
      }
    }
    assert.ok(used.size > 1, 'боты пользуются гаджетами');
  }
});
