// Finds small AI-built apps on GitHub, where makers label their own projects and link the live app.
// Off until an admin switches it on. It takes one small step an hour, so each run stays inside the
// free plan's CPU time, and it uses at most DAILY_FINDS of the shared AI checks (src/review.js) a day.
import { normalizeUrl } from './meta.js';

export const MODES = ['off', 'review', 'on']; // review: finds wait for an admin. on: they go live after the AI check.
export const DAILY_FINDS = 10;
const MAX_WAITING = 20;     // review mode pauses here, so the admin list never floods
const LOW_QUEUE = 5;        // search again when fewer candidates than this are left
const PER_PAGE = 30;
const MAX_PAGES = 10;
export const TOPICS = ['vibe-coded', 'vibecoded', 'vibe-coding', 'vibecoding', 'built-with-claude', 'built-with-ai', 'made-with-ai', 'lovable', 'ai-generated'];

// Addresses that are never the app itself: code, packages, documents, stores, social and preview links.
const NOT_AN_APP = /(^|\.)(github\.com|gitlab\.com|npmjs\.com|pypi\.org|crates\.io|readthedocs\.io|marketplace\.visualstudio\.com|chromewebstore\.google\.com|chrome\.google\.com|play\.google\.com|apps\.apple\.com|docs\.google\.com|drive\.google\.com|sites\.google\.com|huggingface\.co|hub\.docker\.com|arxiv\.org|youtube\.com|youtu\.be|x\.com|twitter\.com|linkedin\.com|instagram\.com|facebook\.com|reddit\.com|medium\.com|dev\.to|substack\.com|discord\.gg|discord\.com|t\.me|ko-fi\.com|patreon\.com|gumroad\.com|itch\.io|steamcommunity\.com|curseforge\.com|modrinth\.com|f-droid\.org|thunderstore\.io|atomgit\.com|gitcode\.com|lovable\.dev|v0\.app|replit\.com|bolt\.new|claude\.ai|chatgpt\.com)$/;
// Free hosting: the maker has no domain of their own. Such apps can still be listed by their makers.
const FREE_HOST = /(^|\.)(github\.io|gitlab\.io|codeberg\.page|vercel\.app|now\.sh|netlify\.app|netlify\.com|pages\.dev|workers\.dev|web\.app|firebaseapp\.com|run\.app|lovable\.app|lovableproject\.com|bolt\.host|replit\.app|repl\.co|replit\.dev|base44\.app|manus\.space|onrender\.com|railway\.app|fly\.dev|herokuapp\.com|surge\.sh|glitch\.me|streamlit\.app|hf\.space|deno\.dev|deno\.net|val\.run|azurewebsites\.net|azurestaticapps\.net|amplifyapp\.com|cloudfront\.net|amazonaws\.com|chatgpt\.site|claude\.site|neocities\.org|tiiny\.site|framer\.app|framer\.website|webflow\.io|wixsite\.com|wordpress\.com|blogspot\.com|notion\.site|carrd\.co|is-a\.dev|js\.org|eu\.org|duckdns\.org|ts\.net|ngrok\.app|ngrok-free\.app)$/;
const PREVIEW = /^(docs?|blog|api|id-preview--.*)\./;
// Projects for developers, collections, portfolios and coursework rather than something a visitor can use.
const NOT_FOR_VISITORS = /\b(mcp|sdks?|cli|api|framework|librar(y|ies)|boilerplate|templates?|starter|plugins?|extension|middleware|awesome|curated|agents?|skills?|prompts?|benchmark|dataset|tutorials?|courses?|workshop|bootcamp|assignment|homework|hackathon|portfolio|landing page|checklist|proxy|jailbreak|exploit|cheats?|iptv|emulator|casino|betting|airdrop|token|trading bot|self-hosted|(game |physics |rendering )?engine|compiler|(programming|scripting) language|dsl|toolkit|toolchain|design system|ide|harness|gateway|llms?|codex|claude code|cursor|supabase|terminal|tui|repositor(y|ies)|codebase|devops|kubernetes|docker|linux kernel|mod for|mods|vibe[ -]?cod(ing|ers?)|developers?|devs)\b/i;

// One GitHub search result -> { host, url, repo }, or null when it isn't an app a visitor could try.
export function candidate(r) {
  if (!r || r.fork || r.archived || r.disabled) return null;
  const url = normalizeUrl(r.homepage);
  const about = String(r.description || '').trim();
  if (!url || about.length < 20) return null;
  const host = new URL(url).hostname.replace(/^www\./, '');
  if (NOT_AN_APP.test(host) || FREE_HOST.test(host) || PREVIEW.test(host)) return null;
  // Topics are left out: makers of real apps also tag the tools they used, such as "mcp" or "claude-code".
  if (NOT_FOR_VISITORS.test(`${String(r.name || '').replace(/[-_.]/g, ' ')} ${about}`)) return null;
  return { host, url, repo: String(r.full_name) };
}

export function searchUrl(topic, page, t) {
  const since = new Date(t - 90 * 86400000).toISOString().slice(0, 10);
  // At least one star: someone other than a bot looked at it. At most 300: still little known.
  const q = `topic:${topic} fork:false archived:false stars:1..300 pushed:>${since}`;
  return `https://api.github.com/search/repositories?${new URLSearchParams({ q, sort: 'updated', order: 'desc', per_page: PER_PAGE, page })}`;
}

// Topics take turns; every full round looks one page deeper, then starts again at the newest.
export function nextSearch(cursor) {
  const n = Number.isInteger(cursor) && cursor >= 0 ? cursor % (TOPICS.length * MAX_PAGES) : 0;
  return { topic: TOPICS[n % TOPICS.length], page: Math.floor(n / TOPICS.length) + 1, next: n + 1 };
}

const getConfig = async (db, key) => (await db.prepare('SELECT value FROM config WHERE key = ?').bind(key).first())?.value;
const setConfig = (db, key, value) => db.prepare('INSERT OR REPLACE INTO config (key, value) VALUES (?, ?)').bind(key, String(value));

export async function finderMode(db) {
  const m = await getConfig(db, 'finder_mode');
  return MODES.includes(m) ? m : 'off';
}
export const setFinderMode = (db, mode) => setConfig(db, 'finder_mode', mode).run();

async function search(env, t) {
  const db = env.DB;
  const { topic, page, next } = nextSearch(Number(await getConfig(db, 'finder_cursor')) || 0);
  const headers = { accept: 'application/vnd.github+json', 'user-agent': 'Comuna', 'x-github-api-version': '2022-11-28' };
  // The sign-in app's own key raises GitHub's limit for public data. Without it, Cloudflare's shared addresses can be refused.
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) headers.authorization = `Basic ${btoa(`${env.GITHUB_CLIENT_ID}:${env.GITHUB_CLIENT_SECRET}`)}`;
  const res = await fetch(searchUrl(topic, page, t), { headers, signal: AbortSignal.timeout(10000) });
  if (!res.ok) return { step: 'search', topic, page, error: `GitHub answered ${res.status}` }; // same page again next hour
  const items = (await res.json()).items || [];
  const found = new Map();
  for (const r of items) { const c = candidate(r); if (c && !found.has(c.host)) found.set(c.host, c); }
  const res2 = await db.batch([
    setConfig(db, 'finder_cursor', next),
    ...[...found.values()].map((c) => db.prepare(
      'INSERT OR IGNORE INTO finds (host, url, repo, found_at) SELECT ?1, ?2, ?3, ?4 WHERE NOT EXISTS (SELECT 1 FROM projects WHERE host = ?1)'
    ).bind(c.host, c.url, c.repo, t)),
  ]);
  return { step: 'search', topic, page, seen: items.length, added: res2.slice(1).reduce((n, r) => n + (r.meta?.changes || 0), 0) };
}

// One step. deps: { readSiteMeta, review(host, meta) -> {ok, later, reason, category}, list(find, meta, review, live) }
export async function finderStep(env, t, deps) {
  const db = env.DB;
  const mode = await finderMode(db);
  if (mode === 'off') return { step: 'off' };
  const today = Math.floor(t / 86400000) * 86400000;
  const n = await db.prepare(
    `SELECT (SELECT COUNT(*) FROM finds WHERE status = 'new') fresh,
            (SELECT COUNT(*) FROM finds WHERE checked_at >= ?1) checked,
            (SELECT COUNT(*) FROM finds f JOIN projects p ON p.host = f.host WHERE f.status = 'waiting' AND p.status = 'pending') waiting`
  ).bind(today).first();
  // Searching and checking alternate by hour, so a low queue refills without stopping the checks.
  const even = Math.floor(t / 3600000) % 2 === 0;
  if (!n.fresh || (n.fresh < LOW_QUEUE && even)) return search(env, t);
  if (n.checked >= DAILY_FINDS) return { step: 'done for today' };
  if (mode === 'review' && n.waiting >= MAX_WAITING) return { step: 'waiting for the admin' };

  const f = await db.prepare("SELECT * FROM finds WHERE status = 'new' ORDER BY found_at, host LIMIT 1").first();
  const close = async (status, reason) => {
    await db.prepare('UPDATE finds SET status = ?, reason = ?, checked_at = ? WHERE host = ?').bind(status, String(reason || '').slice(0, 200), t, f.host).run();
    return { step: 'check', host: f.host, status, reason };
  };
  const meta = await deps.readSiteMeta(f.url);
  if (!meta.ok) return close('skipped', meta.error);
  // Visitors choose by the description, so a site without one isn't worth a tile.
  if ((meta.description || '').length < 20) return close('skipped', 'The site has no description of itself');
  const host = new URL(meta.url).hostname.replace(/^www\./, '');
  if (NOT_AN_APP.test(host)) return close('skipped', 'The address leads to another kind of site');
  if (FREE_HOST.test(host)) return close('skipped', 'On free hosting, not its own domain');
  if (await db.prepare('SELECT 1 FROM projects WHERE host = ?').bind(host).first()) return close('skipped', 'Already listed');
  const review = await deps.review(host, meta);
  if (review.later) return { step: 'check', host: f.host, status: 'new', reason: review.reason }; // no allowance left; stays in the queue
  if (!review.ok) return close('skipped', review.reason);
  await deps.list({ ...f, host }, meta, review, mode === 'on');
  return close(mode === 'on' ? 'listed' : 'waiting', review.reason);
}
