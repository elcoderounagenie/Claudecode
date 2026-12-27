const test = require('node:test');
const assert = require('node:assert');
const { G, DT, mk, lab, run } = require('./lab.cjs');

test('арены ровные, симметричные и проходимые; батуты и бонусы на свободных местах', () => {
  for (const [id, M] of Object.entries(G.MAPS)) {
    assert.equal(M.rows.length, 31, id);
    for (const [z, r] of M.rows.entries()) {
      assert.equal(r.length, 21, id); assert.equal(r, [...r].reverse().join(''), id); assert.equal(r, M.rows[30 - z], id);
    }
    const m = mk(['akane'], ['yuki'], { map: id });
    const seen = new Set(['10,29']), q = [[10, 29]];
    for (const [x, z] of q) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const k = `${x + a},${z + b}`;
      if (!seen.has(k) && !m.solid(x + a + 0.5, z + b + 0.5)) { seen.add(k); q.push([x + a, z + b]); }
    }
    assert.equal(seen.size, M.rows.join('').split('').filter((c) => c === '.' || c === 'B').length, id);
    for (const p of M.pads) { assert.ok(m.free(p.x, p.z, 0.3), `${id}: батут ${p.x} ${p.z}`); assert.ok(m.free(p.tx, p.tz, 0.3), `${id}: куда кидает ${p.tx} ${p.tz}`); }
    for (const [x, z] of M.items) assert.ok(m.free(x, z, 0.3), `${id}: бонус ${x} ${z}`);
  }
});

test('в поле data у каждой героини есть все реплики', () => {
  for (const h of Object.values(G.HEROES))
    for (const k of ['spawn', 'kill', 'death', 'heart', 'sup', 'low', 'heal', 'win', 'lose', 'tap']) assert.ok(h.lines[k].length, `${h.name}: ${k}`);
});

test('каждая атака попадает и копит супер', () => {
  for (const id of G.HERO_IDS) {
    const { m, p, q } = lab(id, 'akane');
    assert.ok(m.attack(p, 0, -1, 3));
    run(m, 1);
    assert.ok(q.hp < q.max, id);
    assert.ok(p.sup > 0, id);
    assert.ok(p.ammo < 3, id);
  }
});

test('стена останавливает выстрел, но не книгу', () => {
  for (const [id, hit] of [['yuki', false], ['midori', true]]) {
    const { m, p, q } = lab(id, 'akane');
    m.grid[18][10] = '#';
    m.attack(p, 0, -1, 3); run(m, 1);
    assert.equal(q.lastHurt > 0, hit, id);
  }
});

test('суперы работают', () => {
  const go = (id) => { const l = lab(id, 'akane'); l.p.sup = 1; return l; };
  let { m, p, q } = go('akane'); m.grid[18][10] = '#'; m.useSuper(p, 0, -1, 4);
  assert.equal(m.grid[18][10], '.'); run(m, 0.5); assert.ok(q.z < 16.5 && q.hp < q.max);
  ({ m, p, q } = go('himari')); p.hp = 1000; p.lastHurt = 0; m.useSuper(p, 0, -1, 0.5); run(m, 2); assert.ok(p.hp > 2000);
  ({ m, p, q } = go('ayame')); p.hp = 1000; m.useSuper(p, 0, -1, 5); assert.ok(p.z < 16 && p.hp > 1000 && q.hp < q.max);
  ({ m, p, q } = go('yuki')); m.useSuper(p, 0, -1, 3); q.input.mx = 1; run(m, 1); assert.ok(Math.abs(q.x - 10) < 2 && q.frozen > 0);
  ({ m, p, q } = go('reika')); m.useSuper(p, 0, -1, 1); q.input.mx = 1; run(m, 1); assert.ok(q.root > 0 && q.x === 10 && p.armor > 0 && q.hp < q.max);
  ({ m, p, q } = go('sora')); m.grid[18][10] = '#'; m.useSuper(p, 0, -1, 3); run(m, 1); assert.ok(p.z < 18 && !p.air && q.hp < q.max);
  ({ m, p, q } = go('kuro')); q.x = 11.8; m.useSuper(p, 0, -1, 3); run(m, 2.5); assert.ok(q.x < 11 && q.hp < q.max);
  ({ m, p, q } = go('midori')); m.useSuper(p, 0, -1, 2); run(m, 4); assert.ok(m.units.some((u) => u.kind === 'bear')); assert.ok(q.hp < q.max);
});

test('медведь, вызванный в стену, выходит на свободное место', () => {
  const { m, p } = lab('midori', 'akane');
  for (let z = 16; z < 19; z++) for (let x = 9; x < 12; x++) m.grid[z][x] = '#';
  p.sup = 1; m.useSuper(p, 0.2, -1, 2.6); run(m, 0.5);
  const b = m.units.find((u) => u.kind === 'bear');
  assert.ok(m.free(b.x, b.z, 0.3));
});

test('куст прячет, выстрел выдаёт', () => {
  const { m, p, q } = lab('akane', 'yuki');
  q.z = 12; m.grid[12][10] = 'B';
  assert.equal(m.visible(0, q), false);
  m.attack(q, 0, 1); assert.equal(m.visible(0, q), true);
});

test('10 сердец 15 секунд дают победу, смерть роняет сердца', () => {
  const { m, p, q } = lab('akane', 'yuki');
  q.z = 5; p.hearts = 10; run(m, 14.5); assert.equal(m.over, null); run(m, 1);
  assert.deepEqual(m.over, { team: 0, why: 'hearts' });
  const b = lab('akane', 'yuki'); b.p.hearts = 4; b.m.hurt(b.p, 99999, b.q);
  assert.equal(b.m.hearts.length, 4); assert.ok(b.p.dead); run(b.m, 4.2); assert.ok(!b.p.dead);
});

