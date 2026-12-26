import test from 'node:test';
import assert from 'node:assert/strict';
import { candidate, nextSearch, searchUrl, finderStep, TOPICS, DAILY_FINDS } from '../src/finder.js';

const repo = (o = {}) => ({ full_name: 'ann/cookable', name: 'cookable', homepage: 'https://www.cookable.app/', description: 'Tells you what you can cook with what is in your kitchen', ...o });

test('keeps apps a visitor can try', () => {
  assert.deepEqual(candidate(repo()), { host: 'cookable.app', url: 'https://www.cookable.app/', repo: 'ann/cookable' });
  assert.equal(candidate(repo({ homepage: 'https://cookable.dev' })).host, 'cookable.dev');
  assert.equal(candidate(repo({ homepage: 'https://cookable.ann.dev' })).host, 'cookable.ann.dev');
});

test('drops apps on free hosting', () => {
  for (const h of ['ann.github.io/cookable', 'cookable.vercel.app', 'cookable.netlify.app', 'cookable.pages.dev', 'cookable.ann.workers.dev', 'cookable.lovable.app'])
    assert.equal(candidate(repo({ homepage: `https://${h}` })), null, h);
});

test('drops code, stores, previews, developer tools and repos without a site', () => {
  for (const o of [{ homepage: '' }, { homepage: null }, { homepage: 'https://github.com/ann/cookable' }, { homepage: 'https://apps.apple.com/x' }, { homepage: 'https://docs.cookable.app' },
    { homepage: 'https://id-preview--12.lovable.app' }, { homepage: 'http://127.0.0.1:3000' }, { homepage: 'javascript:alert(1)' }, { fork: true }, { archived: true }, { description: 'App' },
    { description: 'An MCP server that gives agents a kitchen' }, { name: 'my-portfolio' }, { description: 'A curated list of cooking applications' }]) {
    assert.equal(candidate(repo(o)), null, JSON.stringify(o));
  }
  assert.equal(candidate(null), null);
});

test('searches every topic before going a page deeper, then starts over', () => {
  assert.deepEqual([nextSearch(0).topic, nextSearch(0).page], [TOPICS[0], 1]);
  assert.deepEqual([nextSearch(TOPICS.length).topic, nextSearch(TOPICS.length).page], [TOPICS[0], 2]);
  assert.equal(nextSearch(TOPICS.length * 10).page, 1);
  assert.equal(nextSearch(NaN).page, 1);
  assert.match(new URL(searchUrl('lovable', 2, Date.UTC(2026, 11, 26))).searchParams.get('q'), /topic:lovable .*stars:1\.\.300 pushed:>2026-09-27/);
});

// A tiny stand-in for D1 that answers the finder's own queries.
function fakeDb({ mode, fresh = 9, checked = 0, waiting = 0, listed = false }) {
  const writes = [];
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    run: async () => { writes.push([sql, args]); return { meta: { changes: 1 } }; },
    first: async () => {
      if (sql.includes('FROM config')) return args[0] === 'finder_mode' && mode ? { value: mode } : null;
      if (sql.includes('SELECT (SELECT COUNT')) return { fresh, checked, waiting };
      if (sql.includes("FROM finds WHERE status = 'new'")) return { host: 'cookable.app', url: 'https://cookable.app/', repo: 'ann/cookable' };
      if (sql.includes('FROM projects')) return listed ? { 1: 1 } : null;
    },
  });
  return { writes, prepare: (sql) => stmt(sql) };
}
const T = Date.UTC(2026, 11, 26, 13, 37);
const deps = (review = { ok: true, reason: 'A cooking app' }, meta = {}) => {
  const d = { reviews: 0, lists: [], readSiteMeta: async (u) => ({ ok: true, url: u, name: 'Cookable', description: 'Tells you what you can cook tonight', ...meta }),
    review: async () => { d.reviews++; return review; }, list: async (f, m, r, live) => { d.lists.push(live); } };
  return d;
};

test('does nothing until an admin switches it on', async () => {
  const d = deps(), db = fakeDb({});
  assert.deepEqual(await finderStep({ DB: db }, T, d), { step: 'off' });
  assert.equal(d.reviews + db.writes.length, 0);
});

test('review mode waits for the admin, on mode goes live', async () => {
  let d = deps(); assert.equal((await finderStep({ DB: fakeDb({ mode: 'review' }) }, T, d)).status, 'waiting'); assert.deepEqual(d.lists, [false]);
  d = deps(); assert.equal((await finderStep({ DB: fakeDb({ mode: 'on' }) }, T, d)).status, 'listed'); assert.deepEqual(d.lists, [true]);
});

test('stops at the daily limit and when the admin list is full', async () => {
  const d = deps();
  await finderStep({ DB: fakeDb({ mode: 'on', checked: DAILY_FINDS }) }, T, d);
  await finderStep({ DB: fakeDb({ mode: 'review', waiting: 20 }) }, T, d);
  assert.equal(d.reviews, 0);
});

test('skips refused, listed and undescribed sites, and keeps a site when the AI allowance is used up', async () => {
  let d = deps({ ok: false, reason: 'A portfolio' }); assert.equal((await finderStep({ DB: fakeDb({ mode: 'on' }) }, T, d)).status, 'skipped'); assert.equal(d.lists.length, 0);
  d = deps(); assert.equal((await finderStep({ DB: fakeDb({ mode: 'on', listed: true }) }, T, d)).status, 'skipped'); assert.equal(d.reviews, 0);
  d = deps(undefined, { description: '' }); assert.equal((await finderStep({ DB: fakeDb({ mode: 'on' }) }, T, d)).status, 'skipped'); assert.equal(d.reviews, 0);
  const db = fakeDb({ mode: 'on' }); d = deps({ ok: false, later: true, reason: 'used up' });
  assert.equal((await finderStep({ DB: db }, T, d)).status, 'new'); assert.equal(db.writes.length, 0);
});
