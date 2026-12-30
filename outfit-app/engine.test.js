// Run: node outfit-app/engine.test.js
const assert = require('assert'); global.Engine = require('./engine.js'); const S = require('./samples.js'); const E = Engine;
const own = S.filter(i => i.status === 'own'), t = o => o.pieces.map(p => p.type);
for (const occ in E.OCC) for (const weather in E.WEATHER) {
  const r = E.outfits(own, { occ, weather });
  if (process.argv[2]) console.log(`\n${occ}/${weather} total ${r.total}${r.weak ? ' WEAK' : ''}\n` + r.list.slice(0, 4).map(o => o.score + ' ' + o.pieces.map(p => p.name).join(' + ')).join('\n'));
  assert(r.list.length, occ + weather);
  assert.equal(new Set(r.list.map(o => o.key)).size, r.list.length, 'duplicates');
  for (const o of r.list) {
    const s = o.pieces.map(E.slot), n = x => s.filter(y => y === x).length;
    assert(n('shoes') === 1 && n('bottom') + n('set') === 1 && n('top') + n('layer') >= 1 && n('top') <= 1 && n('outer') <= 1 && n('layer') <= 1);
    if (weather === 'cold') assert(!t(o).includes('shorts'));
    if (weather === 'hot') assert(!t(o).includes('coat') && !t(o).includes('sweater'));
  }
}
// any locked piece appears in every outfit
for (const i of S) { const r = E.outfits(own.concat(own.includes(i) ? [] : i), { locks: [i.id] }); assert(r.list.length && r.list.every(o => o.pieces.includes(i)), 'lock ' + i.name); }
// laundry is left out; missing pieces are reported; no shoes still works
assert(E.outfits(own.map(i => i.type === 'jeans' ? { ...i, laundry: true } : i)).list.every(o => !t(o).includes('jeans')));
assert.deepEqual(E.outfits(own.filter(i => E.slot(i) === 'top')).missing, ['bottom']);
assert(E.outfits(own.filter(i => ['tee', 'jeans'].includes(i.type))).list.length);
assert.deepEqual(E.outfits([]).missing, ['top', 'bottom']);
const u = S.filter(i => i.status === 'want').map(i => [i.name, E.unlocks(i, own)]); assert(u.every(x => x[1] > 0));
const big = Array.from({ length: 12 }, (_, k) => own.map(i => ({ ...i, id: i.id + k }))).flat(), t0 = Date.now(); E.outfits(big); const ms = Date.now() - t0;
console.log('ok', u, E.gaps(own).map(g => g.item.name + ' ' + g.n), big.length + ' items: ' + ms + 'ms');
