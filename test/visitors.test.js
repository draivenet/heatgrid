import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import { visitorPoints, READS_A_DAY } from '../src/visitors.js';
import { DAY, WEIGHTS, score, trend } from '../src/gpi.js';

const NOW = 1_800_000_000_000;
// The same numbers every run.
let seed = 7;
const rnd = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };

function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = OFF');
  const dir = new URL('../migrations/', import.meta.url);
  for (const f of readdirSync(dir).sort()) db.exec(readFileSync(new URL(f, dir), 'utf8'));
  return db;
}

// The parts of Cloudflare's database API that the code uses.
const d1 = (db, reads = 0) => {
  const statement = (sql, args = []) => ({
    bind: (...a) => statement(sql, a),
    all: async () => ({ results: db.prepare(sql).all(...args), meta: { rows_read: reads } }),
    first: async () => db.prepare(sql).get(...args) ?? null,
    run: async () => db.prepare(sql).run(...args),
  });
  return { prepare: (sql) => statement(sql), batch: (list) => Promise.all(list.map((s) => s.all())) };
};

test('scoring visitors in the database gives the same result as scoring them one by one', async () => {
  const db = database();
  // App 1 has a maker with marks, app 2 a submitter, app 3 neither, app 4 only one source.
  for (const [id, maker, visitor, ip] of [[1, 5, null, null], [2, 0, 'v3', 'ip4'], [3, 0, null, null], [4, 0, null, null]]) {
    db.prepare("INSERT INTO projects (id, slug, url, host, name, maker_id, webhook_secret, color, created_at, submit_visitor, submit_ip) VALUES (?, ?, ?, ?, 'x', ?, 'x', 'x', 0, ?, ?)")
      .run(id, `a${id}`, `u${id}`, `h${id}`, maker, visitor, ip);
  }
  db.exec("INSERT INTO maker_marks VALUES (5, 'visitor', 'v1'), (5, 'ip', 'ip2')");
  const types = [...Object.keys(WEIGHTS), 'unknown'];
  const add = db.prepare('INSERT INTO events (project_id, type, user_id, visitor_id, ip_hash, asn, source, human, created_at, held_until, status) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?)');
  for (let i = 0; i < 4000; i++) {
    const app = 1 + rnd(4);
    const user = rnd(10) === 0 ? 5 + rnd(6) : null;
    const type = types[rnd(types.length)];
    if (user && (type === 'upvote' || type === 'save')) continue; // one per person, tested in gpi.test.js
    add.run(app, type, user, `v${rnd(3) ? rnd(600) : rnd(5)}`, rnd(20) ? `ip${rnd(40)}` : null, app === 4 ? 'direct' : ['direct', 'x.com', 'reddit.com', null][rnd(4)],
      rnd(2), NOW - rnd(33 * DAY) + 30000, rnd(30) ? null : NOW + (rnd(2) ? 1 : -1) * DAY, rnd(30) ? 'ok' : 'rejected');
  }
  const all = db.prepare("SELECT * FROM events WHERE status = 'ok' AND (held_until IS NULL OR held_until < ?)").all(NOW);
  const crowd = await visitorPoints(d1(db), NOW);
  assert.ok(crowd.events.length > 0 && crowd.events.length < all.length / 2, 'some visitors go over the cap');
  const actors = new Map([5, 6, 7, 8, 9, 10].map((userId) => [userId, { userId, platformAgeDays: userId * 3, githubAgeDays: 100 }]));
  const makers = {
    1: { userIds: new Set([5]), visitorIds: new Set(['v1']), ipHashes: new Set(['ip2']) },
    2: { userIds: new Set([0]), visitorIds: new Set(['v3']), ipHashes: new Set(['ip4']) },
  };
  for (const id of [1, 2, 3, 4]) {
    const mine = all.filter((e) => e.project_id === id);
    const opts = { now: NOW, actors, maker: makers[id] || { userIds: new Set([0]), visitorIds: new Set(), ipHashes: new Set() } };
    const { rows: others, people } = crowd.apps.get(id);
    const rows = { ...opts, others, people };
    const listed = mine.filter((e) => e.user_id).concat(crowd.events.filter((e) => e.project_id === id));
    const a = score(mine, opts), b = score(listed, rows);
    assert.ok(a.S > 10 && a.discounted + a.people > 0);
    assert.ok(Math.abs(a.S - b.S) < 1e-6, `points ${a.S} and ${b.S}`);
    for (const k of Object.keys(WEIGHTS)) assert.ok(Math.abs(a.bySignal[k] - b.bySignal[k]) < 1e-6, k);
    assert.deepEqual([b.gpi, b.counts, b.discounted], [a.gpi, a.counts, a.discounted]);
    if (!makers[id]) assert.equal(b.people, a.people); // the quick count includes the maker's own devices
    assert.equal(trend(listed, rows), trend(mine, opts));
  }
});

test('a heavy count is reused until it fits the daily budget, and its points age', async () => {
  const db = database();
  const add = (at) => db.prepare("INSERT INTO events (project_id, type, visitor_id, source, human, created_at) VALUES (1, 'click', ?, 'direct', 1, ?)").run(`v${at}`, at);
  add(NOW);
  const heavy = d1(db, READS_A_DAY / 16); // read twice, so one count takes an eighth of the day's budget: every 3 hours
  const at = async (h, base = heavy) => (await visitorPoints(base, NOW + h * DAY / 24)).apps.get(1).rows[0];
  const first = await at(0);
  add(NOW + 1);
  assert.equal((await at(2)).n, 1);
  assert.ok(Math.abs((await at(2)).pts - first.pts * 0.5 ** (2 / 24 / 7)) < 1e-12);
  assert.equal((await at(3)).n, 2);
  const light = d1(db, 100);
  await visitorPoints(light, NOW + 2 * DAY);
  add(NOW + 2 * DAY);
  assert.equal((await at(49, light)).n, 3);
});

test('looking up what a visitor did before uses an index, however busy the app is', () => {
  const plan = (sql) => database().prepare(`EXPLAIN QUERY PLAN ${sql}`).all().map((r) => r.detail).join('\n');
  assert.match(plan("SELECT 1 FROM events WHERE project_id = 1 AND visitor_id = 'v' AND type = 'click' AND created_at > 1"), /events_visitor \(project_id=\? AND visitor_id=\?\)/);
  assert.match(plan("SELECT COUNT(*) FROM events WHERE project_id = 1 AND visitor_id >= 'hook:' AND visitor_id < 'hook;' AND type = 'signup' AND created_at > 1"), /events_visitor \(project_id=\? AND visitor_id>\? AND visitor_id<\?\)/);
  assert.match(plan("SELECT * FROM events WHERE user_id IS NOT NULL AND created_at > 1 AND status = 'ok'"), /events_user/);
});
