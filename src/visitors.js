// Points from people who aren't signed in, by far the most in a busy week.
// Scoring them one by one, as score() does, takes more than the 10 ms of CPU the free plan allows, and the grid would stop updating.
// So the database adds them up. test/visitors.test.js checks that both ways give the same result. ?1 is the time now.
// The free plan also counts every row read. That is why step 1 groups in the order of an index, which needs no sorting.
import { DAY, WINDOW_DAYS, HALF_LIFE_DAYS, PER_PERSON_CAP, TREND_DAYS, WEIGHTS, ANONYMOUS_TRUST, decay } from './gpi.js';

const POINTS = `CASE type ${Object.entries(WEIGHTS).map(([k, w]) => `WHEN '${k}' THEN ${w}`).join(' ')} END * ${ANONYMOUS_TRUST} * (CASE WHEN human THEN 1 ELSE 0.5 END)
  * pow(0.5, max(0, ?1 - created_at) / ${HALF_LIFE_DAYS * DAY}.0)`;
const COUNTED = `created_at >= ?1 - ${WINDOW_DAYS * DAY} AND created_at <= ?1 + 60000 AND status = 'ok' AND (held_until IS NULL OR held_until < ?1)
  AND type IN (${Object.keys(WEIGHTS).map((k) => `'${k}'`).join(',')})`;

// Step 1, per app: how many visitors there were, and who went over the per-person cap. Those few are scored one by one.
const VISITORS_SQL = `SELECT project_id, COUNT(*) people, json_group_array(visitor_id) FILTER (WHERE total > ${PER_PERSON_CAP}) busy
  FROM (SELECT project_id, visitor_id, SUM(${POINTS}) total FROM events INDEXED BY events_visitor WHERE user_id IS NULL AND ${COUNTED} GROUP BY project_id, visitor_id)
  GROUP BY project_id`;
// Step 2: everyone else's points by app, source and type. The maker's own actions (mine) come separately, because they count zero.
// ?2 lists the visitors to leave out, as "|app:visitor|app:visitor|".
const POINTS_SQL = `WITH own AS (
  SELECT p.id project_id, p.id || ':' || m.value k FROM projects p JOIN maker_marks m ON m.user_id = p.maker_id
  UNION SELECT id, id || ':' || submit_visitor FROM projects WHERE submit_visitor != ''
  UNION SELECT id, id || ':' || submit_ip FROM projects WHERE submit_ip != '')
SELECT project_id, source, type, mine, COUNT(*) n, SUM(pts) pts, SUM(pts * (created_at >= ?1 - ${TREND_DAYS * DAY})) recent_pts
FROM (SELECT project_id, COALESCE(NULLIF(source, ''), 'direct') source, type, created_at, ${POINTS} pts,
    CASE WHEN instr((SELECT ',' || group_concat(DISTINCT project_id) || ',' FROM own), ',' || project_id || ',') = 0 THEN 0
      ELSE COALESCE(project_id || ':' || visitor_id IN (SELECT k FROM own), 0) OR COALESCE(project_id || ':' || ip_hash IN (SELECT k FROM own), 0) END mine
  FROM events WHERE user_id IS NULL AND ${COUNTED} AND instr(?2, '|' || project_id || ':' || visitor_id || '|') = 0)
GROUP BY project_id, source, type, mine`;
// The same points some time later, before any new ones.
const aged = (rows, ms) => rows.map((r) => ({ ...r, pts: r.pts * decay(ms), recent_pts: r.recent_pts * decay(ms) }));

// Of the 5 million rows a day the whole account may read, what this may use. A normal week needs far less and is counted
// every hour. When there is more to read, it is counted less often, and the points only age in between.
export const READS_A_DAY = 1500000;

// Returns { apps: Map id -> { rows, people }, events }. people includes the maker's own devices. events are the actions of visitors over the per-person cap, for score().
export async function visitorPoints(db, t) {
  let saved = JSON.parse((await db.prepare("SELECT value FROM config WHERE key = 'visitor_points'").first())?.value || 'null');
  if (!saved || t - saved.at < 0 || t - saved.at > DAY * Math.min(1, saved.reads / READS_A_DAY) - 300000) {
    const one = await db.prepare(VISITORS_SQL).bind(t).all();
    const apps = one.results.map((a) => ({ id: a.project_id, people: a.people, busy: JSON.parse(a.busy) }));
    const skip = apps.flatMap((a) => a.busy.map((v) => `${a.id}:${v}`));
    const two = await db.prepare(POINTS_SQL).bind(t, skip.length ? `|${skip.join('|')}|` : '').all();
    saved = { at: t, reads: (one.meta?.rows_read || 0) + (two.meta?.rows_read || 0), apps, rows: two.results };
    const text = JSON.stringify(saved);
    if (text.length < 1000000) await db.prepare("INSERT OR REPLACE INTO config (key, value) VALUES ('visitor_points', ?)").bind(text).run();
  }
  const apps = new Map(saved.apps.map((a) => [a.id, { rows: [], people: a.people - a.busy.length }]));
  for (const r of aged(saved.rows, t - saved.at)) {
    if (!apps.has(r.project_id)) apps.set(r.project_id, { rows: [], people: 0 });
    apps.get(r.project_id).rows.push(r);
  }
  const busy = saved.apps.filter((a) => a.busy.length);
  const events = busy.length ? (await db.batch(busy.map((a) => db.prepare(
    `SELECT * FROM events WHERE project_id = ?2 AND visitor_id IN (SELECT value FROM json_each(?3)) AND user_id IS NULL AND ${COUNTED}`
  ).bind(t, a.id, JSON.stringify(a.busy))))).flatMap((r) => r.results) : [];
  return { apps, events };
}
