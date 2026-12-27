const G = require('./load.cjs');
const DT = 1 / 60;
const mk = (a, b, o = {}) => new G.Match({ teams: [a, b], player: false, seed: 7, ...o });
// Пустое поле без ботов, чтобы проверять отдельные правила
// g, s — какой гаджет и характер у первой
function lab(a, b, g = 0, s = 0, o = {}) {
  const m = mk([a], [b], { builds: [[{ g, s }], [{ g: 0, s: 1 }]], ...o });
  m.grid = m.grid.map((r) => r.map(() => '.'));
  m.units.forEach((u) => { u.isPlayer = true; u.shield = 0; });
  m.heartT = m.itemT = 1e9; m.map = { ...m.map, pads: [] };
  const [p, q] = m.units; p.gcd = q.gcd = 0;
  p.x = p.px = 10; p.z = p.pz = 20; q.x = q.px = 10; q.z = q.pz = 17;
  return { m, p, q };
}
const run = (m, sec) => { for (let i = 0; i < sec * 60; i++) m.step(DT); };

module.exports = { G, DT, mk, lab, run };
