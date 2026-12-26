import { betterAddress } from './address.js';
import { score, trend, pickGems, TREND_DAYS, assignTiers, isSpike, isNewAccount, LABELS, TIERS, SIGNALS, DAY, WINDOW_DAYS } from './gpi.js';
import { visitorPoints } from './visitors.js';
import { readSiteMeta, guessCategory, normalizeUrl, shorten } from './meta.js';
import {
  projectHtml, projectHead, listHtml, listHead, sitemap, robots, llmsTxt, placeAddress, hasWebsite, directionsUrl,
  cityHtml, cityHead, homeHtml, homeHead, methodologyHtml, privacyHtml, rankReason, placeSummary, leaders, activityOf,
} from './seo.js';
import { reviewSite, CATEGORIES } from './review.js';
import { finderStep, finderMode, setFinderMode, MODES, DAILY_FINDS } from './finder.js';
import { asksFirst } from './consent.js';
import { activity, RANGES } from './activity.js';
import { CITIES, CATS, nicheSlug, placePath, overpassQuery, placeFromOsm, samePlace, hoursText } from './local.js';
import { picture, readParts } from './picture.js';
import { safeNext, isAdminUser, googleAuthUrl, readGoogleToken } from './signin.js';
import { badgePath, pickSymbol, symbolOptions } from '../public/look.js';
import pictureParts from '../gen/picture.bin';
import qrcode from 'qrcode-generator';

const COLORS = ['#00a86b', '#e8336d', '#1d5c4a', '#3a3a3a', '#008f5b', '#c2185b', '#0f3d2e', '#2e7d5b'];
const SYSTEM_USER = 0;
// The local pilot (city/category pages) is switched off; its code and archived data stay.
const LOCAL = false;
const mapsUrl = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.name} ${placeAddress(p)}`)}`;
const jarr = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
// New sites accepted per day across everyone. Each one costs a page fetch, an AI check and a rescore.
const DAILY_SUBMISSIONS = 100;
const FRESH_MS = 72 * 3600000;
// Cloudflare's public test keys: always pass. Replace with real keys via secrets/vars.
const TS_TEST_SITE = '1x00000000000000000000AA';
const TS_TEST_SECRET = '1x0000000000000000000000000000000AA';

// ---------- helpers ----------
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
const err = (status, message) => json({ error: message }, status);
const now = () => Date.now();
const dayOf = (t) => Math.floor(t / DAY);
const rand = (n = 16) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function cookies(req) {
  const out = {};
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
const setCookie = (name, value, maxAge) =>
  `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

async function sha256(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function secret(env) {
  if (env._secret) return env._secret;
  let row = await env.DB.prepare('SELECT value FROM config WHERE key = ?').bind('secret').first();
  if (!row) {
    await env.DB.prepare('INSERT OR IGNORE INTO config (key, value) VALUES (?, ?)').bind('secret', rand(32)).run();
    row = await env.DB.prepare('SELECT value FROM config WHERE key = ?').bind('secret').first();
  }
  return (env._secret = row.value);
}
const sign = async (env, v) => (await sha256((await secret(env)) + '|' + v)).slice(0, 32);

function slugify(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'project';
}
function colorFor(host) {
  let h = 0;
  for (const c of host) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

function nicheFromHost(env, host) {
  const root = env.ROOT_DOMAIN;
  if (!root || !host.endsWith('.' + root)) return null;
  const sub = host.slice(0, -(root.length + 1));
  return sub && sub !== 'www' && !sub.includes('.') ? sub : null;
}

// ---------- request context ----------
async function context(req, env) {
  const c = cookies(req);
  const ctx = { req, env, url: new URL(req.url), setCookies: [], user: null };
  ctx.visitorId = c.hg_v && /^[a-f0-9]{32}$/.test(c.hg_v) ? c.hg_v : null;
  if (!ctx.visitorId) {
    ctx.visitorId = rand(16);
    ctx.setCookies.push(setCookie('hg_v', ctx.visitorId, 400 * 86400));
  }
  ctx.human = !!c.hg_h && c.hg_h === (await sign(env, 'human|' + ctx.visitorId));
  const ip = req.headers.get('cf-connecting-ip') || '0.0.0.0';
  ctx.ipHash = (await sign(env, 'ip|' + ip)).slice(0, 20);
  ctx.ip = ip;
  ctx.asn = req.cf?.asn || 0;
  if (c.hg_s) {
    const row = await env.DB.prepare(
      'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
    ).bind(await sha256(c.hg_s), now()).first();
    if (row) {
      ctx.user = row;
      if (isAdminUser(row, env)) ctx.user.is_admin = 1;
    }
  }
  ctx.niche = nicheFromHost(env, ctx.url.hostname);
  return ctx;
}

function finish(ctx, res) {
  if (!ctx.setCookies.length) return res;
  const r = new Response(res.body, res);
  for (const c of ctx.setCookies) r.headers.append('set-cookie', c);
  return r;
}

// Keeps the answers every visitor shares in memory, so a busy page costs few database reads.
const memory = new Map();
async function memo(key, load, ms = 60000) {
  const hit = memory.get(key);
  if (hit && hit.until > now()) return hit.value;
  let value;
  try { value = await load(); } catch (e) {
    if (hit) return hit.value; // the database is out of reach or past its daily limit: an older copy beats an error
    throw e;
  }
  if (memory.size > 200) memory.clear();
  memory.set(key, { value, until: now() + ms });
  return value;
}
// The grid as the last rescore left it: one database row, read at most once a minute.
const readGrid = (env, niche) => memo(`grid|${niche}`, async () => {
  const read = async () => (await env.DB.prepare('SELECT json FROM snapshots WHERE niche = ?').bind(niche).first())?.json;
  let text = await read();
  // Only a real grid is worth a rescore; made-up names must not trigger one.
  if (!text && (niche === '_all' || await nicheOf(env, niche))) {
    await rebuild(env);
    text = await read();
  }
  text ||= JSON.stringify({ niche, grid: [], fresh: [], updatedAt: 0 });
  const { grid, ranked = grid.length, updatedAt } = JSON.parse(text);
  return { text, ranked, updatedAt };
});
// How many apps the rank is out of. Right after a rescore the grid in memory can be a minute older than the app's own rank, hence the max.
const rankedCount = async (env, p, niche) => Math.max((await readGrid(env, niche || '_all')).ranked, p.rank || 0);

// Per-address limits, checked before any database work. The numbers are in wrangler.jsonc.
async function tooMany(req, env, path) {
  const limiter = req.method === 'GET' || req.method === 'HEAD' ? env.LIMIT_READS : path === '/api/submit' ? env.LIMIT_SUBMITS : env.LIMIT_WRITES;
  if (!limiter) return false;
  return !(await limiter.limit({ key: req.headers.get('cf-connecting-ip') || 'unknown' })).success;
}

async function readBody(req) {
  try { return await req.json(); } catch { return {}; }
}

async function projectBySlug(env, slug) {
  return env.DB.prepare("SELECT * FROM projects WHERE slug = ? AND status = 'live'").bind(slug).first();
}

// Remember the maker's devices and networks so their own traffic counts zero.
async function markMaker(ctx) {
  if (!ctx.user) return;
  const owns = await ctx.env.DB.prepare('SELECT 1 FROM projects WHERE maker_id = ? LIMIT 1').bind(ctx.user.id).first();
  if (!owns) return;
  await ctx.env.DB.batch([
    ctx.env.DB.prepare('INSERT OR IGNORE INTO maker_marks VALUES (?, ?, ?)').bind(ctx.user.id, 'visitor', ctx.visitorId),
    ctx.env.DB.prepare('INSERT OR IGNORE INTO maker_marks VALUES (?, ?, ?)').bind(ctx.user.id, 'ip', ctx.ipHash),
  ]);
}

const BOT_UA = /bot|crawl|spider|slurp|preview|fetch|monitor|headless|lighthouse|facebookexternalhit|embedly|curl|wget|python|go-http/i;
// Sites people submitted get 72 hours in the launch lane; preloaded ones don't.
const isFresh = (p, t = now()) => (p.claimed !== 0 || !!p.submitted) && t - p.created_at < FRESH_MS;
const isBot = (req) => BOT_UA.test(req.headers.get('user-agent') || '');

async function addEvent(ctx, p, type, extra = {}) {
  if (isBot(ctx.req)) return null;
  return ctx.env.DB.prepare(
    'INSERT INTO events (project_id, type, user_id, visitor_id, ip_hash, asn, source, human, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  ).bind(p.id, type, ctx.user?.id ?? null, ctx.visitorId, ctx.ipHash, ctx.asn, extra.source || 'direct', ctx.human ? 1 : 0, now()).run();
}

function refererSource(req, url) {
  const ref = req.headers.get('referer');
  if (!ref) return 'direct';
  try {
    const h = new URL(ref).hostname.replace(/^www\./, '');
    return h === url.hostname ? 'direct' : h;
  } catch { return 'direct'; }
}

const hasGithub = (env) => !!(env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET);
const hasGoogle = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

// ---------- API handlers ----------
async function configData(ctx) {
  const { env } = ctx;
  const niches = await memo('niches', async () => (await env.DB.prepare('SELECT slug, name, description, kind, intro, city, category FROM niches ORDER BY name').all()).results);
  return {
    turnstileSiteKey: env.TURNSTILE_SITE_KEY || TS_TEST_SITE,
    signInGithub: hasGithub(env),
    signInGoogle: hasGoogle(env),
    signIn: hasGithub(env) || hasGoogle(env) || env.DEV_LOGIN === '1',
    devLogin: env.DEV_LOGIN === '1',
    categories: CATEGORIES,
    tiers: TIERS,
    trendDays: TREND_DAYS,
    labels: LABELS,
    signals: SIGNALS,
    niches,
    cities: Object.fromEntries(Object.entries(LOCAL ? CITIES : {}).map(([k, c]) => [k, { name: c.name, state: c.state }])),
    cats: Object.fromEntries(Object.entries(CATS).map(([k, c]) => [k, { name: c.name, noun: c.noun }])),
    hostNiche: ctx.niche,
    rootDomain: env.ROOT_DOMAIN || null,
    human: ctx.human,
    // Google Analytics, and whether this visitor must agree before it loads.
    analytics: env.GA_ID ? { id: env.GA_ID, ask: asksFirst(ctx.req.cf?.country) } : null,
  };
}

// Only numbers, so the daily reminder can ask without signing in. `listed` is what people submitted and got listed in the last day.
async function apiWaiting({ env }) {
  return json(await memo('waiting', () => env.DB.prepare(
    `SELECT COALESCE(SUM(status = 'pending'), 0) waiting, COALESCE(SUM(status = 'live' AND maker_id != ?1 AND created_at > ?2), 0) listed
     FROM projects WHERE status = 'pending' OR created_at > ?2`
  ).bind(SYSTEM_USER, now() - DAY).first()));
}

async function apiGrid(ctx) {
  const { text } = await readGrid(ctx.env, ctx.url.searchParams.get('niche') || ctx.niche || '_all');
  return new Response(text, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=60' } });
}

// The data the page needs first, sent inside it. Every request counts toward the free daily limit, and asking separately took three more.
async function bootTag(ctx, { niche, project } = {}) {
  const [config, me, grid] = await Promise.all([configData(ctx), meData(ctx), niche && readGrid(ctx.env, niche)]);
  const parts = [`"config":${JSON.stringify(config)}`, `"me":${JSON.stringify(me)}`];
  if (grid) parts.push(`"grid":${grid.text}`);
  if (project) parts.push(`"project":${JSON.stringify(project)}`);
  return `<script type="application/json" id="boot">{${parts.join(',').replace(/</g, '\\u003c')}}</script>`;
}

function publicProject(p) {
  return {
    slug: p.slug, url: p.url, host: p.host, name: p.name, tagline: p.tagline, description: p.description,
    icon: p.icon, image: p.image, category: p.category, niche: p.niche, forSale: !!p.for_sale, color: p.color, symbol: p.symbol,
    gpi: p.gpi, rank: p.rank, tier: p.tier, createdAt: p.created_at, fresh: isFresh(p),
    isDemo: !!p.is_demo, breakdown: p.breakdown ? JSON.parse(p.breakdown) : null, scoredAt: p.scored_at,
    kind: p.kind || 'site', claimed: p.claimed !== 0, submitted: !!p.submitted, address: p.address, locality: p.locality, region: p.region,
    postalCode: p.postal_code, country: p.country, phone: p.phone, facts: jarr(p.facts), sources: jarr(p.sources),
    fullAddress: p.kind === 'place' ? placeAddress(p) : null, mapsUrl: p.kind === 'place' ? mapsUrl(p) : null,
    hasWebsite: hasWebsite(p), lat: p.lat, lon: p.lon, osm: p.osm, hours: p.hours, hoursText: hoursText(p.hours),
    menuUrl: p.menu_url, neighborhood: p.neighborhood, directionsUrl: p.kind === 'place' ? directionsUrl(p) : null,
  };
}

// Plain-text summary, rank reason and category leads for a local place.
async function placeExtras(env, p, n) {
  if (!n?.city || !CATS[n.category]) return { leads: [] };
  const cityName = CITIES[n.city]?.name;
  const noun = CATS[n.category].noun;
  const items = (await env.DB.prepare("SELECT id, slug, name, breakdown FROM projects WHERE status = 'live' AND niche = ?").bind(n.slug).all()).results;
  const leads = leaders(items.map((x) => ({ ...x, path: placePath(n.city, n.category, x.slug) })), { noun, cityName, asOf: p.scored_at }).filter((l) => l.p.id === p.id);
  return { cityName, noun, cat: n.category, total: items.length, leads,
    summary: placeSummary(p, { cat: n.category, cityName }), reason: rankReason(p, { total: items.length, noun, asOf: p.scored_at }) };
}

// Where a listing lives: /<city>/<category>/<slug> for local places, /p/<slug> otherwise.
async function nicheOf(env, slug) {
  return slug ? env.DB.prepare('SELECT * FROM niches WHERE slug = ?').bind(slug).first() : null;
}
const pathOf = (p, n) => (n?.city && n?.category ? placePath(n.city, n.category, p.slug) : `/p/${p.slug}`);

async function apiProject(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  return p ? json(await projectData(ctx, p)) : err(404, 'Project not found');
}

async function projectData(ctx, p) {
  const out = publicProject(p);
  const n = await nicheOf(ctx.env, p.niche);
  out.totalProjects = await rankedCount(ctx.env, p, n?.slug);
  out.path = pathOf(p, n);
  out.nicheName = n?.name || null;
  if (p.kind === 'place') {
    const x = await placeExtras(ctx.env, p, n);
    Object.assign(out, { summary: x.summary, reason: x.reason, leads: x.leads.map((l) => l.text), activity: activityOf(p) });
  }
  out.city = n?.city || null;
  out.cat = n?.category || null;
  out.isMaker = !!ctx.user && ctx.user.id === p.maker_id;
  if (p.kind !== 'place') {
    out.picture = picturePath(p);
    // For people's own sites, so nofollow: Google asks for that on links that come with a widget.
    out.badge = { image: badgePath(p), code: `<a href="https://${ctx.env.BADGE_HOST}/p/${p.slug}" rel="nofollow"><img src="https://${ctx.env.BADGE_HOST}${badgePath(p)}" alt="Find us on Comuna" width="150" height="50"></a>` };
  }
  if (ctx.user) {
    const mine = (await ctx.env.DB.prepare(
      "SELECT type FROM events WHERE project_id = ? AND user_id = ? AND type IN ('upvote','save')"
    ).bind(p.id, ctx.user.id).all()).results.map((r) => r.type);
    out.upvoted = mine.includes('upvote');
    out.saved = mine.includes('save');
  }
  if (out.isMaker) out.webhookSecret = p.webhook_secret;
  return out;
}

// A page view. With { project: true } it also answers with the app's details, so opening an app takes one request.
async function apiView(ctx, slug, waitUntil) {
  const body = await readBody(ctx.req);
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  // The visitor doesn't wait for the counting.
  waitUntil(recordView(ctx, p).catch((e) => console.error('view not recorded', e?.message || e)));
  return json({ ok: true, project: body.project === true ? await projectData(ctx, p) : undefined });
}

// Counts a visitor's first day on an app's page as an open, and each later day as a return visit.
const SEEN = "FROM events WHERE project_id = ? AND visitor_id = ? AND type IN ('open','return')";
async function recordView(ctx, p) {
  if (isBot(ctx.req)) return;
  await markMaker(ctx);
  const last = (await ctx.env.DB.prepare(`SELECT MAX(created_at) t ${SEEN}`).bind(p.id, ctx.visitorId).first())?.t;
  if (last == null) await addEvent(ctx, p, 'open', { source: refererSource(ctx.req, ctx.url) });
  else if (dayOf(last) < dayOf(now())) await addEvent(ctx, p, 'return', { source: 'direct' });
}

// A visitor who arrived through a share link and stayed 10+ seconds or acted.
async function apiArrive(ctx, slug) {
  const body = await readBody(ctx.req);
  const p = await projectBySlug(ctx.env, slug);
  if (!p || !body.r) return json({ ok: false });
  const code = await ctx.env.DB.prepare('SELECT * FROM share_codes WHERE code = ? AND project_id = ?').bind(String(body.r), p.id).first();
  if (!code) return json({ ok: false });
  if (code.visitor_id === ctx.visitorId || (ctx.user && code.user_id === ctx.user.id)) return json({ ok: false, reason: 'own link' });
  // Only new visitors: no view of this project before today.
  const prior = await ctx.env.DB.prepare(`SELECT 1 ${SEEN} AND created_at < ?`).bind(p.id, ctx.visitorId, dayOf(now()) * DAY).first();
  const already = await ctx.env.DB.prepare(
    "SELECT 1 FROM events WHERE project_id = ? AND visitor_id = ? AND type IN ('share','reshare')"
  ).bind(p.id, ctx.visitorId).first();
  if (prior || already) return json({ ok: false, reason: 'not new' });
  const type = code.is_maker ? 'share' : 'reshare';
  // Source = where the link was posted, else who shared it, so the per-source cap applies.
  const src = body.via && /^[a-z0-9.-]{3,80}$/i.test(body.via) ? body.via.toLowerCase() : `code:${code.code}`;
  await addEvent(ctx, p, type, { source: src });
  return json({ ok: true, type });
}

async function apiShare(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  const isMaker = (!!ctx.user && ctx.user.id === p.maker_id) || p.submit_visitor === ctx.visitorId;
  const owner = ctx.user
    ? await ctx.env.DB.prepare('SELECT code FROM share_codes WHERE project_id = ? AND user_id = ?').bind(p.id, ctx.user.id).first()
    : await ctx.env.DB.prepare('SELECT code FROM share_codes WHERE project_id = ? AND visitor_id = ? AND user_id IS NULL').bind(p.id, ctx.visitorId).first();
  let code = owner?.code;
  if (!code) {
    code = rand(4);
    await ctx.env.DB.prepare('INSERT INTO share_codes VALUES (?, ?, ?, ?, ?, ?)').bind(code, p.id, ctx.user?.id ?? null, ctx.visitorId, isMaker ? 1 : 0, now()).run();
  }
  return json({ code, url: `${ctx.url.origin}${pathOf(p, await nicheOf(ctx.env, p.niche))}?r=${code}`, isMaker });
}

// A tap on Call, Directions, Website or Menu. Counted once per person, type and day.
const ACTS = ['call', 'directions', 'website', 'menu'];
async function apiAct(ctx, slug) {
  const b = await readBody(ctx.req);
  if (!ACTS.includes(b.action)) return err(400, 'Unknown action');
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Not found');
  await markMaker(ctx);
  const seen = await ctx.env.DB.prepare('SELECT 1 FROM events WHERE project_id = ? AND visitor_id = ? AND type = ? AND created_at > ?')
    .bind(p.id, ctx.visitorId, b.action, now() - DAY).first();
  if (!seen) await addEvent(ctx, p, b.action, { source: b.via && /^[a-z0-9.:-]{3,80}$/i.test(b.via) ? b.via.toLowerCase() : 'direct' });
  return json({ ok: true });
}

// The business's own "find us on Heatgrid" link: one per listing, owned by its maker
// (Heatgrid until claimed), used for door stickers, receipts and QR codes.
async function findUs(ctx, p) {
  let row = await ctx.env.DB.prepare("SELECT code FROM share_codes WHERE project_id = ? AND visitor_id = 'findus'").bind(p.id).first();
  if (!row) {
    row = { code: rand(4) };
    await ctx.env.DB.prepare('INSERT INTO share_codes VALUES (?, ?, ?, ?, 1, ?)').bind(row.code, p.id, p.maker_id, 'findus', now()).run();
  }
  return `${ctx.url.origin}${pathOf(p, await nicheOf(ctx.env, p.niche))}?r=${row.code}`;
}

async function apiFindUs(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Not found');
  return json({ url: await findUs(ctx, p), qr: `/qr/${p.slug}.svg` });
}

async function qrSvg(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return new Response('Not found', { status: 404 });
  const qr = qrcode(0, 'M');
  qr.addData(await findUs(ctx, p));
  qr.make();
  const svg = qr.createSvgTag({ cellSize: 8, margin: 4, scalable: true });
  return new Response(svg, { headers: { 'content-type': 'image/svg+xml', 'cache-control': 'public, max-age=86400', 'content-disposition': `inline; filename="${p.slug}-qr.svg"` } });
}

async function apiVote(ctx, slug) {
  if (!ctx.user) return err(401, 'Sign in to upvote or save');
  if (!ctx.human) return err(403, 'Please complete the human check first');
  const body = await readBody(ctx.req);
  const type = body.type === 'save' ? 'save' : 'upvote';
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  await markMaker(ctx);
  if (body.on === false) {
    await ctx.env.DB.prepare('DELETE FROM events WHERE project_id = ? AND user_id = ? AND type = ?').bind(p.id, ctx.user.id, type).run();
  } else {
    await ctx.env.DB.prepare(
      'INSERT OR IGNORE INTO events (project_id, type, user_id, visitor_id, ip_hash, asn, source, human, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)'
    ).bind(p.id, type, ctx.user.id, ctx.visitorId, ctx.ipHash, ctx.asn, body.via && /^[a-z0-9.:-]{3,80}$/i.test(body.via) ? body.via : 'direct', now()).run();
  }
  return json({ ok: true, type, on: body.on !== false });
}

async function apiHuman(ctx) {
  const body = await readBody(ctx.req);
  const form = new FormData();
  form.append('secret', ctx.env.TURNSTILE_SECRET || TS_TEST_SECRET);
  form.append('response', String(body.token || ''));
  form.append('remoteip', ctx.ip);
  let ok = false;
  if (ctx.env.DEV_LOGIN === '1' && body.token === 'dev') ok = true;
  else try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    ok = !!(await r.json()).success;
  } catch { ok = false; }
  if (!ok) return err(403, 'Human check failed');
  ctx.human = true;
  ctx.setCookies.push(setCookie('hg_h', await sign(ctx.env, 'human|' + ctx.visitorId), 86400));
  return json({ ok: true });
}

const siteForReview = (host, meta) => ({ host, name: meta.name, description: `${meta.description} ${meta.keywords}`.trim(), text: meta.text });

async function apiSubmit(ctx, waitUntil) {
  if (!ctx.user) return err(401, 'Sign in to list an app');
  if (!ctx.human) return err(403, 'Please complete the human check first');
  const body = await readBody(ctx.req);
  const url = normalizeUrl(body.url);
  if (!url) return err(400, "That doesn't look like a public website address");
  let host = new URL(url).hostname.replace(/^www\./, '');
  const listed = async () => {
    const x = await ctx.env.DB.prepare('SELECT slug, status FROM projects WHERE host = ?').bind(host).first();
    if (!x) return null;
    if (x.status === 'live') return json({ error: 'This site is already listed', slug: x.slug }, 409);
    if (x.status === 'withdrawn') return err(409, `This listing was taken down by its maker.${ctx.env.CONTACT_EMAIL ? ` Is it yours? Write to ${ctx.env.CONTACT_EMAIL} to bring it back.` : ''}`);
    return err(409, x.status === 'pending' ? 'This site is already waiting for a quick look' : "This site can't be listed");
  };
  const before = await listed();
  if (before) return before;
  const recent = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM projects WHERE submitted = 1 AND created_at > ? AND (submit_ip = ? OR maker_id = ?)')
    .bind(now() - DAY, ctx.ipHash, ctx.user?.id ?? -1).first();
  if (recent.n >= 5) return err(429, 'You can list up to 5 sites a day');
  const today = await ctx.env.DB.prepare('SELECT COUNT(*) n FROM projects WHERE submitted = 1 AND created_at > ?').bind(now() - DAY).first();
  if (today.n >= DAILY_SUBMISSIONS) return err(429, "We've reached today's limit for new sites. Please try again tomorrow.");

  const meta = await readSiteMeta(url);
  if (!meta.ok) return err(422, meta.error || "We couldn't read that site. Is it online?");
  // A redirect can lead to another site: list and check the one people actually land on.
  const landed = normalizeUrl(meta.url) || url;
  const landedHost = new URL(landed).hostname.replace(/^www\./, '');
  if (landedHost !== host) {
    host = landedHost;
    const after = await listed();
    if (after) return after;
  }
  const name = (meta.name || host.split('.')[0]).slice(0, 60);
  const review = await reviewSite(ctx.env, siteForReview(host, meta));
  const category = review.category || guessCategory(`${meta.name} ${meta.description} ${meta.keywords}`);
  let slug = slugify(name);
  if (await ctx.env.DB.prepare('SELECT 1 FROM projects WHERE slug = ?1 UNION SELECT 1 FROM old_slugs WHERE slug = ?1').bind(slug).first()) slug = `${slug}-${rand(2)}`;
  const niche = body.niche && /^[a-z0-9-]{2,30}$/.test(body.niche)
    ? (await ctx.env.DB.prepare('SELECT slug FROM niches WHERE slug = ?').bind(body.niche).first())?.slug ?? null
    : ctx.niche;
  const symbol = pickSymbol(name, new Set((await ctx.env.DB.prepare('SELECT DISTINCT symbol FROM projects').all()).results.map((r) => r.symbol)));
  await ctx.env.DB.prepare(
    `INSERT INTO projects (symbol, slug, url, host, name, tagline, description, icon, image, category, niche, maker_id, webhook_secret, color, created_at,
       claimed, status, review_reason, submitted, submit_visitor, submit_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).bind(symbol, slug, landed, host, name, shorten(meta.description, 140), shorten(meta.description, 600),
    meta.icon, meta.image, category, niche, ctx.user?.id ?? SYSTEM_USER, rand(16), colorFor(host), now(),
    ctx.user ? 1 : 0, review.ok ? 'live' : 'pending', review.reason, ctx.visitorId, ctx.ipHash).run();
  await markMaker(ctx);
  if (!review.ok) return json({ ok: true, pending: true, name });
  waitUntil(rebuild(ctx.env));
  return json({ ok: true, slug, name, category });
}

async function apiUpdateProject(ctx, slug, waitUntil) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  if (!ctx.user || (ctx.user.id !== p.maker_id && !ctx.user.is_admin)) return err(403, 'Only the maker can edit this');
  const b = await readBody(ctx.req);
  if (b.remove === true) {
    await withdraw(ctx, p);
    waitUntil(rebuild(ctx.env));
    return json({ ok: true, removed: true });
  }
  const name = typeof b.name === 'string' && b.name.trim() ? b.name.trim().slice(0, 60) : p.name;
  const tagline = typeof b.tagline === 'string' ? b.tagline.trim().slice(0, 140) : p.tagline;
  // New wording goes through the same check, so an approved listing can't be turned into an ad later.
  if (!ctx.user.is_admin && (name !== p.name || tagline !== p.tagline)) {
    const review = await reviewSite(ctx.env, { host: p.host, name, description: tagline || p.description, text: p.description });
    if (!review.ok) return err(422, "We couldn't approve this wording automatically. Your listing stays as it was.");
  }
  const category = CATEGORIES.includes(b.category) ? b.category : p.category;
  const forSale = typeof b.forSale === 'boolean' ? (b.forSale ? 1 : 0) : p.for_sale;
  await ctx.env.DB.prepare('UPDATE projects SET name = ?, tagline = ?, category = ?, for_sale = ? WHERE id = ?')
    .bind(name, tagline, category, forSale, p.id).run();
  return json({ ok: true });
}

async function meData(ctx) {
  if (!ctx.user) return { user: null, projects: [] };
  const projects = (await ctx.env.DB.prepare('SELECT * FROM projects WHERE maker_id = ? ORDER BY created_at DESC').bind(ctx.user.id).all()).results;
  const waiting = ctx.user.is_admin ? (await ctx.env.DB.prepare("SELECT COUNT(*) n FROM projects WHERE status = 'pending'").first()).n : 0;
  return {
    waiting,
    user: { login: ctx.user.login, name: ctx.user.name, avatar: ctx.user.avatar, isAdmin: !!ctx.user.is_admin },
    projects: projects.map((p) => ({ ...publicProject(p), webhookSecret: p.webhook_secret, status: p.status })),
  };
}

// The apps this person saved, newest first.
async function apiSaved(ctx) {
  if (!ctx.user) return err(401, 'Sign in to see your saved apps');
  const rows = (await ctx.env.DB.prepare(
    "SELECT p.* FROM events e JOIN projects p ON p.id = e.project_id WHERE e.user_id = ? AND e.type = 'save' AND p.status = 'live' ORDER BY e.created_at DESC LIMIT 200"
  ).bind(ctx.user.id).all()).results;
  return json({ saved: rows.map(publicProject) });
}

// Maker's site reports a confirmed signup or purchase.
async function apiHook(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  const given = ctx.req.headers.get('x-heatgrid-secret') || '';
  if (given !== p.webhook_secret) return err(401, 'Bad secret');
  const body = await readBody(ctx.req);
  const ext = String(body.id || rand(8)).slice(0, 64);
  // Signups are stored under 'hook:<id>'. The range lets the index skip everyone else's events.
  const today = await ctx.env.DB.prepare("SELECT COUNT(*) n FROM events WHERE project_id = ? AND visitor_id >= 'hook:' AND visitor_id < 'hook;' AND type = 'signup' AND created_at > ?").bind(p.id, now() - DAY).first();
  if (today.n >= 200) return err(429, 'Daily signup limit reached');
  const dup = await ctx.env.DB.prepare("SELECT 1 FROM events WHERE project_id = ? AND type = 'signup' AND visitor_id = ?").bind(p.id, 'hook:' + ext).first();
  if (dup) return json({ ok: true, duplicate: true });
  await ctx.env.DB.prepare(
    "INSERT INTO events (project_id, type, visitor_id, source, human, created_at) VALUES (?, 'signup', ?, 'webhook', 1, ?)"
  ).bind(p.id, 'hook:' + ext, now()).run();
  return json({ ok: true });
}

async function apiAdmin(ctx, path, waitUntil) {
  if (!ctx.user?.is_admin) return err(403, 'Admins only');
  const db = ctx.env.DB;
  if (path === '/api/admin/overview' && ctx.req.method === 'GET') {
    const held = (await db.prepare(
      `SELECT p.slug, p.name, e.type, COUNT(*) n, MIN(e.created_at) since FROM events e JOIN projects p ON p.id = e.project_id
       WHERE e.held_until > ? AND e.status = 'ok' GROUP BY p.slug, e.type`
    ).bind(now()).all()).results;
    const pending = (await db.prepare("SELECT slug, name, url, host, tagline, review_reason reason, created_at FROM projects WHERE status = 'pending' ORDER BY created_at LIMIT 100").all()).results;
    const latest = (await db.prepare('SELECT slug, name, host, status, gpi, created_at FROM projects ORDER BY created_at DESC LIMIT 50').all()).results;
    const finds = (await db.prepare("SELECT host, repo, status, reason, checked_at FROM finds WHERE checked_at IS NOT NULL ORDER BY checked_at DESC LIMIT 20").all()).results;
    const queue = (await db.prepare("SELECT COUNT(*) n FROM finds WHERE status = 'new'").first()).n;
    return json({ held, latest, pending, finder: { mode: await finderMode(db), perDay: DAILY_FINDS, queue, finds } });
  }
  if (path === '/api/admin/activity' && ctx.req.method === 'GET') {
    const q = ctx.url.searchParams;
    const days = RANGES.includes(Number(q.get('days'))) ? Number(q.get('days')) : 7;
    const offset = Math.max(-840, Math.min(840, Math.trunc(Number(q.get('offset'))) || 0));
    const me = { userId: ctx.user.id, visitorId: ctx.visitorId, ipHash: ctx.ipHash };
    return json(await memo(`activity|${days}|${offset}|${Object.values(me).join('|')}`, () => activity(db, { days, offset, me })));
  }
  if (path === '/api/admin/listing' && ctx.req.method === 'GET') {
    const p = await listingFor(db, ctx.url.searchParams.get('q'));
    return p ? json({ slug: p.slug, host: p.host, name: p.name, tagline: p.tagline || '', description: p.description || '', category: p.category, status: p.status }) : err(404, 'No listing with that address');
  }
  const b = await readBody(ctx.req);
  if (path === '/api/admin/edit' && ctx.req.method === 'POST') {
    const p = await listingFor(db, b.slug);
    if (!p) return err(404, 'Project not found');
    const text = (v, old, n) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, n) : old);
    const name = text(b.name, p.name, 60) || p.name;
    let slug = p.slug;
    if (typeof b.newSlug === 'string' && b.newSlug.trim() && b.newSlug.trim() !== p.slug) {
      slug = b.newSlug.trim().toLowerCase();
      if (!/^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/.test(slug)) return err(400, 'Use 2 to 40 small letters, numbers and dashes for the address');
      if (await db.prepare('SELECT 1 FROM projects WHERE slug = ?1 UNION SELECT 1 FROM old_slugs WHERE slug = ?1 AND project_id != ?2').bind(slug, p.id).first()) return err(409, 'That address is taken');
    }
    await db.batch([
      db.prepare('UPDATE projects SET name = ?, tagline = ?, description = ?, category = ?, slug = ? WHERE id = ?')
        .bind(name, text(b.tagline, p.tagline, 140), text(b.description, p.description, 600), CATEGORIES.includes(b.category) ? b.category : p.category, slug, p.id),
      ...(slug === p.slug ? [] : [
        db.prepare('DELETE FROM old_slugs WHERE slug = ?').bind(slug),
        db.prepare('INSERT OR REPLACE INTO old_slugs (slug, project_id) VALUES (?, ?)').bind(p.slug, p.id),
      ]),
    ]);
    waitUntil(rebuild(ctx.env));
    return json({ ok: true, slug });
  }
  if (path === '/api/admin/finder' && ctx.req.method === 'POST') {
    if (!MODES.includes(b.mode)) return err(400, 'Unknown setting');
    await setFinderMode(db, b.mode);
    return json({ ok: true, mode: b.mode });
  }
  if (path === '/api/admin/held' && ctx.req.method === 'POST') {
    const p = await db.prepare('SELECT id FROM projects WHERE slug = ?').bind(b.slug).first();
    if (!p) return err(404, 'Project not found');
    if (b.action === 'reject') await db.prepare("UPDATE events SET status = 'rejected' WHERE project_id = ? AND held_until > ?").bind(p.id, now()).run();
    else await db.prepare('UPDATE events SET held_until = NULL WHERE project_id = ? AND held_until > ?').bind(p.id, now()).run();
    waitUntil(rebuild(ctx.env));
    return json({ ok: true });
  }
  if (path === '/api/admin/project' && ctx.req.method === 'POST') {
    // Forgets a site that never went live, so it can be submitted again.
    if (b.status === 'removed') {
      const r = await db.prepare("DELETE FROM projects WHERE slug = ? AND status IN ('pending', 'rejected') AND scored_at IS NULL").bind(b.slug).run();
      return r.meta.changes ? json({ ok: true }) : err(409, 'Only sites that never went live can be removed');
    }
    const status = ['hidden', 'rejected'].includes(b.status) ? b.status : 'live';
    if ((await db.prepare('SELECT status FROM projects WHERE slug = ?').bind(b.slug).first())?.status === 'withdrawn') return err(409, 'Its maker took this listing down');
    // A site that waited for approval still gets its full 72 hours in the launch lane.
    await db.prepare("UPDATE projects SET created_at = CASE WHEN status = 'pending' AND ?1 = 'live' THEN ?2 ELSE created_at END, status = ?1 WHERE slug = ?3")
      .bind(status, now(), b.slug).run();
    waitUntil(rebuild(ctx.env));
    return json({ ok: true });
  }
  // Runs the spam check on a site without listing it.
  if (path === '/api/admin/check' && ctx.req.method === 'POST') {
    const url = normalizeUrl(b.url);
    if (!url) return err(400, 'Bad address');
    const meta = await readSiteMeta(url);
    if (!meta.ok) return err(422, meta.error);
    return json(await reviewSite(ctx.env, siteForReview(new URL(meta.url).hostname.replace(/^www\./, ''), meta)));
  }
  if (path === '/api/admin/niche' && ctx.req.method === 'POST') {
    if (!/^[a-z0-9-]{2,30}$/.test(b.slug || '')) return err(400, 'Bad niche slug');
    await db.prepare('INSERT OR REPLACE INTO niches (slug, name, description, created_at, kind, intro) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(b.slug, String(b.name || b.slug).slice(0, 60), String(b.description || '').slice(0, 200), now(), b.kind === 'places' ? 'places' : 'apps', String(b.intro || '').slice(0, 1000)).run();
    waitUntil(rebuild(ctx.env));
    return json({ ok: true });
  }
  if (path === '/api/admin/rename' && ctx.req.method === 'POST') {
    const name = String(b.name || '').trim().slice(0, 80);
    if (!name) return err(400, 'Name required');
    await db.prepare('UPDATE projects SET name = ? WHERE slug = ?').bind(name, b.slug).run();
    waitUntil(rebuild(ctx.env));
    return json({ ok: true });
  }
  if (path === '/api/admin/import-sites' && ctx.req.method === 'POST') {
    const r = await importSites(ctx, b);
    waitUntil(rebuild(ctx.env));
    return json({ results: r });
  }
  if (path === '/api/admin/import-places' && ctx.req.method === 'POST') {
    const r = await importPlaces(ctx, b);
    waitUntil(rebuild(ctx.env));
    return json({ results: r });
  }
  if (path === '/api/admin/import-osm' && ctx.req.method === 'POST') {
    const r = await importOsm(ctx, b);
    waitUntil(rebuild(ctx.env));
    return json(r, r.error ? 400 : 200);
  }
  if (path === '/api/admin/import-areas' && ctx.req.method === 'POST') {
    // Body: { city, elements } with OpenStreetMap place=neighbourhood|suburb|quarter nodes.
    // Each place without a neighborhood gets the nearest one within 1.5 km.
    if (!CITIES[b.city]) return err(400, 'Unknown city');
    const areas = (Array.isArray(b.elements) ? b.elements : []).filter((e) => e.tags?.name && typeof e.lat === 'number').map((e) => ({ name: e.tags.name, lat: e.lat, lon: e.lon }));
    const places = (await db.prepare("SELECT p.id, p.lat, p.lon FROM projects p JOIN niches n ON n.slug = p.niche WHERE n.city = ? AND p.lat IS NOT NULL AND (p.neighborhood IS NULL OR p.neighborhood = '')").bind(b.city).all()).results;
    const km = (a, c) => { const r = Math.PI / 180, x = (c.lon - a.lon) * r * Math.cos(((a.lat + c.lat) / 2) * r), y = (c.lat - a.lat) * r; return 6371 * Math.hypot(x, y); };
    const stmts = [];
    for (const p of places) {
      let best = null, d = 1.5;
      for (const a of areas) { const k = km(p, a); if (k < d) { d = k; best = a; } }
      if (best) stmts.push(db.prepare('UPDATE projects SET neighborhood = ? WHERE id = ?').bind(best.name.slice(0, 60), p.id));
    }
    for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
    waitUntil(rebuild(ctx.env));
    return json({ areas: areas.length, places: places.length, assigned: stmts.length });
  }
  if (path === '/api/admin/rescore' && ctx.req.method === 'POST') {
    await rebuild(ctx.env);
    return json({ ok: true });
  }
  return err(404, 'Not found');
}

// ---------- claiming a preloaded listing ----------
// Takes a listing down for good. The row stays so that the finder and imports never add the site again.
async function withdraw(ctx, p) {
  await ctx.env.DB.prepare("UPDATE projects SET status = 'withdrawn', claim_code = NULL WHERE id = ?").bind(p.id).run();
}

// A site at <name>.github.io belongs to the GitHub account of that name, so signing in as it is proof enough.
const ownsGithubPage = (user, host) => !!user.github_id && !!user.login && host === `${user.login.toLowerCase()}.github.io`;

// Claims a listing, or takes it down with { remove: true }. Both need the same proof that the site is theirs.
async function apiClaim(ctx, slug, verify, waitUntil) {
  if (!ctx.user) return err(401, 'Sign in to claim a listing');
  const { remove } = await readBody(ctx.req);
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return err(404, 'Project not found');
  if (p.claimed) return err(409, 'This listing is already managed by its owner');
  if (p.kind === 'place' && p.host.startsWith('place-')) return err(400, 'Places without a website are claimed by contacting us for now');
  const finish = async () => {
    if (remove === true) {
      await withdraw(ctx, p);
      waitUntil(rebuild(ctx.env));
      return json({ ok: true, removed: true });
    }
    await ctx.env.DB.prepare('UPDATE projects SET maker_id = ?, claimed = 1, claim_code = NULL WHERE id = ?').bind(ctx.user.id, p.id).run();
    await markMaker(ctx);
    return json({ ok: true, claimed: true });
  };
  // Submitted from this browser before signing in: same person, no tag needed.
  if ((p.submitted && p.submit_visitor === ctx.visitorId) || ownsGithubPage(ctx.user, p.host)) return finish();
  let code = p.claim_code;
  if (!code) {
    code = 'hg-' + rand(8);
    await ctx.env.DB.prepare('UPDATE projects SET claim_code = ? WHERE id = ?').bind(code, p.id).run();
  }
  const tag = `<meta name="heatgrid-claim" content="${code}">`;
  if (!verify) return json({ code, tag, url: p.url });
  const meta = await readSiteMeta(p.url);
  if (!meta.ok) return err(422, meta.error);
  if (meta.claim !== code) return err(422, `We couldn't find ${tag} on ${p.url} yet.`);
  return finish();
}

// A listing by its Comuna address or its website address, whatever its status.
async function listingFor(db, q) {
  const s = String(q || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^comuna\.si\/p\//, '').replace(/\/.*$/, '');
  return s ? db.prepare('SELECT * FROM projects WHERE slug = ?1 OR host = ?1 ORDER BY slug = ?1 DESC LIMIT 1').bind(s).first() : null;
}

// ---------- the finder's side of listing ----------
const runFinder = (env) => finderStep(env, now(), {
  readSiteMeta,
  review: (host, meta) => reviewSite(env, siteForReview(host, meta), now(), { found: true }),
  list: async (f, meta, review, live) => {
    const name = (meta.name || f.host.split('.')[0]).slice(0, 60);
    await env.DB.prepare(
      `INSERT INTO projects (slug, url, host, name, tagline, description, icon, image, category, maker_id, webhook_secret, color, created_at, claimed, status, review_reason, sources)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
    ).bind(await uniqueSlug(env.DB, name), meta.url, f.host, name, shorten(meta.description, 140), shorten(meta.description, 600), meta.icon, meta.image,
      review.category || guessCategory(`${meta.name} ${meta.description} ${meta.keywords}`), SYSTEM_USER, rand(16), colorFor(f.host), now(),
      live ? 'live' : 'pending', live ? review.reason : `Found on GitHub (${f.repo}). ${review.reason}`, JSON.stringify([meta.url, `https://github.com/${f.repo}`])).run();
  },
});

// ---------- admin bulk import of preloaded listings ----------
async function uniqueSlug(db, name) {
  let slug = slugify(name);
  while (await db.prepare('SELECT 1 FROM projects WHERE slug = ?1 UNION SELECT 1 FROM old_slugs WHERE slug = ?1').bind(slug).first()) slug = `${slugify(name).slice(0, 34)}-${rand(2)}`;
  return slug;
}

async function importSites(ctx, b) {
  const db = ctx.env.DB;
  const urls = (Array.isArray(b.urls) ? b.urls : String(b.urls || '').split(/\s+/)).filter(Boolean).slice(0, 25);
  const out = [];
  for (const raw of urls) {
    const url = normalizeUrl(raw);
    if (!url) { out.push({ url: raw, error: 'bad url' }); continue; }
    const listed = (h) => db.prepare('SELECT 1 FROM projects WHERE host = ?').bind(h).first();
    let host = new URL(url).hostname.replace(/^www\./, '');
    if (await listed(host)) { out.push({ url, skipped: 'already listed' }); continue; }
    const meta = await readSiteMeta(url);
    if (!meta.ok) { out.push({ url, error: meta.error }); continue; }
    // A renamed product redirects to its new address, so list it under that one.
    const landed = new URL(meta.url || url).hostname.replace(/^www\./, '');
    if (landed !== host && await listed(landed)) { out.push({ url, skipped: 'already listed' }); continue; }
    host = landed;
    const name = (meta.name || host.split('.')[0]).slice(0, 60);
    const slug = await uniqueSlug(db, name);
    await db.prepare(
      `INSERT INTO projects (slug, url, host, name, tagline, description, icon, image, category, niche, maker_id, webhook_secret, color, created_at, claimed, sources)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).bind(slug, meta.url || url, host, name, shorten(meta.description, 140), shorten(meta.description, 600), meta.icon, meta.image,
      CATEGORIES.includes(b.category) ? b.category : guessCategory(`${meta.name} ${meta.description} ${meta.keywords}`),
      b.niche || null, SYSTEM_USER, rand(16), colorFor(host), now(), JSON.stringify([meta.url || url])).run();
    out.push({ url, slug, name });
  }
  return out;
}

async function importPlaces(ctx, b) {
  const db = ctx.env.DB;
  const out = [];
  for (const pl of (Array.isArray(b.places) ? b.places : []).slice(0, 50)) {
    const name = String(pl.name || '').trim().slice(0, 80);
    if (!name || !pl.address) { out.push({ name, error: 'name and address are required' }); continue; }
    const site = pl.website ? normalizeUrl(pl.website) : null;
    const slug = await uniqueSlug(db, `${name} ${pl.locality || ''}`);
    const host = site ? new URL(site).hostname.replace(/^www\./, '') : `place-${slug}`;
    if (await db.prepare('SELECT 1 FROM projects WHERE host = ?').bind(host).first()) { out.push({ name, skipped: 'already listed' }); continue; }
    const s = (v, n = 200) => (v == null ? null : String(v).slice(0, n));
    await db.prepare(
      `INSERT INTO projects (slug, url, host, name, tagline, description, category, niche, maker_id, webhook_secret, color, created_at, claimed,
        kind, address, locality, region, postal_code, country, phone, facts, sources)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'place', ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(slug, site || `https://heatgrid.invalid/${slug}`, host, name, s(pl.tagline, 140), s(pl.tagline, 600),
      CATEGORIES.includes(pl.category) ? pl.category : 'Restaurant', b.niche || null, SYSTEM_USER, rand(16), colorFor(host), now(),
      s(pl.address), s(pl.locality, 80), s(pl.region, 40), s(pl.postal_code, 20), s(pl.country, 40), s(pl.phone, 40),
      JSON.stringify((pl.facts || []).slice(0, 8).map((f) => String(f).slice(0, 300))),
      JSON.stringify((pl.sources || []).slice(0, 6).filter((u) => /^https:\/\//.test(u)))).run();
    out.push({ name, slug });
  }
  return out;
}

// ---------- OpenStreetMap import ----------
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
async function overpass(query, origin) {
  let last = 'no response';
  for (const ep of OVERPASS) {
    try {
      const r = await fetch(ep, { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'user-agent': `Heatgrid/1.0 (+${origin}/methodology)`, accept: 'application/json' } });
      const text = await r.text();
      if (r.ok && text.trimStart().startsWith('{')) return JSON.parse(text).elements || [];
      last = `${ep} answered ${r.status}: ${text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 160)}`;
    } catch (e) { last = String(e); }
  }
  throw new Error(last);
}

// Body: { city, category, elements? }. Without elements, Heatgrid asks Overpass itself.
async function importOsm(ctx, b) {
  const db = ctx.env.DB;
  const city = b.city, cat = b.category;
  if (!CITIES[city] || !CATS[cat]) return { error: 'Unknown city or category' };
  if (b.queryOnly) return { query: overpassQuery(city, cat) };
  const c = CITIES[city];
  const slugN = nicheSlug(city, cat);
  await db.prepare(`INSERT INTO niches (slug, name, description, created_at, kind, intro, city, category) VALUES (?, ?, ?, ?, 'places', ?, ?, ?)
    ON CONFLICT(slug) DO UPDATE SET name = excluded.name, intro = excluded.intro, description = excluded.description, city = excluded.city, category = excluded.category, kind = 'places'`)
    .bind(slugN, CATS[cat].title(c.name), `${CATS[cat].name} in ${c.name}, ${c.state}`, now(),
      `${CATS[cat].title(c.name)}, ranked by what real people do: calling, asking for directions, opening menus, sharing, saving and coming back. Every place starts equal and placement can't be bought. Listings come from OpenStreetMap and other public data, and owners can claim theirs.`,
      city, cat).run();
  let elements = Array.isArray(b.elements) ? b.elements : null;
  let used = 'supplied';
  if (!elements) {
    try {
      elements = await overpass(overpassQuery(city, cat), ctx.url.origin);
      used = 'city boundary';
      if (!elements.length) { elements = await overpass(overpassQuery(city, cat, true), ctx.url.origin); used = 'bounding box'; }
    } catch (e) { return { error: `OpenStreetMap lookup failed: ${e.message}` }; }
  }
  const places = elements.map((el) => placeFromOsm(el, city)).filter(Boolean).slice(0, 150);
  const existing = (await db.prepare('SELECT * FROM projects WHERE niche = ?').bind(slugN).all()).results;
  const out = { niche: slugN, path: `/${city}/${cat}`, source: used, found: places.length, added: 0, updated: 0, items: [] };
  const stmts = [];
  // Load slugs and hosts once, so a big import stays within the Worker's request limits.
  const taken = new Set((await db.prepare('SELECT slug FROM projects').all()).results.map((r) => r.slug));
  const hosts = new Set((await db.prepare('SELECT host FROM projects').all()).results.map((r) => r.host));
  const freeSlug = (name) => { let s = slugify(name); while (taken.has(s)) s = `${slugify(name).slice(0, 34)}-${rand(2)}`; taken.add(s); return s; };
  for (const pl of places) {
    // Listings already tied to OpenStreetMap match only by their OSM id, so chain locations stay separate.
    const match = existing.find((x) => (x.osm ? x.osm === pl.osm : samePlace({ name: x.name, phone: x.phone }, pl)));
    const site = pl.website ? normalizeUrl(pl.website) : null;
    const osmUrl = `https://www.openstreetmap.org/${pl.osm}`;
    if (match) {
      const facts = [...new Set([...jarr(match.facts), ...pl.facts])].slice(0, 10);
      const sources = [...new Set([...jarr(match.sources), osmUrl])].slice(0, 8);
      stmts.push(db.prepare(`UPDATE projects SET osm = ?, lat = ?, lon = ?, hours = COALESCE(?, hours), menu_url = COALESCE(?, menu_url),
        neighborhood = COALESCE(?, neighborhood), phone = COALESCE(phone, ?), address = COALESCE(address, ?), postal_code = COALESCE(postal_code, ?),
        facts = ?, sources = ? WHERE id = ?`)
        .bind(pl.osm, pl.lat, pl.lon, pl.hours, pl.menu_url, pl.neighborhood, pl.phone, pl.address, pl.postal_code, JSON.stringify(facts), JSON.stringify(sources), match.id));
      out.updated++; out.items.push({ name: pl.name, slug: match.slug, merged: true });
      continue;
    }
    const slug = freeSlug(pl.name);
    let host = site ? new URL(site).hostname.replace(/^www\./, '') : `place-${slug}`;
    // Chains share one website; keep each location's listing separate.
    if (hosts.has(host)) host = `place-${slug}`;
    hosts.add(host);
    const tagline = `${CATS[cat].single}${pl.address ? ` on ${pl.address.replace(/^\d+[a-z]?\s+/i, '')}` : ''} in ${c.name}`;
    stmts.push(db.prepare(
      `INSERT INTO projects (slug, url, host, name, tagline, description, category, niche, maker_id, webhook_secret, color, created_at, claimed,
        kind, address, locality, region, postal_code, country, phone, facts, sources, lat, lon, osm, hours, menu_url, neighborhood)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'place', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(slug, site || `https://heatgrid.invalid/${slug}`, host, pl.name, tagline, tagline, cat === 'pizza' || cat === 'brunch' || cat === 'coffee' ? 'Restaurant' : 'Other',
      slugN, SYSTEM_USER, rand(16), colorFor(host), now(), pl.address, pl.locality, pl.region, pl.postal_code, pl.country, pl.phone,
      JSON.stringify(pl.facts), JSON.stringify([osmUrl]), pl.lat, pl.lon, pl.osm, pl.hours, pl.menu_url, pl.neighborhood));
    out.added++; out.items.push({ name: pl.name, slug });
  }
  for (let i = 0; i < stmts.length; i += 40) await db.batch(stmts.slice(i, i + 40));
  return out;
}

// ---------- local pages: home, city, category, place ----------
async function cityData(env, city, topN = 5) {
  const ns = (await env.DB.prepare('SELECT slug, category FROM niches WHERE city = ?').bind(city).all()).results;
  const cats = [];
  for (const cat of Object.keys(CATS)) {
    const n = ns.find((x) => x.category === cat);
    if (!n) continue;
    const rows = (await env.DB.prepare("SELECT slug, name, address, rank FROM projects WHERE status = 'live' AND niche = ? ORDER BY (rank IS NULL), rank, name").bind(n.slug).all()).results;
    if (!rows.length) continue;
    cats.push({ cat, count: rows.length, top: rows.slice(0, topN).map((p) => ({ ...p, path: placePath(city, cat, p.slug) })) });
  }
  return { city, cats };
}
const allCities = async (env, topN) => (await Promise.all(Object.keys(CITIES).map((c) => cityData(env, c, topN)))).filter((c) => c.cats.length);

async function homePage(ctx) {
  const brand = ctx.env.BRAND_NAME || 'Comuna';
  const cities = await allCities(ctx.env, 3);
  return withSsr(ctx, { title: `${brand}: where locals actually go`, description: 'Local businesses ranked by what real people do, not by reviews or ads.', head: homeHead({ origin: ctx.url.origin, brand, cities }), body: homeHtml({ cities, brand }) });
}

async function cityPage(ctx, city) {
  const brand = ctx.env.BRAND_NAME || 'Comuna';
  const d = await cityData(ctx.env, city, 5);
  const c = CITIES[city];
  return withSsr(ctx, { title: `${c.name}, ${c.state}: where locals actually go · ${brand}`, description: `${c.name} businesses ranked by genuine local engagement.`, head: cityHead({ ...d, origin: ctx.url.origin }), body: cityHtml({ ...d, brand }) });
}

async function categoryPage(ctx, city, cat) {
  const brand = ctx.env.BRAND_NAME || 'Comuna';
  const n = await nicheOf(ctx.env, nicheSlug(city, cat));
  if (!n) return withSsr(ctx, { title: `Not found · ${brand}`, head: '', body: '<h1>Not found</h1>', status: 404 });
  const items = (await ctx.env.DB.prepare("SELECT * FROM projects WHERE status = 'live' AND niche = ? ORDER BY (rank IS NULL), rank, name LIMIT 300").bind(n.slug).all()).results
    .map((p) => ({ ...p, path: placePath(city, cat, p.slug) }));
  const c = CITIES[city];
  const opts = { title: n.name, intro: n.intro || n.description, items, origin: ctx.url.origin, brand, path: `/${city}/${cat}`, updatedAt: items[0]?.scored_at,
    noun: CATS[cat].noun, cityName: c.name, cityPath: `/${city}`, cat };
  opts.updatedAt = items.reduce((m, p) => Math.max(m, p.scored_at || 0), 0) || undefined;
  return withSsr(ctx, { title: `${n.name} · ${brand}`, description: `${items.length} ${CATS[cat].noun} in ${c.name}, ranked by genuine local engagement. Updated hourly.`, head: listHead(opts), body: listHtml(opts) });
}

// ---------- server-rendered pages for crawlers and AI assistants ----------
// Signed-in pages carry the person's own data, so browsers must not keep them. The rest are checked again on every visit.
const pageHeaders = (ctx) => ({ 'content-type': 'text/html; charset=utf-8', 'cache-control': ctx.user ? 'private, no-store' : 'private, no-cache' });

// What link previews say for pages without their own words. index.html has the same two.
const HOME_TITLE = 'Comuna · the periodic table of AI-built apps';
const HOME_DESC = 'The home for indie apps built with AI. Listing is free, and real engagement, not money, decides how big each tile is.';
async function withSsr(ctx, { title, description, head = '', body, niche, status = 200 }) {
  const [page, boot] = await Promise.all([ctx.env.ASSETS.fetch(new Request(new URL('/index.html', ctx.url))), bootTag(ctx, { niche })]);
  return new HTMLRewriter()
    .on('title', { element(e) { if (title) e.setInnerContent(title); } })
    .on('meta[name="description"]', { element(e) { if (description) e.setAttribute('content', description); } })
    .on('head', { element(e) { e.append(`<meta property="og:site_name" content="Comuna"><meta property="og:title" content="${esc(title || HOME_TITLE)}"><meta property="og:description" content="${esc(description || HOME_DESC)}"><meta property="og:type" content="website"><meta property="og:url" content="${esc(ctx.url.origin + ctx.url.pathname)}"><meta property="og:image" content="${ctx.url.origin}/share.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="The periodic table of AI-built apps"><meta name="twitter:card" content="summary_large_image">${head}`, { html: true }); } })
    .on('main#app', { element(e) { if (body) e.setInnerContent(body, { html: true }); } })
    .on('body', { element(e) { e.append(boot, { html: true }); } })
    .transform(new Response(page.body, { status, headers: pageHeaders(ctx) }));
}

async function listPage(ctx, nicheSlug) {
  const db = ctx.env.DB;
  const brand = ctx.env.BRAND_NAME || 'Comuna';
  let n = null;
  if (nicheSlug) {
    n = await db.prepare('SELECT * FROM niches WHERE slug = ?').bind(nicheSlug).first();
    if (!n) return withSsr(ctx, { title: `Not found · ${brand}`, head: '', body: '<h1>Not found</h1>', status: 404 });
  }
  const niche = n?.slug || '_all';
  const { updatedAt } = await readGrid(ctx.env, niche);
  // The list only changes with a rescore, so each one is read and written out once.
  const page = await memo(`list|${niche}|${updatedAt}|${ctx.url.origin}`, async () => {
    const items = (await db.prepare(
      `SELECT * FROM projects WHERE status = 'live' ${n ? 'AND niche = ?' : "AND kind != 'place' AND niche IS NULL"} ORDER BY (rank IS NULL), rank, created_at DESC LIMIT 200`
    ).bind(...(n ? [n.slug] : [])).all()).results.map((p) => ({ ...p, path: `/p/${p.slug}` }));
    const opts = {
      title: n ? n.name : 'The periodic table of AI-built apps', intro: n ? (n.intro || n.description) : HOME_DESC,
      items, origin: ctx.url.origin, brand, path: n ? `/n/${n.slug}` : '/', updatedAt: updatedAt || undefined, noun: n ? 'entries' : 'apps',
    };
    return { description: opts.intro, head: listHead(opts), body: listHtml(opts) };
  }, 3600000);
  return withSsr(ctx, { title: n ? `${n.name} · ${brand}` : null, niche, ...page });
}

// ---------- auth ----------
async function startSession(ctx, userId) {
  const token = rand(32);
  await ctx.env.DB.prepare('INSERT INTO sessions VALUES (?, ?, ?)').bind(await sha256(token), userId, now() + 30 * DAY).run();
  ctx.setCookies.push(setCookie('hg_s', token, 30 * 86400));
}

async function auth(ctx, path) {
  const { env, url } = ctx;
  const back = (to = '/') => new Response(null, { status: 302, headers: { location: to } });
  if (path === '/auth/logout') {
    ctx.setCookies.push(setCookie('hg_s', '', 0));
    return back();
  }
  if (path === '/auth/dev' && env.DEV_LOGIN === '1') {
    const login = (url.searchParams.get('login') || 'dev').replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'dev';
    const ageDays = Number(url.searchParams.get('age') || 400);
    let u = await env.DB.prepare('SELECT id FROM users WHERE login = ? AND github_id IS NULL').bind(login).first();
    if (!u) {
      u = await env.DB.prepare('INSERT INTO users (login, name, github_created_at, created_at) VALUES (?, ?, ?, ?) RETURNING id')
        .bind(login, login, now() - ageDays * DAY, now() - Math.min(ageDays, 60) * DAY).first();
    }
    await startSession(ctx, u.id);
    return back(safeNext(url.searchParams.get('next'), url.origin));
  }
  if (path.startsWith('/auth/google')) return googleAuth(ctx, path, back);
  if (!hasGithub(env)) return new Response('GitHub sign-in is not configured yet.', { status: 503 });
  if (path === '/auth/github') {
    const state = rand(12);
    const next = url.searchParams.get('next') || '/';
    ctx.setCookies.push(setCookie('hg_state', `${state}|${next}`, 600));
    const q = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, redirect_uri: `${url.origin}/auth/callback`, state, scope: 'read:user' });
    return back(`https://github.com/login/oauth/authorize?${q}`);
  }
  if (path === '/auth/callback') {
    const [state, ...rest] = (cookies(ctx.req).hg_state || '').split('|');
    const next = safeNext(rest.join('|'), url.origin);
    if (!state || state !== url.searchParams.get('state')) return new Response('Sign-in expired, please try again.', { status: 400 });
    const tok = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code: url.searchParams.get('code'), redirect_uri: `${url.origin}/auth/callback` }),
    }).then((r) => r.json()).catch((e) => ({ error: 'fetch_failed', error_description: String(e) }));
    if (!tok.access_token) {
      console.error('github token exchange failed', tok.error, tok.error_description);
      return new Response(`GitHub sign-in failed at the token step: ${tok.error || 'no token'}. ${tok.error_description || ''}`, { status: 400 });
    }
    const ghRes = await fetch('https://api.github.com/user', {
      headers: { authorization: `Bearer ${tok.access_token}`, 'user-agent': 'heatgrid', accept: 'application/vnd.github+json' },
    });
    const gh = await ghRes.json().catch(() => ({}));
    if (!gh.id) {
      console.error('github user fetch failed', ghRes.status, JSON.stringify(gh).slice(0, 300));
      return new Response(`GitHub sign-in failed reading your profile (HTTP ${ghRes.status}).`, { status: 400 });
    }
    const u = await env.DB.prepare(
      `INSERT INTO users (github_id, login, name, avatar, github_created_at, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(github_id) DO UPDATE SET login = excluded.login, name = excluded.name, avatar = excluded.avatar RETURNING id`
    ).bind(gh.id, gh.login, gh.name || gh.login, gh.avatar_url || null, Date.parse(gh.created_at) || now(), now()).first();
    await startSession(ctx, u.id);
    ctx.setCookies.push(setCookie('hg_state', '', 0));
    return back(next);
  }
  return new Response('Not found', { status: 404 });
}

async function googleAuth(ctx, path, back) {
  const { env, url } = ctx;
  if (!hasGoogle(env)) return new Response('Google sign-in is not configured yet.', { status: 503 });
  const redirectUri = `${url.origin}/auth/google/callback`;
  if (path === '/auth/google') {
    const state = rand(12);
    const verifier = rand(32);
    ctx.setCookies.push(setCookie('hg_google', `${state}|${verifier}|${url.searchParams.get('next') || '/'}`, 600));
    return back(await googleAuthUrl({ clientId: env.GOOGLE_CLIENT_ID, redirectUri, state, verifier }));
  }
  if (path !== '/auth/google/callback') return new Response('Not found', { status: 404 });
  const [state, verifier, ...rest] = (cookies(ctx.req).hg_google || '').split('|');
  if (!state || state !== url.searchParams.get('state')) return new Response('Sign-in expired, please try again.', { status: 400 });
  ctx.setCookies.push(setCookie('hg_google', '', 0));
  const next = safeNext(rest.join('|'), url.origin);
  // They pressed Cancel at Google: back to where they were, still signed out.
  if (url.searchParams.get('error') === 'access_denied') return back(next);
  const tok = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'authorization_code', code: url.searchParams.get('code') || '', code_verifier: verifier,
      client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri,
    }),
  }).then((r) => r.json()).catch((e) => ({ error: 'fetch_failed', error_description: String(e) }));
  const g = tok.id_token ? readGoogleToken(tok.id_token, env.GOOGLE_CLIENT_ID) : null;
  if (!g) {
    console.error('google sign-in failed', tok.error || 'bad id token', tok.error_description);
    return new Response('Google sign-in did not work. Please go back and try again.', { status: 400 });
  }
  // The colon keeps this login apart from every GitHub login, which can't contain one.
  const u = await env.DB.prepare(
    `INSERT INTO users (google_id, login, name, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(google_id) WHERE google_id IS NOT NULL DO UPDATE SET name = excluded.name RETURNING id`
  ).bind(g.id, `google:${g.id}`, g.name, now()).first();
  await startSession(ctx, u.id);
  return back(next);
}

// ---------- outbound click ----------
async function recordClick(ctx, p) {
  await markMaker(ctx);
  const seen = await ctx.env.DB.prepare(
    "SELECT 1 FROM events WHERE project_id = ? AND visitor_id = ? AND type = 'click' AND created_at > ?"
  ).bind(p.id, ctx.visitorId, now() - DAY).first();
  if (!seen) await addEvent(ctx, p, 'click', { source: ctx.url.searchParams.get('via') || refererSource(ctx.req, ctx.url) });
}

async function go(ctx, slug, waitUntil) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return new Response('Not found', { status: 404 });
  // The visitor goes on right away, also when counting fails.
  waitUntil(recordClick(ctx, p).catch((e) => console.error('click not recorded', e?.message || e)));
  if (p.kind === 'place' && p.host.startsWith('place-')) return new Response(null, { status: 302, headers: { location: mapsUrl(p), 'cache-control': 'no-store' } });
  const dest = new URL(p.url);
  dest.searchParams.set('ref', 'comuna');
  return new Response(null, { status: 302, headers: { location: dest.toString(), 'cache-control': 'no-store' } });
}

// ---------- share picture ----------
// The version changes with what the picture shows, so sites that keep a copy fetch a new one after an edit.
function picturePath(p) {
  let h = 0;
  for (const c of `${p.symbol}|${p.category}|${p.name}|${p.tagline}`) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return `/picture/${p.slug}.png?v=${h.toString(36)}`;
}

let parts;
async function sharePicture(req, env, ectx, slug) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return err(405, 'Method not allowed');
  const p = await projectBySlug(env, slug);
  if (!p || p.kind === 'place') return new Response('Not found', { status: 404 });
  // Keyed by the current version, whatever the address asked for, so made-up versions cost nothing extra.
  const key = new URL(picturePath(p), req.url).toString();
  const hit = await caches.default.match(key);
  if (hit) return hit;
  parts ??= readParts(pictureParts);
  const res = new Response(picture(p, parts), { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' } });
  ectx.waitUntil(caches.default.put(key, res.clone()));
  return res;
}

// ---------- profile page with share-card meta ----------
async function profilePage(ctx, slug) {
  const p = await projectBySlug(ctx.env, slug);
  if (!p) return withSsr(ctx, { status: 404 });
  const brand = ctx.env.BRAND_NAME || 'Comuna';
  const n0 = await nicheOf(ctx.env, p.niche);
  const title = n0?.city ? `${p.name}, ${CITIES[n0.city]?.name || ''} · ${CATS[n0.category]?.name || ''} · ${brand}` : `${p.name} on ${brand}`;
  const desc = p.kind === 'place' ? `${p.name}: ${[placeAddress(p), p.phone, hoursText(p.hours)].filter(Boolean).join(' · ')}` : p.tagline || `Discover ${p.name} on ${brand}.`;
  const n = n0;
  const path = pathOf(p, n);
  const image = p.kind === 'place' ? p.image : ctx.url.origin + picturePath(p);
  const total = await rankedCount(ctx.env, p, n?.slug);
  const x = p.kind === 'place' ? await placeExtras(ctx.env, p, n) : { leads: [] };
  const ssrBody = projectHtml(p, { brand, total, path, nicheName: n?.name, cityName: n?.city ? CITIES[n.city]?.name : null, cat: n?.category, noun: x.noun, leads: x.leads });
  const ssrHead = projectHead(p, { origin: ctx.url.origin, brand, path, cat: n?.category });
  const [page, boot] = await Promise.all([ctx.env.ASSETS.fetch(new Request(new URL('/index.html', ctx.url))), projectData(ctx, p).then((project) => bootTag(ctx, { project }))]);
  return new HTMLRewriter()
    .on('main#app', { element(e) { e.setInnerContent(ssrBody, { html: true }); } })
    .on('title', { element(e) { e.setInnerContent(title); } })
    .on('meta[name="description"]', { element(e) { e.setAttribute('content', desc); } })
    .on('head', {
      element(e) {
        e.append(`<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(ctx.url.origin + path)}">${image ? `<meta property="og:image" content="${esc(image)}">` : ''}${p.kind === 'place' ? '' : '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">'}
<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">${ssrHead}`, { html: true });
      },
    })
    .on('body', { element(e) { e.append(boot, { html: true }); } })
    .transform(new Response(page.body, { headers: pageHeaders(ctx) }));
}

// ---------- scoring ----------
function rankAndTier(list) {
  const earned = list.filter((p) => p.gpi > 0);
  const tiers = assignTiers(earned);
  for (const p of earned) Object.assign(p, tiers.get(p.id));
  const rest = list.filter((p) => p.gpi <= 0).sort((a, b) => a.name.localeCompare(b.name));
  rest.forEach((p, i) => { p.rank = earned.length + i + 1; p.tier = 1; });
}

export async function rebuild(env) {
  const db = env.DB;
  const t = now();
  const since = t - WINDOW_DAYS * DAY;
  const projects = (await db.prepare("SELECT * FROM projects WHERE status = 'live'").all()).results;
  const niches = (await db.prepare('SELECT slug, name, city, category FROM niches').all()).results;
  const nicheBy = new Map(niches.map((n) => [n.slug, n]));

  // Spike hold: compare the last hour's votes from new accounts to the previous week.
  const newVotes = (await db.prepare(
    `SELECT e.project_id, CAST(e.created_at / 3600000 AS INTEGER) h, COUNT(*) n FROM events e JOIN users u ON u.id = e.user_id
     WHERE e.user_id IS NOT NULL AND e.type IN ('upvote','save') AND e.created_at > ? AND u.created_at > ? AND e.held_until IS NULL AND e.status = 'ok'
     GROUP BY e.project_id, h`
  ).bind(t - 7 * DAY, t - 7 * DAY).all()).results;
  const hourNow = Math.floor(t / 3600000);
  const holds = [];
  const byProj = new Map();
  for (const r of newVotes) {
    if (!byProj.has(r.project_id)) byProj.set(r.project_id, new Map());
    byProj.get(r.project_id).set(r.h, r.n);
  }
  for (const [pid, hours] of byProj) {
    const last = (hours.get(hourNow) || 0) + (hours.get(hourNow - 1) || 0);
    const hist = [];
    for (let h = hourNow - 168; h < hourNow - 1; h++) hist.push(hours.get(h) || 0);
    if (isSpike(last, hist)) {
      holds.push(db.prepare(
        `UPDATE events SET held_until = ? WHERE project_id = ? AND type IN ('upvote','save') AND created_at > ?
         AND user_id IN (SELECT id FROM users WHERE created_at > ?)`
      ).bind(t + DAY, pid, (hourNow - 1) * 3600000, t - 7 * DAY));
    }
  }
  if (holds.length) await db.batch(holds);

  const crowd = await visitorPoints(db, t);
  const events = (await db.prepare(
    "SELECT * FROM events WHERE user_id IS NOT NULL AND created_at > ? AND status = 'ok' AND (held_until IS NULL OR held_until < ?)"
  ).bind(since, t).all()).results.concat(crowd.events);
  const users = (await db.prepare(
    'SELECT id, created_at, github_created_at FROM users WHERE id IN (SELECT DISTINCT user_id FROM events WHERE created_at > ? AND user_id IS NOT NULL)'
  ).bind(since).all()).results;
  const diversity = new Map();
  for (const e of events) if (e.user_id) {
    if (!diversity.has(e.user_id)) diversity.set(e.user_id, new Set());
    diversity.get(e.user_id).add(e.project_id);
  }
  const actors = new Map(users.map((u) => [u.id, {
    userId: u.id,
    platformAgeDays: (t - u.created_at) / DAY,
    githubAgeDays: u.github_created_at ? (t - u.github_created_at) / DAY : 0,
    distinctProjects: diversity.get(u.id)?.size || 0,
  }]));
  const marks = (await db.prepare('SELECT * FROM maker_marks').all()).results;
  const makers = new Map();
  for (const m of marks) {
    if (!makers.has(m.user_id)) makers.set(m.user_id, { userIds: new Set([m.user_id]), visitorIds: new Set(), ipHashes: new Set() });
    makers.get(m.user_id)[m.kind === 'ip' ? 'ipHashes' : 'visitorIds'].add(m.value);
  }
  // Counting visitors reads the whole table, so that happens once a day. In between, the last count stays.
  const newDay = !(await db.prepare('SELECT 1 FROM history WHERE day = ?').bind(dayOf(t)).first());
  const visitors = new Map(newDay
    ? (await db.prepare("SELECT project_id, COUNT(DISTINCT visitor_id) n FROM events WHERE type IN ('open','return') AND created_at > ? GROUP BY project_id").bind(since).all()).results.map((r) => [r.project_id, r.n])
    : projects.map((p) => [p.id, activityOf(p).visitors]));
  const evByProject = new Map();
  for (const e of events) {
    if (!evByProject.has(e.project_id)) evByProject.set(e.project_id, []);
    evByProject.get(e.project_id).push(e);
  }

  const held = new Map((await db.prepare(
    "SELECT project_id, COUNT(*) n FROM events WHERE user_id IS NOT NULL AND held_until > ? AND status = 'ok' GROUP BY project_id"
  ).bind(t).all()).results.map((r) => [r.project_id, r.n]));

  const stored = (p) => JSON.stringify([p.gpi, p.rank ?? null, p.tier, p.breakdown, p.symbol]);
  const before = new Map(projects.map((p) => [p.id, stored(p)]));
  const symbols = new Set(projects.map((p) => p.symbol));
  for (const p of [...projects].sort((a, b) => a.slug.localeCompare(b.slug))) {
    if (symbolOptions(p.name).includes(p.symbol)) continue; // new, or renamed to something its symbol doesn't fit
    p.symbol = pickSymbol(p.name, symbols);
    symbols.add(p.symbol);
  }

  for (const p of projects) {
    const known = makers.get(p.maker_id);
    // Whoever submitted the site counts as its maker, signed in or not.
    const maker = {
      userIds: new Set([p.maker_id]),
      visitorIds: new Set([...(known?.visitorIds || []), p.submit_visitor].filter(Boolean)),
      ipHashes: new Set([...(known?.ipHashes || []), p.submit_ip].filter(Boolean)),
    };
    const evs = evByProject.get(p.id) || [];
    const { rows: others, people } = crowd.apps.get(p.id) || {};
    const r = score(evs, { now: t, actors, maker, others, people });
    p.trend = trend(evs, { now: t, actors, maker, others, people });
    p.gpi = r.gpi;
    p.breakdown = JSON.stringify({ S: Math.round(r.S * 10) / 10, bySignal: r.bySignal, counts: r.counts, discounted: r.discounted, held: held.get(p.id) || 0, people: r.people, visitors: visitors.get(p.id) || 0 });
  }

  // Fresh projects sit in the launch lane; the rest compete on the grid.
  // Preloaded (unclaimed) listings skip the launch lane. Entries with no genuine points yet
  // all start as equal pixels, after everyone who has earned some.
  const ranked = projects.filter((p) => !isFresh(p, t));
  const fresh = projects.filter((p) => isFresh(p, t)).sort((a, b) => b.created_at - a.created_at);
  rankAndTier(ranked);
  for (const p of fresh) { p.rank = null; p.tier = 2; }
  // A listing in a niche is ranked within it: "#3 of 40 pizza places in Daytona Beach".
  for (const n of niches) {
    const inN = ranked.filter((p) => p.niche === n.slug).map((p) => ({ ...p }));
    rankAndTier(inN);
    const byId = new Map(inN.map((x) => [x.id, x]));
    for (const p of ranked) if (byId.has(p.id)) { p.rank = byId.get(p.id).rank; p.tier = byId.get(p.id).tier; }
  }

  // Most apps don't change in an hour. Their rows are written once a day, which keeps the "as of" date on their pages right.
  const updates = projects.filter((p) => stored(p) !== before.get(p.id) || !p.scored_at || dayOf(p.scored_at) !== dayOf(t)).map((p) => db.prepare('UPDATE projects SET gpi = ?, rank = ?, tier = ?, breakdown = ?, scored_at = ?, symbol = ? WHERE id = ?')
    .bind(p.gpi, p.rank ?? null, p.tier, p.breakdown, t, p.symbol, p.id));
  const tile = (p, extra = {}) => ({
    slug: p.slug, name: p.name, tagline: p.tagline, icon: p.icon, color: p.color, category: p.category, symbol: p.symbol,
    niche: p.niche, forSale: !!p.for_sale, gpi: p.gpi, rank: p.rank, tier: p.tier, isDemo: !!p.is_demo, createdAt: p.created_at, trend: p.trend,
    kind: p.kind || 'site', claimed: p.claimed !== 0, locality: p.locality, address: p.address, neighborhood: p.neighborhood,
    path: pathOf(p, nicheBy.get(p.niche)), ...extra,
  });
  const snap = (key, list, lane, meta = {}) => db.prepare('INSERT OR REPLACE INTO snapshots VALUES (?, ?, ?)')
    .bind(key, JSON.stringify({ niche: key, ...meta, updatedAt: t, grid: list, fresh: lane.map((p) => tile(p)) }), t);
  const sorted = [...ranked].sort((a, b) => a.rank - b.rank);
  // The front page is the apps grid; local places live only in their own niches.
  const apps = sorted.filter((p) => p.kind !== 'place' && !p.niche).map((p) => ({ ...p }));
  rankAndTier(apps);
  const at = new Map(apps.map((p) => [p.id, { rank: p.rank, tier: p.tier }]));
  const gems = pickGems(apps.map((p) => ({ slug: p.slug, host: p.host, tier: at.get(p.id).tier, visitors: visitors.get(p.id) || 0 })), t);
  updates.push(snap('_all', apps.map((p) => tile(p, at.get(p.id))), fresh.filter((p) => p.kind !== 'place'), { gems, ranked: ranked.reduce((m, p) => Math.max(m, p.rank), 0) }));
  // Each run replaces today's row, so the last one of the day stays.
  const day = [...apps.map((p) => ({ ...p, ...at.get(p.id) })), ...fresh.filter((p) => p.kind !== 'place' && !p.niche)];
  updates.push(db.prepare('INSERT OR REPLACE INTO history VALUES (?, ?)')
    .bind(dayOf(t), JSON.stringify(day.map((p) => [p.slug, p.name, p.symbol, p.category, p.rank ?? null, p.tier, p.gpi]))));
  for (const n of niches) {
    const inN = sorted.filter((p) => p.niche === n.slug).sort((a, b) => a.rank - b.rank);
    const noun = CATS[n.category]?.noun;
    updates.push(snap(n.slug, inN.map((p) => tile(p, noun ? { reason: rankReason({ ...p, scored_at: t }, { total: inN.length, noun, asOf: t }) } : {})), fresh.filter((p) => p.niche === n.slug), { name: n.name, city: n.city, category: n.category, ranked: inN.length }));
  }
  // D1 batches are limited in size; send in chunks.
  for (let i = 0; i < updates.length; i += 50) await db.batch(updates.slice(i, i + 50));
  if (newDay) await db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t).run();
  memory.clear();
  return { projects: projects.length, events: events.length, held: holds.length };
}

// Pages the browser draws by itself, and whether they start from the grid.
const SHELLS = { '/trending': true, '/new': true, '/saved': false, '/me': false, '/admin': false };

// ---------- router ----------
export default {
  async fetch(req, env, ectx) {
    const url = new URL(req.url);
    const better = betterAddress(req.url, env.CANONICAL_HOST);
    if (better) return Response.redirect(better, req.method === 'GET' || req.method === 'HEAD' ? 301 : 308);
    const path = url.pathname;
    const first = path.split('/')[1] || '';
    const isApp = path === '/' || path in SHELLS || ['sitemap.xml', 'robots.txt', 'llms.txt', 'methodology', 'about', 'privacy', 'api', 'auth', 'go', 'p', 'picture', 'n', 'qr'].includes(first) || (LOCAL && !!CITIES[first]);
    if (!isApp) return env.ASSETS.fetch(req);
    // Same-origin check for state-changing requests (webhooks are the exception).
    if (req.method !== 'GET' && !path.startsWith('/api/hook/')) {
      const origin = req.headers.get('origin');
      if (origin && origin !== url.origin) return err(403, 'Cross-site request refused');
    }
    if (await tooMany(req, env, path)) return json({ error: 'Too many requests. Please wait a minute and try again.' }, 429, { 'retry-after': '60' });
    const shot = path.match(/^\/picture\/([a-z0-9-]+)\.png$/);
    if (shot) return sharePicture(req, env, ectx, shot[1]);
    const ctx = await context(req, env);
    const waitUntil = (p) => ectx.waitUntil(p);
    let res;
    try {
      let m;
      if (path === '/') res = await listPage(ctx, ctx.niche);
      else if (path in SHELLS) res = await withSsr(ctx, { niche: SHELLS[path] ? ctx.niche || '_all' : null });
      else if (path === '/methodology' && !LOCAL) res = Response.redirect(`${url.origin}/about`, 301);
      else if (path === '/methodology') res = await withSsr(ctx, { title: `How the ranking works · ${env.BRAND_NAME || 'Comuna'}`, description: 'How Comuna ranks local businesses from genuine engagement.', head: `<link rel="canonical" href="${url.origin}/methodology">`, body: methodologyHtml(env.BRAND_NAME || 'Comuna') });
      else if (path === '/privacy') res = await withSsr(ctx, { title: `Privacy · ${env.BRAND_NAME || 'Comuna'}`, description: 'What Comuna stores about you, why, and for how long.', head: `<link rel="canonical" href="${url.origin}/privacy">`, body: privacyHtml(env.BRAND_NAME || 'Comuna', env.CONTACT_EMAIL, !!env.GA_ID) });
      else if (path === '/about') res = await withSsr(ctx, { title: `How the Genuine Popularity Index works · ${env.BRAND_NAME || 'Comuna'}`, description: 'Comuna is the home for indie apps built with AI. How each app is ranked by real people, and why placement is never for sale.', head: `<link rel="canonical" href="${url.origin}/about">`, body: '<article class="ssr prose"><h1>How the Genuine Popularity Index works</h1><p>Comuna is the home for indie apps built with AI. While the grid is young, it also shows some well-known AI tools, which were not necessarily made with AI.</p><p>Every project gets a score each hour from real people visiting, sharing, saving and coming back. Rank decides tile size, and size is never for sale.</p></article>' });
      else if ((m = path.match(/^\/([a-z0-9-]+)\/?$/)) && LOCAL && CITIES[m[1]]) res = await cityPage(ctx, m[1]);
      else if ((m = path.match(/^\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/)) && CITIES[m[1]] && CATS[m[2]]) res = await categoryPage(ctx, m[1], m[2]);
      else if ((m = path.match(/^\/([a-z0-9-]+)\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/)) && CITIES[m[1]] && CATS[m[2]]) {
        const p = await projectBySlug(env, m[3]);
        res = p && p.niche === nicheSlug(m[1], m[2]) ? await profilePage(ctx, m[3]) : await withSsr(ctx, { title: 'Not found', head: '', body: '<h1>Not found</h1>', status: 404 });
      }
      else if (path === '/robots.txt') res = new Response(robots(url.origin), { headers: { 'content-type': 'text/plain' } });
      else if (path === '/sitemap.xml') {
        const ns = (await env.DB.prepare('SELECT * FROM niches').all()).results;
        const nb = new Map(ns.map((n) => [n.slug, n]));
        const ps = (await env.DB.prepare("SELECT slug, niche, scored_at, created_at FROM projects WHERE status = 'live'").all()).results;
        const urls = [{ path: '/' }, { path: '/about' }, { path: '/privacy' },
          ...(LOCAL ? [{ path: '/methodology' }, ...Object.keys(CITIES).map((c) => ({ path: `/${c}` })), ...ns.filter((n) => n.city).map((n) => ({ path: `/${n.city}/${n.category}` }))] : []),
          ...ps.map((p) => ({ path: pathOf(p, nb.get(p.niche)), lastmod: p.scored_at || p.created_at }))];
        res = new Response(sitemap(url.origin, urls), { headers: { 'content-type': 'application/xml' } });
      } else if (path === '/llms.txt') {
        const apps = (await env.DB.prepare("SELECT slug, name, tagline, category FROM projects WHERE status = 'live' AND kind != 'place' AND niche IS NULL ORDER BY (rank IS NULL), rank, name LIMIT 50").all()).results;
        res = new Response(llmsTxt(url.origin, env.BRAND_NAME || 'Comuna', LOCAL ? await allCities(env, 3) : [], apps), { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
      else if (path === '/api/config') res = json(await configData(ctx));
      else if (path === '/api/waiting') res = await apiWaiting(ctx);
      else if (path === '/api/grid') res = await apiGrid(ctx);
      else if (path === '/api/me') res = json(await meData(ctx));
      else if (path === '/api/saved') res = await apiSaved(ctx);
      else if (path === '/api/human' && req.method === 'POST') res = await apiHuman(ctx);
      else if (path === '/api/submit' && req.method === 'POST') res = await apiSubmit(ctx, waitUntil);
      else if (path.startsWith('/api/admin/')) res = await apiAdmin(ctx, path, waitUntil);
      else if ((m = path.match(/^\/api\/project\/([a-z0-9-]+)$/))) res = req.method === 'POST' ? await apiUpdateProject(ctx, m[1], waitUntil) : await apiProject(ctx, m[1]);
      else if ((m = path.match(/^\/api\/view\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiView(ctx, m[1], waitUntil);
      else if ((m = path.match(/^\/api\/arrive\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiArrive(ctx, m[1]);
      else if ((m = path.match(/^\/api\/share\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiShare(ctx, m[1]);
      else if ((m = path.match(/^\/api\/vote\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiVote(ctx, m[1]);
      else if ((m = path.match(/^\/api\/hook\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiHook(ctx, m[1]);
      else if ((m = path.match(/^\/go\/([a-z0-9-]+)$/))) res = await go(ctx, m[1], waitUntil);
      else if ((m = path.match(/^\/api\/act\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiAct(ctx, m[1]);
      else if ((m = path.match(/^\/api\/findus\/([a-z0-9-]+)$/)) && req.method === 'POST') res = await apiFindUs(ctx, m[1]);
      else if ((m = path.match(/^\/qr\/([a-z0-9-]+)\.svg$/))) res = await qrSvg(ctx, m[1]);
      else if ((m = path.match(/^\/p\/([a-z0-9-]+)\/?$/))) {
        const p = await projectBySlug(env, m[1]);
        const n = p && await nicheOf(env, p.niche);
        const moved = !p && await env.DB.prepare("SELECT p.slug FROM old_slugs o JOIN projects p ON p.id = o.project_id WHERE o.slug = ? AND p.status = 'live'").bind(m[1]).first();
        res = moved ? Response.redirect(`${url.origin}/p/${moved.slug}${url.search}`, 301) : n?.city ? Response.redirect(`${url.origin}${pathOf(p, n)}${url.search}`, 301) : await profilePage(ctx, m[1]);
      }
      else if ((m = path.match(/^\/n\/([a-z0-9-]+)\/?$/)) && (await nicheOf(env, m[1]))?.city) {
        const n = await nicheOf(env, m[1]);
        res = Response.redirect(`${url.origin}/${n.city}/${n.category}`, 301);
      }
      else if ((m = path.match(/^\/n\/([a-z0-9-]+)\/?$/))) res = await listPage(ctx, m[1]);
      else if ((m = path.match(/^\/api\/claim\/([a-z0-9-]+)(\/verify)?$/)) && req.method === 'POST') res = await apiClaim(ctx, m[1], !!m[2], waitUntil);
      else if (path.startsWith('/auth/')) res = await auth(ctx, path);
      else res = err(404, 'Not found');
    } catch (e) {
      console.error(path, e?.stack || e);
      res = err(500, ctx.user?.is_admin ? `Something went wrong: ${e?.message || e}` : 'Something went wrong');
    }
    return finish(ctx, res);
  },
  // Minute 7: rescore. Minute 37: one finder step. Separate runs, because each has its own 10 ms of CPU on the free plan.
  async scheduled(event, env, ectx) {
    if (new Date(event.scheduledTime).getUTCMinutes() === 37) {
      ectx.waitUntil(runFinder(env).then((r) => console.log('finder', JSON.stringify(r))));
      return;
    }
    ectx.waitUntil(rebuild(env).then((r) => console.log('rescored', JSON.stringify(r))));
  },
};
