import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { activity } from '../src/activity.js';
import { DAY } from '../src/gpi.js';

// A real SQLite database with the site's own tables, behind the two D1 calls the page uses.
function database() {
  const sql = new DatabaseSync(':memory:');
  for (const f of readdirSync('migrations').sort()) sql.exec(readFileSync(`migrations/${f}`, 'utf8'));
  sql.exec("INSERT INTO users (id, login, created_at) VALUES (1, 'admin', 0)");
  for (const id of [1, 2]) sql.prepare("INSERT INTO projects (id, slug, url, host, name, maker_id, webhook_secret, color, created_at) VALUES (?, ?, ?, ?, ?, 0, '', '', 0)").run(id, `app-${id}`, `https://${id}.test`, `${id}.test`, `App ${id}`);
  const db = {
    prepare: (q) => ({ bind: (...v) => () => ({ results: sql.prepare(q).all(...v) }) }),
    batch: async (list) => list.map((run) => run()),
  };
  const add = (type, visitor, at, x = {}) => sql.prepare('INSERT INTO events (project_id, type, user_id, visitor_id, ip_hash, source, created_at, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(x.app || 1, type, x.user ?? null, visitor, x.ip || `ip-${visitor}`, x.source || 'direct', at, x.status || 'ok');
  return { sql, db, add };
}
const t = 20000 * DAY + 12 * 3600000; // noon UTC
const me = { userId: 1, visitorId: 'my-laptop', ipHash: 'my-ip' };

test('counts each person once in the total and once on each day', async () => {
  const { db, add } = database();
  add('open', 'ann', t - 2 * DAY); add('return', 'ann', t); add('click', 'ann', t, { source: 'reddit.com' });
  add('open', 'bob', t, { app: 2 }); add('upvote', 'bob', t, { app: 2, user: 5 });
  add('open', 'cat', t - 8 * DAY);
  const r = await activity(db, { days: 7, me, t });
  assert.deepEqual(r.metrics.people, { days: [0, 0, 0, 0, 1, 0, 2], total: 2, previous: 1 });
  assert.deepEqual([r.metrics.opens.total, r.metrics.opens.previous, r.metrics.clicks.total, r.metrics.votes.total], [3, 1, 1, 1]);
  assert.deepEqual(r.apps.map((a) => [a.slug, a.opens, a.clicks, a.votes]), [['app-1', 2, 1, 0], ['app-2', 1, 0, 1]]);
  assert.deepEqual(r.sources.map((s) => [s.source, s.n]), [['reddit.com', 1]]);
});

test('leaves out my own visits, rejected actions and signups on other sites', async () => {
  const { db, add } = database();
  add('open', 'my-laptop', t); add('open', 'new-phone', t, { ip: 'my-ip' });
  add('save', 'my-tablet', t, { user: 1 }); add('open', 'my-tablet', t);
  add('open', 'fake', t, { status: 'rejected' });
  add('signup', 'hook:1', t);
  const r = await activity(db, { days: 7, me, t });
  for (const k of ['people', 'opens', 'votes']) assert.equal(r.metrics[k].total, 0, k);
});

test("days start at the admin's own midnight", async () => {
  const { db, add } = database();
  add('open', 'ann', 20000 * DAY + 2 * 3600000); // 2 AM UTC is still yesterday in New York
  assert.deepEqual((await activity(db, { days: 7, offset: 0, me, t })).metrics.people.days.slice(-2), [0, 1]);
  assert.deepEqual((await activity(db, { days: 7, offset: -300, me, t })).metrics.people.days.slice(-2), [1, 0]);
});

test('new accounts and submitted apps come from their own tables', async () => {
  const { sql, db } = database();
  sql.exec(`INSERT INTO users (login, created_at) VALUES ('new', ${t})`);
  sql.exec(`UPDATE projects SET created_at = ${t}, submitted = id - 1`);
  const r = await activity(db, { days: 30, me, t });
  assert.deepEqual([r.metrics.accounts.total, r.metrics.listings.total], [1, 1]);
});
