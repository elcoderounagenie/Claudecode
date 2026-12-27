const test = require('node:test');
const assert = require('node:assert');
const { G, DT, mk, lab, run } = require('./lab.cjs');

const F = {
  // гаджет: [героиня, номер, проверка]
  'таран бьёт и отбрасывает': ['akane', 0, ({ m, p, q }) => { m.useGadget(p, 0, -1); run(m, 0.6); assert.ok(p.z < 18.5 && q.hp < q.max && q.z < 16.8); }],
  'поджог жжёт три секунды': ['akane', 1, ({ m, p, q }) => { q.z = 18; m.useGadget(p, 0, 0); m.attack(p, 0, -1); run(m, 0.6); const h = q.hp; run(m, 1.5); assert.ok(q.hp < h - 500); }],
  'подбодрить лечит': ['himari', 0, ({ m, p }) => { p.hp = 1000; m.useGadget(p, 0, 0); assert.ok(p.hp >= 2300); }],
  'вспышка замедляет': ['himari', 1, ({ m, p, q }) => { m.useGadget(p, 0, 0); run(m, 0.3); assert.ok(q.slow > 0 && q.z < 17); }],
  'невидимость прячет до выстрела': ['ayame', 0, ({ m, p }) => { run(m, 1); m.useGadget(p, 0, 0); assert.equal(m.visible(1, p), false); m.attack(p, 0, -1); assert.equal(m.visible(1, p), true); }],
  'прыжок за спину': ['ayame', 1, ({ m, p }) => { m.useGadget(p, 0, -1); assert.ok(p.z < 16.5); }],
  'ледяная стена встаёт, держит снаряд и тает': ['yuki', 0, ({ m, p, q }) => { m.useGadget(p, 0, -1); assert.ok(m.grid.flat().includes('I')); m.attack(q, 0, 1); run(m, 1); assert.equal(p.hp, p.max); run(m, 5); assert.ok(!m.grid.flat().includes('I')); }],
  'отскок назад оставляет иней': ['yuki', 1, ({ m, p }) => { m.useGadget(p, 0, -1); run(m, 0.6); assert.ok(p.z > 22 && m.zones[0].type === 'frost'); }],
  'чай лечит': ['midori', 0, ({ m, p }) => { p.hp = 1000; m.useGadget(p, 0, 0); assert.ok(p.hp >= 2500); }],
  'изгородь растёт и пропадает': ['midori', 1, ({ m, p }) => { m.useGadget(p, 0, 0); assert.ok(m.inBush(p)); run(m, 7.5); assert.ok(!m.inBush(p)); }],
  'отражение возвращает снаряд': ['reika', 0, ({ m, p, q }) => { m.useGadget(p, 0, 0); m.attack(q, 0, 1); run(m, 1.2); assert.equal(p.hp, p.max); assert.ok(q.hp < q.max); }],
  'щит принимает урон': ['reika', 1, ({ m, p, q }) => { m.useGadget(p, 0, 0); m.hurt(p, 500, q); assert.equal(p.hp, p.max); assert.ok(p.armor > 0); }],
  'спринт быстрее обычного бега': ['sora', 0, ({ m, p }) => { p.input.mx = 1; run(m, 1); const a = p.x - 10; p.x = 10; m.useGadget(p, 1, 0); run(m, 1); assert.ok(p.x - 10 > a * 1.3); }],
  'три мяча без траты патронов': ['sora', 1, ({ m, p }) => { m.useGadget(p, 0, -1); assert.equal(m.shots.length, 3); assert.equal(p.ammo, 3); }],
  'шаг в тень проходит стену': ['kuro', 0, ({ m, p }) => { m.grid[18].fill('#'); m.useGadget(p, 0, -1); assert.ok(p.z < 18 && m.free(p.x, p.z, 0.3)); }],
  'ловушка держит наступившую': ['kuro', 1, ({ m, p, q }) => { m.useGadget(p, 0, 0); p.x = 3; run(m, 1); q.x = 10; q.z = 20; run(m, 0.1); assert.ok(q.root > 0 && q.hp < q.max && !m.zones.length); }],
};
for (const [name, [id, g, f]] of Object.entries(F)) test('гаджет: ' + name, () => { const l = lab(id, 'yuki', g); f(l); assert.ok(l.p.gcd > 0, 'идёт перезарядка'); });
test('проверен каждый гаджет', () => assert.equal(Object.keys(F).length, G.HERO_IDS.length * 2));

const dmg = (id, s, prep = () => {}, foe = 'yuki') => { const l = lab(id, foe, 0, s); prep(l); l.m.hurt(l.q, 1000, l.p); return l.q.max - l.q.hp; };
test('характеры меняют бой', () => {
  let l = lab('akane', 'yuki', 0, 0); l.p.hp = 500; l.p.lastHurt = 0; l.p.input.mx = 1; run(l.m, 1); const a = l.p.x; l = lab('akane', 'yuki', 0, 1); l.p.hp = 500; l.p.input.mx = 1; run(l.m, 1); assert.ok(a > l.p.x + 0.2);
  l = lab('akane', 'yuki', 0, 1); l.m.hurt(l.p, 1000, l.q); assert.equal(l.p.max - l.p.hp, 780);
  l = lab('ayame', 'yuki', 0, 0); l.m.hurt(l.q, 100, l.p); l.m.hurt(l.q, 1000, l.p); assert.equal(l.q.max - l.q.hp, 1300);
  l = lab('ayame', 'yuki', 0, 1); l.p.ammo = 0; l.p.hp = 1000; l.m.hurt(l.q, 99999, l.p); assert.ok(l.p.ammo === 3 && l.p.hp > 2000);
  assert.equal(dmg('reika', 0), 1150); assert.equal(dmg('reika', 1), 1000);
  l = lab('kuro', 'yuki', 0, 0); l.m.hurt(l.q, 100, l.p); assert.ok(l.q.weak > 0); l.m.hurt(l.p, 1000, l.q); assert.equal(l.p.max - l.p.hp, 800);
  l = lab('kuro', 'yuki', 0, 1); l.p.casts = 2; l.m.attack(l.p, 0, -1); assert.equal(l.m.shots[0].k, 1.4);
  l = lab('sora', 'yuki', 0, 0); l.p.runT = 2; l.m.attack(l.p, 0, -1); assert.equal(l.m.shots[0].k, 1.35);
  l = lab('sora', 'yuki', 0, 1); l.p.gcd = 9; l.p.ammo = 0; l.m.hurt(l.q, 99999, l.p); assert.ok(l.p.gcd === 0 && l.p.ammo === 3);
  l = lab('yuki', 'akane', 0, 1); run(l.m, 1.1); l.m.attack(l.p, 0, -1); assert.ok(l.m.shots[0].pierce);
  l = lab('midori', 'yuki', 0, 0); l.m.grid[20][10] = 'B'; l.q.z = 18.5; assert.equal(l.m.visible(1, l.p), false);
});

test('веер возвращается и бьёт второй раз', () => { const { m, p, q } = lab('reika', 'akane'); m.attack(p, 0, -1); run(m, 0.45); const h = q.hp; assert.ok(h < q.max); run(m, 1.5); assert.ok(q.hp < h); assert.equal(m.shots.length, 0); });
test('мяч отскакивает, а линия прицела показывает тот же путь', () => {
  const { m, p, q } = lab('sora', 'akane'); q.z = 3; m.grid[17].fill('#'); m.attack(p, 1, -1);
  const path = G.trace(m, p, 1, -1, p.def.attack); assert.ok(path.length >= 2);
  run(m, 0.75); const s = m.shots[0]; assert.ok(s.k > 1 && s.vz > 0);
});
test('в воздухе не задеть', () => { const { m, p, q } = lab('sora', 'akane'); m.jump(p, 10, 12, 0.6, 2, 'pad'); assert.equal(m.hurt(p, 1000, q), 0); });
