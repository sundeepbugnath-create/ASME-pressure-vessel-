// Outfit engine: pure functions, no DOM. Works on items shaped
// {id, name, type, color, pattern, formality 1-5, warmth 1-3, status 'own'|'want', laundry, lastWorn}
const Engine = (() => {
  // slot, label, default formality, default warmth
  const TYPES = {
    tee: ['top', 'T-shirt', 2, 1], polo: ['top', 'Polo', 3, 1], henley: ['top', 'Henley', 2, 2],
    shirt: ['top', 'Casual shirt', 3, 1], dressshirt: ['top', 'Dress shirt', 4, 1], sportstop: ['top', 'Gym top', 1, 1],
    sweater: ['layer', 'Sweater', 3, 2], hoodie: ['layer', 'Hoodie or sweatshirt', 1, 2], cardigan: ['layer', 'Cardigan', 3, 2], overshirt: ['layer', 'Overshirt', 2, 2],
    blazer: ['outer', 'Blazer', 4, 2], jacket: ['outer', 'Casual jacket', 2, 2], leather: ['outer', 'Leather jacket', 2, 2], coat: ['outer', 'Coat', 4, 3], puffer: ['outer', 'Puffer or parka', 2, 3],
    jeans: ['bottom', 'Jeans', 2, 2], chinos: ['bottom', 'Chinos', 3, 2], trousers: ['bottom', 'Dress trousers', 4, 2], shorts: ['bottom', 'Shorts', 2, 1], joggers: ['bottom', 'Joggers', 1, 2],
    suit: ['set', 'Suit', 5, 2],
    sneakers: ['shoes', 'Sneakers', 2, 2], trainers: ['shoes', 'Running shoes', 1, 2], loafers: ['shoes', 'Loafers', 4, 1], boots: ['shoes', 'Boots', 3, 3], dressshoes: ['shoes', 'Dress shoes', 5, 2], sandals: ['shoes', 'Sandals', 1, 1],
    belt: ['extra', 'Belt', 3, 1], watch: ['extra', 'Watch', 3, 1], tie: ['extra', 'Tie', 5, 1], cap: ['extra', 'Cap', 1, 1], beanie: ['extra', 'Beanie', 2, 3], scarf: ['extra', 'Scarf', 3, 3], sunglasses: ['extra', 'Sunglasses', 2, 1], bag: ['extra', 'Bag', 3, 1]
  };
  const SLOTS = { top: 'Tops', layer: 'Layers', outer: 'Jackets', bottom: 'Bottoms', set: 'Suits', shoes: 'Shoes', extra: 'Accessories' };
  const ORDER = ['outer', 'layer', 'top', 'set', 'bottom', 'shoes', 'extra'];
  // name, hex, lightness 0-1, hue in degrees (null = neutral that goes with nearly everything)
  const COLORS = {
    black: ['Black', '#1d1d20', .1, null], charcoal: ['Charcoal', '#45484d', .3, null], grey: ['Grey', '#8b8f94', .56, null], lightgrey: ['Light grey', '#c9ccd0', .8, null],
    white: ['White', '#f6f6f3', .96, null], cream: ['Cream', '#ebe1c9', .87, null], beige: ['Beige', '#d2bd97', .72, null], tan: ['Tan', '#b5834d', .52, null],
    brown: ['Brown', '#66422b', .28, null], navy: ['Navy', '#202f52', .2, null], denim: ['Denim blue', '#476a99', .43, null], olive: ['Olive', '#666a3d', .4, null],
    lightblue: ['Light blue', '#a9c8e6', .78, null], blue: ['Blue', '#2563b8', .43, 215], teal: ['Teal', '#1f7a7a', .33, 180], green: ['Green', '#2f8048', .36, 140], forest: ['Forest green', '#254735', .22, 140],
    yellow: ['Yellow', '#efcf45', .7, 50], mustard: ['Mustard', '#c4962c', .5, 42], orange: ['Orange', '#dd7028', .5, 24], red: ['Red', '#bd2b2e', .42, 0], burgundy: ['Burgundy', '#6d2132', .25, 345],
    pink: ['Pink', '#e8b1bb', .8, 350], purple: ['Purple', '#654a87', .4, 270]
  };
  const PATTERNS = { plain: 'Plain', stripe: 'Striped', check: 'Checked', print: 'Print or logo' };
  const OCC = { everyday: ['Everyday', 2.1], work: ['Work', 3.4], date: ['Night out', 3], formal: ['Formal', 4.7], gym: ['Gym', 1] };
  const WEATHER = { any: 'Any weather', hot: 'Hot', mild: 'Mild', cold: 'Cold' };
  const GOOD = 72;

  const slot = i => TYPES[i.type][0], label = i => TYPES[i.type][1], col = i => COLORS[i.color] || COLORS.grey;
  const LEATHER = { black: 'black', charcoal: 'black', brown: 'brown', tan: 'brown', burgundy: 'brown' };
  const isLeather = i => ['loafers', 'boots', 'dressshoes', 'belt'].includes(i.type);
  const GYM = ['sportstop', 'tee', 'hoodie', 'joggers', 'shorts', 'trainers', 'sneakers'];
  const SPORT = ['sportstop', 'joggers', 'trainers'];

  function score(pieces, occ, today) {
    let s = 82; const why = [], bad = [], target = OCC[occ][1];
    const main = pieces.filter(p => slot(p) !== 'extra'), by = x => main.find(p => slot(p) === x);
    const top = by('top') || by('layer'), bottom = by('bottom') || by('set'), shoes = by('shoes'), outer = by('outer') || (by('top') && by('layer'));
    // dress code
    let worst = 0;
    for (const p of main) { const d = Math.abs(p.formality - target); s -= d * 6; worst = Math.max(worst, d); }
    if (worst > 1.8) { s -= 18; bad.push('One piece sits outside the usual dress code for this.'); }
    const f = main.map(p => p.formality), spread = Math.max(...f) - Math.min(...f);
    if (spread > 2) { s -= 16; bad.push('The pieces range from very casual to very dressy.'); }
    else if (spread <= 1) { s += 5; why.push('Every piece sits at the same level of dressiness.'); }
    if (occ !== 'gym' && main.some(p => SPORT.includes(p.type)) && main.some(p => p.formality >= 3)) s -= 20;
    if (occ === 'gym' && main.some(p => !GYM.includes(p.type))) s -= 40;
    const has = (...t) => main.some(p => t.includes(p.type));
    if (has('overshirt') && has('shirt', 'dressshirt', 'jacket', 'polo')) s -= 20;
    if (has('shorts') && has('boots', 'loafers', 'dressshoes', 'sweater', 'cardigan', 'blazer')) s -= 16;
    if (has('hoodie') && has('shirt', 'dressshirt', 'polo', 'blazer')) s -= 20;
    if (occ === 'formal' && !by('set') && !main.some(p => p.type === 'blazer' || p.type === 'coat')) s -= 8;
    if (by('set') && by('outer') && by('outer').type !== 'coat') s -= 30;
    // colour
    const loud = [...new Set(main.filter(p => col(p)[3] !== null).map(p => p.color))], nm = c => COLORS[c][0].toLowerCase();
    if (loud.length === 0) { s += 4; why.push('All neutral colors, so nothing clashes.'); }
    else if (loud.length === 1) { s += 7; why.push(`The ${nm(loud[0])} stands out because everything else is neutral.`); }
    else if (loud.length === 2) {
      let d = Math.abs(COLORS[loud[0]][3] - COLORS[loud[1]][3]); d = Math.min(d, 360 - d);
      if (d <= 40) { s += 1; why.push(`${COLORS[loud[0]][0]} and ${nm(loud[1])} are close relatives.`); }
      else if (d >= 150) { s -= 2; why.push(`${COLORS[loud[0]][0]} and ${nm(loud[1])} are opposites, which gives a bold contrast.`); }
      else { s -= 16; bad.push(`${COLORS[loud[0]][0]} and ${nm(loud[1])} compete with each other.`); }
    } else { s -= 28; bad.push('Three or more strong colors at once.'); }
    if (top && bottom) {
      const d = Math.abs(col(top)[2] - col(bottom)[2]), T = col(top)[0], B = col(bottom)[0].toLowerCase();
      if (top.color === bottom.color && top.color !== 'black') { s -= 10; bad.push(`${T} on ${B} can look like a mismatched set.`); }
      else if (d >= .3) { s += 6; why.push(col(top)[2] > col(bottom)[2] ? `The lighter top stands out from the ${B} below.` : `The darker top balances the ${B} below.`); }
      else if (d < .12 && top.color !== bottom.color) { s -= 7; bad.push(`${T} and ${B} are nearly the same shade.`); }
    }
    if (outer && top && outer !== top && outer.color === top.color && outer.color !== 'black') s -= 6;
    if (outer && bottom && slot(bottom) === 'bottom' && outer.type === 'blazer' && outer.color === bottom.color) { s -= 8; bad.push('The blazer nearly matches the trousers but is not a suit.'); }
    if (shoes && isLeather(shoes) && shoes.color === 'black' && bottom && ['brown', 'tan', 'beige'].includes(bottom.color)) s -= 8;
    if (shoes && LEATHER[shoes.color] === 'brown' && bottom && bottom.color === 'black') s -= 8;
    const pats = main.filter(p => p.pattern !== 'plain');
    if (pats.length > 1) { s -= 14 * (pats.length - 1); bad.push('More than one pattern.'); }
    else if (pats.length === 1) why.push(`One ${PATTERNS[pats[0].pattern].toLowerCase()} piece, kept simple by the plain ones around it.`);
    const belt = pieces.find(p => p.type === 'belt');
    if (belt && shoes && isLeather(shoes)) {
      if (LEATHER[belt.color] && LEATHER[belt.color] === LEATHER[shoes.color]) { s += 4; why.push('The belt matches the shoes.'); } else s -= 10;
    }
    // rotate the closet
    if (today) for (const p of main) if (p.lastWorn && slot(p) !== 'shoes') { const d = (Date.parse(today) - Date.parse(p.lastWorn)) / 864e5; if (d >= 0 && d < 4) s -= 9; }
    return { score: Math.max(0, Math.min(100, Math.round(s))), why, bad };
  }

  const fits = (i, w) => w === 'any' ? true
    : w === 'hot' ? i.warmth < 3 && !['sweater', 'hoodie', 'cardigan', 'boots', 'beanie', 'scarf'].includes(i.type)
    : w === 'mild' ? !(i.warmth === 3 && slot(i) !== 'shoes') && i.type !== 'beanie'
    : !['shorts', 'sandals'].includes(i.type) && !(i.type === 'sunglasses');

  // Every base (top + bottom/suit + shoes) that can be made, honouring locked pieces.
  function bases(items, locks, w) {
    const L = items.filter(i => locks.includes(i.id)), of = f => items.filter(f);
    const pick = (f, ok = () => true) => { const l = L.filter(f); return l.length ? l : of(i => f(i) && fits(i, w) && ok(i)); };
    const layerLocked = L.some(i => slot(i) === 'layer') && (L.some(i => slot(i) === 'top') || of(i => slot(i) === 'top').length > 0);
    let tops = pick(i => slot(i) === 'top');
    // a sweater or hoodie can be worn on its own as the top
    if (!L.some(i => slot(i) === 'top') && !layerLocked) {
      const lone = pick(i => ['sweater', 'hoodie'].includes(i.type));
      tops = L.some(i => slot(i) === 'layer') ? lone : tops.concat(lone);
    }
    const lockedBottom = L.filter(i => ['bottom', 'set'].includes(slot(i)));
    const bots = lockedBottom.length ? lockedBottom : of(i => ['bottom', 'set'].includes(slot(i)) && fits(i, w));
    let shoes = pick(i => slot(i) === 'shoes'); if (!shoes.length) shoes = [null];
    const out = [], cap = 40000, step = Math.max(1, Math.ceil(tops.length * bots.length * shoes.length / cap)); let n = 0;
    for (const t of tops) for (const b of bots) {
      if (slot(b) === 'set' && !['dressshirt', 'shirt', 'tee', 'polo', 'sweater'].includes(t.type)) continue;
      for (const s of shoes) if (n++ % step === 0) out.push(s ? [t, b, s] : [t, b]);
    }
    return { out, tops, bots, shoes };
  }

  const sort = p => p.slice().sort((a, b) => ORDER.indexOf(slot(a)) - ORDER.indexOf(slot(b)));
  const key = p => p.map(i => i.id).sort().join('|');

  function finish(base, items, locks, occ, w, today) {
    let p = base.slice(), cur = score(p, occ, today).score;
    const has = i => p.some(x => x.id === i.id), locked = items.filter(i => locks.includes(i.id) && !has(i));
    const loneLayer = !p.some(i => slot(i) === 'top');
    for (const sl of ['layer', 'outer']) {
      const forced = locked.find(i => slot(i) === sl);
      if (forced) { p.push(forced); cur = score(p, occ, today).score; continue; }
      if (sl === 'layer' && loneLayer) continue;
      if (w === 'hot' && !(sl === 'outer' && OCC[occ][1] > 4)) continue;
      if (occ === 'gym' && w !== 'cold') continue;
      if (sl === 'layer' && p.some(i => slot(i) === 'set')) continue;
      if (sl === 'outer' && w !== 'cold' && p.some(i => slot(i) === 'layer')) continue;
      let best = null, bs = -1;
      for (const i of items) if (slot(i) === sl && !has(i) && fits(i, w)) {
        const v = score(p.concat(i), occ, today).score + (w === 'cold' ? i.warmth * 3 : 0);
        if (v > bs) { bs = v; best = i; }
      }
      const slack = w === 'cold' ? 14 : occ === 'formal' ? 0 : w === 'mild' ? 3 : 1;
      if (best && bs >= cur - slack) { p.push(best); cur = score(p, occ, today).score; }
    }
    const main = p.slice(), shoes = main.find(i => slot(i) === 'shoes'), dressy = OCC[occ][1] >= 3;
    const jacketed = main.some(i => ['suit', 'blazer'].includes(i.type));
    const okX = {
      belt: i => occ !== 'gym' && !main.some(m => ['joggers', 'shorts'].includes(m.type)) && (!shoes || !isLeather(shoes) || LEATHER[i.color] === LEATHER[shoes.color]),
      watch: () => occ !== 'gym', tie: () => jacketed && main.some(m => m.type === 'dressshirt') && OCC[occ][1] > 3.2,
      cap: () => !dressy && w !== 'cold' && !main.some(m => ['shirt', 'polo', 'sweater', 'boots'].includes(m.type)), beanie: () => !dressy && w === 'cold', scarf: () => w === 'cold' && occ !== 'gym', sunglasses: () => occ !== 'formal' && w === 'hot', bag: () => occ === 'work' || occ === 'gym'
    };
    for (const i of locked) if (slot(i) === 'extra') p.push(i);
    for (const t of ['tie', 'belt', 'watch', 'scarf', 'beanie', 'cap', 'sunglasses', 'bag']) {
      if (p.filter(i => slot(i) === 'extra').length >= 3) break;
      if (p.some(i => i.type === t)) continue;
      const c = items.filter(i => i.type === t && okX[t](i)).sort((a, b) => score(main.concat(b), occ).score - score(main.concat(a), occ).score)[0];
      if (c) p.push(c);
    }
    return sort(p);
  }

  function outfits(items, { occ = 'everyday', weather = 'any', locks = [], max = 40, today } = {}) {
    items = items.filter(i => TYPES[i.type] && (!i.laundry || locks.includes(i.id)));
    const b = bases(items, locks, weather), missing = [];
    if (!b.tops.length) missing.push('top'); if (!b.bots.length) missing.push('bottom');
    if (missing.length) return { list: [], total: 0, missing };
    const ranked = b.out.map(p => ({ p, s: score(p, occ, today).score })).sort((x, y) => y.s - x.s);
    const total = ranked.filter(r => r.s >= GOOD).length;
    const seen = new Set(), cand = [];
    for (const r of ranked.slice(0, 260)) {
      const p = finish(r.p, items, locks, occ, weather, today), k = key(p);
      if (!seen.has(k)) { seen.add(k); cand.push({ pieces: p, key: k, ...score(p, occ, today) }); }
    }
    // best first, but keep swapping pieces so the list doesn't repeat the same shirt
    const used = {}, list = [];
    const good = cand.filter(c => c.score >= GOOD), weak = !good.length, pool = weak ? cand.slice(0, 3) : good;
    while (pool.length && list.length < max) {
      let bi = 0, bv = -1e9;
      pool.forEach((c, i) => { const v = c.score - c.pieces.reduce((a, x) => a + (slot(x) === 'extra' || locks.includes(x.id) ? 0 : (used[x.id] || 0) * 5), 0); if (v > bv) { bv = v; bi = i; } });
      const [c] = pool.splice(bi, 1); list.push(c); for (const x of c.pieces) used[x.id] = (used[x.id] || 0) + 1;
    }
    return { list, total, missing, weak };
  }

  // How many good outfits a piece makes with the clothes already owned.
  function unlocks(item, owned) {
    const pool = owned.filter(i => i.id !== item.id), sl = slot(item), found = new Set();
    const isBase = ['top', 'bottom', 'set', 'shoes'].includes(sl) || ['sweater', 'hoodie'].includes(item.type);
    const bs = bases(isBase ? pool.concat(item) : pool, isBase ? [item.id] : [], 'any').out;
    for (const occ of ['everyday', 'work', 'date', 'formal', 'gym']) for (const b of bs) {
      const p = b.includes(item) ? b : b.concat(item);
      if (score(p, occ).score >= GOOD && (sl !== 'extra' || finish(b, [item], [], occ, item.warmth === 3 ? 'cold' : 'any').includes(item))) found.add(key(p));
    }
    return found.size;
  }
  const similar = (item, owned) => owned.find(o => o.id !== item.id && o.type === item.type && (o.color === item.color || (col(o)[3] === col(item)[3] && Math.abs(col(o)[2] - col(item)[2]) < .1)) && o.pattern === item.pattern);

  const mk = (type, color, name, o = {}) => ({ id: 'idea-' + type + '-' + color, type, color, name, pattern: 'plain', formality: TYPES[type][2], warmth: TYPES[type][3], ...o });
  const IDEAS = [mk('tee', 'white', 'White T-shirt'), mk('tee', 'navy', 'Navy T-shirt'), mk('shirt', 'lightblue', 'Light blue oxford shirt'), mk('dressshirt', 'white', 'White dress shirt'), mk('polo', 'navy', 'Navy polo'),
    mk('sweater', 'grey', 'Grey crewneck sweater'), mk('jeans', 'denim', 'Mid-blue jeans'), mk('jeans', 'black', 'Black jeans'), mk('chinos', 'beige', 'Beige chinos'), mk('chinos', 'navy', 'Navy chinos'), mk('trousers', 'charcoal', 'Charcoal dress trousers'),
    mk('sneakers', 'white', 'White leather sneakers'), mk('boots', 'brown', 'Brown boots'), mk('loafers', 'brown', 'Brown loafers'), mk('blazer', 'navy', 'Navy blazer'), mk('overshirt', 'olive', 'Olive overshirt')];
  function gaps(owned, listed = []) {
    return IDEAS.filter(i => !similar(i, owned) && !similar(i, listed)).map(i => ({ item: i, n: unlocks(i, owned) })).filter(x => x.n > 0).sort((a, b) => b.n - a.n)
      .filter((x, i, a) => a.findIndex(y => slot(y.item) === slot(x.item)) === i).slice(0, 3);
  }
  const nearestColor = (r, g, b) => {
    let best = 'grey', bd = 1e9;
    for (const [k, c] of Object.entries(COLORS)) { const h = parseInt(c[1].slice(1), 16), dr = r - (h >> 16), dg = g - (h >> 8 & 255), db = b - (h & 255), d = 2 * dr * dr + 4 * dg * dg + 3 * db * db; if (d < bd) { bd = d; best = k; } }
    return best;
  };
  return { TYPES, SLOTS, ORDER, COLORS, PATTERNS, OCC, WEATHER, GOOD, slot, label, col, score, outfits, unlocks, similar, gaps, sort, key, mk, nearestColor };
})();
if (typeof module !== 'undefined') module.exports = Engine;
