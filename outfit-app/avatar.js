// The 3D figure on the home screen. Everything is built from stacked rings (lofts), no model files.
// Avatar(canvas) -> {set(config, pieces, photoUrl), focus(name), turn(), run(on)}; throws if WebGL is unavailable.
const AvatarOptions = {
  skin: { 1: ['Porcelain', '#f3d3bf'], 2: ['Fair', '#e8bd9f'], 3: ['Light olive', '#d9a883'], 4: ['Tan', '#c48c62'], 5: ['Bronze', '#a86f47'], 6: ['Brown', '#855334'], 7: ['Deep brown', '#643b26'], 8: ['Dark', '#452920'] },
  hair: { bald: 'Bald', buzz: 'Buzz cut', crop: 'Crop', part: 'Side part', quiff: 'Quiff', curls: 'Curls', afro: 'Afro', locs: 'Locs', long: 'Long', bun: 'Bun' },
  hairColor: { black: ['Black', '#17130f'], dark: ['Dark brown', '#33211a'], brown: ['Brown', '#5a3a25'], auburn: ['Auburn', '#7b3a20'], blond: ['Blond', '#c29a5b'], grey: ['Grey', '#8d8d8b'], white: ['White', '#dcdad4'] },
  beard: { none: 'None', stubble: 'Stubble', mustache: 'Mustache', goatee: 'Goatee', full: 'Full beard' },
  eyes: { brown: ['Brown', '#4a2c17'], hazel: ['Hazel', '#7a5a2c'], green: ['Green', '#4f7350'], blue: ['Blue', '#41709c'], grey: ['Grey', '#6f7a83'] },
  build: { slim: 'Slim', average: 'Average', athletic: 'Athletic', big: 'Big' },
  height: { short: 'Shorter', medium: 'Medium', tall: 'Taller' }, glasses: { no: 'No glasses', yes: 'Glasses' }
};
const AvatarDefault = { skin: '4', hair: 'crop', hairColor: 'dark', beard: 'none', eyes: 'brown', build: 'average', height: 'medium', glasses: 'no' };

function Avatar(canvas) {
  const T = THREE, ren = new T.WebGLRenderer({ canvas, antialias: true, alpha: true }), scene = new T.Scene(), cam = new T.PerspectiveCamera(24, 1, .1, 30);
  ren.outputEncoding = T.sRGBEncoding; ren.shadowMap.enabled = true; ren.shadowMap.type = T.PCFSoftShadowMap;
  scene.add(new T.HemisphereLight('#ffffff', '#c9c2ba', .78));
  const key = new T.DirectionalLight('#fff6ea', .66); key.position.set(-2.1, 4, 2.7); key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0008; key.shadow.normalBias = .012; key.shadow.radius = 4;
  Object.assign(key.shadow.camera, { left: -1.7, right: 1.7, top: 1.6, bottom: -1.6, near: .3, far: 11 }); scene.add(key); key.target.position.set(0, .9, 0); scene.add(key.target);
  const rim = new T.DirectionalLight('#dfe8ff', .25); rim.position.set(2, 2, -3); scene.add(rim);
  const floor = new T.Mesh(new T.PlaneGeometry(.95, .6), new T.MeshBasicMaterial({ transparent: true, depthWrite: false, map: (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 4, 64, 64, 62); g.addColorStop(0, '#0009'); g.addColorStop(.45, '#0004'); g.addColorStop(1, '#0000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })() })); floor.rotation.x = -Math.PI / 2; floor.position.set(.03, -.002, .02); scene.add(floor); const cast = new T.Mesh(new T.PlaneGeometry(8, 8), new T.ShadowMaterial({ opacity: .15 })); cast.rotation.x = -Math.PI / 2; cast.position.y = -.004; cast.receiveShadow = true; scene.add(cast);
  const man = new T.Group(); scene.add(man); let headG;

  // ---- helpers
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), step = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const table = (t, y) => { if (y <= t[0][0]) return t[0].slice(1); for (let i = 1; i < t.length; i++) if (y <= t[i][0]) { const k = (y - t[i - 1][0]) / (t[i][0] - t[i - 1][0]); return t[i].slice(1).map((v, j) => lerp(t[i - 1][j + 1], v, k)); } return t[t.length - 1].slice(1); };
  const col = (h, m = 1) => new T.Color(h).multiplyScalar(m);
  const hex = (h, m) => '#' + new T.Color(h).multiplyScalar(m).getHexString();
  const lin = c => new T.Color(c).convertSRGBToLinear(), mat = (c, map) => new T.MeshLambertMaterial({ color: map ? '#fff' : lin(c), map: map || null, side: T.DoubleSide });
  function add(geo, m, parent = man) { const o = new T.Mesh(geo, m); o.castShadow = o.receiveShadow = true; parent.add(o); return o; }
  // rings: {x,y,z,rx,rz}; angle 0 faces the viewer. gap leaves the front open; warp(angle,ring) scales a point outward
  function loft(rings, { seg = 28, gap = 0, cap = 0, pow = 1, warp } = {}) {
    const pos = [], uv = [], idx = [], n = rings.length;
    rings.forEach((r, i) => { for (let s = 0; s <= seg; s++) {
      const g = typeof gap === 'function' ? gap(r, i / (n - 1)) : gap, a = -Math.PI + 2 * Math.PI * s / seg, th = gap ? (() => { const u = s / seg; return g + (2 * Math.PI - 2 * g) * u; })() : a;
      let sx = Math.sin(th), cz = Math.cos(th); if (pow !== 1) { sx = Math.sign(sx) * Math.abs(sx) ** pow; cz = Math.sign(cz) * Math.abs(cz) ** pow; }
      const w = warp ? warp(th > Math.PI ? th - 2 * Math.PI : th, r, i) : 0;
      pos.push((r.x || 0) + sx * (r.rx + w), r.y + (r.tilt || 0) * cz, (r.z || 0) + cz * (r.rz + w));
      uv.push(gap ? th / (2 * Math.PI) + .5 : s / seg, r.v ?? i / (n - 1));
    } });
    const w = seg + 1; for (let i = 0; i < n - 1; i++) for (let s = 0; s < seg; s++) { const a = i * w + s, b = a + 1, c = a + w, d = c + 1; idx.push(a, b, d, a, d, c); }
    for (const [on, i, up] of [[cap & 1, 0, 0], [cap & 2, n - 1, 1]]) if (on) { const r = rings[i], c = pos.length / 3; pos.push(r.x || 0, r.y, r.z || 0); uv.push(.5, up); for (let s = 0; s < seg; s++) up ? idx.push(i * w + s, i * w + s + 1, c) : idx.push(i * w + s + 1, i * w + s, c); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    if (!gap) { const N = g.attributes.normal; for (let i = 0; i < n; i++) { const a = i * w, b = a + seg, v = new T.Vector3(N.getX(a) + N.getX(b), N.getY(a) + N.getY(b), N.getZ(a) + N.getZ(b)).normalize(); N.setXYZ(a, v.x, v.y, v.z); N.setXYZ(b, v.x, v.y, v.z); } }
    return g;
  }
  const paint = (w, h, f) => { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; t.wrapS = T.RepeatWrapping; return t; };
  const both = f => { f(-1); f(1); };

  // ---- body, y in metres from the floor
  let B; const BUILD = { slim: [.93, .9, .9, .9], average: [1, 1, 1, 1], athletic: [1.1, 1, 1.06, 1.12], big: [1.14, 1.26, 1.34, 1.18] }; // shoulders, waist, depth, limbs
  function torso(y, e = 0) {
    const [sh, wa, dp] = B, m = step(1.1, 1.36, y), [rx, rz, z] = table([[.8, .158, .112, -.004], [.92, .17, .122, -.006], [1.0, .16, .112, 0], [1.1, .152, .104, .002], [1.22, .172, .114, .004], [1.34, .193, .122, .004], [1.40, .194, .116, -.002], [1.44, .18, .104, -.007], [1.468, .152, .092, -.011], [1.49, .118, .081, -.014], [1.51, .086, .073, -.016], [1.53, .07, .067, -.016], [1.56, .062, .062, -.014]], y);
    const k = y > 1.5 ? lerp(1, sh, .3) : lerp(wa, sh, m), d = y > 1.47 ? 1 : lerp(dp, lerp(1, dp, .5), m); return { y, z: z + (d > 1.2 ? .012 * (1 - m) : 0), rx: rx * k + e * lerp(1, .45, step(1.46, 1.52, y)), rz: rz * d + e * lerp(1, .45, step(1.46, 1.52, y)) };
  }
  // limbs: side, position 0 (joint) to 1 (wrist or ankle)
  const arm = (s, t, e = 0) => { const [x, y, z, r] = table([[0, .128, 1.458, -.012, .046], [.06, .16, 1.438, -.013, .056], [.14, .184, 1.4, -.014, .059], [.3, .212, 1.31, -.016, .052], [.52, .262, 1.185, -.02, .044], [.62, .282, 1.128, -.012, .046], [.8, .315, 1.026, .012, .038], [1, .345, .914, .04, .028]], t); return { x: s * x * lerp(1, B[0], .9) + s * (B[1] > 1.2 ? .03 * step(.2, .6, t) : 0), y, z, rx: r * B[3] + e, rz: r * B[3] * 1.06 + e, tilt: -.012 * t }; };
  const leg = (s, t, e = 0) => { const [x, y, z, r] = table([[0, .084, .9, -.004, .088], [.12, .088, .8, 0, .088], [.45, .1, .52, .008, .058], [.6, .106, .38, -.006, .059], [.85, .112, .16, -.012, .038], [1, .114, .08, -.012, .036]], t); return { x: s * x * lerp(1, B[1], .35), y, z, rx: r * lerp(1, B[3], .9) + e, rz: r * lerp(1, B[3], .9) * 1.06 + e }; };
  const range = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));

  // ---- head
  const HS = 1.17, HEAD = [[1.578, .026, .03, .05], [1.59, .042, .046, .038], [1.612, .055, .066, .022], [1.64, .064, .08, .01], [1.67, .069, .088, .004], [1.705, .0725, .0915, 0], [1.745, .0755, .096, -.004], [1.78, .0745, .0955, -.006], [1.815, .066, .086, -.008], [1.842, .05, .067, -.008], [1.858, .03, .042, -.008], [1.865, .004, .006, -.008]];
  const headAt = (y, e = 0) => { const [rx, rz, z] = table(HEAD, y); return { y, z, rx: rx + e, rz: rz + e, v: (y - 1.578) / .287 }; };
  function face(c, skin, hairC) {
    const eye = AvatarOptions.eyes[c.eyes][1];
    return paint(1024, 512, (x, W, H) => {
      const px = u => W * .5 + u * W, py = y => H * (1 - (y - 1.578) / .287); // u is a share of the way round the head
      x.fillStyle = skin; x.fillRect(0, 0, W, H);
      const soft = (u, y, rx, ry, color, a) => { x.save(); x.translate(px(u), py(y)); x.scale(rx, ry); const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, color); g.addColorStop(1, color + '00'); x.globalAlpha = a; x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore(); };
      const dark = hex(skin, .42), red = '#b0413a';
      both(s => { soft(s * .07, 1.708, 46, 30, dark, .55); soft(s * .105, 1.655, 60, 56, red, .16); soft(s * .13, 1.63, 46, 80, dark, .3); });
      soft(0, 1.6, 90, 30, dark, .35); soft(0, 1.655, 34, 14, dark, .5); both(s => soft(s * .024, 1.675, 14, 40, dark, .28));
      if (c.beard !== 'none') {
        const a = c.beard === 'stubble' ? .34 : .93; x.save(); x.globalAlpha = a; x.fillStyle = x.strokeStyle = hairC; x.filter = 'blur(5px)'; x.beginPath();
        if (c.beard === 'full' || c.beard === 'stubble') { x.moveTo(px(-.225), py(1.70)); x.quadraticCurveTo(px(-.17), py(1.645), px(-.095), py(1.65)); x.quadraticCurveTo(px(-.05), py(1.665), px(0), py(1.66)); x.quadraticCurveTo(px(.05), py(1.665), px(.095), py(1.65)); x.quadraticCurveTo(px(.17), py(1.645), px(.225), py(1.70)); x.lineTo(px(.235), H + 9); x.lineTo(px(-.235), H + 9); }
        if (c.beard === 'goatee') { x.ellipse(px(0), py(1.603), 40, 34, 0, 0, 7); }
        x.fill(); if (c.beard === 'mustache' || c.beard === 'goatee') { x.filter = 'blur(3px)'; x.beginPath(); x.lineWidth = 15; x.lineCap = 'round'; x.moveTo(px(-.052), py(1.642)); x.quadraticCurveTo(px(0), py(1.664), px(.052), py(1.642)); x.stroke(); } x.restore();
      }
      // mouth
      x.lineCap = 'round'; const lip = '#' + new T.Color(skin).lerp(new T.Color('#9c4540'), .38).multiplyScalar(.9).getHexString(), my = py(1.635);
      x.fillStyle = lip; x.beginPath(); x.moveTo(px(-.044), my); x.quadraticCurveTo(px(-.012), my - 13, px(0), my - 8); x.quadraticCurveTo(px(.012), my - 13, px(.044), my); x.quadraticCurveTo(px(0), my + 23, px(-.044), my); x.fill();
      x.strokeStyle = hex(skin, .25); x.lineWidth = 3; x.beginPath(); x.moveTo(px(-.046), my - 1); x.quadraticCurveTo(px(0), my + 4, px(.046), my - 1); x.stroke();
      both(s => { // eyes and brows
        const ex = px(s * .069), ey = py(1.709); x.save(); x.translate(ex, ey); x.scale(s, 1);
        const lid = () => { x.beginPath(); x.moveTo(-26, 4); x.quadraticCurveTo(-4, -17, 27, 0); x.quadraticCurveTo(4, 14, -26, 4); }; lid(); x.fillStyle = '#efebe4'; x.fill(); x.save(); x.clip();
        x.fillStyle = eye; x.beginPath(); x.arc(0, -1, 11.500, 0, 7); x.fill(); x.fillStyle = '#0c0806'; x.beginPath(); x.arc(0, -1, 5.500, 0, 7); x.fill(); x.fillStyle = '#fff'; x.beginPath(); x.arc(s * -4, -5, 2.600, 0, 7); x.fill(); x.fillStyle = '#0004'; x.fillRect(-30, -20, 60, 13); x.restore();
        x.strokeStyle = hex(skin, .16); x.lineWidth = 4.500; x.beginPath(); x.moveTo(-26, 4); x.quadraticCurveTo(-4, -17, 28, 0); x.stroke(); x.strokeStyle = hex(skin, .5); x.lineWidth = 2; x.beginPath(); x.moveTo(-20, 9); x.quadraticCurveTo(4, 17, 24, 5); x.stroke();
        x.fillStyle = hex(hairC, .8); x.globalAlpha = .92; x.beginPath(); x.moveTo(-34, -26); x.quadraticCurveTo(2, -45, 38, -26); x.quadraticCurveTo(4, -35, -33, -15); x.fill(); x.restore();
      });
    });
  }
  function buildHead(c, hat) {
    headG = new T.Group(); man.add(headG); const skin = AvatarOptions.skin[c.skin][1], hc = AvatarOptions.hairColor[c.hairColor][1], sk = mat(skin), pivot = 1.578;
    headG.position.set(0, pivot - .012, -.004); const g = new T.Group(); g.scale.setScalar(HS); g.position.y = 0; headG.add(g); const H = new T.Group(); H.position.y = -pivot; g.add(H);
    const ys = HEAD.map(r => r[0]).flatMap((y, i, a) => i < a.length - 1 ? [y, (y + a[i + 1]) / 2] : [y]);
    add(loft(ys.map(y => headAt(y)), { seg: 40, cap: 1, pow: .93 }), mat(0, face(c, skin, hc)), H);
    // nose
    const n = new T.BufferGeometry(), P = [[0, 1.716, .088], [-.0085, 1.706, .087], [.0085, 1.706, .087], [0, 1.672, .118], [-.0175, 1.665, .086], [.0175, 1.665, .086], [0, 1.6605, .1], [-.011, 1.67, .107], [.011, 1.67, .107]];
    n.setAttribute('position', new T.Float32BufferAttribute(P.flat(), 3)); n.setIndex([0, 1, 7, 0, 7, 3, 0, 3, 8, 0, 8, 2, 1, 4, 7, 2, 8, 5, 3, 7, 6, 3, 6, 8, 7, 4, 6, 8, 6, 5]); n.computeVertexNormals(); add(n, sk, H).castShadow = false;
    both(s => { const e = add(new T.SphereGeometry(.02, 10, 8), mat(hex(skin, .96)), H); e.scale.set(.42, 1.12, .72); e.position.set(s * .0755, 1.692, -.008); e.rotation.y = s * -.35; });
    // hair: a shell over the skull that dives under the skin below the hairline
    const hm = new T.MeshLambertMaterial({ color: lin(hc), side: T.DoubleSide }), rnd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5; return v - Math.floor(v); };
    const shell = (thick, front = 1.79, side = 1.735, back = 1.63, segs = 56) => {
      const yy = range(1.60, 1.8648, 30);
      return add(loft(yy.map(y => headAt(y, 0)), { seg: segs, pow: .95, warp: (a, r, i) => { const f = Math.abs(a), line = f < 1.0 ? lerp(front, front - .008, f) : f < 1.42 ? lerp(front - .008, side, step(1.0, 1.42, f)) : lerp(side, back, step(1.7, 2.35, f)), k = step(line - .006, line + .008, r.y); return lerp(-.012, thick(a, r.y, i), k); } }), hm, H);
    };
    const top = y => step(1.75, 1.84, y), style = hat && !['bald', 'long', 'locs'].includes(c.hair) ? 'under' : c.hair;
    if (style === 'buzz' || style === 'under') shell(() => .0035);
    if (style === 'crop') shell((a, y) => .010 + .013 * top(y) + (Math.abs(a) < 1 ? .006 * Math.abs(Math.sin(a * 9)) : 0), 1.768, 1.725, 1.64);
    if (style === 'part') shell((a, y) => .009 + top(y) * (.02 + .017 * Math.sin(a + .5)) + .003 * Math.sin(a * 11 + y * 60), 1.798, 1.73, 1.635);
    if (style === 'quiff') shell((a, y) => .006 + top(y) * (.014 + .042 * step(1.5, 0, Math.abs(a))) + .003 * Math.sin(a * 13), 1.797, 1.745, 1.65);
    if (style === 'curls') { shell(() => .012, 1.785, 1.735, 1.64); for (let i = 0; i < 150; i++) { const y = lerp(1.70, 1.862, Math.sqrt(rnd(i, 1))), a = rnd(i, 2) * 6.283 - 3.14, line = Math.abs(a) < 1.25 ? 1.787 : Math.abs(a) < 1.9 ? 1.75 : 1.70; if (y < line) continue; const r = headAt(y, .014), b = add(new T.IcosahedronGeometry(.0135 + .007 * rnd(i, 3), 1), hm, H); b.position.set(Math.sin(a) * r.rx, y + .008, r.z + Math.cos(a) * r.rz); } }
    if (style === 'afro') shell((a, y, i) => .05 + .018 * top(y) + .005 * rnd(Math.round(a * 14), i), 1.782, 1.735, 1.65);
    if (style === 'long' || style === 'locs') {
      shell((a, y) => .013 + .008 * top(y) + .003 * Math.sin(a * 12), hat ? 1.75 : 1.795, 1.70, 1.62);
      if (style === 'long') add(loft(range(1.44, 1.74, 8).map(y => ({ y, z: -.014 - (1.74 - y) * .06, rx: .086 + (1.74 - y) * .05, rz: .098 - (1.74 - y) * .03 })), { gap: 1.42, seg: 30, warp: (a, r, i) => .003 * Math.sin(a * 14) - (i === 0 ? .008 : 0) }), hm, H);
      else for (let i = 0; i < 34; i++) { const a = 1.32 + (6.283 - 2.64) * i / 33, l = .19 + .07 * rnd(i, 4), r0 = headAt(1.76, .012); add(loft(range(0, 1, 6).map(t => ({ x: Math.sin(a) * (r0.rx + .016 * Math.sin(t * 2)), y: 1.765 - t * l, z: r0.z + Math.cos(a) * (r0.rz + .012 * Math.sin(t * 2)), rx: .0085 * (t > .95 ? .4 : 1) + .0012 * (i % 2), rz: .0085 * (t > .95 ? .4 : 1) })), { seg: 7 }), hm, H); }
    }
    if (style === 'bun') { shell((a, y) => .007 + .003 * Math.sin(a * 16), 1.80, 1.74, 1.65); const b = add(new T.SphereGeometry(.034, 14, 10), hm, H); b.position.set(0, 1.835, -.092); b.scale.set(1, .9, .85); }
    if (c.beard === 'full') add(loft(range(1.572, 1.655, 8).map(y => headAt(Math.max(y, 1.579))).map((r, i) => ({ ...r, y: 1.566 + i * .0115 })), { seg: 40, pow: .93, cap: 1, warp: (a, r, i) => { const f = Math.abs(a); return f > 1.65 ? -.02 : i > 5 && f < .5 ? -.02 : .009 * step(1.65, 1.2, f) * step(8.5, 5, i); } }), hm, H);
    if (hat) {
      const m = tex(hat, 'plain'), e = .02; if (hat.type === 'beanie') { add(loft(range(1.755, 1.885, 10).map((y, i) => { const r = headAt(Math.min(1.83, y), e); const k = Math.sqrt(1 - (i / 10.3) ** 3.2); return { ...r, y: y + .006, rx: r.rx * k * (i ? 1 : 1), rz: r.rz * k }; }), { seg: 36, cap: 2 }), m, H); add(loft([1.75, 1.753, 1.785, 1.79].map((y, i) => headAt(y, e + (i % 3 ? .009 : .002))), { seg: 36 }), mat(hex(hue(hat), .85)), H); }
      else { add(loft(range(0, 1, 9).map(t => { const r = headAt(1.765, .015), k = Math.sqrt(1 - (t * .985) ** 2.6); return { y: 1.758 + t * .118, z: r.z, rx: r.rx * k, rz: r.rz * k }; }), { seg: 36, cap: 2 }), m, H); const br = new T.Shape(); br.moveTo(-.078, 0); br.quadraticCurveTo(-.08, .095, 0, .1); br.quadraticCurveTo(.08, .095, .078, 0); br.quadraticCurveTo(0, .055, -.078, 0); const b = add(new T.ExtrudeGeometry(br, { depth: .005, bevelEnabled: false, curveSegments: 14 }), mat(hex(hue(hat), .85)), H); b.rotation.x = Math.PI / 2 + .3; b.position.set(0, 1.772, .05); }
    }
    return H;
  }
  function specs(H, lens, frame, o) { const fm = mat(frame); both(s => { const r = add(new T.TorusGeometry(.0225, .0028, 6, 24), fm, H); r.position.set(s * .031, 1.709, .098); r.rotation.y = s * .2; r.scale.y = .86; const l = add(new T.CircleGeometry(.0225, 20), new T.MeshLambertMaterial({ color: lin(lens), transparent: o < 1, opacity: o, side: T.DoubleSide }), H); l.position.copy(r.position); l.rotation.y = s * .2; l.scale.y = .86; l.castShadow = false; const a = add(new T.BoxGeometry(.003, .005, .1), fm, H); a.position.set(s * .0745, 1.712, .042); a.rotation.y = s * -.17; }); const b = add(new T.BoxGeometry(.018, .004, .004), fm, H); b.position.set(0, 1.714, .1035); }

  // ---- fabric: base color, pattern, painted seams and, for torsos, the front of the person's own photo
  const photos = new Map(); let onPhoto = () => {};
  const hue = i => photos.get(i._src)?.avg || Engine.COLORS[i.color][1];
  function tex(i, part, len = 1, o = {}) {
    const c = hue(i), ph = photos.get(i._src), piece = ph?.part?.(o.side ? part + (o.side < 0 ? 'L' : 'R') : part);
    if (piece) return mat(0, paint(512, 512, x => PhotoFit.wrap(x, ph, piece, { pattern: i.pattern, carry: ['stripe', 'check'].includes(i.pattern) && !OPEN.includes(i.type) && !['shirt', 'dressshirt'].includes(i.type), flat: part !== 'torso' })));
    if (ph?.tile && (part !== 'plain' || i.type === 'beanie' || i.type === 'bag')) return mat(0, paint(512, 512, x => { x.fillStyle = c; x.fillRect(0, 0, 512, 512); x.fillStyle = x.createPattern(ph.tile, 'repeat'); x.fillRect(0, 0, 512, 512); }));
    return mat(0, paint(512, 512, (x, W, H) => {
      x.fillStyle = c; x.fillRect(0, 0, W, H); const dark = Engine.COLORS[i.color][2] < .3;
      const pw = part === 'torso' ? 1 : .55;
      if (i.pattern === 'stripe') { x.fillStyle = dark ? '#f1efe8' : '#26324f'; for (let y = 6; y < H; y += 40 / len) x.fillRect(0, y, W, 14 / len); }
      if (i.pattern === 'check') { const s = 64 / pw; x.fillStyle = '#0006'; for (let k = 0; k < W; k += s) x.fillRect(k, 0, s * .45, H); for (let y = 0; y < H; y += 58 / len) x.fillRect(0, y, W, 26 / len); x.fillStyle = '#ffffff70'; for (let k = s * .7; k < W; k += s) x.fillRect(k, 0, 4 / pw, H); for (let y = 40 / len; y < H; y += 58 / len) x.fillRect(0, y, W, 4); }
      if (i.pattern === 'print' && part === 'torso') { x.fillStyle = dark ? '#ffffffcc' : '#1b1b1bcc'; x.beginPath(); x.moveTo(256, 130); x.lineTo(296, 175); x.lineTo(256, 220); x.lineTo(216, 175); x.fill(); }
      // soft creases, the painted shading that gives the old video-game look
      x.filter = 'blur(7px)'; x.lineCap = 'round'; for (let k = 0; k < (part === 'torso' ? 13 : 9); k++) { const y = (k * 83 + 31) % H, a = (k * 197 + 60) % W; x.strokeStyle = k % 3 ? '#00000022' : '#ffffff0c'; x.lineWidth = 9 + k % 4 * 4; for (const o of [0, -W]) { x.beginPath(); x.moveTo(a + o, y); x.quadraticCurveTo(a + o + 50, y + (k % 2 ? 26 : -18), a + o + 110, y + 8); x.stroke(); } }
      if (part !== 'plain' && part !== 'hips') { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#0000'); g.addColorStop(.82, '#0000'); g.addColorStop(1, '#00000038'); x.fillStyle = g; x.fillRect(0, 0, W, H); } x.filter = 'none';
      const ink = dark ? '#ffffff38' : '#00000040', line = (...p) => { x.strokeStyle = ink; x.lineWidth = 2.5; x.beginPath(); p.forEach(([a, b], n) => n ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); };
      if (part === 'torso') {
        if (['shirt', 'dressshirt', 'cardigan', 'overshirt'].includes(i.type)) { line([249, 40], [249, H]); x.fillStyle = dark ? '#cfcac0' : '#fffc'; for (let y = 70; y < 500; y += 62) { x.beginPath(); x.arc(256, y, 4.5, 0, 7); x.fill(); x.strokeStyle = '#0005'; x.lineWidth = 1.5; x.stroke(); } }
        if (['polo', 'henley'].includes(i.type)) { line([248, 40], [248, 150], [264, 150], [264, 40]); x.fillStyle = '#fffc'; for (const y of [75, 110, 140]) { x.beginPath(); x.arc(256, y, 4, 0, 7); x.fill(); } }
        if (['shirt', 'overshirt', 'jacket'].includes(i.type)) for (const s of i.type === 'shirt' ? [292] : [196, 284]) line([s, 170], [s + 34, 170], [s + 34, 222], [s + 17, 234], [s, 222], [s, 170]);
        if (['blazer', 'suit', 'coat'].includes(i.type)) { line([168, 330], [214, 330]); line([298, 330], [344, 330]); line([292, 165], [322, 160]); }
        if (i.type === 'hoodie') line([186, 460], [206, 340], [306, 340], [326, 460]);
      }
      if (part === 'hips' || part === 'leg') { if (i.type === 'jeans') { x.setLineDash([7, 5]); x.strokeStyle = '#d99b4a'; x.lineWidth = 2.5; if (part === 'hips') { for (const s of [-1, 1]) { x.beginPath(); x.moveTo(256 + s * 46, 110); x.quadraticCurveTo(256 + s * 60, 240, 256 + s * 118, 250); x.stroke(); } x.beginPath(); x.moveTo(268, 110); x.lineTo(268, 330); x.stroke(); } else for (const u of [128, 384]) { x.beginPath(); x.moveTo(u, 0); x.lineTo(u, H); x.stroke(); } x.setLineDash([]); if (part === 'leg') { const g = x.createRadialGradient(256, 170, 10, 256, 170, 130); g.addColorStop(0, '#ffffff38'); g.addColorStop(1, '#ffffff00'); x.fillStyle = g; x.fillRect(100, 20, 320, 320); } }
        else if (part === 'hips') { line([198, 110], [168, 260]); line([314, 110], [344, 260]); } else if (['trousers', 'suit'].includes(i.type)) { x.fillStyle = '#ffffff22'; x.fillRect(253, 0, 3, H); x.fillStyle = '#00000022'; x.fillRect(256, 0, 5, H); } }
    }));
  }
  function loadPhoto(i, url) {
    i._src = url ? [url, i.useCut, i.color, i.type, JSON.stringify(i.model?.points || 0)].join('|') : ''; if (!url || photos.has(i._src)) return; const k = i._src; photos.set(k, null);
    const im = new Image(); im.onload = () => { try { const f = PhotoFit.fit(im, i); if (f) { photos.set(k, f); onPhoto(); } } catch (e) { console.warn('photo not modelled', e); } }; im.src = url;
  }

  // ---- clothes
  const OPEN = ['blazer', 'jacket', 'leather', 'coat', 'puffer', 'cardigan', 'overshirt', 'suit'];
  function upper(i, e, o = {}) {
    const t = i.type, M = i.model || {}, open = OPEN.includes(t) && !o.closed, hem = (o.tuck ? 0 : { crop: .05, long: -.07 }[M.length] || 0) + (o.hem ?? { coat: .5, puffer: .9, leather: .93, jacket: .93, sweater: .9, hoodie: .9, cardigan: .87, blazer: .8, suit: .8, sportstop: .87 }[t] ?? .865), rib = ['sweater', 'hoodie', 'puffer', 'jacket', 'leather', 'cardigan'].includes(t), puff = t === 'puffer';
    const loose = ({ hoodie: .012, sweater: .006, puffer: .02, coat: .008, tee: .008, overshirt: .008 }[t] || 0) + ({ loose: .02, slim: -.005 }[M.fit] || 0) * (o.under ? 0 : 1), ys = [...range(hem, 1.36, 14), 1.4, 1.43, 1.46, 1.485, 1.508, 1.525];
    const rings = ys.map((y, k) => { const b = torso(Math.max(y, .8), e + loose * step(1.5, 1.3, y) * (o.under ? .3 : 1) + (o.under ? lerp(.007, -.005, step(1.04, 1.14, y)) : 0)), low = step(1.12, .84, y); b.y = y; if (y < 1.3) b.rx = Math.max(b.rx, torso(.95, e).rx * lerp(.9, 1, low)); b.rx += y < .8 ? (.8 - y) * .1 : 0; b.rz += y < .8 ? (.8 - y) * .12 : .006 * low * (o.under ? 0 : 1); if (rib && k < 2) { b.rx -= .014 * (1 - k * .4); b.rz -= .014 * (1 - k * .4); } if (o.tuck) { const w = torso(y, e * .6); if (y < 1.1) { b.rx = Math.min(b.rx, w.rx); b.rz = Math.min(b.rz, w.rz); } } if (puff) { const p = .012 * Math.abs(Math.sin((y - hem) * 38)); b.rx += p; b.rz += p; } b.v = (y - hem) / (1.525 - hem); return b; });
    const lap = ['blazer', 'suit', 'coat'].includes(t), stop = lap ? 1.14 : 0, gap = open ? r => lap ? (r.y < stop ? .035 + step(stop - .1, hem, r.y) * .2 : .035 + step(stop, 1.46, r.y) * .62) : .22 + .16 * step(1.2, 1.5, r.y) : 0;
    const body = tex(i, 'torso', 1, { open: open && (v => gap({ y: hem + v * (1.525 - hem) })) }); add(loft(rings, { seg: 44, gap, pow: .92 }), body);
    // sleeves
    const bare = M.sleeves ? M.sleeves === 'none' : t === 'sportstop', short = M.sleeves ? M.sleeves === 'short' : ['tee', 'polo'].includes(t), end = short ? .4 : bare ? .14 : o.cuff ?? .97, se = e * .75 + (short && !o.under ? .012 : .004) + (o.under ? 0 : loose * .7);
    both(s => { const ts = range(0, end, short || bare ? 6 : 15); add(loft(ts.map((q, k) => { const a = arm(s, q, se * lerp(1, .62, step(.35, 1, q)) + (short && !o.under ? .012 * q : 0) + (puff ? .011 * Math.abs(Math.sin(q * 15)) : 0) + (t === 'coat' || lap ? .004 : 0)); if (rib && q > end - .07) { a.rx = arm(s, q, .009 + e * .35).rx; a.rz = a.rx; } if (!k) { a.rx *= .8; a.rz *= .95; } a.v = 1 - q / end; return a; }).reverse(), { seg: 20 }), tex(i, 'arm', 1, { side: s })); });
    // necklines
    const c = hue(i), trim = mat(hex(c, .86)), neck = (y0, y1, r0, r1, m, g = 0, tz = .02) => add(loft([y0, (y0 + y1) / 2, y1].map((y, k) => ({ y, z: -.014 - k * .003, rx: lerp(r0, r1, k / 2) + e * .4, rz: lerp(r0, r1, k / 2) * .98 + e * .4, tilt: -tz })), { gap: g, seg: 28 }), m);
    if (['tee', 'henley', 'sweater', 'sportstop'].includes(t)) neck(1.508, 1.531, .083, .072, trim, 0, .024);
    if (['shirt', 'dressshirt', 'polo', 'overshirt', 'jacket'].includes(t)) { const m = mat(hex(c, 1.0)); neck(1.51, 1.556, .078, .068, m, .16); const g = loft([1.556, 1.535, 1.512].map((y, k) => ({ y, z: -.016 + k * .002, rx: .07 + k * .012 + e * .5, rz: .069 + k * .013 + e * .5, tilt: -.02 - k * .008 })), { gap: r => .2 + (1.556 - r.y) * 3, seg: 28 }); add(g, m); }
    if (t === 'leather' || t === 'puffer' || t === 'cardigan') neck(1.505, t === 'puffer' ? 1.59 : 1.55, .088, .082, trim, .42);
    if (t === 'hoodie') { neck(1.505, 1.545, .09, .084, trim, .1, .026); const h = add(loft(range(0, 1, 8).map(q => ({ y: 1.45 + q * .125, z: -.075 - .035 * Math.sin(q * 3.1), rx: .07 + .042 * Math.sin(q * 2.9 + .2), rz: .03 + .035 * Math.sin(q * 3) })), { seg: 24, cap: 3 }), mat(hex(c, .92))); h.position.y = -.01; both(s => add(loft(range(0, 1, 3).map(q => ({ x: s * (.03 + q * .004), y: 1.5 - q * .14, z: torso(1.5 - q * .14, e + loose).rz + torso(1.5 - q * .14).z + .004 - (q ? 0 : .012), rx: .003, rz: .003 })).reverse(), { seg: 6 }), mat('#efece4'))); }
    if (lap && open) both(s => { // lapels follow the chest
      const pts = [], ix = [], rows = 9; for (let k = 0; k <= rows; k++) { const q = k / rows, y = lerp(stop + .005, 1.495, q), r = torso(y, e + .006), g0 = .035 + step(stop, 1.46, y) * .62, w = (q < .8 ? .09 + q * .42 : .42) * (q > .93 ? .75 : 1); for (const a of [g0 - .01, g0 + w * .55, g0 + w]) pts.push(s * Math.abs(Math.sin(a)) ** .92 * r.rx, y, r.z + Math.cos(a) ** .92 * r.rz + .004); } for (let k = 0; k < rows; k++) for (let j = 0; j < 2; j++) { const a = k * 3 + j; ix.push(a, a + 1, a + 4, a, a + 4, a + 3); }
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pts, 3)); g.setIndex(ix); g.computeVertexNormals(); add(g, trim); });
    if (lap && open) { neck(1.495, 1.54, .094, .08, trim, 1.0, .01); const r = torso(1.1, e); for (const y of [1.12, 1.04]) { const b = add(new T.CylinderGeometry(.008, .008, .005, 12), mat(hex(c, .5))); b.rotation.x = Math.PI / 2; b.position.set(.014, y, torso(y, e).rz + r.z + .001); } }
    if (t === 'leather') both(s => { const z = add(loft(range(.94, 1.48, 6).map(y => { const r = torso(y, e + .002), a = .22 + .16 * step(1.2, 1.5, y); return { x: s * Math.sin(a) ** .92 * r.rx, y, z: r.z + Math.cos(a) ** .92 * r.rz, rx: .0022, rz: .0022 }; }), { seg: 6 }), mat('#9a9da1')); });
  }
  function lower(i, tuck) {
    const t = i.type, e = { jeans: .017, chinos: .014, trousers: .018, suit: .018, joggers: .02, shorts: .022 }[t] + ({ loose: .012, slim: -.006 }[i.model?.fit] || 0), end = t === 'shorts' ? .43 : t === 'joggers' ? .93 : 1, hm = tex(i, 'hips');
    const top = 1.035, foot = t === 'shorts' ? leg(1, .43).y : .062, vy = y => clamp((y - foot) / (top - foot), 0, 1); add(loft([.822, .835, .86, .9, .94, .98, 1.01, top].map(y => { const r = torso(y, e * .75); if (y < .85) { const k = y < .83 ? .55 : .86; r.rx *= k; r.rz *= k; } if (photos.get(i._src)?.part('hips')) r.v = vy(y); return r; }), { seg: 40, pow: .92, cap: 1 }), hm);
    const wide = { jeans: .024, chinos: .013, trousers: .02, suit: .018, joggers: .016, shorts: .026 }[t];
    both(s => add(loft(range(0, end, t === 'shorts' ? 7 : 18).map(q => { const l = leg(s, q, e + wide * step(.15, .7, q)); if (t === 'joggers' && q > .88) { l.rx = l.rz = leg(s, q, .008).rx; } if (q > .9 && t !== 'joggers' && t !== 'shorts') { const f = step(.9, 1, q); l.y = lerp(l.y, .062, f); l.z += .006 * f; l.rx += .004 * Math.sin(q * 90); } if (t === 'shorts') l.rx += .008 * q; l.v = vy(l.y); return l; }).reverse(), { seg: 26 }), tex(i, 'leg', 1, { side: s })));
    add(loft([top - .034, top - .032, top + .001, top + .002].map((y, k) => torso(y, e * .75 + (k % 3 ? .004 : 0))), { seg: 40, pow: .92 }), mat(hex(hue(i), .9)));
  }
  function shoes(i, bare) {
    const t = i ? i.type : 'socks', c = i ? hue(i) : '#dedad2', leather = ['loafers', 'dressshoes', 'boots'].includes(t), fat = t === 'trainers' ? 1.12 : leather ? .93 : 1, long = t === 'dressshoes' ? 1.06 : 1, side = i && photos.get(i._src)?.shoe, skinned = side && mat(0, paint(512, 256, (x, W, H) => { // the side view of the photographed shoe, laid along the model
      x.fillStyle = c; x.fillRect(0, 0, W, H); const { heel: a, toe: b, top: p } = side, dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, k = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, vx = p[0] - a[0] - dx * k, vy = p[1] - a[1] - dy * k, det = dx * vy - dy * vx; if (!det) return; x.setTransform(W * vy / det, H * dy / det, -W * vx / det, -H * dx / det, -W * (a[0] * vy - a[1] * vx) / det, H + H * (a[1] * dx - a[0] * dy) / det); x.drawImage(side.c, 0, 0); x.setTransform(1, 0, 0, 1, 0, 0);
      // stretch each column so the shoe's own outline fills the model, toe box included
      const flat = document.createElement('canvas'); flat.width = W; flat.height = H; const q = flat.getContext('2d', { willReadFrequently: true }); q.setTransform(W * vy / det, H * dy / det, -W * vx / det, -H * dx / det, -W * (a[0] * vy - a[1] * vx) / det, H + H * (a[1] * dx - a[0] * dy) / det); q.drawImage(side.c, 0, 0); const D = q.getImageData(0, 0, W, H).data; let last = null; const cols = [];
      for (let u = 0; u < W; u++) { let y0 = -1, y1 = -1, run = 0; for (let y = 0; y < H; y++) { if (D[(y * W + u) * 4 + 3] > 140) { if (++run > 6 && y0 < 0) y0 = y - 6; y1 = y; } else run = 0; } cols.push(y0 >= 0 && y1 - y0 > 12 ? [y0, y1] : null); }
      const mid = k => { const n = cols.slice(Math.max(0, k - 9), k + 10).filter(Boolean); return n.length ? [0, 1].map(j => n.map(v => v[j]).sort((m, n) => m - n)[n.length >> 1]) : null; }; x.fillStyle = c; x.fillRect(0, 0, W, H);
      for (let u = 0; u < W; u++) { const m = mid(u) || last; if (!m) continue; last = m; const pad = (m[1] - m[0]) * .04; x.drawImage(flat, u, m[0] + pad, 1, m[1] - m[0] - pad * 1.5, u, 0, 1.6, H); } })), up = skinned || mat(c), sole = skinned || mat(i?.model?.sole || (leather ? '#2a1d16' : t === 'sandals' ? '#6e5138' : '#f0eee8')), h = t === 'trainers' ? .042 : i ? .028 : .004;
    both(s => { const f = new T.Group(); f.position.set(leg(s, 1).x, 0, -.012); f.rotation.y = s * .2; man.add(f); const roof = [[.19, h + .016], [.16, h + .032], [.12, h + .046], [.076, h + .058], [.046, { boots: .22 }[t] || h + .072]], high = z => { if (z >= roof[0][0]) return roof[0][1]; for (let n = 1; n < roof.length; n++) if (z >= roof[n][0]) return lerp(roof[n][1], roof[n - 1][1], (z - roof[n][0]) / (roof[n - 1][0] - roof[n][0])); return roof[4][1]; }, plan = g => { if (!skinned) return g; const p = g.attributes.position, u = g.attributes.uv; for (let n = 0; n < p.count; n++) u.setXY(n, clamp((p.getZ(n) + .082 * long) / (.268 * long), .01, .99), clamp(p.getY(n) / high(p.getZ(n)), .02, .97)); return g; }, ring = (y, rx, rz, z) => ({ y, rx: rx * fat, rz: rz * long, z });
      if (i) add(plan(loft([ring(0, .05, .134, .052), ring(.004, .053, .138, .052), ring(h, .052, .136, .052), ring(h + .004, .047, .13, .05)], { seg: 28, cap: 3, pow: .9, warp: (a, r) => -.007 * Math.abs(Math.sin(a)) * step(.05, -.1, Math.cos(a)) })), sole, f);
      if (t === 'sandals') { add(loft([ring(.03, .04, .12, .048), ring(.05, .036, .1, .035), ring(.075, .034, .06, .0), ring(.1, .034, .036, -.002)], { seg: 24, cap: 2 }), mat(skinC), f); for (const [z, y, r] of [[.09, .052, .043], [.02, .078, .041]]) { const b = add(new T.TorusGeometry(r, .009, 6, 18, Math.PI), up, f); b.position.set(0, y - .034, z); b.scale.z = 2; } return; }
      const topY = t === 'boots' ? .21 : ['loafers', 'dressshoes'].includes(t) ? .085 : .1, R = [ring(h - .004, .049, .132, .05), ring(h + .016, .049, .131, .05), ring(h + .032, .046, .118, .042), ring(h + .046, .043, .094, .026), ring(h + .058, .041, .068, .008), ring(Math.max(topY, h + .07), .043, .05, -.004)]; if (t === 'boots') R.push(ring(.16, .045, .049, -.002), ring(.225, .05, .054, -.002)); R.sort((a, b) => a.y - b.y);
      add(plan(loft(R, { seg: 28, pow: .92, cap: t === 'boots' ? 0 : 2 })), up, f); if (skinned) return;
      if (['sneakers', 'trainers'].includes(t)) { for (let k = 0; k < 4; k++) { const l = add(new T.BoxGeometry(.04, .005, .006), mat(Engine.COLORS[i.color][2] > .6 ? '#c9c7c2' : '#f4f2ee'), f); l.position.set(0, h + .038 + k * .0105, .118 - k * .0185); l.rotation.x = -.5; } if (t === 'trainers') { const w = add(loft([ring(h + .008, .0505, .1335, .05), ring(h + .02, .0505, .1325, .05)], { seg: 28, pow: .92 }), mat(hex(c, .7)), f); } }
      if (t === 'dressshoes') { const l = add(new T.BoxGeometry(.03, .004, .034), mat(hex(c, .6)), f); l.position.set(0, h + .048, .088); l.rotation.x = .62; }
      if (t === 'loafers') { const l = add(new T.TorusGeometry(.036, .008, 6, 16, Math.PI), mat(hex(c, .75)), f); l.position.set(0, h + .012, .085); l.scale.z = 2; } });
    if (bare && ['sneakers', 'trainers', 'boots', 'socks'].includes(t)) both(s => add(loft([.8, .86, .92, .97].map(q => leg(s, q, .0045)).map(l => t === 'boots' ? { ...l, y: l.y + .1 } : l).reverse(), { seg: 20 }), mat('#efede7')));
  }
  let skinC = '#c48c62';
  function hands(m) { both(s => { const w = arm(s, 1), H = new T.Group(); H.position.set(w.x, w.y + .012, w.z); H.rotation.set(-.22, 0, s * .2); man.add(H);
    add(loft([[0, .021, .025, 0], [-.03, .02, .032, .002], [-.07, .02, .041, .004], [-.09, .018, .041, .004]].reverse().map(([y, rx, rz, z]) => ({ y, rx, rz, z })), { seg: 16, cap: 1 }), m, H);
    for (let k = 0; k < 4; k++) { const z = -.028 + k * .021, L = [.062, .074, .078, .07][k]; add(loft(range(0, 1, 4).map(q => ({ x: -s * .016 * q * q, y: -.084 - q * L, z: z + .003 * q, rx: .0095 * (q > .9 ? .6 : 1), rz: .0095 * (q > .9 ? .6 : 1) })).reverse(), { seg: 8, cap: 1 }), m, H); }
    add(loft(range(0, 1, 4).map(q => ({ x: -s * .012 * q, y: -.028 - q * .062, z: .028 + q * .026, rx: .0115 * (q > .9 ? .6 : 1), rz: .0115 * (q > .9 ? .6 : 1) })).reverse(), { seg: 8, cap: 1 }), m, H); }); }

  let last = null;
  function build() {
    const { c, pieces } = last; const kill = man.children.slice(); kill.forEach(o => { man.remove(o); o.traverse(m => { if (m.geometry) { m.geometry.dispose(); m.material.map?.dispose(); m.material.dispose(); } }); });
    B = BUILD[c.build]; skinC = AvatarOptions.skin[c.skin][1]; const skin = mat(skinC), by = s => pieces.find(p => Engine.slot(p) === s), ex = t => pieces.find(p => p.type === t);
    const basics = (type, color) => ({ type, color, pattern: 'plain', _src: '' }), set = by('set'), bottom = set || by('bottom') || basics('shorts', 'grey'), layer = by('layer'), top = by('top') || (layer ? null : basics('tee', 'white')), outer = by('outer');
    const shorts = bottom.type === 'shorts';
    // skin that can show
    add(loft([1.49, 1.515, 1.535, 1.56, 1.6, 1.64].map(y => y > 1.55 ? { y, z: -.012 + (y - 1.56) * .12, rx: .06, rz: .064 } : torso(y)), { seg: 24 }), skin);
    both(s => { add(loft(range(.1, 1, 14).map(q => arm(s, q)).reverse(), { seg: 18 }), skin); if (shorts) add(loft(range(.3, 1, 14).map(q => leg(s, q)).reverse(), { seg: 20 }), skin); }); hands(skin);
    lower(bottom); const dressy = ['dressshirt'].includes(top?.type) || set || bottom.type === 'trousers' || ex('belt') && ['shirt', 'polo'].includes(top?.type), tuck = top && !shorts && dressy;
    if (top) upper(top, tuck ? .009 : .016, { tuck, under: !!(layer || outer || set), hem: tuck ? .97 : layer || outer ? .9 : undefined, cuff: layer || outer ? .985 : .97 });
    const lone = !top; if (layer) upper(layer, lone ? .02 : .031, { hem: outer && ['jacket', 'leather', 'puffer'].includes(outer.type) ? .935 : undefined, cuff: .955 });
    if (outer) upper(outer, layer ? .048 : .036, { cuff: .95 }); if (set) upper(set, .034, { cuff: .94 });
    shoes(by('shoes'), shorts);
    const belt = ex('belt'); if (belt) { const m = mat(hue(belt)); add(loft([.998, 1.0, 1.03, 1.032].map((y, k) => torso(y, .02 + (k % 3 ? .004 : 0))), { seg: 40, pow: .92 }), m); const r = torso(1.015, .026), b = add(new T.TorusGeometry(.017, .0035, 6, 4), mat('#c9c4b4')); b.rotation.z = Math.PI / 4; b.position.set(0, 1.015, r.rz + r.z + .002); b.scale.set(1.15, 1.15, 1); }
    const watch = ex('watch'); if (watch) { const w = arm(1, .985, .005), g = new T.Group(); g.position.set(w.x, w.y + .004, w.z); man.add(g); add(loft([-.008, .008].map(y => ({ y, rx: w.rx + .002, rz: w.rz + .002 })), { seg: 18 }), mat(hue(watch)), g); const d = add(new T.CylinderGeometry(.018, .018, .009, 18), mat('#c2c6ca'), g); d.rotation.z = Math.PI / 2; d.position.x = w.rx + .005; const f = add(new T.CylinderGeometry(.0145, .0145, .0095, 18), mat('#f4f2ec'), g); f.rotation.z = Math.PI / 2; f.position.x = w.rx + .0056; }
    const tie = ex('tie'); if (tie) { const p = [], ix = []; const W = [[1.522, .013], [1.5, .015], [1.485, .011], [1.4, .02], [1.25, .029], [1.1, .035], [1.065, .034], [1.03, 0]]; W.forEach(([y, w], k) => { const r = torso(Math.min(y, 1.5), .021), z = y > 1.49 ? .082 : r.rz + r.z + .004; p.push(-w, y, z - .003, 0, y, z + .004, w, y, z - .003); if (k) { const a = (k - 1) * 3; ix.push(a, a + 3, a + 4, a, a + 4, a + 1, a + 1, a + 4, a + 5, a + 1, a + 5, a + 2); } }); const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(W.flatMap(([y, w]) => [-w, 0, w].map(a => [a * 5 + .5, (y - 1) * 2]).flat()), 2)); g.setIndex(ix); g.computeVertexNormals(); add(g, tex(tie, 'arm')); }
    const scarf = ex('scarf'); if (scarf) { const m = tex(scarf, 'arm'); add(loft(range(0, 1, 8).map(q => ({ y: 1.495 + q * .085, z: -.004, rx: .082 + .034 * Math.sin(q * 3.14), rz: .084 + .036 * Math.sin(q * 3.14), tilt: -.018 })), { seg: 26, warp: a => .004 * Math.sin(a * 9) }), m); add(loft(range(0, 1, 6).map(q => { const y = 1.52 - q * .32, r = torso(y, outer ? .062 : .045); return { x: .05 + .012 * q, y, z: r.rz * .95 + r.z, rx: .036, rz: .012 }; }).reverse(), { seg: 14, cap: 1 }), m); }
    const bag = ex('bag'); if (bag) { const w = arm(-1, 1), g = new T.Group(); g.position.set(w.x - .012, 0, w.z + .02); man.add(g); const m = tex(bag, 'plain'), b = add(new T.BoxGeometry(.085, .25, .37), m, g); b.position.y = .53; const hd = add(new T.TorusGeometry(.062, .008, 8, 18, Math.PI), mat(hex(hue(bag), .7)), g); hd.rotation.y = Math.PI / 2; hd.position.y = .655; hd.scale.y = 1.9; }
    const H = buildHead(c, ex('beanie') || ex('cap')); const sun = ex('sunglasses'); if (sun) specs(H, '#15181c', hue(sun), .93); else if (c.glasses === 'yes') specs(H, '#dfe9ee', '#1c1a19', .16);
    const s = { short: .95, medium: 1, tall: 1.05 }[c.height]; man.scale.set(lerp(1, s, .5), s, lerp(1, s, .5)); draw();
  }

  // ---- camera, turning, idle movement
  let w = 0, h = 0, on = false, raf = 0, yaw = -.35, want = -.35, spin = 0, px = 0, py = 0, t0 = 0, drag = null, view = 'full', cur = { y: .93, d: 5.2, x: 0 }, pop = 0; const still = matchMedia('(prefers-reduced-motion:reduce)');
  const inset = { top: 0, bottom: 0, side: 0 };
  function aim(now) {
    const vis = Math.max(.35, (h - inset.top - inset.bottom) / h), asp = w / h, tan = Math.tan(12 * Math.PI / 180), face = view === 'face', span = face ? .62 : 2.03, need = Math.max(span / vis, (face ? .5 : .95) / (asp * (1 - inset.side))) / (2 * tan);
    const mid = (face ? 1.62 : .94) + (inset.top - inset.bottom) / h * need * tan, goal = { y: mid, d: need, x: inset.side * need * tan * asp }; for (const k in cur) cur[k] = now ? goal[k] : lerp(cur[k], goal[k], .12);
    cam.position.set(cur.x, cur.y + (face ? .04 : .12), cur.d); cam.lookAt(cur.x, cur.y, 0);
  }
  function draw() { if (!w) return; aim(!on || still.matches); ren.render(scene, cam); }
  function frame(t) {
    raf = on ? requestAnimationFrame(frame) : 0; if (still.matches) { want = -.3; }
    const s = t / 1000, goal = want + spin + (drag || still.matches ? 0 : px * .55); yaw = lerp(yaw, goal, .1); man.rotation.y = yaw;
    if (!still.matches) { man.position.y = Math.sin(s * 1.7) * .0025; man.rotation.z = Math.sin(s * .8) * .006; pop = Math.max(0, pop - .045); man.scale.x = man.scale.z * 1; man.position.y += pop * pop * .04; if (headG) { headG.rotation.y = lerp(headG.rotation.y, clamp(px * .45, -.5, .5), .08); headG.rotation.x = lerp(headG.rotation.x, py * .16 + Math.sin(s * 1.7) * .008, .08); } }
    aim(still.matches); ren.render(scene, cam);
  }
  function size() { const r = canvas.getBoundingClientRect(); if (!r.width) return; w = r.width; h = r.height; ren.setPixelRatio(Math.min(2, devicePixelRatio)); ren.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); aim(true); draw(); }
  const ro = new ResizeObserver(size); ro.observe(canvas);
  addEventListener('pointermove', e => { if (drag) { spin = drag.s + (e.clientX - drag.x) * .012; return; } if (e.pointerType === 'mouse') { px = clamp(e.clientX / innerWidth * 2 - 1, -1, 1); py = clamp(e.clientY / innerHeight * 2 - 1, -1, 1); } });
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, s: spin }; canvas.classList.add('drag'); }); for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, () => { drag = null; canvas.classList.remove('drag'); });
  let queued = 0; onPhoto = () => { if (!queued) queued = setTimeout(() => { queued = 0; if (last) build(); }, 60); };
  return {
    set(c, pieces, url) { const p = pieces.map(i => ({ ...i })); p.forEach(i => loadPhoto(i, url?.(i))); const sig = JSON.stringify([c, p.map(i => [i.type, i.color, i.pattern, i._src, i.model?.fit, i.model?.length, i.model?.sleeves, i.model?.sole])]); if (last?.sig === sig) return; const had = last; last = { c: { ...AvatarDefault, ...c }, pieces: p, sig }; build(); if (had) pop = 1; },
    focus(v, ins) { view = v; Object.assign(inset, { top: 0, bottom: 0, side: 0 }, ins); if (v === 'face') spin = Math.round(spin / 6.283) * 6.283; if (!on) draw(); }, turn() { spin += Math.PI; if (still.matches) { yaw = want + spin; man.rotation.y = yaw; draw(); } },
    run(v) { if (v === on) return; on = v; if (v) { size(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf); }, pose(y) { yaw = want = y; spin = px = 0; man.rotation.y = y; draw(); }
  };
}
