// Genuine Popularity Index (GPI).
// GPI = 100 * log10(1 + S), S = sum(weight * genuineness * decay) over the last 30 days, after caps.
// Pure functions only, so it can be unit-tested without Cloudflare.

import { dayShuffle } from '../public/look.js';

export const DAY = 86400000;
export const WINDOW_DAYS = 30;
export const HALF_LIFE_DAYS = 7;
export const PER_PERSON_CAP = 8;
export const SOURCE_SHARE_CAP = 0.4;
export const SOURCE_CAP_FLOOR = 20;
export const RING_MIN = 3;
export const TREND_DAYS = 3;

export const ANONYMOUS_TRUST = 0.3;

export const WEIGHTS = {
  click: 1,    // outbound click to the maker's site, once per person per day
  share: 2,    // new visitor arriving through the maker's own share link
  reshare: 3,  // new visitor arriving through a link someone else shared
  upvote: 3,
  return: 3,   // came back to the profile on a different day
  save: 4,
  signup: 8,   // confirmed by the maker's webhook
  // Local places: what people do when they actually mean to go.
  open: 1,      // first time a person opens the place's page
  website: 2,   // tapped through to the place's website
  menu: 2,      // opened the menu
  directions: 4, // asked for directions
  call: 4,      // tapped to call
};

export const LABELS = {
  click: 'Outbound clicks', share: 'Share-link visitors', reshare: 'Reshared-link visitors',
  upvote: 'Upvotes', return: 'Return visits', save: 'Saves', signup: 'Confirmed signups',
  open: 'Page opens', website: 'Website or map taps', menu: 'Menu taps', directions: 'Directions requests', call: 'Calls',
};

// Signals shown for each kind of listing.
export const SIGNALS = {
  site: ['click', 'share', 'reshare', 'upvote', 'return', 'save', 'signup'],
  place: ['call', 'directions', 'website', 'menu', 'open', 'return', 'share', 'reshare', 'upvote', 'save'],
};

// Tiers by rank percentile. Fixed share of big slots keeps the page readable.
export const TIERS = [
  { size: 5, name: 'Hero', upTo: 0.01 },
  { size: 4, name: 'Large', upTo: 0.05 },
  { size: 3, name: 'Medium', upTo: 0.15 },
  { size: 2, name: 'Wide', upTo: 0.35 },
  { size: 1, name: 'Pixel', upTo: 1 },
];

export const decay = (ageMs) => Math.pow(0.5, ageMs / (HALF_LIFE_DAYS * DAY));

// Trust of the person behind an action, 0..1.
// actor: { userId, platformAgeDays, githubAgeDays, distinctProjects }
export function trust(actor) {
  if (!actor || !actor.userId) return ANONYMOUS_TRUST;
  let t = 0.2 + 0.8 * Math.min(1, (actor.platformAgeDays || 0) / 30);
  if ((actor.githubAgeDays || 0) >= 365) t = Math.max(t, 0.6);
  if ((actor.distinctProjects || 0) >= 5) t += 0.1;
  return Math.min(1, t);
}

export const isNewAccount = (a) => !!a?.userId && (a.platformAgeDays || 0) < 7 && (a.githubAgeDays || 0) < 30;

// Independence from the maker: 0 for the maker, their devices and networks.
export function independence(ev, maker) {
  if (!maker) return 1;
  if (ev.user_id && maker.userIds?.has(ev.user_id)) return 0;
  if (ev.visitor_id && maker.visitorIds?.has(ev.visitor_id)) return 0;
  if (ev.ip_hash && maker.ipHashes?.has(ev.ip_hash)) return 0;
  return 1;
}

// Groups of new accounts voting on the same project from the same network in the same hour
// share one vote between them.
export function ringFactors(events, actors) {
  const groups = new Map();
  for (const ev of events) {
    if (ev.type !== 'upvote' && ev.type !== 'save') continue;
    if (!isNewAccount(actors.get(ev.user_id))) continue;
    const key = `${ev.type}|${ev.asn || 0}|${Math.floor(ev.created_at / 3600000)}`;
    groups.set(key, (groups.get(key) || 0) + 1);
  }
  const f = new Map();
  for (const ev of events) {
    if (ev.type !== 'upvote' && ev.type !== 'save') continue;
    if (!isNewAccount(actors.get(ev.user_id))) continue;
    const n = groups.get(`${ev.type}|${ev.asn || 0}|${Math.floor(ev.created_at / 3600000)}`);
    if (n >= RING_MIN) f.set(ev.id, 1 / n);
  }
  return f;
}

// events: rows for ONE project within the window, status ok and not held.
// actors: Map userId -> actor info. maker: { userIds:Set, visitorIds:Set, ipHashes:Set }.
// others, people: this project's rows from src/visitors.js and its number of visitors, for the actions that are not in events.
export function score(events, { now = Date.now(), actors = new Map(), maker = null, others = [], people: visitors = 0 } = {}) {
  const rings = ringFactors(events, actors);
  const perActor = new Map();
  const bySignal = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, 0]));
  const counts = Object.fromEntries(Object.keys(WEIGHTS).map((k) => [k, 0]));
  let discounted = 0;

  for (const ev of events) {
    const w = WEIGHTS[ev.type];
    if (!w) continue;
    const age = now - ev.created_at;
    if (age > WINDOW_DAYS * DAY || age < -60000) continue;
    const actor = actors.get(ev.user_id) || { userId: ev.user_id || null };
    const g = trust(actor) * (ev.human ? 1 : 0.5) * independence(ev, maker) * (rings.get(ev.id) ?? 1);
    const pts = w * g * decay(Math.max(0, age));
    counts[ev.type]++;
    if (g < 0.05) discounted++;
    const key = ev.user_id ? `u:${ev.user_id}` : `v:${ev.visitor_id || ev.ip_hash || ev.id}`;
    const a = perActor.get(key) || { total: 0, items: [] };
    a.total += pts;
    a.items.push({ type: ev.type, pts, source: ev.source || 'direct' });
    perActor.set(key, a);
  }

  // Per-person cap: scale a person's points down to the cap.
  const bySource = new Map();
  const items = [];
  for (const a of perActor.values()) {
    const k = a.total > PER_PERSON_CAP ? PER_PERSON_CAP / a.total : 1;
    for (const it of a.items) {
      const p = it.pts * k;
      items.push({ ...it, pts: p });
      bySource.set(it.source, (bySource.get(it.source) || 0) + p);
    }
  }

  for (const o of others) {
    counts[o.type] += o.n;
    if (o.mine) { discounted += o.n; continue; }
    items.push(o);
    bySource.set(o.source, (bySource.get(o.source) || 0) + o.pts);
  }

  // Per-source cap: no single source above 40% of the total (with a small floor so a
  // brand-new project with one source isn't zeroed).
  const total = [...bySource.values()].reduce((x, y) => x + y, 0);
  const srcScale = new Map();
  for (const [src, v] of bySource) {
    const others = total - v;
    const cap = Math.max((SOURCE_SHARE_CAP / (1 - SOURCE_SHARE_CAP)) * others, SOURCE_CAP_FLOOR);
    srcScale.set(src, v > cap ? cap / v : 1);
  }
  let S = 0;
  for (const it of items) {
    const p = it.pts * srcScale.get(it.source);
    bySignal[it.type] += p;
    S += p;
  }
  const people = [...perActor.values()].filter((a) => a.total > 0).length + visitors;
  return { S, gpi: gpiFromPoints(S), bySignal, counts, discounted, people };
}

// Trending: the same genuine points and caps, counting only the last few days.
export const trend = (events, opts) => Math.round(100 * score(events.filter((e) => opts.now - e.created_at <= TREND_DAYS * DAY),
  { ...opts, others: opts.others?.map((o) => ({ ...o, pts: o.recent_pts })) }).S) / 100;

export const gpiFromPoints = (S) => Math.round(100 * Math.log10(1 + Math.max(0, S)));

// projects: [{ id, gpi, created_at }] -> Map id -> { rank, tier }
export function assignTiers(projects) {
  const sorted = [...projects].sort((a, b) => b.gpi - a.gpi || a.created_at - b.created_at);
  const n = sorted.length;
  const out = new Map();
  sorted.forEach((p, i) => {
    const tier = TIERS.find((t) => i < Math.max(1, Math.round(t.upTo * n)));
    out.set(p.id, { rank: i + 1, tier: tier.size });
  });
  return out;
}

// Spike hold: true when the last hour's new-account votes are far above this project's norm.
export function isSpike(lastHourNew, hourlyHistory) {
  const n = hourlyHistory.length || 1;
  const mean = hourlyHistory.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(hourlyHistory.reduce((a, b) => a + (b - mean) ** 2, 0) / n);
  return lastHourNew >= 20 && lastHourNew > mean + 4 * sd;
}

// Undiscovered gems: a few apps that fewer people have opened than most, a new set each day.
// Being picked adds no points and changes no rank. Apps that are famous already only fill empty spots.
export const GEMS = 3;
const FAMOUS = new Set(['lovable.dev', 'bolt.new', 'v0.app', 'cursor.com', 'replit.com', 'windsurf.com', 'devin.ai', 'perplexity.ai', 'elevenlabs.io', 'suno.com',
  'runwayml.com', 'runway.com', 'gamma.app', 'krea.ai', 'ideogram.ai', 'pika.art', 'heygen.com', 'descript.com', 'otter.ai', 'granola.ai', 'napkin.ai', 'warp.dev',
  'phind.com', 'character.ai', 'poe.com', 'jasper.ai']);
// projects: [{ slug, host, visitors, tier }]
export function pickGems(projects, now = Date.now()) {
  const seen = projects.map((p) => p.visitors || 0).sort((a, b) => a - b);
  const median = seen[Math.floor((seen.length - 1) / 2)] || 0;
  const order = dayShuffle(now);
  const famous = (p) => FAMOUS.has(String(p.host || '').replace(/^www\./, ''));
  return projects.filter((p) => (p.visitors || 0) <= median && (p.tier || 1) <= 2)
    .sort((a, b) => famous(a) - famous(b) || order(a.slug) - order(b.slug)).slice(0, GEMS).map((p) => p.slug);
}
