// Turns a clothing photo into wrap-around fabric for the 3D figure.
// photoFit(image, item) -> { avg, part(name) } where part gives, for t = 0 (top) to 1 (bottom), the strip of the photo to wrap round that body part.
// The garment's outline comes from the background cut-out, or from the landmark points Claude marked when the background was too busy to cut.
const PhotoFit = (() => {
  const med = a => a.length ? a.slice().sort((x, y) => x - y)[a.length >> 1] : 0, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const kindOf = i => ({ top: 'up', layer: 'up', outer: 'up', bottom: 'low', set: 'up', shoes: 'shoe' })[Engine.slot(i)] || 'flat';
  const NEED = { up: ['neck', 'shoulderL', 'shoulderR', 'armpitL', 'armpitR', 'hemL', 'hemR'], low: ['waistL', 'waistR', 'crotch', 'outerL', 'innerL', 'innerR', 'outerR'], shoe: ['heel', 'toe', 'top'] };
  // keep only sane landmark sets: every point inside the picture, left really left of right, top above bottom
  function points(p, kind) {
    if (!p || !NEED[kind]) return null; const o = {};
    for (const [k, v] of Object.entries(p)) if (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && n >= -.02 && n <= 1.02)) o[k] = [v[0], v[1]];
    if (!NEED[kind].every(k => o[k])) return null;
    if (kind === 'shoe') return Math.abs(o.toe[0] - o.heel[0]) > .12 && o.top[1] < Math.min(o.toe[1], o.heel[1]) - .03 ? o : null;
    if (kind === 'up') return o.shoulderR[0] - o.shoulderL[0] > .08 && o.hemR[0] - o.hemL[0] > .08 && o.hemL[1] - o.armpitL[1] > .06 && o.armpitL[1] > o.shoulderL[1] ? o : null;
    return o.waistR[0] - o.waistL[0] > .06 && o.crotch[1] > o.waistL[1] && o.outerL[1] > o.crotch[1] && o.innerL[0] > o.outerL[0] && o.outerR[0] > o.innerR[0] ? o : null;
  }
  // the few colors that sum up a set of pixels (k-means)
  const gap = (p, q) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  function palette(px, k = 6) {
    if (px.length < k) return px; let c = Array.from({ length: k }, (_, i) => px[Math.floor((i + .5) * px.length / k)].slice());
    for (let n = 0; n < 7; n++) { const s = c.map(() => [0, 0, 0, 0]); for (const p of px) { let b = 0, bd = 1e9; c.forEach((q, i) => { const e = gap(p, q); if (e < bd) { bd = e; b = i; } }); s[b][0] += p[0]; s[b][1] += p[1]; s[b][2] += p[2]; s[b][3]++; } c = c.map((q, i) => s[i][3] ? s[i].slice(0, 3).map(v => v / s[i][3]) : q); } return c;
  }
  // Busy background: trust the middle of the outline, and near its edge keep only pixels that look like the garment rather than its surroundings.
  function trim(x, m, W, H, ring) {
    const band = Math.max(3, Math.abs(ring[1][0] - ring[ring.length - 1][0]) * .07), grow = r => { const c = document.createElement('canvas'); c.width = W; c.height = H; const q = c.getContext('2d'); for (let a = 0; a < 12; a++) q.drawImage(m, Math.cos(a * .5236) * r, Math.sin(a * .5236) * r); q.drawImage(m, 0, 0); return q.getImageData(0, 0, W, H).data; };
    const inn = document.createElement('canvas'); inn.width = W; inn.height = H; const q = inn.getContext('2d'); q.drawImage(m, 0, 0); q.globalCompositeOperation = 'destination-in'; for (let a = 0; a < 8; a++) q.drawImage(m, Math.cos(a * .785) * band, Math.sin(a * .785) * band);
    const I = q.getImageData(0, 0, W, H).data, O = grow(band * .6), F = grow(band * 1.8), id = x.getImageData(0, 0, W, H), d = id.data, fg = [], bg = []; for (let p = 0; p < W * H; p += 11) { const v = [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]; if (I[p * 4 + 3] > 128) fg.push(v); else if (F[p * 4 + 3] < 20) bg.push(v); }
    const cf = palette(fg), cb = palette(bg); for (let p = 0; p < W * H; p++) { if (I[p * 4 + 3] > 128) continue; let keep = O[p * 4 + 3] > 128; if (keep && cb.length && cf.length) { const v = [d[p * 4], d[p * 4 + 1], d[p * 4 + 2]]; keep = Math.min(...cf.map(c => gap(v, c))) < Math.min(...cb.map(c => gap(v, c))); } if (!keep) d[p * 4 + 3] = 0; } x.putImageData(id, 0, 0);
  }
  // hands resting on a worn garment are taken out; the fabric tile fills in behind them
  function hands(x, W, H) {
    const id = x.getImageData(0, 0, W, H), d = id.data, hit = new Uint8Array(W * H); for (let p = 0; p < W * H; p++) { const r = d[p * 4], g = d[p * 4 + 1], b = d[p * 4 + 2]; if (r > 95 && r - g > 18 && r - b > 32 && g > b * .92) hit[p] = 1; }
    let n = 0; for (let y = 3; y < H - 3; y++) for (let a = 3; a < W - 3; a++) { const p = y * W + a; if ((hit[p] || hit[p - 3] || hit[p + 3] || hit[p - 3 * W] || hit[p + 3 * W]) && d[p * 4 + 3]) { n++; d[p * 4 + 3] = 0; } } if (n < W * H * .2) x.putImageData(id, 0, 0);
  }
  function fit(img, item) {
    const kind = kindOf(item), cut = !!(item.useCut && item.cut), raw = points(item.model?.points, kind), bx = item.box, pts = !raw || !cut ? raw : bx ? Object.fromEntries(Object.entries(raw).map(([a, [u, v]]) => [a, [(u - bx[0]) / bx[2], (v - bx[1]) / bx[3]]])) : null, W0 = img.naturalWidth || img.width, H0 = img.naturalHeight || img.height, k = Math.min(1, 640 / Math.max(W0, H0));
    const c = document.createElement('canvas'), W = c.width = Math.max(8, Math.round(W0 * k)), H = c.height = Math.max(8, Math.round(H0 * k)), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, W, H);
    const P = pts && Object.fromEntries(Object.entries(pts).map(([a, [u, v]]) => [a, [u * W, v * H]]));
    const solid = cut || !!P && kind !== 'shoe';
    if (P && kind !== 'shoe') { // keep only what's inside the outline Claude described; loosely when the background is already gone, so a hand or hanger goes too
      const m = document.createElement('canvas'); m.width = W; m.height = H; const q = m.getContext('2d'); q.fillStyle = q.strokeStyle = '#000'; q.lineCap = 'butt'; q.beginPath();
      const ring = kind === 'up' ? [P.neck, P.shoulderR, P.armpitR, P.hemR, P.hemL, P.armpitL, P.shoulderL] : [P.waistL, P.waistR, P.outerR, P.innerR, P.crotch, P.innerL, P.outerL]; ring.forEach((a, n) => n ? q.lineTo(...a) : q.moveTo(...a)); q.closePath(); q.fill(); const slack = cut ? Math.abs(ring[1][0] - ring[ring.length - 1][0]) * .14 : 0; if (slack) { q.lineJoin = 'round'; q.lineWidth = slack; q.stroke(); }
      if (kind === 'up') for (const s of ['L', 'R']) if (P['cuff' + s]) { const j = mid(P['shoulder' + s], P['armpit' + s]); q.lineWidth = Math.hypot(P['shoulder' + s][0] - P['armpit' + s][0], P['shoulder' + s][1] - P['armpit' + s][1]) * (cut ? 1.15 : .72); q.beginPath(); q.moveTo(...j); q.lineTo(...P['cuff' + s]); q.stroke(); }
      if (cut) { x.globalCompositeOperation = 'destination-in'; x.drawImage(m, 0, 0); x.globalCompositeOperation = 'source-over'; } else trim(x, m, W, H, ring);
    }
    if (solid && kind !== 'shoe' && !['cream', 'beige', 'tan', 'brown', 'mustard', 'orange', 'red', 'pink'].includes(item.color)) hands(x, W, H);
    const d = x.getImageData(0, 0, W, H).data, on = (a, b) => d[(b * W + a) * 4 + 3] > 140;
    // typical cloth color: the median of the middle of the garment
    const R = [], G = [], B = []; for (let y = 0; y < H; y += 3) for (let a = 0; a < W; a += 3) if (solid ? on(a, y) : Math.abs(a / W - .5) < .2 && Math.abs(y / H - .5) < .25) { const p = (y * W + a) * 4; R.push(d[p]); G.push(d[p + 1]); B.push(d[p + 2]); }
    if (R.length < 40) return null; const rgb = [R, G, B].map(med), avg = '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');
    // a square of plain fabric, mirrored into a tile for anything the photo doesn't show
    let tile = null; const bw = P?.hemL ? P.hemR[0] - P.hemL[0] : W * .5, z = Math.max(12, Math.round(bw * (item.pattern === 'plain' ? .22 : .3))); let best = 1e9, bl, bt;
    if (solid) for (let t = 2; t + z < H; t += Math.max(3, z >> 2)) for (let l = 2; l + z < W; l += Math.max(3, z >> 2)) { let e = 0; for (let a = 0; a <= 12 && e < 1e8; a++) for (let b = 0; b <= 12; b++) { const p = ((t + b * z / 12 | 0) * W + (l + a * z / 12 | 0)) * 4; if (d[p + 3] < 250) { e = 1e9; break; } e += gap([d[p], d[p + 1], d[p + 2]], rgb); } if (e < best) { best = e; bl = l; bt = t; } }
    if (best < 1e8) { tile = document.createElement('canvas'); tile.width = tile.height = 256; const q = tile.getContext('2d'); q.fillStyle = avg; q.fillRect(0, 0, 256, 256); q.globalAlpha = item.pattern === 'plain' ? .5 : 1; for (const a of [0, 1]) for (const b of [0, 1]) { q.setTransform(a ? -1 : 1, 0, 0, b ? -1 : 1, a ? 256 : 0, b ? 256 : 0); q.drawImage(c, bl, bt, z, z, 0, 0, 128, 128); } }
    if (kind === 'shoe' && P && cut) return { avg, shoe: { c, ...P }, part: () => null };
    if (!solid || kind === 'flat' || kind === 'shoe' || item.type === 'suit' && !P) { const ok = solid || Engine.nearestColor(...rgb) === item.color; return { avg: ok ? avg : null, tile: solid && kind !== 'shoe' ? tile : null, part: () => null }; }
    const span0 = W * .16, runs = []; let y0 = H, y1 = 0; for (let y = 0; y < H; y++) { const r = []; let s = -1; for (let a = 0; a <= W; a++) { const v = a < W && on(a, y); if (v && s < 0) s = a; if (!v && s >= 0) { if (a - s > W * .015) { const q = r[r.length - 1]; if (kind === 'up' && P && q && s - q[1] < span0) q[1] = a; else r.push([s, a]); } s = -1; } } runs.push(r); if (r.length) { y0 = Math.min(y0, y); y1 = y; } }
    const span = y1 - y0; if (span < 20) return null; const at = t => Math.max(y0, Math.min(y1, Math.round(y0 + t * span))), parts = {};
    const near = (y, cx) => runs[y].find(r => r[0] <= cx && r[1] >= cx) || runs[y].slice().sort((a, b) => Math.abs((a[0] + a[1]) / 2 - cx) - Math.abs((b[0] + b[1]) / 2 - cx))[0];
    const inset = r => { const e = (r[1] - r[0]) * .025 + 1; return [r[0] + e, r[1] - e]; };
    if (kind === 'up') {
      const all = runs.slice(y0, y1 + 1).flat(), cx = P ? P.neck[0] : (() => { const m = near(at(.86), W / 2); const top = near(at(.03), W / 2); return m && top ? ((m[0] + m[1]) / 2 + (top[0] + top[1]) / 2) / 2 : W / 2; })(); if (!all.length) return null;
      const low = []; for (let t = .66; t < .93; t += .02) { const r = near(at(t), cx); if (r) low.push(r); } const w0 = med(low.map(r => r[1] - r[0]));
      let ay = at(.36); for (let y = at(.72); y > at(.12); y--) { const r = near(y, cx); if (!r || r[1] - r[0] > w0 * 1.2) { ay = y; break; } ay = y; } if (ay <= at(.14)) ay = at(.3);
      let xl = med(low.map(r => r[0])), xr = med(low.map(r => r[1])); if (P) { xl = (P.armpitL[0] + P.hemL[0]) / 2; xr = (P.armpitR[0] + P.hemR[0]) / 2; ay = Math.round((P.armpitL[1] + P.armpitR[1]) / 2); }
      const w = xr - xl;
      // straight side lines, so prints and checks stay level instead of following every crease in the outline
      const side = (t, y, n) => P ? (() => { const A = P[n ? 'armpitR' : 'armpitL'], h = P[n ? 'hemR' : 'hemL'], k = Math.max(0, Math.min(1, (y - A[1]) / Math.max(1, h[1] - A[1]))); return A[0] + (h[0] - A[0]) * k; })() : n ? xr : xl, top = P ? P.neck[1] - (P.neck[1] - Math.min(P.shoulderL[1], P.shoulderR[1])) * .3 : at(.035), bot = P ? Math.min((P.hemL[1] + P.hemR[1]) / 2, y1) - span * .012 : at(.98);
      parts.torso = t => { const y = Math.round(top + t * (bot - top)), l = side(t, y, 0), q = side(t, y, 1), e = (q - l) * .012; return { c, y, l: l + e, r: q - e }; };
      for (const s of [-1, 1]) { // straighten each sleeve so shoulder-to-cuff runs downwards
        const ex = s < 0 ? xl : xr; let ty = ay; for (let y = y0; y < ay; y++) if (near(y, cx) && runs[y].some(r => r[0] <= ex + 1 && r[1] >= ex - 1)) { ty = y; break; }
        const j = P ? mid(P['shoulder' + (s < 0 ? 'L' : 'R')], P['armpit' + (s < 0 ? 'L' : 'R')]) : [ex, (ty + ay) / 2], far = [];
        for (let y = y0; y <= y1; y += 2) for (const r of runs[y]) { const main = near(y, cx) === r; for (const a of main ? (y <= ay ? [s < 0 ? r[0] : r[1]] : []) : [r[0], r[1], (r[0] + r[1]) / 2]) if ((a - ex) * s > 0) far.push([Math.hypot(a - j[0], y - j[1]), a, y]); }
        far.sort((a, b) => b[0] - a[0]); const tip = far.slice(0, Math.max(3, Math.ceil(far.length * .04))), cuff = P?.['cuff' + (s < 0 ? 'L' : 'R')] || (tip.length > 2 && [tip.reduce((a, b) => a + b[1], 0) / tip.length, tip.reduce((a, b) => a + b[2], 0) / tip.length]); if (!cuff) continue;
        const D = Math.round(Math.hypot(cuff[0] - j[0], cuff[1] - j[1])), sw = Math.max(12, Math.round((ay - ty) * 1.25)); if (D < w * .12) continue;
        const q = document.createElement('canvas'); q.width = sw; q.height = D; const z = q.getContext('2d', { willReadFrequently: true }), ang = Math.atan2(cuff[0] - j[0], cuff[1] - j[1]); z.translate(sw / 2, 0); z.rotate(ang); z.translate(-j[0], -j[1]); z.drawImage(c, 0, 0);
        const e = z.getImageData(0, 0, sw, D).data, rows = []; for (let y = 0; y < D; y++) { let a = sw >> 1; if (e[(y * sw + a) * 4 + 3] < 140) { rows.push(rows[y - 1] || null); continue; } let b = a; while (a > 0 && e[(y * sw + a - 1) * 4 + 3] > 140) a--; while (b < sw - 1 && e[(y * sw + b + 1) * 4 + 3] > 140) b++; rows.push(b - a > 5 ? [a, b] : rows[y - 1] || null); }
        if (rows.filter(Boolean).length < D * .6) continue; parts[s < 0 ? 'armL' : 'armR'] = t => { const y = Math.min(D - 1, Math.round((.04 + t * .94) * (D - 1))), r = rows[y]; if (!r) return null; const n = inset(r); return { c: q, y, l: n[0], r: n[1], m: (n[0] + n[1]) / 2 }; };
      }
    } else {
      let cy = P ? Math.round(P.crotch[1]) : 0; if (!P) { let hit = 0; for (let y = at(.97); y > at(.15); y--) { const wide = runs[y].filter(r => r[1] - r[0] > W * .05); if (wide.length >= 2) { cy = y; hit++; } else if (hit > 4) break; } }
      const split = cy > y0, cxAt = split && runs[cy].length > 1 ? (() => { const r = runs[cy].filter(r => r[1] - r[0] > W * .05); return r.length > 1 ? (r[0][1] + r[r.length - 1][0]) / 2 : (r[0][0] + r[0][1]) / 2; })() : null, cx = P ? P.crotch[0] : cxAt ?? med(runs.slice(y0, y1).filter(r => r.length).map(r => (r[0][0] + r[r.length - 1][1]) / 2));
      const full = y => { const r = runs[y].filter(r => r[1] - r[0] > W * .03); return r.length ? [r[0][0], r[r.length - 1][1], r] : null; };
      parts.hips = t => { const y = at(.01 + t * .98), r = full(y); if (!r) return null; const e = inset(r); return { c, y, l: e[0], r: e[1], m: cx }; };
      for (const s of [-1, 1]) parts[s < 0 ? 'legL' : 'legR'] = t => { const y = at(.01 + t * .98), r = full(y); if (!r) return null; const g = y >= cy && split && r[2].length > 1 ? (s < 0 ? r[2][0] : r[2][r[2].length - 1]) : s < 0 ? [r[0], cx] : [cx, r[1]]; if (g[1] - g[0] < 5) return null; const e = inset(g); return { c, y, l: e[0], r: e[1], m: (e[0] + e[1]) / 2 }; };
    }
    return { avg, tile, part: n => parts[n] || null };
  }
  // Paint a 512x512 wrap: the photo covers the front half; the back is fabric swatch, or the pattern carried round.
  function wrap(out, f, get, { pattern, carry, flat } = {}) {
    const W = 512, N = 256, sheet = document.createElement('canvas'); sheet.width = sheet.height = W; const x = sheet.getContext('2d'), swatch = f.tile && pattern !== 'print';
    const base = q => { q.fillStyle = f.avg; q.fillRect(0, 0, W, W); if (swatch) { q.fillStyle = q.createPattern(f.tile, 'repeat'); q.fillRect(0, 0, W, W); } }; base(x); base(out); let last = null;
    for (let n = 0; n < N; n++) { const r = get(n / (N - 1)) || last; if (!r || r.r - r.l < 2) continue; last = r; x.drawImage(r.c, r.l, r.y, r.r - r.l, 1, 0, n * 2, W, 2.6); }
    // seen from the front the wrap should match the flat photo, so columns follow the curve of the body
    const half = Math.PI / 2, reach = flat ? 1 : pattern === 'print' ? .85 : .92, src = a => Math.max(0, Math.min(W - 3, (Math.sin(a) / reach + 1) / 2 * W)), step = 2;
    for (let c = 128; c < 384; c += step) { if (Math.abs(Math.sin((c + 1 - 256) / 128 * half)) > reach) continue; const s0 = src((c - 256) / 128 * half), s1 = Math.max(s0 + 1, src((c + step - 256) / 128 * half)); out.drawImage(sheet, s0, 0, s1 - s0, W, c, 0, step + .5, W); }
    if (carry) for (let c = 0; c < 128; c += step) { const s0 = src(c / 128 * half - half), s1 = src(half - c / 128 * half); out.drawImage(sheet, s0, 0, 2, W, 126 - c, 0, step + .5, W); out.drawImage(sheet, s1, 0, 2, W, 384 + c, 0, step + .5, W); }
    else for (const s of [0, 1]) { const g = out.createLinearGradient(s ? 344 : 168, 0, s ? 392 : 120, 0); g.addColorStop(0, f.avg + '00'); g.addColorStop(.5, f.avg + (swatch ? '99' : 'ff')); g.addColorStop(1, f.avg + (swatch ? '00' : 'ff')); out.fillStyle = g; out.fillRect(s ? 344 : 120, 0, 48, W); }
  }
  return { fit, wrap, points, kindOf };
})();
