{
const E = Engine, $ = s => document.querySelector(s), esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const view = $('#view'), dlg = $('#dlg');
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// ---------- data: private per-person rows in db, photos in assets; memory only when neither is available
const real = { items: new Map(), looks: new Map(), settings: new Map() }, demo = { items: new Map(), looks: new Map() };
const S = { mode: 'loading', demo: false, tab: 'home', occ: 'everyday', weather: 'any', wish: false, locks: [], idx: 0, custom: null, slot: 'all', q: '', edit: null };
let db, assets, sample, uid, base;
const cur = () => S.demo ? demo : real, items = () => [...cur().items.values()], looks = () => [...cur().looks.values()].sort((a, b) => b.created - a.created);
const owned = () => items().filter(i => i.status === 'own'), wants = () => items().filter(i => i.status === 'want');
const queue = {};
function put(kind, o) {
  cur()[kind].set(o.id, o);
  if (S.demo || S.mode !== 'db') return Promise.resolve();
  const { id, _url, ...row } = o, k = kind + id; if (row.model) row.model = JSON.stringify(row.model);
  return queue[k] = (queue[k] || Promise.resolve()).then(() => db.doc(`${base}/${kind}/${id}`).set(row)).catch(e => toast(e.code === 'quota_exceeded' ? 'Your closet storage is full, so that wasn’t saved. Delete some pieces and try again.' : 'That change wasn’t saved. Check your connection and try again.'));
}
function del(kind, id) {
  cur()[kind].delete(id);
  if (S.demo || S.mode !== 'db') return;
  const k = kind + id; queue[k] = (queue[k] || Promise.resolve()).then(() => db.doc(`${base}/${kind}/${id}`).delete()).catch(() => toast('That wasn’t deleted. Check your connection and try again.'));
}
const clean = (id, r) => {
  const t = E.TYPES[r.type] ? r.type : 'tee', n = (v, d, m) => v >= 1 && v <= m ? +v : d; let model = r.model; if (typeof model === 'string') try { model = JSON.parse(model); } catch { model = null; }
  return { ...r, id, type: t, model: cleanModel(model, t), box: Array.isArray(r.box) && r.box.length === 4 && r.box.every(v => typeof v === 'number') ? r.box : null, name: String(r.name || E.TYPES[t][1]), color: E.COLORS[r.color] ? r.color : 'grey', pattern: E.PATTERNS[r.pattern] ? r.pattern : 'plain', formality: n(r.formality, E.TYPES[t][2], 5), warmth: n(r.warmth, E.TYPES[t][3], 3), status: r.status === 'want' ? 'want' : 'own' };
};
async function connect() {
  const slow = setTimeout(() => { if (S.mode === 'loading') view.innerHTML = '<section class="wrap"><p>Your closet is taking longer than usual to open. Still trying…</p></section>'; }, 10000);
  const use = async n => { try { return await window.claude?.use?.(n) ?? null; } catch { return null; } };
  use('sample').then(s => { sample = s; draw(); });
  let user; [db, user, assets] = await Promise.all(['db', 'user', 'assets'].map(use));
  try { uid = await user?.id(); } catch {}
  if (!db || !uid || !assets) { clearTimeout(slow); S.mode = 'mem'; return draw(); }
  base = `data/users/${uid}/closet`; // <collection>/<id>/closet is a document; items and looks are lists under it
  const got = {};
  for (const kind of ['items', 'looks', 'settings']) db.collection(`${base}/${kind}`).onSnapshot(snap => {
    if (snap.metadata.fromCache && !snap.size) return;
    const m = real[kind], keep = new Map([...m].filter(([id]) => pending.has(id)));
    m.clear(); for (const d of snap.docs) m.set(d.id, kind === 'items' ? clean(d.id, d.data()) : { ...d.data(), id: d.id });
    for (const [id, v] of keep) if (!m.has(id)) m.set(id, v);
    got[kind] = 1; if (got.items && got.looks && got.settings) { clearTimeout(slow); S.mode = 'db'; draw(); }
  }, () => { clearTimeout(slow); if (S.mode === 'loading') S.mode = 'mem'; toast('Lost the connection to your closet. Reopen the page to keep saving.'); draw(); });
}
const pending = new Set();

// ---------- pictures
const src = (i, raw) => i._url && (raw ? i._url.photo : i.useCut && i._url.cut || i._url.photo) || (i.useCut && i.cut && !raw ? '/_blob/' + i.cut : i.photo ? '/_blob/' + i.photo : '');
const pic = i => { const u = src(i); return `<div class="im">${u ? `<img src="${esc(u)}" alt="" loading="lazy" data-t="${i.type} ${i.color} ${i.pattern}" class="${i.useCut && i.cut ? '' : 'raw'}">` : Garments(i.type, i.color, i.pattern)}</div>`; };

// ---------- views
let list = [], total = 0, missing = [], weak = false, optsKey = '';
const pool = () => S.wish ? items() : items().filter(i => i.status === 'own' || S.locks.includes(i.id));
function compute() {
  S.locks = S.locks.filter(id => cur().items.has(id));
  const p = pool(), k = JSON.stringify([S.demo, S.occ, S.weather, S.wish, S.locks, p.map(i => [i.id, i.type, i.color, i.pattern, i.formality, i.warmth, i.laundry, i.status])]);
  if (k === optsKey) { const m = cur().items, fresh = o => ({ ...o, pieces: o.pieces.map(x => m.get(x.id) || x) }); list = list.map(fresh); if (S.custom) S.custom = fresh(S.custom); return; }
  optsKey = k; ({ list, total, missing, weak = false } = E.outfits(p, { occ: S.occ, weather: S.weather, locks: S.locks, today: today(), max: 36 })); S.idx = 0; S.custom = null;
}
const outfit = () => S.custom || list[S.idx];
const lockI = on => `<i><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.2" fill="currentColor"/><path d="${on ? 'M5 7V4.8a3 3 0 0 1 6 0V7' : 'M5 7V4a3 3 0 0 1 5.9-.8'}"/></svg></i>`;
const seg = (name, opts, val) => `<div class="seg" role="group" aria-label="${name}">${Object.entries(opts).map(([k, v]) => `<button data-do="set" data-k="${name}" data-v="${k}" aria-pressed="${k === val}">${esc(Array.isArray(v) ? v[0] : v)}</button>`).join('')}</div>`;
const mini = (o, i) => `<button class="mini denim ${o.pieces.length === 4 ? 'k4' : ''}" data-do="show" data-i="${i}" aria-current="${!S.custom && i === S.idx}" aria-label="${esc(o.pieces.map(p => p.name).join(', '))}">${o.pieces.slice(0, 6).map(pic).join('')}</button>`;

const V = {
  empty: () => `<div class="hero"><div class="tx"><h2>Your clothes, turned into outfits</h2><p>Photograph the shirts, trousers, shoes and jackets you own, one piece per photo. Full Kit puts them together for work, a night out or a wedding, and shows what a new purchase would go with before you pay for it.</p><div class="row"><button class="btn go" data-do="add">Add your first clothes</button><button class="btn" data-do="demo">Try a sample closet</button></div></div>
    <div class="art denim">${['blazer navy', 'dressshirt lightblue', 'chinos beige', 'boots brown', 'belt brown', 'watch black'].map(x => { const [t, c] = x.split(' '); return pic({ type: t, color: c }); }).join('')}</div></div>`,
  outfits() {
    if (!items().length) return V.empty();
    compute(); const o = outfit();
    const f = `<div class="filters">${seg('occ', E.OCC, S.occ)}<div class="row"><label class="tick" for="weather">Weather</label><select class="in" id="weather" style="width:auto">${Object.entries(E.WEATHER).map(([k, v]) => `<option value="${k}" ${k === S.weather ? 'selected' : ''}>${v}</option>`).join('')}</select>${wants().length ? `<label class="tick"><input type="checkbox" id="wish" ${S.wish ? 'checked' : ''}>Include shopping list</label>` : ''}</div></div>`;
    if (!o) {
      const need = missing.map(m => ({ top: 'a top', bottom: 'trousers, jeans or shorts' })[m]).join(' and ');
      return `<section class="wrap">${f}<div class="blank"><h2>${need ? `Add ${need} to get your first outfit` : 'Nothing fits those settings'}</h2><p class="mute">${need ? `You have ${plural(pool().length, 'piece')} that could be used here. An outfit needs at least a top and a bottom that suit the weather and aren’t in the laundry.` : 'Try another occasion or unlock a piece.'}</p><div class="row"><button class="btn go" data-do="add">Add clothes</button>${S.locks.length ? '<button class="btn" data-do="unlock">Unlock all pieces</button>' : ''}${S.weather !== 'any' ? '<button class="btn" data-do="anyw">Use any weather</button>' : ''}</div></div></section>`;
    }
    const sc = E.score(o.pieces, S.occ), small = o.pieces.filter(p => ['shoes', 'extra'].includes(E.slot(p))), nb = o.pieces.length - small.length, saved = looks().some(l => E.key(l.ids.map(id => ({ id }))) === E.key(o.pieces));
    const want = o.pieces.filter(p => p.status === 'want');
    return `<section class="wrap">${f}
    <div class="stage denim"><div class="lay" style="--b:${nb};--s:${Math.max(1, Math.ceil(small.length / 2))}">${o.pieces.map(p => `<div class="pc ${small.includes(p) ? '' : 'big'}"><button class="sw" data-do="swap" data-id="${esc(p.id)}" aria-label="Swap ${esc(p.name)}">${pic(p)}<span class="nm">${esc(p.name)}</span></button><button class="lock" data-do="lock" data-id="${esc(p.id)}" aria-pressed="${S.locks.includes(p.id)}" aria-label="Keep ${esc(p.name)} in every outfit" title="Keep in every outfit">${lockI(S.locks.includes(p.id))}</button></div>`).join('')}</div></div>
    <div class="under"><div><h2>${sc.score >= 88 ? 'Strong match' : sc.score >= E.GOOD ? 'Good match' : weak ? 'Closest you have for this' : 'A risky mix'}</h2><ul>${[...sc.bad.slice(0, 2), ...sc.why.slice(0, 3)].map(w => `<li>${esc(w)}</li>`).join('')}</ul>${want.length ? `<p style="margin-top:8px">You don’t own the ${esc(want.map(p => p.name).join(' or the '))} yet.</p>` : ''}</div>
    <div class="row acts"><button class="btn go" data-do="next">Next outfit</button><button class="btn" data-do="save" ${saved ? 'disabled' : ''}>${saved ? 'Saved' : 'Save look'}</button><button class="btn" data-do="wore">Wore it today</button></div></div>
    <p class="mute" style="margin-top:12px;font-size:15px">Tap a piece to swap it. Lock one to build every outfit around it. <button class="txt" data-do="seeme">See it on me</button>${S.locks.length ? ' <button class="txt" data-do="unlock">Unlock all</button>' : ''}</p>
    ${list.length > 1 ? `<h2 style="margin-top:32px">${weak ? 'Other options' : `${total.toLocaleString()} combinations that work`}</h2>${total > list.length && !weak ? `<p class="mute" style="margin-top:4px">Showing the ${list.length} best, before layers and accessories are mixed.</p>` : ''}<div class="more">${list.map(mini).join('')}</div>` : ''}</section>`;
  },
  closet() {
    const all = owned(); if (!items().length) return V.empty();
    const q = S.q.toLowerCase(), slots = { all: 'All', ...Object.fromEntries(Object.entries(E.SLOTS).filter(([k]) => all.some(i => E.slot(i) === k))) };
    const shown = all.filter(i => (S.slot === 'all' || E.slot(i) === S.slot) && (!q || `${i.name} ${E.label(i)} ${E.col(i)[0]}`.toLowerCase().includes(q))).sort((a, b) => E.ORDER.indexOf(E.slot(a)) - E.ORDER.indexOf(E.slot(b)) || a.name.localeCompare(b.name));
    return `<section class="wrap"><div class="head"><h2>${plural(all.length, 'piece')} you own</h2><input class="in" id="q" type="search" placeholder="Search by name or color" aria-label="Search your closet" value="${esc(S.q)}" style="max-width:280px"></div><div class="filters">${seg('slot', slots, S.slot)}</div>
    <div class="grid">${shown.map(i => `<button class="it" data-do="edit" data-id="${esc(i.id)}">${pic(i)}<div><b>${esc(i.name)}</b><span class="${i.check || i.laundry ? 'flag' : ''}">${i.check ? 'Check the details' : i.laundry ? 'In the laundry' : i.worn ? `Worn ${plural(i.worn, 'time')}` : E.label(i)}</span></div></button>`).join('')}</div>${shown.length ? '' : '<p class="mute">Nothing matches that search.</p>'}</section>`;
  },
  shopping() {
    const own = owned(), w = wants().map(i => ({ i, n: E.unlocks(i, own), s: E.similar(i, own) })).sort((a, b) => b.n - a.n), g = own.length >= 3 ? E.gaps(own, wants()) : [];
    return `<section class="wrap"><div class="head"><div><h2>Thinking of buying</h2><p class="mute" style="margin-top:6px;max-width:60ch">Add a photo or a store screenshot. The number is how many outfits the piece makes with clothes you already own.</p></div><button class="btn go" data-do="add" data-status="want">Add a piece</button></div>
    ${w.length ? w.map(({ i, n, s }) => `<div class="want">${pic(i)}<div><h3>${esc(i.name)}${i.price ? ` <span class="mute">${esc(i.price)}</span>` : ''}</h3><p class="big">${plural(n, 'new outfit')}</p><p class="mute">${i.check ? 'Check the details first, since the count depends on them. ' : ''}${s ? `You already own something close: ${esc(s.name)}.` : n === 0 ? 'Nothing you own goes with it yet.' : n < 5 ? 'Hard to wear with what you have.' : 'Not a repeat of anything you own.'}</p></div><div class="row"><button class="btn" data-do="around" data-id="${esc(i.id)}" ${n ? '' : 'disabled'}>See outfits</button><button class="btn" data-do="bought" data-id="${esc(i.id)}">I bought it</button><button class="btn" data-do="edit" data-id="${esc(i.id)}">Edit</button></div></div>`).join('') : '<div class="blank"><h3>Your shopping list is empty</h3><p class="mute">Spotted something you like? Add it here before you buy it.</p></div>'}
    ${g.length ? `<h2 style="margin-top:44px">What would help your closet most</h2><p class="mute" style="margin-top:6px">Basics you don’t have, by how many outfits each would add.</p><div class="gaps">${g.map(({ item: i, n }) => `<div class="gap denim">${pic(i)}<h3>${esc(i.name)}</h3><p>Adds ${plural(n, 'outfit')}</p><button class="btn" data-do="gap" data-id="${esc(i.id)}">Add to shopping list</button></div>`).join('')}</div>` : ''}</section>`;
  },
  saved() {
    const l = looks();
    return `<section class="wrap"><h2>Saved looks</h2>${l.length ? `<div class="looks">${l.map(k => { const p = k.ids.map(id => cur().items.get(id)).filter(Boolean), gone = k.ids.length - p.length; return `<div class="look"><button class="denim" data-do="open" data-id="${esc(k.id)}" aria-label="Open this look">${p.map(pic).join('')}</button><h3>${esc(k.name)}</h3><p>${esc(p.map(x => x.name).join(', '))}${gone ? `. ${plural(gone, 'piece')} no longer in your closet.` : ''}</p><div class="row"><button class="txt" data-do="wore" data-look="${esc(k.id)}">Wore it today</button><button class="txt" data-do="unsave" data-id="${esc(k.id)}">Remove</button></div></div>`; }).join('')}</div>` : '<div class="blank" style="margin-top:16px"><h3>No saved looks yet</h3><p class="mute">When an outfit works, tap Save look and it will be here.</p><button class="btn go" data-do="tab" data-tab="outfits">See outfits</button></div>'}</section>`;
  }
};
function draw() {
  if (S.mode === 'loading' && !S.demo) return;
  const view = S.tab === 'home' ? $('#hui') : $('#view'), a = document.activeElement, fid = a && view.contains(a) && a.id, pos = fid && a.selectionStart;
  const sel = a && view.contains(a) && !fid ? selOf(a) : '';
  const home = S.tab === 'home'; document.body.classList.toggle('athome', home); $('#home').hidden = !home; $('#view').hidden = home;
  if (home) drawHome(view); else { view.innerHTML = V[S.tab](); av?.run(false); }
  const f = fid ? document.getElementById(fid) : sel ? view.querySelector(sel) : null; if (f) { f.focus({ preventScroll: true }); if (fid === 'q') f.setSelectionRange(pos, pos); }
  document.querySelectorAll('nav button').forEach(b => b.dataset.tab === S.tab ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  $('#ask').hidden = !(sample && S.tab === 'outfits' && items().length); $('#addbtn').hidden = !items().length && S.tab !== 'shopping' && S.tab !== 'saved';
  const n = $('#note'); n.hidden = !(S.demo || S.mode === 'mem' && real.items.size);
  n.querySelector('span').textContent = S.demo ? 'This is a sample closet. Nothing here is saved.' : 'This view can’t save your closet, so pieces you add disappear when you close it.';
  n.querySelector('button').textContent = S.demo ? 'Start my own' : ''; n.querySelector('button').hidden = !S.demo;
}
// ---------- home: the avatar wearing the current outfit
let av = null, avFail = false;
const me = () => ({ ...AvatarDefault, ...real.settings.get('avatar') });
function saveMe(ch) { const n = { ...me(), ...ch, id: 'avatar' }; real.settings.set('avatar', n); if (S.mode === 'db') { const { id, ...row } = n; queue.me = (queue.me || Promise.resolve()).then(() => db.doc(`${base}/settings/avatar`).set(row)).catch(() => toast('Your avatar wasn’t saved. Check your connection and try again.')); } wear(); }
function wear() {
  if (!av && !avFail) try { av = Avatar($('#av')); } catch (e) { avFail = true; console.warn('3D unavailable', e); }
  const p = items().length && outfit()?.pieces || []; $('#av').setAttribute('aria-label', p.length ? `Your avatar wearing ${p.map(i => i.name).join(', ')}` : 'Your avatar in a plain T-shirt and shorts');
  if (!av) return; av.set(me(), p, i => src(i)); av.run(true); focusAv();
}
function focusAv() { const ph = innerWidth < 700, h = $('#av').clientHeight; if (S.avatar) av.focus('face', ph ? { bottom: Math.max(0, innerHeight * .52 - 60) } : { side: .3 }); else if (!items().length) av.focus('full', ph ? { bottom: Math.min(230, h * .36) } : {}); else av.focus('full', { top: ph ? 6 : 0, bottom: ph ? 62 : 70 }); }
function drawHome(ui) {
  const made = real.settings.has('avatar'), meBtn = `<button class="tag" data-do="avatar">${made ? 'Edit my avatar' : 'Make it look like me'}</button>`;
  ui.className = items().length ? '' : 'first';
  if (!items().length) ui.innerHTML = `<h2>Your clothes, on you</h2><div class="end"><p>Make an avatar, photograph what you own, and see every outfit on yourself.</p><div class="row"><button class="btn go" data-do="add">Add clothes</button><button class="btn" data-do="avatar">${made ? 'Edit my avatar' : 'Create my avatar'}</button><button class="btn" data-do="demo">Try a sample closet</button></div></div>`;
  else {
    compute(); const o = outfit(), sc = o && E.score(o.pieces, S.occ), saved = o && looks().some(l => E.key(l.ids.map(id => ({ id }))) === E.key(o.pieces));
    ui.innerHTML = `<h2>${E.OCC[S.occ][0]}</h2><div class="occ" role="group" aria-label="Occasion">${Object.entries(E.OCC).map(([k, v]) => `<button class="tag" data-do="set" data-k="occ" data-v="${k}" aria-pressed="${k === S.occ}">${v[0]}</button>`).join('')}</div>
    <div class="left">${o ? o.pieces.map(p => `<button class="tag" data-do="swap" data-id="${esc(p.id)}" aria-label="Swap ${esc(p.name)}">${esc(p.name)}</button>`).join('') : ''}</div>
    <div class="right">${o ? `<b>${sc.score >= 88 ? 'Strong match' : sc.score >= E.GOOD ? 'Good match' : weak ? 'Closest you have' : 'Risky mix'}</b><p>${esc((sc.bad[0] || sc.why[1] || sc.why[0]) ?? '')}</p>` : `<b>${missing.length ? `Add ${missing.map(m => m === 'top' ? 'a top' : 'a bottom').join(' and ')}` : 'Nothing fits this yet'}</b>`}${meBtn}${!avFail ? '<button class="tag" data-do="turn">Turn around</button>' : ''}</div>
    <div class="end">${o ? `<button class="btn go" data-do="next">Next outfit</button><button class="btn" data-do="save" ${saved ? 'disabled' : ''}>${saved ? 'Saved' : 'Save look'}</button><button class="btn" data-do="wore">Wore it today</button>` : '<button class="btn go" data-do="add">Add clothes</button>'}</div>`;
  }
  wear(); if (avFail) { $('#flat')?.remove(); const o = items().length && outfit(); $('#av').insertAdjacentHTML('afterend', `<div id="flat">${o ? o.pieces.slice(0, 4).map(pic).join('') : '<p>This browser can’t show the 3D avatar, so outfits are laid out flat instead.</p>'}</div>`); }
}
const AVF = [['skin', 'Skin tone'], ['hair', 'Hair'], ['hairColor', 'Hair color'], ['beard', 'Facial hair'], ['eyes', 'Eyes'], ['build', 'Build'], ['height', 'Height'], ['glasses', 'Glasses']];
async function avatarDialog(note = '') {
  if (S.mode === 'loading') return; S.avatar = true; document.body.classList.add('editing'); const c = me();
  dlg.className = 'side'; const y = dlg.scrollTop;
  dlg.innerHTML = `<div class="dl"><div class="top"><h2>Your avatar</h2><button class="btn go" data-do="close">Done</button></div>
  <div id="selfie-box" hidden><label class="btn">Match a photo of me<input type="file" id="selfie" accept="image/*"></label><p class="mute" style="font-size:14px;margin-top:6px">Claude looks at the photo once to pick the closest options. The photo isn’t saved.</p></div><p role="status" id="avmsg" ${note ? '' : 'hidden'}>${esc(note)}</p>
  ${AVF.map(([k, l]) => { const O = AvatarOptions[k], sw = Array.isArray(Object.values(O)[0]); return `<fieldset><legend>${l}${sw ? `: <span>${O[c[k]][0]}</span>` : ''}</legend><div class="${sw ? 'sws' : 'seg'}">${Object.entries(O).map(([v, n]) => `<button type="button" data-do="av" data-k="${k}" data-v="${v}" aria-pressed="${v === c[k]}" ${sw ? `aria-label="${n[0]}" title="${n[0]}"><i style="background:${n[1]}"></i>` : `>${n}`}</button>`).join('')}</div></fieldset>`; }).join('')}</div>`;
  if (!dlg.open) dlg.showModal(); dlg.scrollTop = y; if (av) focusAv();
  if (sample) try { if ((await sample.limits()).images && $('#selfie-box')) $('#selfie-box').hidden = false; } catch {}
}
async function matchMe(f) {
  const say = t => { const m = $('#avmsg'); if (m) { m.hidden = !t; m.textContent = t; } }; if (!f) return; let img; try { img = await blob(canvas(await load(f), 768), 'image/jpeg', .85); } catch { return say('That photo couldn’t be opened. Try a JPEG or PNG.'); }
  say('Finding the closest match…');
  try {
    const O = k => Object.entries(AvatarOptions[k]).map(([v, n]) => `${v}=${Array.isArray(n) ? n[0] : n}`).join(', ');
    const r = await sample.json(`Someone is setting up their own cartoon avatar from a photo of themselves. Pick the closest visual option for each setting, judging only visible appearance and allowing for lighting. Do not identify the person. Reply with only a JSON object with these keys, each value being one option code on the left of "=": ${['skin', 'hair', 'hairColor', 'beard', 'eyes', 'build', 'glasses'].map(k => `
${k}: ${O(k)}`).join('')}
Leave out any key you can't see. If there is no person, reply {}.`, { images: [img], cache: false });
    const ch = Object.fromEntries(Object.entries(r || {}).filter(([k, v]) => AvatarOptions[k] && String(v) in AvatarOptions[k]).map(([k, v]) => [k, String(v)]));
    if (!Object.keys(ch).length) return say('I couldn’t see a person in that photo. Try one with your face and shoulders in view.');
    saveMe(ch); if (S.avatar && dlg.open) avatarDialog('Matched. Adjust anything that isn’t right.');
  } catch (e) { say(e.code === 'rate_limited' ? 'Claude is at its usage limit. Pick the options below instead.' : 'The photo couldn’t be matched. Pick the options below instead.'); }
}
addEventListener('resize', () => { if (av && S.tab === 'home') focusAv(); });

const TABS = ['home', 'outfits', 'closet', 'shopping', 'saved'], hashTab = () => TABS.find(t => '#' + t === location.hash);
const go = t => { S.tab = t; draw(); scrollTo(0, 0); if (hashTab() !== t && (hashTab() || t !== 'home')) location.hash = t; }; // the back button returns to the last tab
addEventListener('hashchange', () => { const t = hashTab() || 'home'; if (t !== S.tab) { if (dlg.open) dlg.close(); S.tab = t; draw(); scrollTo(0, 0); } });
const selOf = a => a?.dataset?.do ? `[data-do="${a.dataset.do}"]` + ['id', 'v', 'i'].filter(k => a.dataset[k]).map(k => `[data-${k}="${CSS.escape(a.dataset[k])}"]`).join('') : '';
let opener = '';
let tt; function toast(msg, undo) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(tt);
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { t.hidden = true; undo(); draw(); }; t.append(b); }
  tt = setTimeout(() => t.hidden = true, 6000);
}

// ---------- photo handling: shrink, strip metadata, find the color, cut out a plain background
const load = f => new Promise((ok, no) => { const u = URL.createObjectURL(f), i = new Image; i.onload = () => { URL.revokeObjectURL(u); ok(i); }; i.onerror = () => { URL.revokeObjectURL(u); no(); }; i.src = u; });
const blob = (c, t, q) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(), t, q));
function canvas(img, max) { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k)); const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); return c; }
function cutout(c) {
  const w = c.width, h = c.height, id = c.getContext('2d').getImageData(0, 0, w, h), d = id.data, edge = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) edge.push(y * w, y * w + w - 1);
  const med = [0, 1, 2].map(k => edge.map(p => d[p * 4 + k]).sort((a, b) => a - b)[edge.length >> 1]);
  const dist = p => Math.hypot(d[p * 4] - med[0], d[p * 4 + 1] - med[1], d[p * 4 + 2] - med[2]);
  const even = edge.filter(p => dist(p) < 48).length / edge.length, bg = new Uint8Array(w * h), spread = edge.map(dist).sort((a, b) => a - b)[edge.length * .8 | 0], lim = Math.max(20, Math.min(50, spread * 1.7 + 10)); // an even backdrop gets a tight limit, so pale clothes on pale walls survive
  if (even > .8) {
    const st = edge.filter(p => dist(p) < lim); st.forEach(p => bg[p] = 1);
    while (st.length) { const p = st.pop(), x = p % w; for (const n of [x ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w]) if (n >= 0 && n < w * h && !bg[n]) { const s = Math.abs(d[p * 4] - d[n * 4]) + Math.abs(d[p * 4 + 1] - d[n * 4 + 1]) + Math.abs(d[p * 4 + 2] - d[n * 4 + 2]); if (dist(n) < lim && s < 26) { bg[n] = 1; st.push(n); } } }
  }
  let gone = 0, x0 = w, y0 = h, x1 = 0, y1 = 0; const votes = {};
  for (let p = 0; p < bg.length; p++) { const x = p % w, y = p / w | 0; if (bg[p]) gone++; else { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (p % 7 === 0 && (even > .8 || Math.abs(x / w - .5) < .22 && Math.abs(y / h - .5) < .25)) { const k = E.nearestColor(d[p * 4], d[p * 4 + 1], d[p * 4 + 2]); votes[k] = (votes[k] || 0) + 1; } } }
  const color = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || 'grey', share = gone / bg.length;
  if (share < .12 || share > .92 || x1 <= x0 || y1 <= y0) return { color };
  for (let p = 0; p < bg.length; p++) { if (bg[p]) d[p * 4 + 3] = 0; else { const x = p % w; const n = (x && bg[p - 1]) + (x < w - 1 && bg[p + 1]) + (bg[p - w] || 0) + (bg[p + w] || 0); if (n) d[p * 4 + 3] = n > 1 ? 90 : 170; } }
  const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1; o.getContext('2d').putImageData(id, -x0, -y0); return { color, canvas: o, box: [x0 / w, y0 / h, o.width / w, o.height / h] };
}
const TAGS = `Each image shows one item of men's clothing, in order. If a person is wearing several things, describe the most prominent item. Reply with only a JSON array with one object per image, same order:
{"name": short plain name of 2-4 words such as "Navy oxford shirt", "type": one of ${Object.keys(E.TYPES).join('|')}, "color": main color, one of ${Object.keys(E.COLORS).join('|')}, "pattern": plain|stripe|check|print, "formality": 1 sport, 2 casual, 3 smart casual, 4 business, 5 formal, "warmth": 1 light, 2 medium, 3 heavy, "price": price if printed in the image, else ""}
Also add "model", used to rebuild the piece in 3D so it looks like the picture: {"fit": slim|regular|loose, "length": crop|regular|long, "sleeves": none|short|long (tops, layers, jackets only), "sole": "#rrggbb" (shoes only), "points": {...}}.
"points" are [x, y] as fractions of the image (0,0 top left; 1,1 bottom right), placed carefully on the garment itself. "L" always means the left side OF THE IMAGE.
For tops, layers and jackets: neck (center front of the neckline), shoulderL, shoulderR (top of the seam where the sleeve starts), armpitL, armpitR, hemL, hemR (bottom corners of the body), cuffL, cuffR (middle of each sleeve opening; leave out if hidden).
For trousers, jeans, joggers and shorts: waistL, waistR, crotch, outerL, innerL (corners of the left leg opening), innerR, outerR (corners of the right leg opening).
For shoes seen from the side: heel (back bottom corner of the sole), toe (front bottom corner), top (highest point of the ankle opening), all on the one shoe seen most clearly. Leave these out if no shoe is seen from the side.
Leave "points" out for other types.
If an image shows no clothing or accessory, use null for it.`;
const HEXC = /^#[0-9a-f]{6}$/i, cleanModel = (m, type) => { if (!m || typeof m !== 'object') return null; const o = {}, one = (k, l) => l.includes(m[k]) && (o[k] = m[k]); one('fit', ['slim', 'regular', 'loose']); one('length', ['crop', 'regular', 'long']); one('sleeves', ['none', 'short', 'long']); if (HEXC.test(m.sole)) o.sole = m.sole; const p = PhotoFit.points(m.points, PhotoFit.kindOf({ type })); if (p) o.points = p; return o; };
let adding = null;
function addDialog(status = 'own') {
  if (adding) return showAdding();
  dlg.innerHTML = `<div class="dl"><div class="top"><h2>Add clothes</h2><button class="x" data-do="close" aria-label="Close">×</button></div>
  <div class="seg" role="group" aria-label="Do you own it?"><button data-do="st" data-v="own" aria-pressed="${status === 'own'}">I own it</button><button data-do="st" data-v="want" aria-pressed="${status === 'want'}">Thinking of buying</button></div>
  <div class="drop" id="drop"><h3>One piece per photo, front on</h3><p class="mute">The photo itself gets wrapped onto your avatar. For the best fit, lay the piece flat on a plain floor or bed, sleeves out to the sides. Store photos work too.</p>
  <div class="row" style="justify-content:center"><label class="btn go cam">Take a photo<input type="file" id="cam" accept="image/*" capture="environment"></label><label class="btn">Choose photos<input type="file" id="pick" accept="image/*" multiple></label></div></div>
  <p class="mute" style="font-size:15px">No photo handy? <button class="txt" data-do="nophoto">Add it without one</button></p></div>`;
  if (!dlg.open) dlg.showModal();
}
const addStatus = () => dlg.querySelector('[data-do=st][aria-pressed=true]')?.dataset.v || 'own';
function showAdding() {
  const a = adding, busy = a.step !== 'done';
  dlg.innerHTML = `<div class="dl"><div class="top"><h2>${busy ? 'Adding your clothes' : a.ids.length ? `Added ${plural(a.ids.length, 'piece')}` : 'Nothing was added'}</h2><button class="x" data-do="close" aria-label="Close">×</button></div>
  ${busy ? `<progress max="${a.n}" value="${a.step === 'photos' ? a.i : a.n}"></progress><p role="status">${a.step === 'photos' ? `Preparing photo ${Math.min(a.i + 1, a.n)} of ${a.n}` : 'Claude is working out what each piece is. Allow it if you’re asked.'}</p>` : ''}
  ${a.err ? `<p>${esc(a.err)}</p>` : ''}${!busy && a.ids.length ? '<p class="mute">Check that each one is right. Outfits depend on the type and color.</p>' : ''}
  <div class="grid">${a.ids.map(id => cur().items.get(id)).filter(Boolean).map(i => `<button class="it" data-do="edit" data-id="${esc(i.id)}" ${busy ? 'disabled' : ''}>${pic(i)}<div><b>${esc(busy ? '…' : i.name)}</b><span class="${i.check && !busy ? 'flag' : ''}">${busy ? '' : i.check ? 'Check the details' : `${E.col(i)[0]}, ${E.label(i).toLowerCase()}`}</span></div></button>`).join('')}</div>
  ${busy ? '' : `<div class="row"><button class="btn go" data-do="added">${a.status === 'want' ? 'See what it goes with' : 'See outfits'}</button><button class="btn" data-do="again">Add more</button></div>`}</div>`;
}
async function addFiles(files, status) {
  files = [...files].filter(f => f.type.startsWith('image/') || /\.(heic|heif|jpe?g|png|webp)$/i.test(f.name)); if (!files.length || adding) return;
  if (S.mode === 'loading') return toast('Your closet is still opening. Try again in a moment.');
  const over = files.length > 30; files = files.slice(0, 30);
  if (S.demo) { S.demo = false; S.locks = []; }
  const a = adding = { ids: [], i: 0, n: files.length, step: 'photos', status, err: over ? 'Only the first 30 photos were added. Add the rest next.' : '' }, small = [], bad = [];
  showAdding();
  for (const f of files) {
    try {
      const img = await load(f), c = canvas(img, 1000), jpg = await blob(c, 'image/jpeg', .85), cut = cutout(c), id = newId();
      let cb = null; if (cut.canvas) cb = await blob(cut.canvas, 'image/webp', .88);
      const it = { ...E.mk('tee', cut.color, 'New piece'), id, status, created: Date.now(), worn: 0, check: true, useCut: !!cb, box: cut.box || null, _url: { photo: URL.createObjectURL(jpg), cut: cb && URL.createObjectURL(cb) }, cut: cb ? 'local' : '' };
      if (S.mode === 'db') { it.photo = (await assets.upload(jpg)).id; it.cut = ''; if (cb) it.cut = (await assets.upload(cb)).id; }
      pending.add(id); await put('items', it); a.ids.push(id); small.push(await blob(canvas(img, 640), 'image/jpeg', .8));
    } catch (e) { bad.push(e?.code ? 'upload' : 'read'); }
    a.i++; if (dlg.open) showAdding();
  }
  if (bad.length) a.err += ` ${plural(bad.length, 'photo')} couldn’t be ${bad.includes('upload') ? 'uploaded. Check your connection and try again' : 'opened. Try a JPEG or PNG'}.`;
  let lim = null; if (sample && a.ids.length) { try { lim = (await sample.limits()).images; } catch {} }
  if (lim) {
    a.step = 'tags'; if (dlg.open) showAdding();
    for (let k = 0; k < a.ids.length; k += lim.maxCount) {
      try {
        const r = await sample.json(TAGS, { images: small.slice(k, k + lim.maxCount) });
        if (Array.isArray(r)) for (const [j, t] of r.entries()) {
          const it = cur().items.get(a.ids[k + j]); if (!it || k + j >= a.ids.length || !t || !E.TYPES[t.type]) continue;
          await put('items', clean(it.id, { ...it, name: String(t.name || '').slice(0, 60), type: t.type, color: E.COLORS[t.color] ? t.color : it.color, pattern: t.pattern, formality: +t.formality, warmth: +t.warmth, price: String(t.price || '').slice(0, 20), model: cleanModel(t.model, t.type), check: false }));
        }
      } catch (e) { a.err += e.code === 'rate_limited' ? ' Claude is at its usage limit, so set the details yourself.' : ' The details couldn’t be filled in automatically, so set them yourself.'; break; }
    }
  } else if (a.ids.length) a.err += ' Automatic details aren’t available here, so set the type and color yourself.';
  a.step = 'done'; adding = null; last = a; a.ids.forEach(id => pending.delete(id));
  draw(); if (dlg.open && !S.edit) { adding = a; showAdding(); adding = null; } else if (!dlg.open) toast(`Added ${plural(a.ids.length, 'piece')}.`);
}
let last = null;

// ---------- edit a piece
const opt = (o, v) => Object.entries(o).map(([k, l]) => `<option value="${k}" ${String(v) === k ? 'selected' : ''}>${esc(l)}</option>`).join('');
function editDialog(id) {
  const i = cur().items.get(id); if (!i) return; S.edit = id;
  dlg.innerHTML = `<div class="dl"><div class="top"><h2>${i.check ? 'Check the details' : 'Edit piece'}</h2><button class="x" data-do="close" aria-label="Close">×</button></div>
  <form class="form" id="ed"><div style="display:grid;gap:8px;align-content:start"><div id="edpic">${pic(i)}</div>${i.cut ? `<label class="tick"><input type="checkbox" id="e-cut" ${i.useCut ? 'checked' : ''}>Cut out background</label>` : ''}${sample && (i.photo || i._url) ? '<button type="button" class="btn" data-do="remodel" id="remodel">Refit from photo</button><p class="mute" style="font-size:14px" id="rmsg" role="status">Claude marks the shape again so it sits better on your avatar.</p>' : ''}</div>
  <div style="display:grid;gap:14px"><label class="f">Name<input class="in" id="e-name" maxlength="60" value="${esc(i.name)}"></label>
  <label class="f">Type<select class="in" id="e-type">${Object.entries(E.SLOTS).map(([s, l]) => `<optgroup label="${l}">${opt(Object.fromEntries(Object.entries(E.TYPES).filter(([, t]) => t[0] === s).map(([k, t]) => [k, t[1]])), i.type)}</optgroup>`).join('')}</select></label>
  <fieldset><legend>Main color: <span id="cn">${E.col(i)[0]}</span></legend><div class="sws">${Object.entries(E.COLORS).map(([k, c]) => `<button type="button" data-do="color" data-v="${k}" aria-label="${c[0]}" title="${c[0]}" aria-pressed="${k === i.color}"><i style="background:${c[1]}"></i></button>`).join('')}</div></fieldset>
  <div class="two"><label class="f">Pattern<select class="in" id="e-pattern">${opt(E.PATTERNS, i.pattern)}</select></label><label class="f">Dressiness<select class="in" id="e-formality">${opt({ 1: 'Sport', 2: 'Casual', 3: 'Smart casual', 4: 'Business', 5: 'Formal' }, i.formality)}</select></label>
  <label class="f">Weight<select class="in" id="e-warmth">${opt({ 1: 'Light', 2: 'Medium', 3: 'Heavy' }, i.warmth)}</select></label><label class="f">Do you own it?<select class="in" id="e-status">${opt({ own: 'I own it', want: 'Thinking of buying' }, i.status)}</select></label></div>
  <label class="f" id="pr" ${i.status === 'want' ? '' : 'hidden'}>Price<input class="in" id="e-price" maxlength="20" value="${esc(i.price)}"></label>
  <label class="tick"><input type="checkbox" id="e-laundry" ${i.laundry ? 'checked' : ''}>In the laundry, leave it out of outfits</label></div></form>
  <div class="row"><button class="btn go" data-do="done">Done</button><button class="btn" data-do="around" data-id="${esc(id)}">See it on me</button><button class="btn" data-do="delete" style="margin-left:auto">Delete</button></div></div>`;
  if (!dlg.open) dlg.showModal();
}
function commit(ev) {
  const i = cur().items.get(S.edit); if (!i || !$('#e-type')) return;
  const type = $('#e-type').value, n = { ...i, name: $('#e-name').value.trim() || E.TYPES[type][1], type, color: dlg.querySelector('.sws [aria-pressed=true]')?.dataset.v || i.color, pattern: $('#e-pattern').value, status: $('#e-status').value, price: $('#e-price').value.trim(), laundry: $('#e-laundry').checked, useCut: $('#e-cut')?.checked ?? i.useCut ?? false };
  if (type !== i.type) { $('#e-formality').value = E.TYPES[type][2]; $('#e-warmth').value = E.TYPES[type][3]; }
  n.formality = +$('#e-formality').value; n.warmth = +$('#e-warmth').value; n.check = ev ? i.check || false : false;
  $('#pr').hidden = n.status !== 'want'; $('#cn').textContent = E.col(n)[0];
  if (JSON.stringify(n) === JSON.stringify({ ...i, price: i.price || '', laundry: !!i.laundry, useCut: !!i.useCut, check: !!i.check })) return;
  put('items', n); $('#edpic').innerHTML = pic(n);
}
dlg.addEventListener('close', () => {
  if (S.edit) { commit(); S.edit = null; }
  if (S.avatar) { S.avatar = false; dlg.className = ''; document.body.classList.remove('editing'); }
  draw();
  if (S.back) { S.back = false; adding = last; showAdding(); adding = null; dlg.showModal(); return; } // return to the batch just added
  if (opener) ([...document.querySelectorAll(opener)].find(x => !x.closest('dialog') && x.offsetParent) || (S.tab === 'home' ? $('#hui button') : view))?.focus({ preventScroll: true });
});
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });

// ---------- swap a piece
function swapDialog(id) {
  const o = outfit(), was = o.pieces.find(p => p.id === id), sl = E.slot(was), rest = o.pieces.filter(p => p !== was);
  const alone = sl === 'layer' && !rest.some(p => E.slot(p) === 'top');
  const kinds = sl === 'top' || alone ? i => E.slot(i) === 'top' || ['sweater', 'hoodie'].includes(i.type) && !rest.some(p => E.slot(p) === 'layer') : ['bottom', 'set'].includes(sl) ? i => ['bottom', 'set'].includes(E.slot(i)) : sl === 'extra' ? i => E.slot(i) === 'extra' && !rest.some(p => p.type === i.type) : i => E.slot(i) === sl;
  const c = pool().filter(i => i.id !== id && !i.laundry && !rest.includes(i) && kinds(i)).map(i => ({ i, s: E.score(rest.concat(i), S.occ).score })).sort((a, b) => b.s - a.s);
  dlg.innerHTML = `<div class="dl"><div class="top"><h2>Swap the ${esc(was.name)}</h2><button class="x" data-do="close" aria-label="Close">×</button></div>${c.length ? `<p class="mute">Best matches first.</p><div class="grid">${c.map(({ i, s }) => `<button class="it" data-do="swapto" data-id="${esc(i.id)}" data-was="${esc(id)}">${pic(i)}<div><b>${esc(i.name)}</b><span>${s >= 88 ? 'Strong match' : s >= E.GOOD ? 'Good match' : 'Risky'}</span></div></button>`).join('')}</div>` : '<p>You don’t have anything else to put here yet.</p>'}
  <div class="row">${['extra', 'outer', 'layer', 'shoes'].includes(sl) && !alone ? `<button class="btn" data-do="drop" data-was="${esc(id)}">Leave it out</button>` : ''}<button class="btn" data-do="edit" data-id="${esc(id)}">Edit ${esc(was.name)}</button></div></div>`;
  dlg.showModal();
}

// ---------- stylist
let ctl;
async function ask() {
  const t = $('#asktext').value.trim(), msg = $('#askmsg'), out = $('#askout'); if (!t) { msg.textContent = 'Tell the stylist where you’re going first.'; return $('#asktext').focus(); }
  const store = cur(), rows = pool().filter(i => !i.laundry).slice(0, 400).map((i, n) => ({ n, i }));
  ctl = new AbortController(); $('#askbtn').disabled = true; $('#askstop').hidden = false; msg.textContent = 'Going through your closet…';
  try {
    const r = await sample.json(`You are a menswear stylist. Build up to 3 distinct outfits for the plan below, using ONLY pieces from this closet. Each needs one top (or a sweater alone), one bottom or suit, shoes if any exist, and any layers or accessories that help. Follow normal dress codes and the weather implied. If the closet can't properly meet the dress code, still give the best option and say in "note" what single piece is missing.
Closet, one per line as number: name | type | color | pattern | dressiness 1-5 | weight 1-3 | own or want:
${rows.map(({ n, i }) => `${n}: ${i.name} | ${E.label(i)} | ${E.col(i)[0]} | ${i.pattern} | ${i.formality} | ${i.warmth} | ${i.status}`).join('\n')}

The plan, in the wearer's words: ${JSON.stringify(t)}

Reply with only JSON: {"looks":[{"title":"2-4 plain words","pieces":[numbers],"why":"one or two plain sentences, speaking to the wearer, with one practical tip on how to wear it"}],"note":"" }`, { signal: ctl.signal, cache: false });
    const ls = (Array.isArray(r?.looks) ? r.looks : []).map(l => ({ l, p: E.sort([...new Set(Array.isArray(l.pieces) ? l.pieces : [])].map(n => rows[n]?.i).filter(Boolean)) })).filter(x => x.p.length > 1).slice(0, 3);
    if (store !== cur()) return;
    msg.textContent = ls.length ? String(r.note || '') : 'The stylist couldn’t find a look for that. Try describing it differently.';
    styl = ls.map(x => ({ name: String(x.l.title || 'Stylist pick').slice(0, 60), why: String(x.l.why || ''), ids: x.p.map(i => i.id) })); drawStyl();
  } catch (e) {
    msg.textContent = ({ cancelled: '', rate_limited: 'You’ve reached a usage limit. Try again later.', not_granted: 'Claude isn’t allowed on this page, so the stylist is off.', refused: 'The stylist can’t help with that one.' })[e.code] ?? 'The stylist didn’t answer. Try again.';
  } finally { $('#askbtn').disabled = false; $('#askstop').hidden = true; }
}
let styl = [];
function drawStyl() { $('#askout').innerHTML = styl.map((s, n) => { const p = s.ids.map(id => cur().items.get(id)).filter(Boolean); return `<div class="look"><div class="denim">${p.map(pic).join('')}</div><h3>${esc(s.name)}</h3><p>${esc(p.map(i => i.name).join(', '))}</p><p style="color:var(--ink);margin-top:6px">${esc(s.why)}</p><div class="row"><button class="txt" data-do="try" data-i="${n}">See it on me</button><button class="txt" data-do="keep" data-i="${n}">Save look</button></div></div>`; }).join(''); }

// ---------- actions
const custom = pieces => { S.custom = { pieces: E.sort(pieces), key: E.key(pieces) }; };
const saveLook = (ids, name) => { const l = { id: newId(), ids, name, created: Date.now() }; put('looks', l); toast('Saved.', () => del('looks', l.id)); };
const A = {
  tab: b => go(b.dataset.tab), add: b => addDialog(b.dataset.status || (S.tab === 'shopping' ? 'want' : 'own')), close: () => dlg.close(), done: () => dlg.close(),
  demo() { demo.items = new Map(SAMPLES.map(i => [i.id, i])); demo.looks.clear(); S.demo = true; go('home'); },
  'leave-demo'() { S.demo = false; S.locks = []; styl = []; drawStyl(); go('home'); },
  set(b) { S[b.dataset.k] = b.dataset.v; draw(); }, anyw() { S.weather = 'any'; draw(); }, unlock() { S.locks = []; draw(); },
  next() { if (S.custom) S.custom = null; else if (list.length < 2) return toast('That’s the only outfit for these settings. Add more clothes or try another occasion.'); S.idx = (S.idx + 1) % list.length; draw(); },
  show(b) { S.custom = null; S.idx = +b.dataset.i; draw(); $('.stage').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); },
  lock(b) {
    const id = b.dataset.id, keep = outfit(), on = S.locks.includes(id), sl = E.slot(cur().items.get(id));
    S.locks = on ? S.locks.filter(x => x !== id) : [...S.locks.filter(x => sl === 'extra' || E.slot(cur().items.get(x)) !== sl), id];
    compute(); const at = list.findIndex(o => o.key === keep.key); if (at >= 0) S.idx = at; else custom(keep.pieces); draw();
  },
  async remodel(b) {
    const id = S.edit, i = cur().items.get(id), say = t => { if (S.edit === id && $('#rmsg')) $('#rmsg').textContent = t; }; b.disabled = true; say('Looking at the photo…');
    try { const im = new Image(); im.src = src({ ...i, useCut: false }); await im.decode(); const r = await sample.json(TAGS, { images: [await blob(canvas(im, 1000), 'image/jpeg', .85)], cache: false }), m = cleanModel(r?.[0]?.model, cur().items.get(id).type);
      if (!m) say('Claude couldn’t read the shape from this photo. A flat, front-on photo works best.'); else { put('items', { ...cur().items.get(id), model: m }); say('Refitted. Tap “See it on me” to check.'); } } catch (e) { say(e?.code === 'rate_limited' ? 'Claude is at its usage limit. Try again later.' : 'That didn’t work. Try again.'); } b.disabled = false;
  },
  avatar() { avatarDialog(); }, av(b) { saveMe({ [b.dataset.k]: b.dataset.v }); b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); const s = b.closest('fieldset').querySelector('legend span'); if (s) s.textContent = b.title; },
  turn: () => av?.turn(), seeme: () => go('home'), try(b) { const p = styl[b.dataset.i].ids.map(id => cur().items.get(id)).filter(Boolean); S.locks = []; compute(); custom(p); go('home'); },
  swap: b => swapDialog(b.dataset.id),
  swapto(b) { const o = outfit(), to = cur().items.get(b.dataset.id); custom(o.pieces.map(p => p.id === b.dataset.was ? to : p)); S.locks = S.locks.filter(x => x !== b.dataset.was); const c = S.custom; compute(); S.custom = c; dlg.close(); },
  drop(b) { const o = outfit(); S.locks = S.locks.filter(x => x !== b.dataset.was); compute(); custom(o.pieces.filter(p => p.id !== b.dataset.was)); dlg.close(); },
  save() { const o = outfit(); saveLook(o.pieces.map(p => p.id), `${E.OCC[S.occ][0]} look`); draw(); },
  unsave(b) { const l = cur().looks.get(b.dataset.id); del('looks', l.id); toast('Removed.', () => put('looks', l)); draw(); },
  keep(b) { const s = styl[b.dataset.i]; saveLook(s.ids, s.name); b.disabled = true; b.textContent = 'Saved'; },
  open(b) { const p = cur().looks.get(b.dataset.id).ids.map(id => cur().items.get(id)).filter(Boolean); if (p.length < 1) return toast('None of those pieces are in your closet now.'); S.locks = []; compute(); custom(p); go('home'); },
  wore(b) {
    const ids = b.dataset.look ? cur().looks.get(b.dataset.look).ids : outfit().pieces.map(p => p.id), was = ids.map(id => cur().items.get(id)).filter(i => i && i.status === 'own' && i.lastWorn !== today());
    if (!was.length) return toast('Already logged for today.');
    was.forEach(i => put('items', { ...i, worn: (i.worn || 0) + 1, lastWorn: today() })); toast('Logged. These pieces get a rest for a few days.', () => was.forEach(i => put('items', i))); draw();
  },
  around(b) { S.back = false; const id = b.dataset.id; if (dlg.open) dlg.close(); S.locks = [id]; if (cur().items.get(id)) { const i = cur().items.get(id), r = Object.keys(E.OCC).map(o => [o, E.outfits(pool(), { occ: o, locks: [id] })]).filter(x => !x[1].weak && x[1].list.length).sort((x, y) => y[1].list[0].score - x[1].list[0].score); S.weather = 'any'; if (r.length && !r.some(x => x[0] === S.occ)) S.occ = r[0][0]; if (i.laundry) toast('This one is marked as in the laundry.'); } go('home'); },
  bought(b) { const i = cur().items.get(b.dataset.id); put('items', { ...i, status: 'own' }); toast(`${i.name} is in your closet.`, () => put('items', i)); draw(); },
  gap(b) { const g = E.gaps(owned(), wants()).find(x => x.item.id === b.dataset.id); const i = { ...g.item, id: newId(), status: 'want', created: Date.now(), worn: 0 }; put('items', i); toast('Added to your shopping list.', () => del('items', i.id)); draw(); },
  edit(b) { S.back = !!dlg.querySelector('[data-do=added]') && dlg.open; editDialog(b.dataset.id); }, color(b) { b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); commit(1); },
  st(b) { b.parentNode.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); },
  nophoto() { if (S.mode === 'loading') return; const st = addStatus(); if (S.demo) { S.demo = false; S.locks = []; } const i = { ...E.mk('tee', 'white', 'New piece'), id: newId(), status: st, created: Date.now(), worn: 0 }; put('items', i); editDialog(i.id); },
  again: () => addDialog(last?.status), added() { const a = last; dlg.close(); if (a.status === 'want') go('shopping'); else go('home'); },
  delete() {
    const i = cur().items.get(S.edit), inDemo = S.demo; S.edit = null; del('items', i.id); dlg.close(); let back = false;
    toast(`Deleted ${i.name}.`, () => { back = true; put('items', i); });
    if (!inDemo && S.mode === 'db') setTimeout(() => { if (!back) for (const a of [i.photo, i.cut]) if (a) assets.delete(a).catch(() => {}); }, 7000);
  },
  ask, 'ask-stop': () => ctl?.abort()
};
document.addEventListener('click', e => { if (e.target.closest('.skip')) { e.preventDefault(); return view.focus(); } const b = e.target.closest('[data-do],[data-tab]'); if (b && !b.disabled && !b.closest('dialog')) opener = selOf(b); if (b && !b.disabled) A[b.dataset.do || 'tab']?.(b); });
document.addEventListener('submit', e => { e.preventDefault(); dlg.close(); });
document.addEventListener('change', e => {
  const t = e.target; if (t.id === 'cam' || t.id === 'pick') return addFiles(t.files, addStatus()); if (t.id === 'selfie') return matchMe(t.files[0]);
  if (t.id === 'weather') { S.weather = t.value; draw(); } else if (t.id === 'wish') { S.wish = t.checked; draw(); } else if (t.id?.startsWith('e-')) commit(1);
});
document.addEventListener('error', e => { const m = e.target; if (m.dataset?.t) m.outerHTML = Garments(...m.dataset.t.split(' ')); }, true); // photo missing: show the drawing
document.addEventListener('input', e => { if (e.target.id === 'q') { S.q = e.target.value; draw(); } });
for (const ev of ['dragover', 'dragleave', 'drop']) document.addEventListener(ev, e => { if (!e.dataTransfer?.types.includes('Files')) return; e.preventDefault(); $('#drop')?.classList.toggle('on', ev === 'dragover'); if (ev === 'drop') { const st = dlg.open ? addStatus() : S.tab === 'shopping' ? 'want' : 'own'; if (!dlg.open) addDialog(st); addFiles(e.dataTransfer.files, st); } });

// keep filters and the typed plan when a new version reloads the page
const hot = window.claude?.hot, KEEP = ['tab', 'occ', 'weather', 'wish', 'locks', 'slot', 'q'];
hot?.snapshot?.(() => ({ s: Object.fromEntries(KEEP.map(k => [k, S[k]])), demo: S.demo, ask: $('#asktext').value }));
const start = d => { if (d?.s) for (const k of KEEP) if (k in d.s) S[k] = d.s[k]; if (hashTab()) S.tab = hashTab(); if (!location.hash && !d) S.tab = 'home'; if (d?.ask) $('#asktext').value = d.ask; if (d?.demo) { demo.items = new Map(SAMPLES.map(i => [i.id, i])); S.demo = true; draw(); } connect(); };
hot?.ready ? hot.ready(start) : start(hot?.data);
}
