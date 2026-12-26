// node test/balance.cjs [матчей]: доля побед каждой героини в случайных боях ботов
const G = require('./load.cjs');
const N = +process.argv[2] || 300, S = {}, OFF = +process.argv[3] || 0;
for (const h of G.HERO_IDS) S[h] = { g: 0, w: 0, dmg: 0, heal: 0, k: 0, d: 0, hearts: 0 };
const why = {}; let time = 0, blue = 0, red = 0;
const shuf = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((v) => v[1]);
for (let i = 0; i < N; i++) {
  const m = new G.Match({ teams: [shuf(G.HERO_IDS).slice(0, 3), shuf(G.HERO_IDS).slice(0, 3)], player: false, seed: OFF + i + 1 });
  while (!m.over) { m.step(1 / 60); m.events.length = 0; }
  why[m.over.why] = (why[m.over.why] || 0) + 1; time += m.t; blue += m.over.team === 0; red += m.over.team === 1;
  for (const u of m.units) if (u.kind === 'hero') { const s = S[u.hero]; s.g++; s.w += u.team === m.over.team ? 1 : m.over.team < 0 ? 0.5 : 0; s.dmg += u.stats.dmg; s.heal += u.stats.heal; s.k += u.stats.kills; s.d += u.stats.deaths; s.hearts += u.stats.hearts; }
}
console.log(why, 'среднее время', (time / N).toFixed(0), 'с; победы синих / красных', (blue / N).toFixed(2), (red / N).toFixed(2));
console.table(Object.fromEntries(Object.entries(S).map(([k, s]) => [k, { победы: +(s.w / s.g).toFixed(2), урон: Math.round(s.dmg / s.g), лечение: Math.round(s.heal / s.g), убийства: +(s.k / s.g).toFixed(1), смерти: +(s.d / s.g).toFixed(1), сердца: +(s.hearts / s.g).toFixed(1) }])));
