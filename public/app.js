import { catColor, pickSymbol, frontOrder, FRONT_TILES, FRONT_SLACK, coverSvg } from './look.js';
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const app = $('#app');
let CFG = null, ME = { user: null, projects: [] };
let tt;
const toast = (m) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3200); };

async function api(path, opts = {}) {
  const r = await fetch(path, { credentials: 'same-origin', headers: { 'content-type': 'application/json' }, ...opts, body: opts.body ? JSON.stringify(opts.body) : undefined });
  let data = {};
  try { data = await r.json(); } catch {}
  // These can change what is on the grid.
  if (opts.method === 'POST' && /^\/api\/(submit|project|claim|admin)/.test(path)) grids.clear();
  if (!r.ok) { const e = new Error(data.error || `Request failed (${r.status})`); e.status = r.status; e.data = data; throw e; }
  return data;
}

// ---------- fewer requests ----------
// Every request to the server counts toward a free daily limit, so the page arrives with its first data inside.
// Going back can bring up an old copy of the page, from before signing in for example. Then the data is asked for again.
const BOOT = (() => {
  if (performance.getEntriesByType('navigation')[0]?.type === 'back_forward') return {};
  try { return JSON.parse($('#boot').textContent); } catch { return {}; }
})();
// The grid changes once an hour, so moving between pages reuses it for a few minutes.
const grids = new Map();
const keepGrid = (key, data) => {
  // Some sites escape their description twice.
  for (const p of [...data.fresh, ...data.grid]) p.tagline = (p.tagline || '').replace(/&amp;/g, '&');
  grids.set(key, { data, at: Date.now() });
  return data;
};
async function getGrid(niche = CFG.hostNiche) {
  const key = niche || '_all';
  const hit = grids.get(key);
  if (hit && Date.now() - hit.at < 300000) return hit.data;
  return keepGrid(key, await api('/api/grid' + (niche ? `?niche=${encodeURIComponent(niche)}` : '')));
}
if (BOOT.grid) keepGrid(BOOT.grid.niche, BOOT.grid);
// An app's details. Asking for them also counts the visit.
async function getApp(slug) {
  const p = BOOT.project;
  delete BOOT.project;
  const count = (project) => api(`/api/view/${slug}`, { method: 'POST', body: { project } });
  if (p?.slug === slug) { count(false).catch(() => {}); return p; }
  try { return (await count(true)).project; } catch (e) {
    if (e.status) throw e;
    return api(`/api/project/${slug}`); // a content blocker can stop the counting; the page still has to open
  }
}

// ---------- human check (Turnstile) ----------
let humanOk = false;
let humanWhy = ''; // why the last check failed, for popups that a toast would sit behind
function ensureHuman() {
  if (humanOk) return Promise.resolve(true);
  return new Promise((resolve) => {
    const dlg = $('#human');
    const box = $('#ts-human');
    box.innerHTML = '';
    let done = false;
    humanWhy = '';
    const finish = (ok, why = '') => { if (done) return; done = true; humanWhy = why; if (why) toast(why); if (dlg.open) dlg.close(); resolve(ok); };
    dlg.onclose = () => finish(false);
    const render = () => window.turnstile.render(box, {
      sitekey: CFG.turnstileSiteKey,
      callback: async (token) => {
        try { await api('/api/human', { method: 'POST', body: { token } }); humanOk = true; finish(true); }
        catch { finish(false, 'Human check failed, please try again.'); }
      },
      'error-callback': () => { finish(false, 'The human check did not load. Please try again.'); return true; },
    });
    dlg.showModal();
    if (window.turnstile) render();
    else {
      // An ad blocker can stop the check from loading; say so instead of waiting forever.
      const started = Date.now();
      const iv = setInterval(() => {
        if (done) return clearInterval(iv);
        if (window.turnstile) { clearInterval(iv); return render(); }
        if (Date.now() - started < 10000) return;
        clearInterval(iv);
        finish(false, 'The human check did not load. Turn off your ad blocker for this site and try again.');
      }, 200);
    }
  });
}

// With both Google and GitHub on, people pick one first; with one, they go straight there.
const choice = () => CFG.signInGoogle && CFG.signInGithub;
const signInLabel = () => (choice() ? 'Sign in' : CFG.signInGoogle ? 'Sign in with Google' : 'Sign in with GitHub');
const authUrl = (provider, next) => `/auth/${provider}?next=${encodeURIComponent(next)}`;
function signIn(next = location.pathname, provider = '') {
  if (!provider && choice()) {
    $('#with-google').href = authUrl('google', next);
    $('#with-github').href = authUrl('github', next);
    return $('#signin').showModal();
  }
  location.href = authUrl(provider || (CFG.signInGoogle ? 'google' : CFG.signInGithub ? 'github' : 'dev'), next);
}

// ---------- nav ----------
const TABS = [
  ['/', 'Discover', '<path d="M3 3h8v8H3zM13 3h8v8h-8zM3 13h8v8H3zM13 13h8v8h-8z" fill="currentColor" stroke="none"/>'],
  ['/trending', 'Trending', '<path d="m2 18 7-8 5 5 7-9M15 5h6v6"/>'],
  ['/new', 'New', '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>'],
  ['/saved', 'Saved', '<path d="M5 3h14v18l-7-6-7 6z"/>'],
];
function renderNav() {
  const u = ME.user;
  $('#nav').innerHTML = `<div class="links">${TABS.map(([h, n]) => `<a class="tab" href="${h}" data-nav>${n}</a>`).join('')}<a href="/about" data-nav>How it works</a>
    ${u ? `<a href="/me" data-nav>My apps</a>${u.isAdmin ? `<a href="/admin" data-nav>Admin${ME.waiting ? ` (${ME.waiting})` : ''}</a>` : ''}` : ''}
    ${u ? '<a class="small" href="/auth/logout">Sign out</a>' : CFG.signIn ? `<button class="small" type="button" data-signin>${signInLabel()}</button>` : ''}</div>
    <div class="acts">${u ? '<a class="btn ghost big" href="/auth/logout">Sign out</a>'
      : CFG.signIn ? `<button class="btn ghost big" type="button" title="${signInLabel()}" data-signin>Sign in</button>` : ''}<button class="btn em" id="add" type="button">List <span class="big">your</span> app</button>
      <button id="menu" type="button" aria-label="Menu" aria-expanded="false"><svg viewBox="0 0 24 24" width="30" fill="none" stroke="currentColor" stroke-width="3" aria-hidden="true"><path class="bars" d="M2 5h20M2 12h20M2 19h20"/><path class="x" d="m4 4 16 16M20 4 4 20"/></svg></button></div>`;
  $('#tabs').innerHTML = TABS.map(([h, n, d]) => `<a href="${h}" data-nav><svg viewBox="0 0 24 24" width="26" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true">${d}</svg>${n}</a>`).join('');
  $('#add').onclick = () => { setMenu(false); openSubmit(); };
  $('#menu').onclick = () => setMenu(!$('.top').classList.contains('open'));
  document.querySelectorAll('[data-signin]').forEach((b) => b.onclick = () => signIn());
  markTab();
}
function setMenu(open) { $('.top').classList.toggle('open', open); $('#menu')?.setAttribute('aria-expanded', open); }
// A tap anywhere outside the open menu closes it, and so does Escape.
document.addEventListener('click', (e) => { if (!e.target.closest('#nav')) setMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
function markTab() {
  document.querySelectorAll('#nav .links a,#tabs a').forEach((a) => (a.getAttribute('href') === location.pathname ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
}

// ---------- tiles ----------
// Color says what kind of app it is; size says how much engagement it earned.
const pathFor = (p) => esc(p.path || '/p/' + p.slug);

const symbol = (p) => esc(p.symbol || pickSymbol(p.name));

const addBar = (n) => `<button class="launch open" type="button" data-add><i>+</i><div><b>Your app</b><span>${n ? 'List it free.' : 'No launches in the last 72 hours. List yours free.'}</span></div></button>`;
const bar = (p, note) => `<a class="launch" style="background:${catColor(p.category)}" href="${pathFor(p)}" data-nav><i>${symbol(p)}</i><div><b>${esc(p.name)}</b><span>${note ? `${esc(note)}. ` : ''}${esc(p.tagline || '')}</span></div></a>`;

// Width x height for tiers 1 to 5. The phone grid counts in half tiles, 12 across,
// so that two wide tiles can sit side by side next to a hero.
const WIDE = { unit: 1, spans: [, [1, 1], [2, 1], [2, 2], [3, 3], [4, 4]] };
const PHONE = { unit: 2, spans: [, [2, 2], [4, 2], [4, 4], [6, 4], [6, 6]] };
const PHONE_TOP3 = { unit: 2, spans: [, [2, 2], [3, 3], [4, 4], [6, 4], [6, 7]] };

// Places every tile in the first gap it fits, and lists the gaps left over.
function pack(list, cols, { unit, spans }) {
  const taken = [];
  const free = (r, c, w, h) => { for (let y = r; y < r + h; y++) for (let x = c; x < c + w; x++) if (taken[y]?.[x]) return false; return true; };
  const take = (r, c, w, h) => { for (let y = r; y < r + h; y++) { taken[y] ??= []; for (let x = c; x < c + w; x++) taken[y][x] = true; } };
  const placed = list.map((p) => {
    const [w, h] = spans[p.tier] || spans[1];
    for (let r = 0; ; r++) for (let c = 0; c + w <= cols; c++) if (free(r, c, w, h)) { take(r, c, w, h); return { p, r, c, w, h }; }
  });
  const holes = [];
  const rows = taken.length;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (free(r, c, 1, 1)) {
    const n = r + unit <= rows && c + unit <= cols && free(r, c, unit, unit) ? unit : 1;
    take(r, c, n, n);
    holes.push({ r, c, w: n, h: n });
  }
  // Offer the first full-size gap to a new app.
  holes.sort((a, b) => b.w - a.w);
  return { cols, unit, placed, holes };
}

// Picks the column count that keeps the table wide and leaves the fewest gaps.
function layout(list, width) {
  if (width < 600) {
    const n = (t) => list.filter((p) => (p.tier || 1) === t).length;
    return pack(list, 12, n(5) === 1 && n(2) === 2 && !n(4) && !n(3) ? PHONE_TOP3 : PHONE);
  }
  const area = list.reduce((n, p) => n + WIDE.spans[p.tier || 1][0] * WIDE.spans[p.tier || 1][1], 0);
  const max = Math.max(6, Math.floor(width / 68));
  const ideal = Math.min(max, Math.max(6, Math.sqrt(area * (width < 900 ? 1.7 : 2.8))));
  let best;
  for (let cols = Math.max(6, Math.floor(ideal) - 3); cols <= Math.min(max, Math.ceil(ideal) + 3); cols++) {
    const l = pack(list, cols, WIDE);
    l.cost = l.holes.length * 0.35 + Math.abs(cols - ideal);
    if (!best || l.cost < best.cost) best = l;
  }
  return best;
}

// Of a few lists of about the same length, the one that leaves the fewest gaps. A tie goes to the longer list.
function bestFit(lists, width) {
  const gaps = (list) => { const l = layout(list, width); return l.holes.reduce((n, h) => n + h.w * h.h, 0) / l.unit ** 2; };
  return lists.map((list) => ({ list, gaps: gaps(list) })).sort((a, b) => a.gaps - b.gaps || b.list.length - a.list.length)[0].list;
}

// Makes long names fit their tile. The rank and letters never move: first the name gets smaller, then the description
// gives up its lines, and only a name that still doesn't fit is cut with "…".
const NAME_TRIES = [[1, 9], [0.9, 9], [0.8, 9], [0.7, 9], [0.8, 1], [0.7, 1], [0.8, 0], [0.7, 0], [0.6, 0], [0.5, 0]]; // [name size, description lines]
function fitNames(el) {
  const names = [...el.querySelectorAll('.tile b')].filter((b) => b.offsetWidth);
  names.forEach((b) => { b.removeAttribute('style'); b.classList.remove('cut'); b.nextElementSibling?.removeAttribute('style'); });
  const big = (b) => b.parentElement.matches('.t3,.t4,.t5');
  // Small tiles: a long name gets smaller, then takes a second line in the space below it.
  // Read all sizes first, then write, so the browser doesn't lay the page out once per tile.
  const long = names.filter((b) => !big(b) && b.scrollWidth > b.clientWidth).map((b) => {
    const s = getComputedStyle(b), pad = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight), size = parseFloat(s.fontSize);
    return { b, size: Math.floor(size * (b.clientWidth - pad) / (b.scrollWidth - pad) * 4) / 4, line: s.lineHeight, height: b.offsetHeight + parseFloat(s.marginTop), tile: b.parentElement };
  });
  for (const { b, size, line, height } of long) {
    b.style.fontSize = `${Math.max(11, size)}px`;
    if (size >= 11) b.style.lineHeight = line;
    // The negative margin keeps the name's old height, so the letters above stay where they are.
    else Object.assign(b.style, { whiteSpace: 'normal', textWrap: 'balance', overflowWrap: 'anywhere', lineHeight: '12px', maxHeight: '24px', marginTop: '0', marginBottom: `${height - 24}px`, height: '24px' });
  }
  const twoLines = long.filter((x) => x.size < 11).map((x) => ({ ...x, ok: x.b.scrollHeight <= 25 && x.b.getBoundingClientRect().bottom <= x.tile.getBoundingClientRect().bottom - 2 }));
  for (const { b, line, ok } of twoLines) if (!ok) { b.removeAttribute('style'); b.style.fontSize = '11px'; b.style.lineHeight = line; }
  for (const b of names.filter(big)) {
    const tile = b.parentElement, text = b.nextElementSibling?.matches('span') ? b.nextElementSibling : null;
    const size = parseFloat(getComputedStyle(b).fontSize);
    const lines = text ? +getComputedStyle(text).webkitLineClamp || 0 : 0;
    const floor = tile.getBoundingClientRect().bottom - parseFloat(getComputedStyle(tile).paddingBottom) + 1;
    const top = b.previousElementSibling.getBoundingClientRect().bottom + 1;
    const fits = () => b.scrollWidth <= b.clientWidth && b.getBoundingClientRect().top >= top && b.offsetHeight <= parseFloat(getComputedStyle(b).lineHeight) * 2.2
      && (text?.offsetHeight ? text : b).getBoundingClientRect().bottom <= floor;
    const ok = NAME_TRIES.some(([scale, max]) => {
      b.style.fontSize = `${Math.max(12, size * scale)}px`;
      if (text) { text.style.webkitLineClamp = Math.min(lines, max) || 1; text.style.display = max ? '' : 'none'; }
      return fits();
    });
    if (!ok) b.classList.add('cut');
  }
}

let gridWatch;
// Pass several lists to show the one that fits the screen best.
function renderGrid(el, lists, none = 'No apps match.') {
  const options = Array.isArray(lists[0]) ? lists : [lists];
  let last = 0;
  const at = (r, c, w = 1, h = 1) => `grid-area:${r + 1}/${c + 1}/span ${h}/span ${w}`;
  const draw = () => {
    const width = el.clientWidth;
    if (!width || width === last) return;
    last = width;
    hideCard();
    const list = options.length > 1 ? bestFit(options, width) : options[0];
    if (!list.length) { el.style.cssText = ''; el.innerHTML = `<p class="none">${none}</p>`; return; }
    const l = layout(list, width);
    const phone = l.unit === 2;
    const cell = width / l.cols * l.unit;
    el.style.gridTemplateColumns = `repeat(${l.cols},minmax(0,1fr))`;
    el.style.gridAutoRows = phone ? `${Math.max(21, Math.round(width * 0.062))}px` : `${Math.round(Math.max(56, Math.min(132, cell * 0.9)))}px`;
    el.classList.toggle('named', cell >= 76);
    el.classList.toggle('phone', phone);
    el.innerHTML = l.placed.map(({ p, r, c, w, h }) => `<a class="tile t${p.tier || 1}" style="background:${catColor(p.category)};${at(r, c, w, h)}" href="${pathFor(p)}" data-tile="${esc(p.slug)}" data-nav
        aria-label="${esc(p.name)}, ${esc(p.category || '')}${p.gpi > 0 ? `, rank ${p.rank}` : ''}">
        ${p.rank ? `<em class="rank">#${p.rank}</em>` : ''}<i>${symbol(p)}</i><b>${esc(p.name)}</b>${p.tier >= 2 ? `<span>${esc(p.tagline || '')}</span>` : ''}
        ${p.forSale ? '<em class="sale" title="For sale"></em>' : ''}</a>`).join('')
      + l.holes.map(({ r, c, w, h }, i) => (i || w < l.unit ? `<div class="hole" style="${at(r, c, w, h)}"></div>` : `<button class="hole" type="button" data-add style="${at(r, c, w, h)}" aria-label="List your app"><i>+</i><b>Your app</b></button>`)).join('');
    el.querySelectorAll('[data-add]').forEach((b) => b.onclick = openSubmit);
    fitNames(el);
  };
  // The web font can arrive later and is wider than the stand-in.
  document.fonts?.ready.then(() => { if (el.isConnected) fitNames(el); });
  gridWatch?.disconnect();
  gridWatch = new ResizeObserver(draw);
  gridWatch.observe(el);
  draw();
  bindCard(el, options.at(-1));
}

// ---------- the card that opens from a tile ----------
let cardTimer;
function hideCard() {
  clearTimeout(cardTimer);
  $('#card')?.remove();
  $('.tile.on,.launch.on')?.classList.remove('on');
}
function showCard(a, p, again) {
  clearTimeout(cardTimer);
  if (a.classList.contains('on')) return;
  hideCard();
  a.classList.add('on');
  const card = document.createElement('div');
  card.id = 'card';
  card.innerHTML = `<div class="who"><i style="background:${catColor(p.category)}">${symbol(p)}</i><div><b>${esc(p.name)}</b><span>${esc(p.kind === 'place' ? p.address || '' : p.category || '')}</span></div></div>
    ${p.tagline ? `<p>${esc(p.tagline)}</p>` : ''}
    <small>${p.note ? esc(p.note) : p.gpi > 0 ? `#${p.rank} on the grid, score ${p.gpi}` : 'No engagement yet'}${p.forSale ? ' · For sale' : ''}${p.isDemo ? ' · Demo' : ''}</small>
    <div class="row">${p.kind === 'place' ? '' : `<a class="btn em" href="/go/${esc(p.slug)}" target="_blank" rel="noopener">Open app ↗</a>`}<a class="btn ghost" href="${pathFor(p)}" data-nav>Details</a></div>${again ? '<button class="again" type="button">Surprise me again</button>' : ''}`;
  if (again) card.querySelector('.again').onclick = again;
  document.body.append(card);
  const t = a.getBoundingClientRect(), k = card.getBoundingClientRect(), vw = document.documentElement.clientWidth;
  // Grow from the tile's lower right corner, and flip or slide to stay on screen.
  const x = Math.max(8, Math.min(vw - k.width - 8, t.left + Math.min(t.width * 0.7, 120)));
  const below = t.top + Math.min(t.height * 0.8, 110);
  const y = below + k.height > innerHeight - $('#tabs').offsetHeight - 8 ? Math.max(8, t.top - k.height + 12) : below;
  card.style.left = `${x + scrollX}px`;
  card.style.top = `${y + scrollY}px`;
  card.onpointerenter = () => clearTimeout(cardTimer);
  card.onpointerleave = (e) => { if (e.pointerType === 'mouse' && !again) cardTimer = setTimeout(hideCard, 200); };
}
function bindCard(el, list) {
  const find = (e) => { const a = e.target.closest('[data-tile]'); return a && [a, list.find((p) => p.slug === a.dataset.tile)]; };
  el.onpointerover = (e) => { const f = e.pointerType === 'mouse' && !$('#card .again') && find(e); if (f) { clearTimeout(cardTimer); cardTimer = setTimeout(() => showCard(...f), $('#card') ? 60 : 120); } };
  el.onpointerout = (e) => { if (e.pointerType === 'mouse' && !$('#card .again') && !e.relatedTarget?.closest?.('#card')) { clearTimeout(cardTimer); cardTimer = setTimeout(hideCard, 200); } };
  // A finger can't hover, so the first tap opens the card. Mouse clicks and the keyboard go to the app's page.
  el.onclick = (e) => {
    const f = find(e);
    if (!f || e.metaKey || e.ctrlKey || e.shiftKey || !(e.pointerType === 'touch' || e.pointerType === 'pen')) return;
    e.preventDefault();
    e.stopPropagation();
    showCard(...f);
  };
}

// Surprise me: every app has the same chance, and none comes up twice until all have.
let unseen = [];
async function surprise(all, showAll) {
  if (!all.length) return;
  if (!unseen.some((s) => all.some((p) => p.slug === s))) unseen = all.map((p) => p.slug);
  const pool = all.filter((p) => unseen.includes(p.slug));
  const p = pool[Math.floor(Math.random() * pool.length)];
  unseen = unseen.filter((s) => s !== p.slug);
  hideCard();
  const find = () => app.querySelector(`[data-tile="${p.slug}"]`);
  if (!find()) showAll?.();
  const el = find();
  if (!el) return navigate(p.path || `/p/${p.slug}`);
  el.scrollIntoView({ block: 'center' });
  // A quick flicker across the table before it lands.
  if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
    const tiles = [...app.querySelectorAll('.tile')];
    for (let i = 0; i < 7 && tiles.length > 1; i++) {
      const t = tiles[Math.floor(Math.random() * tiles.length)];
      t.classList.add('blink');
      await new Promise((done) => setTimeout(done, 70));
      t.classList.remove('blink');
    }
  }
  if (el.isConnected) showCard(el, p, () => surprise(all, showAll));
}
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#card,[data-tile],#lucky')) hideCard(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hideCard(); });

// ---------- views ----------
const SORTS = {
  top: ['Engagement', (a, b) => a.rank - b.rank],
  new: ['Newest', (a, b) => (b.createdAt || 0) - (a.createdAt || 0) || a.rank - b.rank],
  az: ['A to Z', (a, b) => a.name.localeCompare(b.name)],
};
const filter = { cat: '', q: '', sort: 'top', all: false };
// The apps for a short front page, in a few lengths so that the grid can take the one that fills its rows.
function frontLists(list) {
  const sort = SORTS[filter.sort][1];
  const order = filter.sort === 'top' ? frontOrder(list) : list;
  return Array.from({ length: 2 * FRONT_SLACK + 1 }, (_, i) => {
    const shown = order.slice(0, FRONT_TILES - FRONT_SLACK + i);
    // Size steps are shares of the apps shown. Without this, a long list would fill the page with big tiles.
    const n = shown.filter((p) => p.gpi > 0).length;
    return (n > 0 && filter.sort === 'top' ? shown.map((p, k) => (k < n ? { ...p, tier: CFG.tiers.find((t) => k < Math.max(1, Math.round(t.upTo * n))).size } : p)) : shown).sort(sort);
  });
}
const everyApp = (data) => [...data.fresh, ...data.grid];
const bindAdd = () => app.querySelectorAll('[data-add]').forEach((b) => b.onclick = openSubmit);
const sizeLegend = () => `<div class="sizes" aria-label="Tile sizes, most to least engagement">${[...CFG.tiers].sort((a, b) => b.size - a.size).map((t) => `<span><i style="${['', 'width:9px;height:9px', 'width:18px;height:9px', 'width:14px;height:14px', 'width:18px;height:18px', 'width:23px;height:23px'][t.size]}"></i>${esc(t.name)}</span>`).join('')}</div>`;

async function viewTrending() {
  document.title = 'Trending · Comuna';
  const days = CFG.trendDays || 3;
  const all = everyApp(await getGrid()).filter((p) => p.trend > 0).sort((a, b) => b.trend - a.trend);
  const n = all.length;
  // Same size steps as the main grid, ranked by recent points only.
  const list = all.map((p, i) => ({ ...p, rank: i + 1, tier: CFG.tiers.find((t) => i < Math.max(1, Math.round(t.upTo * n))).size, note: `#${i + 1} trending in the last ${days} days` }));
  const grid = n >= 6; // Fewer than that looks like a broken table, so list them instead.
  app.innerHTML = `<section class="hero"><h1>Trending</h1><p>Genuine engagement from the last ${days} days only.</p></section>
    ${n ? `${grid ? '<div class="grid" id="grid" style="margin-top:20px"></div>' : `<div class="lane" style="margin-top:20px">${list.map((p, i) => bar(p, `#${i + 1}`)).join('')}</div>`}<p class="muted center" style="margin-top:12px">${n === 1 ? 'One app has' : `${n} apps have`} earned engagement in the last ${days} days. Updated every hour.</p>`
      : `<div class="empty" style="margin-top:20px"><h2>Quiet right now</h2><p class="muted">No app has earned engagement in the last ${days} days. Open, share or save one to start a trend.</p><a class="btn em" href="/" data-nav>See all apps</a></div>`}`;
  if (grid) renderGrid($('#grid'), list);
}

async function viewNew() {
  document.title = 'New · Comuna';
  const data = await getGrid();
  const older = [...data.grid].sort(SORTS.new[1]).slice(0, 40);
  const when = (p) => (p.createdAt ? `Listed ${new Date(p.createdAt).toLocaleDateString('en', { month: 'short', day: 'numeric' })}` : '');
  app.innerHTML = `<section class="hero"><h1>New</h1><p>The latest apps, newest first.</p></section>
    <h2 class="sec">Fresh launches <small>Last 72 hours</small></h2><div class="lane">${data.fresh.map((p) => bar(p)).join('')}${addBar(data.fresh.length)}</div>
    ${older.length ? `<h2 class="sec">Earlier</h2><div class="lane">${older.map((p) => bar(p, when(p))).join('')}</div>` : ''}`;
  bindAdd();
}

async function viewSaved() {
  document.title = 'Saved · Comuna';
  const head = '<section class="hero"><h1>Saved</h1><p>Apps you want to come back to.</p></section>';
  const empty = (title, text, btn) => `${head}<div class="empty" style="margin-top:20px"><h2>${title}</h2><p class="muted">${text}</p>${btn}</div>`;
  if (!ME.user) {
    app.innerHTML = empty('Sign in to save apps', 'Your saved apps show up here on every device. Each save also helps the app grow its tile.', CFG.signIn ? `<button class="btn em" type="button" id="si3">${signInLabel()}</button>` : '');
    const b = $('#si3');
    if (b) b.onclick = () => signIn('/saved');
    return;
  }
  const { saved } = await api('/api/saved');
  app.innerHTML = saved.length ? `${head}<div class="lane" style="margin-top:20px">${saved.map((p) => bar(p)).join('')}</div>`
    : empty('Nothing saved yet', 'Open an app and press Save to keep it here.', '<a class="btn em" href="/" data-nav>Browse apps</a>');
}

async function viewGrid(niche) {
  const data = await getGrid(niche);
  const info = niche ? CFG.niches.find((n) => n.slug === niche) : null;
  document.title = info ? `${info.name} · Comuna` : 'Comuna · the periodic table of AI-built apps';
  const all = everyApp(data);
  const gems = (data.gems || []).map((s) => data.grid.find((p) => p.slug === s)).filter(Boolean);
  // Only offer categories that have something in them.
  const cats = CFG.categories.filter((c) => data.grid.some((p) => p.category === c));
  if (!cats.includes(filter.cat)) filter.cat = '';
  const niches = CFG.niches.filter((n) => n.slug !== niche && n.kind !== 'places');
  app.innerHTML = `
    <section class="hero"><h1>${info ? esc(info.name) : 'The periodic table of AI-built apps.'}</h1>
      <p>${info ? esc(info.description || '') : 'The home for indie apps built with AI. Every app earns its space through genuine engagement.'}</p></section>
    <div class="search"><input id="q" type="search" placeholder="Search apps…" aria-label="Search apps" value="${esc(filter.q)}">
      <select id="cat" aria-label="Category"><option value="">All categories</option>${cats.map((c) => `<option ${c === filter.cat ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <select id="sort" aria-label="Sort">${Object.entries(SORTS).map(([k, [n]]) => `<option value="${k}" ${k === filter.sort ? 'selected' : ''}>Sort: ${n}</option>`).join('')}</select><button id="lucky" type="button">Surprise me</button></div>
    ${niches.length || niche ? `<div class="row">${niche ? '<a class="chip" href="/" data-nav>All apps</a>' : ''}${niches.map((n) => `<a class="chip" href="/n/${esc(n.slug)}" data-nav>${esc(n.name)}</a>`).join('')}</div>` : ''}
    <div class="chips" role="group" aria-label="Category"><button type="button" data-c="">All</button>${cats.map((c) => `<button type="button" data-c="${esc(c)}"><i style="background:${catColor(c)}"></i>${esc(c)}</button>`).join('')}</div>
    <h2 class="sec">Fresh launches${data.fresh.length > 4 ? ' <small><a href="/new" data-nav>See all</a></small>' : ''}</h2>
    <div class="lane top4">${data.fresh.slice(0, 4).map((p) => bar(p)).join('')}${data.fresh.length < 4 ? addBar(data.fresh.length) : ''}</div>
    <div class="gridhead"><h2 class="sec">The grid</h2><div class="legend">${cats.map((c) => `<button type="button" data-c="${esc(c)}"><i style="background:${catColor(c)}"></i>${esc(c)}</button>`).join('')}</div>${sizeLegend()}</div>
    ${data.grid.length ? '<div class="grid" id="grid"></div>' : '<div class="empty"><h2>The grid is waiting for its first apps</h2><p class="muted">New listings spend 72 hours in Fresh launches, then take their place here.</p><button class="btn em" type="button" data-add>List your app</button></div>'}
    <p class="center" id="more" hidden><button class="btn ghost" type="button"></button></p>
    ${gems.length ? `<h2 class="sec">Undiscovered gems <small>Few people have opened these here yet. New picks every day.</small></h2><div class="lane gems">${gems.map((p) => bar(p)).join('')}</div>` : ''}
    <p class="motto">Placement is earned, never bought.</p>
    <p class="muted center">Color shows the category. Size shows how much real engagement an app has earned.</p>`;
  const draw = () => {
    const q = filter.q.trim().toLowerCase();
    app.querySelectorAll('[data-c]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === filter.cat));
    $('#cat').value = filter.cat;
    if (!data.grid.length) return;
    const list = data.grid.filter((p) => (!filter.cat || p.category === filter.cat) && (!q || `${p.name} ${p.tagline || ''} ${p.category || ''}`.toLowerCase().includes(q)));
    list.sort(SORTS[filter.sort][1]);
    // Searching or picking a category always looks through every app.
    const long = !q && !filter.cat && list.length > FRONT_TILES + FRONT_SLACK;
    renderGrid($('#grid'), long && !filter.all ? frontLists(list) : list);
    $('#more').hidden = !long;
    $('#more button').textContent = filter.all ? 'Show fewer' : `Show all ${list.length} apps`;
  };
  draw();
  $('#more button').onclick = () => {
    filter.all = !filter.all;
    draw();
    if (!filter.all) $('#grid').scrollIntoView({ block: 'start' });
  };
  $('#lucky').onclick = () => {
    // Clear the filters first, so that any app can come up.
    if (filter.q || filter.cat) { filter.q = filter.cat = $('#q').value = ''; draw(); }
    surprise(all.filter((p) => p.rank), () => { filter.all = true; draw(); });
  };
  $('#q').oninput = (e) => { filter.q = e.target.value; draw(); };
  $('#cat').onchange = (e) => { filter.cat = e.target.value; draw(); };
  $('#sort').onchange = (e) => { filter.sort = e.target.value; draw(); };
  app.querySelectorAll('[data-c]').forEach((b) => b.onclick = () => { filter.cat = filter.cat === b.dataset.c ? '' : b.dataset.c; draw(); });
  app.querySelectorAll('.lane [data-add],.empty [data-add]').forEach((b) => b.onclick = openSubmit);
}

// A local category: the heat grid of places, then the ranked list.
async function viewCategory(city, cat) {
  const n = CFG.niches.find((x) => x.city === city && x.category === cat);
  if (!n) { app.innerHTML = '<div class="empty" style="margin-top:24px"><h2>Not found</h2><a class="btn" href="/">Home</a></div>'; return; }
  const data = await getGrid(n.slug);
  const c = CFG.cities[city];
  document.title = `${n.name} · Comuna`;
  const draw = () => {
    const q = filter.q.toLowerCase();
    const list = data.grid.filter((p) => !q || `${p.name} ${p.address || ''}`.toLowerCase().includes(q));
    renderGrid($('#grid'), list, 'No places match.');
    $('#ranked').innerHTML = list.map((p) => `<li><a href="${esc(p.path)}" data-nav><b>${esc(p.name)}</b></a>${p.neighborhood ? ` <span class="tag">${esc(p.neighborhood)}</span>` : ''}${p.address ? ` <span class="muted">${esc(p.address)}</span>` : ''}${p.reason ? `<br><small class="muted">${esc(p.reason)}</small>` : ''}</li>`).join('');
  };
  app.innerHTML = `
    <p class="crumbs"><a href="/">Home</a> › <a href="/${esc(city)}">${esc(c.name)}</a> › ${esc(CFG.cats[cat].name)}</p>
    <section class="hero"><h1>${esc(n.name)}</h1><p>${esc(n.intro || n.description || '')}</p></section>
    <div class="filters"><input id="q" type="search" placeholder="Search ${esc(CFG.cats[cat].noun)}" aria-label="Search" value="${esc(filter.q)}"></div>
    <h2 class="sec">The grid <small>${data.grid.length} ${esc(CFG.cats[cat].noun)}. Bigger tiles get more calls, directions, shares and saves.</small></h2>
    <div class="grid" id="grid"></div>
    <h2 class="sec">Ranked list</h2><ol class="ranked" id="ranked"></ol>
    <p class="muted">Place data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). <a href="/methodology">How the ranking works</a></p>`;
  draw();
  const qi = $('#q');
  qi.oninput = () => { filter.q = qi.value; draw(); };
}

async function viewProfile(slug) {
  let p;
  try { p = await getApp(slug); } catch (e) { app.innerHTML = `<div class="empty" style="margin-top:24px"><h2>Project not found</h2><a class="btn" href="/" data-nav>Back to the grid</a></div>`; return; }
  document.title = `${p.name} · Comuna`;
  const params = new URLSearchParams(location.search);
  const ref = params.get('r');
  const via = (() => { try { const h = new URL(document.referrer).hostname.replace(/^www\./, ''); return h && h !== location.hostname ? h : ''; } catch { return ''; } })();
  let arrived = false;
  const arrive = () => { if (arrived || !ref) return; arrived = true; api(`/api/arrive/${slug}`, { method: 'POST', body: { r: ref, via } }).catch(() => {}); };
  if (ref) setTimeout(arrive, 10000);

  const b = p.breakdown || { bySignal: {}, counts: {} };
  const sig = CFG.signals[p.kind] || Object.keys(CFG.labels);
  const place = p.kind === 'place';
  if (place && p.path && location.pathname !== p.path) history.replaceState(null, '', p.path + location.search);
  const act = (a, href, label, cls = 'btn') => `<a class="${cls}" href="${esc(href)}" data-act="${a}" ${a === 'call' ? '' : 'target="_blank" rel="noopener"'}>${label}</a>`;
  const max = Math.max(1, ...sig.map((k) => b.bySignal?.[k] || 0));
  const goHref = `/go/${p.slug}${via ? `?via=${encodeURIComponent(via)}` : ''}`;
  app.innerHTML = `
    ${place && p.city ? `<p class="crumbs"><a href="/">Home</a> › <a href="/${esc(p.city)}">${esc(CFG.cities[p.city]?.name || '')}</a> › <a href="/${esc(p.city)}/${esc(p.cat)}" data-nav>${esc(CFG.cats[p.cat]?.name || '')}</a></p>` : ''}
    <div class="profile">
      <div>
        <div class="phead" style="background:${catColor(p.category)}"><i class="ic" aria-hidden="true">${symbol(p)}</i>
          <div><h1>${esc(p.name)}</h1><p>${esc(p.tagline || p.host)}</p></div></div>
        <div id="yours"></div>
        <div class="stats">
          <div><strong>${p.fresh || !p.rank ? 'New' : '#' + p.rank}</strong><small>${p.fresh || !p.rank ? 'In the launch lane' : place && p.cat ? `of ${p.totalProjects} ${esc(CFG.cats[p.cat]?.noun || '')}` : `Rank of ${p.totalProjects}`}</small></div>
          <div><strong>${p.gpi}</strong><small>GPI</small></div>
          <div><strong>${(b.counts?.share || 0) + (b.counts?.reshare || 0)}</strong><small>Shared visits</small></div>
          <div><strong>${b.counts?.save || 0}</strong><small>Saves</small></div></div>
        ${place ? `<div class="row acts">
          ${p.phone ? act('call', 'tel:' + p.phone.replace(/[^\d+]/g, ''), 'Call', 'btn em') : ''}
          ${act('directions', p.directionsUrl, 'Directions', p.phone ? 'btn' : 'btn em')}
          ${p.hasWebsite ? act('website', p.url, 'Website') : ''}
          ${p.menuUrl ? act('menu', p.menuUrl, 'Menu') : ''}</div>` : ''}
        <div class="row main">
          ${place ? '' : `<a class="btn em" href="${goHref}" id="visit" rel="noopener" aria-label="Visit ${esc(p.host)}">Visit<span class="host">&nbsp;${esc(p.host)}</span></a>`}
          <button class="btn" type="button" id="up" aria-pressed="${!!p.upvoted}">${p.upvoted ? 'Upvoted' : 'Upvote'}</button>
          <button class="btn" type="button" id="sv" aria-pressed="${!!p.saved}">${p.saved ? 'Saved' : 'Save'}</button>
          <button class="btn ghost" type="button" id="sh">Share</button></div>
        <div id="sharebox"></div>
        ${p.image ? `<img class="shot" src="${esc(p.image)}" alt="${esc(p.name)} preview">` : place ? '' : coverSvg(p)}
        ${place && p.summary ? `<p>${esc(p.summary)}</p>` : p.description && p.description !== p.tagline ? `<p>${esc(p.description)}</p>` : ''}
        ${place && p.reason ? `<div class="box"><h3>Why it ranks here</h3><p>${esc(p.reason)}</p>${(p.leads || []).length ? `<ul>${p.leads.map((l) => `<li><strong>${esc(l)}</strong></li>`).join('')}</ul>` : ''}</div>` : ''}
        ${place ? `<div class="box"><h3>Details</h3><dl class="facts">
          <dt>Address</dt><dd>${esc(p.fullAddress)}</dd>
          ${p.neighborhood ? `<dt>Neighborhood</dt><dd>${esc(p.neighborhood)}</dd>` : ''}
          ${p.phone ? `<dt>Phone</dt><dd>${esc(p.phone)}</dd>` : ''}
          ${p.hoursText ? `<dt>Hours</dt><dd>${esc(p.hoursText)}</dd>` : ''}</dl>
          ${p.facts.length ? `<ul>${p.facts.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
          ${p.osm ? `<p class="muted">Data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). <a href="https://www.openstreetmap.org/${esc(p.osm)}" target="_blank" rel="noopener">Fix it on OpenStreetMap</a>.</p>` : ''}</div>` : ''}
        ${p.sources.length ? `<p class="muted">Sources: ${p.sources.map((u) => `<a href="${esc(u)}" target="_blank" rel="nofollow noopener">${esc(new URL(u).hostname.replace(/^www\./, ''))}</a>`).join(', ')}</p>` : ''}
        ${!p.claimed ? `<div class="box" id="claimbox"><h3>Is this yours?</h3><p class="muted">${p.submitted ? 'Someone submitted this site.' : 'We added this listing from public information.'} Claim it free to manage it${p.kind === 'place' ? ' and keep its details right' : ', edit it and count signups'}.</p>
          ${p.kind === 'place' && !p.hasWebsite ? '<p class="muted">Claiming places without a website is coming soon.</p>' : '<div class="row"><button class="btn" type="button" id="claim">Claim this listing</button><button class="btn ghost" type="button" id="unlist">Remove it</button></div>'}</div>` : ''}
        ${place ? `<div class="box" id="findus"><h3>Find us on Comuna</h3><p class="muted">Own or work at ${esc(p.name)}? Put this link or QR code on your door, menu or receipts. People who arrive through it count toward your rank, within the same limits as everyone else.</p>
          <div class="row"><button class="btn" type="button" id="getfind">Get the link and QR code</button></div></div>` : ''}
        <p class="muted">${place ? '' : esc(p.category)}${p.forSale ? ' · Listed for sale, open to offers' : ''}${p.isDemo ? ' · Demo listing' : ''}</p>
      </div>
      <div>
        <div class="box"><h3>Genuine points, last 30 days</h3>
          <div class="bars">${sig.map((k) => `<div><span>${esc(CFG.labels[k])}</span><i style="width:${((b.bySignal?.[k] || 0) / max * 100).toFixed(1)}%"></i><em>${Math.round(b.bySignal?.[k] || 0)}</em></div>`).join('')}</div>
          ${place && p.activity ? `<h3 style="margin-top:16px">Recorded in the last 30 days</h3><table class="counts">${sig.map((k) => `<tr><td>${esc(CFG.labels[k])}</td><td>${p.activity.counts[k] || 0}</td></tr>`).join('')}<tr><td>Unique visitors</td><td>${p.activity.visitors || 0}</td></tr></table>` : ''}
          ${b.held ? `<p class="muted">${b.held} recent actions are on hold for review after an unusual spike.</p>` : ''}
          <p class="muted">Points are weighted by how genuine each person looks and halve every 7 days. Scores update hourly. <a href="/methodology">How the ranking works</a></p></div>
        <div id="makerbox"></div>
      </div>
    </div>`;

  // The picture comes from the app's own site. When it is gone or blocked, draw one instead.
  const shot = app.querySelector('img.shot');
  if (shot) shot.onerror = () => { if (place) shot.remove(); else shot.outerHTML = coverSvg(p); };

  const vote = async (type, btn) => {
    arrive();
    if (!ME.user) { if (CFG.signIn) return signIn(location.pathname + location.search); return toast('Sign-in is not set up yet'); }
    if (!(await ensureHuman())) return;
    const on = btn.getAttribute('aria-pressed') !== 'true';
    try {
      await api(`/api/vote/${slug}`, { method: 'POST', body: { type, on, via } });
      if (on) ga?.event(type, { app: slug });
      btn.setAttribute('aria-pressed', on);
      btn.textContent = type === 'save' ? (on ? 'Saved' : 'Save') : (on ? 'Upvoted' : 'Upvote');
      toast(on ? 'Counted. The grid updates every hour.' : 'Removed');
    } catch (e) { toast(e.message); }
  };
  $('#up').onclick = () => vote('upvote', $('#up'));
  $('#sv').onclick = () => vote('save', $('#sv'));
  const vis = $('#visit');
  if (vis) vis.onclick = arrive;
  app.querySelectorAll('[data-act]').forEach((a) => a.addEventListener('click', () => {
    arrive();
    fetch(`/api/act/${slug}`, { method: 'POST', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: a.dataset.act, via }) }).catch(() => {});
  }));
  const gf = $('#getfind');
  if (gf) gf.onclick = async () => {
    const f = await api(`/api/findus/${slug}`, { method: 'POST', body: {} });
    $('#findus').innerHTML = `<h3>Find us on Comuna</h3>
      <div class="row"><input type="text" readonly value="${esc(f.url)}" aria-label="Find-us link"><button class="btn" type="button" data-copy="${esc(f.url)}">Copy link</button></div>
      <p><img class="qr" src="${esc(f.qr)}" alt="QR code for ${esc(p.name)} on Comuna" width="180" height="180"></p>
      <div class="row"><a class="btn ghost" href="${esc(f.qr)}" download="${esc(slug)}-comuna-qr.svg">Download QR code</a></div>
      <p class="muted">Each new visitor through this link counts once. No single link or QR code can supply more than 40% of a listing's points.</p>`;
    bindCopy($('#findus'));
  };
  $('#sh').onclick = async () => {
    arrive();
    const s = await api(`/api/share/${slug}`, { method: 'POST', body: {} });
    $('#sharebox').innerHTML = shareBox(p, s);
    bindCopy($('#sharebox'));
  };
  // Claiming and removing need the same proof that the site is theirs.
  const claim = async (remove) => {
    if (!ME.user) return signIn(location.pathname);
    const done = async (c) => {
      if (c.removed) { toast('Removed from Comuna.'); return navigate('/'); }
      ME = await api('/api/me'); renderNav();
      history.replaceState({ mine: 'claimed' }, ''); await viewProfile(slug); scrollTo(0, 0);
    };
    try {
      const c = await api(`/api/claim/${slug}`, { method: 'POST', body: { remove } });
      if (c.ok) return done(c);
      $('#claimbox').innerHTML = `<h3>${remove ? 'Remove' : 'Claim'} ${esc(p.name)}</h3><p>To show the site is yours, add this tag inside the &lt;head&gt; of ${esc(c.url)}, publish, then press ${remove ? 'Remove' : 'Verify'}. You can delete the tag afterwards.</p>
        <pre>${esc(c.tag)}</pre><div class="row"><button class="btn ghost" type="button" data-copy="${esc(c.tag)}">Copy tag</button><button class="btn" type="button" id="verify">${remove ? 'Remove from Comuna' : 'Verify'}</button></div><p class="muted" id="cmsg"></p>`;
      bindCopy($('#claimbox'));
      $('#verify').onclick = async () => {
        try { await done(await api(`/api/claim/${slug}/verify`, { method: 'POST', body: { remove } })); }
        catch (e) { $('#cmsg').textContent = e.message; }
      };
    } catch (e) { toast(e.message); }
  };
  if ($('#claim')) $('#claim').onclick = () => claim(false);
  if ($('#unlist')) $('#unlist').onclick = () => {
    if (!ME.user) return signIn(location.pathname);
    $('#claimbox').innerHTML = `<h3>Remove ${esc(p.name)}?</h3><p class="muted">It leaves the grid and we won't add it again. Its points are not kept.</p>
      <div class="row"><button class="btn" type="button" id="unyes">Yes, remove it</button><button class="btn ghost" type="button" id="unno">Keep it</button></div>`;
    $('#unyes').onclick = () => claim(true);
    $('#unno').onclick = () => viewProfile(slug);
  };
  if (p.isMaker) {
    const s = await api(`/api/share/${slug}`, { method: 'POST', body: {} });
    // Right after listing or claiming, the link and picture come first instead of in the maker's column.
    const mine = history.state?.mine;
    if (mine) { $('#yours').innerHTML = yoursBox(p, s, mine); bindCopy($('#yours')); }
    $('#makerbox').innerHTML = makerBox(p, s, !!mine);
    bindCopy($('#makerbox'));
    // The first press asks, the second removes.
    $('#takedown').onclick = async (e) => {
      if (!e.target.dataset.sure) { e.target.dataset.sure = '1'; e.target.textContent = 'Press again to remove it for good'; return; }
      try { await api(`/api/project/${slug}`, { method: 'POST', body: { remove: true } }); toast('Removed from Comuna.'); ME = await api('/api/me'); renderNav(); navigate('/'); } catch (er) { toast(er.message); }
    };
    $('#edit').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try { await api(`/api/project/${slug}`, { method: 'POST', body: { name: f.get('name'), tagline: f.get('tagline'), category: f.get('category'), forSale: f.get('forSale') === 'on' } }); toast('Saved'); } catch (er) { toast(er.message); }
    };
  }
}

const pictureHtml = (p) => `<img class="pic" src="${esc(p.picture)}" alt="${esc(p.name)} on Comuna" width="1200" height="630" loading="lazy">
      <div class="row"><a class="btn" href="${esc(p.picture)}" download="${esc(p.slug)}-comuna.png">Download picture</a></div>`;

function linkHtml(p, s) {
  const text = encodeURIComponent(`${p.name}: ${p.tagline || ''}`);
  const u = encodeURIComponent(s.url);
  return `<div class="row"><input type="text" readonly value="${esc(s.url)}" aria-label="Share link"><button class="btn" type="button" data-copy="${esc(s.url)}">Copy link</button></div>
    <div class="row">${navigator.share ? `<button class="btn" type="button" data-share="${esc(s.url)}" data-title="${esc(p.name)}">Share</button>` : ''}<a class="btn ghost" href="https://twitter.com/intent/tweet?text=${text}&url=${u}" target="_blank" rel="noopener">Post on X</a>
      <a class="btn ghost" href="https://www.linkedin.com/sharing/share-offsite/?url=${u}" target="_blank" rel="noopener">LinkedIn</a>
      <a class="btn ghost" href="https://www.reddit.com/submit?url=${u}&title=${text}" target="_blank" rel="noopener">Reddit</a></div>
    <p class="muted">${s.isMaker ? 'New visitors who arrive through your link and stick around count double.' : 'People who arrive through links you share count extra for this project.'}</p>`;
}

function yoursBox(p, s, mine) {
  return `<div class="box yours"><h2>${mine === 'claimed' ? `${esc(p.name)} is yours now` : `${esc(p.name)} is on the grid`}</h2>
    <p>Share your tile. It grows when real people visit, save and come back.</p>
    ${linkHtml(p, s)}
    ${p.picture ? `<p class="muted">This picture shows up by itself when you share the link.</p>${pictureHtml(p)}` : ''}</div>`;
}

// shown: the link and picture are already on the page.
function shareBox(p, s, shown) {
  return `${shown ? '' : `<div class="box"><h3>${s.isMaker ? 'Your share link' : 'Share it'}</h3>${linkHtml(p, s)}</div>`}
    ${p.picture ? `${shown ? '' : `<div class="box"><h3>Share picture</h3><p class="muted">Ready to post. It also shows up by itself when you share the link.</p>
      ${pictureHtml(p)}</div>`}
    <div class="box"><h3>Badge for your website</h3><p class="muted">Is this your app? Add the badge if you like. It's optional and doesn't change your rank.</p>
      <p><img src="${esc(p.badge.image)}" alt="Find us on Comuna" width="150" height="50" loading="lazy"></p>
      <textarea readonly aria-label="Badge code">${esc(p.badge.code)}</textarea><div class="row"><button class="btn" type="button" data-copy="${esc(p.badge.code)}">Copy badge code</button></div></div>` : ''}`;
}

function makerBox(p, s, shown) {
  const hook = `curl -X POST ${location.origin}/api/hook/${p.slug} \\\n  -H "X-Heatgrid-Secret: ${p.webhookSecret}" \\\n  -H "content-type: application/json" \\\n  -d '{"id":"<your user id>"}'`;
  return `${shareBox(p, s, shown)}
    <div class="box"><h3>Count confirmed signups</h3><p class="muted">Call this from your backend when someone who came from Comuna signs up or buys. Each one adds 8 points.</p>
      <pre>${esc(hook)}</pre><div class="row"><button class="btn" type="button" data-copy="${esc(hook)}">Copy</button></div></div>
    <form class="box" id="edit"><h3>Edit listing</h3>
      <label for="e-name">Name</label><input type="text" id="e-name" name="name" value="${esc(p.name)}">
      <label for="e-tag">Tagline</label><input type="text" id="e-tag" name="tagline" maxlength="140" value="${esc(p.tagline || '')}">
      <label for="e-cat">Category</label><select id="e-cat" name="category">${CFG.categories.map((c) => `<option ${c === p.category ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <label><input type="checkbox" name="forSale" ${p.forSale ? 'checked' : ''}> Open to offers to buy this project</label>
      <div class="row"><button class="btn" type="submit">Save changes</button></div><p class="muted"><button class="btn ghost" type="button" id="takedown">Remove from Comuna</button></p></form>`;
}

function bindCopy(root) {
  root.querySelectorAll('[data-copy]').forEach((b) => b.onclick = async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); toast('Copied'); } catch { toast('Copy blocked, select the text instead'); }
  });
  root.querySelectorAll('[data-share]').forEach((b) => b.onclick = () => navigator.share({ title: b.dataset.title, url: b.dataset.share }).catch(() => {}));
}

async function viewMe() {
  if (!ME.user) { app.innerHTML = `<div class="empty" style="margin-top:24px"><h2>Sign in to see your projects</h2>${CFG.signIn ? `<button class="btn" id="si2" type="button">${signInLabel()}</button>` : ''}</div>`; const s = $('#si2'); if (s) s.onclick = () => signIn('/me'); return; }
  document.title = 'My apps · Comuna';
  app.innerHTML = `<section class="hero"><h1>My apps</h1><p>Share each app's link to grow its tile. Open an app to get its picture, badge and signup webhook.</p></section>
    ${ME.projects.length ? `<div class="lane">${ME.projects.map((p) => (p.status === 'live' ? bar(p) : `<div class="box"><h3>${esc(p.name)}</h3><p class="muted">${p.status === 'pending' ? 'Waiting for a quick look before it goes live.' : 'Not on the grid.'}</p></div>`)).join('')}</div>` : '<div class="empty"><h2>No apps yet</h2><button class="btn em" type="button" data-add>List your app free</button></div>'}`;
  app.querySelectorAll('[data-add]').forEach((b) => b.onclick = openSubmit);
}

async function viewAdmin() {
  if (!ME.user?.isAdmin) { app.innerHTML = '<p>Admins only.</p>'; return; }
  const d = await api('/api/admin/overview');
  app.innerHTML = `<section class="hero"><h1>Admin</h1><p><a href="/admin/activity" data-nav>See activity</a></p></section>
    <h2 class="sec">Waiting for approval <small>${d.pending.length}</small></h2>
    ${d.pending.map((p) => `<div class="box"><h3>${esc(p.name)}</h3>
      <p><a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer nofollow">${esc(p.host)}</a></p>
      ${p.tagline ? `<p>${esc(p.tagline)}</p>` : ''}<p class="muted">Why it's waiting: ${esc(p.reason || 'not checked')}</p>
      <div class="row"><button class="btn em" type="button" data-p="${esc(p.slug)}" data-s="live">Approve</button><button class="btn ghost" type="button" data-p="${esc(p.slug)}" data-s="rejected">Reject</button></div></div>`).join('') || '<p class="muted">Nothing is waiting.</p>'}
    <h2 class="sec">App finder</h2>
    <div class="box"><p>Looks for small AI-built apps on GitHub, one step an hour, and checks up to ${d.finder.perDay} a day.</p>
      <label for="f-mode">Setting</label><select id="f-mode">${[['off', 'Off'], ['review', 'On, and I approve each app'], ['on', 'On, and apps that pass the AI check go live']].map(([k, t]) => `<option value="${k}"${d.finder.mode === k ? ' selected' : ''}>${t}</option>`).join('')}</select>
      <p class="muted">${d.finder.queue} found and not checked yet.</p>
      ${d.finder.finds.length ? `<table><tr><th>Site</th><th>Result</th><th>Why</th></tr>${d.finder.finds.map((x) => `<tr><td><a href="https://github.com/${esc(x.repo)}" target="_blank" rel="noopener noreferrer nofollow">${esc(x.host)}</a></td><td>${esc(x.status)}</td><td>${esc(x.reason || '')}</td></tr>`).join('')}</table>` : ''}</div>
    <form class="box" id="fix"><h3>Fix a listing</h3>
      <label for="x-q">App address on Comuna, or its website</label><div class="row"><input type="text" id="x-q" placeholder="chromapick or example.com"><button class="btn ghost" type="button" id="x-load">Load</button></div>
      <div id="x-form"></div></form>
    <h2 class="sec">Held after a spike</h2>
    ${d.held.length ? `<table><tr><th>Project</th><th>Type</th><th>Count</th><th></th></tr>${d.held.map((h) => `<tr><td><a href="/p/${esc(h.slug)}" data-nav>${esc(h.name)}</a></td><td>${esc(h.type)}</td><td>${h.n}</td><td><button class="btn" data-h="${esc(h.slug)}" data-a="approve">Count them</button> <button class="btn ghost" data-h="${esc(h.slug)}" data-a="reject">Reject</button></td></tr>`).join('')}</table>` : '<p class="muted">Nothing on hold.</p>'}
    <h2 class="sec">Latest listings</h2>
    <table><tr><th>Project</th><th>Site</th><th>GPI</th><th>Status</th><th></th></tr>${d.latest.map((p) => `<tr><td><a href="/p/${esc(p.slug)}" data-nav>${esc(p.name)}</a></td><td>${esc(p.host)}</td><td>${p.gpi}</td><td>${esc(p.status)}</td><td>${p.status === 'withdrawn' ? '' : `<button class="btn ghost" data-p="${esc(p.slug)}" data-s="${p.status === 'live' ? 'hidden' : 'live'}">${p.status === 'live' ? 'Hide' : 'Show'}</button>`} <button class="btn ghost" type="button" data-fix="${esc(p.slug)}">Edit</button></td></tr>`).join('')}</table>
    <form class="box" id="osm"><h3>Import places from OpenStreetMap</h3><p class="muted">Adds or updates every matching place inside the city boundary. Facts come only from OpenStreetMap tags.</p>
      <label for="o-city">City</label><select id="o-city" name="city">${Object.entries(CFG.cities).map(([k, c]) => `<option value="${esc(k)}">${esc(c.name)}</option>`).join('')}</select>
      <label for="o-cat">Category</label><select id="o-cat" name="category"><option value="*">All categories</option>${Object.entries(CFG.cats).map(([k, c]) => `<option value="${esc(k)}">${esc(c.name)}</option>`).join('')}</select>
      <div class="row"><button class="btn" type="submit">Import</button></div><pre id="osmout" hidden></pre></form>
    <div class="box"><h3>Neighborhoods</h3><p class="muted">Tags each place with the nearest OpenStreetMap neighborhood within 1.5 km, where it has none.</p>
      <div class="row"><button class="btn" type="button" id="areas">Load neighborhoods for Daytona Beach</button></div><pre id="areasout" hidden></pre></div>
    <form class="box" id="imps"><h3>Preload sites</h3><p class="muted">One public URL per line (up to 25 at a time). They're listed as unclaimed, with no engagement, until the owner claims them.</p>
      <textarea name="urls" aria-label="URLs" placeholder="https://example.com"></textarea>
      <label for="i-niche">Niche (optional)</label><input type="text" id="i-niche" name="niche" placeholder="leave empty for the main grid">
      <div class="row"><button class="btn" type="submit">Import sites</button></div><pre id="impsout" hidden></pre></form>
    <form class="box" id="impp"><h3>Preload places</h3><p class="muted">JSON array of places: name, address, locality, region, postal_code, country, phone, website, tagline, category, facts[], sources[]. Facts must come from the listed public sources.</p>
      <textarea name="places" aria-label="Places JSON" style="min-height:160px"></textarea>
      <label for="p-niche">Niche</label><input type="text" id="p-niche" name="niche" required>
      <div class="row"><button class="btn" type="submit">Import places</button></div><pre id="imppout" hidden></pre></form>
    <form class="box" id="niche"><h3>Add a niche</h3><p class="muted">A niche gets its own grid at /n/slug, or at slug.yourdomain once a domain is set.</p>
      <label for="n-slug">Slug</label><input type="text" id="n-slug" name="slug" placeholder="games" pattern="[a-z0-9-]{2,30}" required>
      <label for="n-name">Name</label><input type="text" id="n-name" name="name" placeholder="AI games" required>
      <label for="n-desc">Short description</label><input type="text" id="n-desc" name="description">
      <label for="n-intro">Intro paragraph (factual, shown to search engines and AI assistants)</label><textarea id="n-intro" name="intro" style="font-family:inherit;font-size:16px"></textarea>
      <label for="n-kind">Kind</label><select id="n-kind" name="kind"><option value="apps">Apps and websites</option><option value="places">Local places</option></select>
      <div class="row"><button class="btn" type="submit">Add niche</button><button class="btn ghost" type="button" id="rescore">Rescore now</button></div></form>`;
  app.querySelectorAll('[data-h]').forEach((b) => b.onclick = async () => { await api('/api/admin/held', { method: 'POST', body: { slug: b.dataset.h, action: b.dataset.a } }); viewAdmin(); });
  app.querySelectorAll('[data-p]').forEach((b) => b.onclick = async () => { await api('/api/admin/project', { method: 'POST', body: { slug: b.dataset.p, status: b.dataset.s } }); ME = await api('/api/me'); renderNav(); viewAdmin(); });
  $('#f-mode').onchange = async (e) => { try { await api('/api/admin/finder', { method: 'POST', body: { mode: e.target.value } }); toast('Saved'); } catch (er) { toast(er.message); viewAdmin(); } };
  const loadFix = async (q) => {
    let p; try { p = await api(`/api/admin/listing?q=${encodeURIComponent(q)}`); } catch (er) { toast(er.message); return; }
    $('#x-form').innerHTML = `<label for="x-name">Name</label><input type="text" id="x-name" maxlength="60" value="${esc(p.name)}">
      <label for="x-tag">Short description (up to 140 letters)</label><input type="text" id="x-tag" maxlength="140" value="${esc(p.tagline)}">
      <label for="x-desc">Longer description</label><textarea id="x-desc" maxlength="600" style="font-family:inherit;font-size:16px">${esc(p.description)}</textarea>
      <label for="x-cat">Category</label><select id="x-cat">${CFG.categories.map((c) => `<option${c === p.category ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>
      <label for="x-slug">Page address: /p/</label><input type="text" id="x-slug" maxlength="40" value="${esc(p.slug)}"><p class="muted">The old address keeps working.</p>
      <div class="row"><button class="btn" type="submit">Save</button></div>`;
    $('#fix').dataset.slug = p.slug;
    $('#fix').scrollIntoView({ block: 'start' });
  };
  $('#x-load').onclick = () => loadFix($('#x-q').value);
  app.querySelectorAll('[data-fix]').forEach((b) => b.onclick = () => loadFix(b.dataset.fix));
  $('#fix').onsubmit = async (e) => {
    e.preventDefault();
    if (!$('#x-name')) return loadFix($('#x-q').value);
    try {
      await api('/api/admin/edit', { method: 'POST', body: { slug: $('#fix').dataset.slug, name: $('#x-name').value, tagline: $('#x-tag').value, description: $('#x-desc').value, category: $('#x-cat').value, newSlug: $('#x-slug').value } });
      toast('Saved'); viewAdmin();
    } catch (er) { toast(er.message); }
  };
  $('#niche').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); await api('/api/admin/niche', { method: 'POST', body: Object.fromEntries(f) }); CFG = await api('/api/config'); toast('Niche added'); };
  $('#imps').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const o = $('#impsout'); o.hidden = false; o.textContent = 'Importing…';
    try { const r = await api('/api/admin/import-sites', { method: 'POST', body: { urls: f.get('urls'), niche: f.get('niche') || null } }); o.textContent = JSON.stringify(r.results, null, 2); } catch (er) { o.textContent = er.message; } };
  $('#impp').onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target); const o = $('#imppout'); o.hidden = false;
    let places; try { places = JSON.parse(f.get('places')); } catch { o.textContent = 'That is not valid JSON'; return; }
    o.textContent = 'Importing…';
    try { const r = await api('/api/admin/import-places', { method: 'POST', body: { places, niche: f.get('niche') } }); o.textContent = JSON.stringify(r.results, null, 2); } catch (er) { o.textContent = er.message; } };
  $('#osm').onsubmit = async (e) => {
    e.preventDefault(); const f = new FormData(e.target); const o = $('#osmout'); o.hidden = false; o.textContent = 'Asking OpenStreetMap…';
    const cats = f.get('category') === '*' ? Object.keys(CFG.cats) : [f.get('category')];
    const lines = [];
    for (const category of cats) {
      try {
        // Ask OpenStreetMap from this browser (Overpass often refuses cloud servers), then send the results.
        const { query } = await api('/api/admin/import-osm', { method: 'POST', body: { city: f.get('city'), category, queryOnly: true } });
        const ov = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: query }) }).then((x) => x.json());
        const r = await api('/api/admin/import-osm', { method: 'POST', body: { city: f.get('city'), category, elements: ov.elements || [] } }); lines.push(`${category}: found ${r.found}, added ${r.added}, updated ${r.updated} (${r.source}) → ${r.path}`); }
      catch (er) { lines.push(`${category}: ${er.message}`); }
      o.textContent = lines.join('\n');
    }
    CFG = await api('/api/config');
  };
  $('#areas').onclick = async () => {
    const o = $('#areasout'); o.hidden = false; o.textContent = 'Asking OpenStreetMap…';
    try {
      const q = '[out:json][timeout:25];node["place"~"^(neighbourhood|suburb|quarter)$"](29.10,-81.15,29.30,-80.95);out body 200;';
      const ov = await fetch('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: q }) }).then((x) => x.json());
      const r = await api('/api/admin/import-areas', { method: 'POST', body: { city: 'daytona-beach', elements: ov.elements || [] } });
      o.textContent = JSON.stringify(r);
    } catch (er) { o.textContent = er.message; }
  };
  $('#rescore').onclick = async () => { await api('/api/admin/rescore', { method: 'POST', body: {} }); toast('Rescored'); };
}


function viewAbout() {
  document.title = 'How the Genuine Popularity Index works · Comuna';
  app.innerHTML = `<article class="prose"><h1>How the Genuine Popularity Index works</h1>
    <h2>Who Comuna is for</h2><p>Comuna is the home for indie apps built with AI: apps made by one person or a small team, with AI doing some or all of the coding. While the grid is young, it also shows some well-known AI tools that we added from public information. Being listed doesn't mean those were made with AI.</p>
    <h2>How the score works</h2>
    <p>Every project gets a score each hour: <strong>GPI = 100 × log10(1 + genuine points)</strong>. Rank decides tile size, and size is never for sale.</p>
    <h2>What earns points</h2>
    <table><tr><th>Action</th><th>Points</th></tr><tr><td>Click through to the maker's site</td><td>1</td></tr><tr><td>New visitor through the maker's share link</td><td>2</td></tr>
    <tr><td>New visitor through a link someone else shared</td><td>3</td></tr><tr><td>Upvote</td><td>3</td></tr><tr><td>Return visit on another day</td><td>3</td></tr><tr><td>Save</td><td>4</td></tr><tr><td>Confirmed signup or purchase</td><td>8</td></tr></table>
    <h2>What makes points count</h2>
    <p>Each action is multiplied by how genuine the person looks: how long their account has existed and how widely they engage, whether they passed a human check, and whether they are independent of the maker. The maker's own visits count zero. Groups of new accounts voting together from the same network share one vote.</p>
    <h2>Limits</h2>
    <p>One person adds at most 8 points to a project. No single source can supply more than 40% of a project's points. Sudden spikes from new accounts are held for review. Every point halves after 7 days and is gone after 30, so the grid shows what is popular now.</p>
    <h2>Tile sizes and colors</h2><p>A tile's color is its category and its two letters are its symbol. Neither affects rank. Top 1% get a hero tile, the next 4% large, the next 10% medium, the next 20% wide, and everyone else a pixel. New listings spend their first 72 hours in the launch lane.</p></article>`;
}

// ---------- submit ----------
const needsSignIn = () => !ME.user;
// Messages inside the popup: a toast would sit behind it.
function subNote(text, bad = false) {
  $('#subnote').textContent = text;
  $('#subnote').classList.toggle('bad', bad);
}
function openSubmit() {
  const dlg = $('#submit');
  $('#url').value = '';
  const both = needsSignIn() && choice();
  $('#go').textContent = both ? 'Continue with GitHub' : needsSignIn() ? `${signInLabel()} to list it` : 'List it free';
  $('#go-google')?.remove();
  if (both) $('#go').insertAdjacentHTML('beforebegin', '<button class="btn" id="go-google" type="submit" value="google">Continue with Google</button>');
  subNote(needsSignIn()
    ? `You need ${both ? 'an account' : `a free ${CFG.signInGoogle ? 'Google' : 'GitHub'} account`} to list an app. Enter your address, sign in, and we check it as soon as you are back.`
    : "That's all we need. We read your page and check it automatically. Most sites go live right away.");
  dlg.showModal();
  $('#url').focus();
}
$('#subf').onsubmit = async (e) => {
  e.preventDefault();
  const url = $('#url').value.trim();
  if (needsSignIn()) {
    if (!CFG.signIn) return subNote('Sign-in is not set up yet', true);
    sessionStorage.setItem('hg_pending_url', url);
    return signIn('/?submit=1', choice() ? e.submitter?.value || 'github' : '');
  }
  if (!(await ensureHuman())) return subNote(humanWhy || 'The human check did not finish, so nothing was listed. Please try again.', true);
  const go = $('#go');
  go.disabled = true;
  go.textContent = 'Checking…';
  subNote('Reading and checking your site. This can take up to half a minute.');
  try {
    const r = await api('/api/submit', { method: 'POST', body: { url, niche: location.pathname.startsWith('/n/') ? location.pathname.split('/')[2] : undefined } });
    $('#submit').close();
    ga?.event('app_submit', { result: r.pending ? 'waiting' : 'listed' });
    if (r.pending) { ME = await api('/api/me'); renderNav(); return toast(`Thanks! ${r.name} needs a quick look from us before it goes live.`); }
    ME = await api('/api/me');
    renderNav();
    navigate(`/p/${r.slug}`, { mine: 'listed' });
  } catch (er) {
    subNote(er.message, true);
    if (er.data?.slug) $('#subnote').innerHTML = `${esc(er.message)}. <a href="/p/${esc(er.data.slug)}" data-nav>See its listing</a>`;
  } finally { go.disabled = false; go.textContent = 'List it free'; }
};
document.querySelectorAll('[data-close]').forEach((b) => b.onclick = () => b.closest('dialog').close());

// ---------- router ----------
function navigate(to, state = null) { history.pushState(state, '', to); route(); reloadIfOld(); }

// Pages change without a reload, so a tab left open would keep old code and styles after an update.
// Compare the files this tab started with to the live ones, and reload once when they differ.
// These are static files, so checking never runs the Worker.
const FILES = ['/style.css', '/app.js', '/look.js'];
const readFiles = async (cache) => (await Promise.all(FILES.map(async (f) => {
  const r = await fetch(f, { cache });
  if (!r.ok) throw new Error(f);
  return r.text();
}))).join('');
const loaded = readFiles('force-cache').catch(() => null);
let lastCheck = Date.now();
async function reloadIfOld() {
  if (Date.now() - lastCheck < 60000) return;
  lastCheck = Date.now();
  try {
    const before = await loaded;
    if (before === null || before === await readFiles('no-cache')) return;
    const typing = document.querySelector('dialog[open]') || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
    if (typing || Date.now() - (+sessionStorage.getItem('hg_reloaded') || 0) < 300000) return;
    sessionStorage.setItem('hg_reloaded', Date.now());
    location.reload();
  } catch { /* offline: try again later */ }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadIfOld(); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-nav]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
  e.preventDefault();
  if (document.querySelector('dialog[open]')) document.querySelector('dialog[open]').close();
  navigate(a.getAttribute('href'));
});
window.addEventListener('popstate', route);

let ga = null; // Google Analytics, once ga.js has loaded
let firstRoute = true;
async function route() {
  const p = location.pathname;
  const initial = firstRoute;
  firstRoute = false;
  window.scrollTo(0, 0);
  hideCard();
  setMenu(false);
  markTab();
  try {
    let m;
    const seg = p.split('/').filter(Boolean);
    const isCity = seg[0] && CFG.cities[seg[0]];
    // Server-rendered pages: keep the server's content; reload when reached in-app.
    if (p === '/methodology' || p === '/privacy' || (isCity && seg.length === 1)) { if (!initial) { ga = null; location.reload(); } return; }
    if (p === '/about') { viewAbout(); return; }
    if (isCity && seg.length === 3) await viewProfile(seg[2]);
    else if (isCity && seg.length === 2) await viewCategory(seg[0], seg[1]);
    else if ((m = p.match(/^\/p\/([a-z0-9-]+)/))) await viewProfile(m[1]);
    else if ((m = p.match(/^\/n\/([a-z0-9-]+)/))) await viewGrid(m[1]);
    else if (p === '/trending') await viewTrending();
    else if (p === '/new') await viewNew();
    else if (p === '/saved') await viewSaved();
    else if (p === '/me') await viewMe();
    else if (p === '/admin') await viewAdmin();
    else if (p === '/admin/activity') {
      if (!ME.user?.isAdmin) { app.innerHTML = '<p>Admins only.</p>'; return; }
      await (await import('./activity.js')).viewActivity(app, api);
    }
    else await viewGrid(CFG.hostNiche);
  } catch (e) {
    app.innerHTML = `<p>Something went wrong: ${esc(e.message)}</p>`;
  } finally { ga?.page(); }
}

(async () => {
  [CFG, ME] = await Promise.all([BOOT.config || api('/api/config'), BOOT.me || api('/api/me')]);
  humanOk = !!CFG.human;
  renderNav();
  await route();
  // Admins aren't counted, so their own visits don't blur the numbers.
  if (CFG.analytics && !ME.user?.isAdmin) import('./ga.js').then((m) => { ga = m.start(CFG.analytics); ga.page(); }).catch(() => {});
  const params = new URLSearchParams(location.search);
  if (params.get('submit') === '1' && ME.user) {
    openSubmit();
    history.replaceState(null, '', '/');
    // They already pressed the button before signing in, so carry on from there.
    const pending = sessionStorage.getItem('hg_pending_url');
    sessionStorage.removeItem('hg_pending_url');
    if (pending) { $('#url').value = pending; $('#subf').requestSubmit(); }
  }
})();
