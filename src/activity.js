// The private Activity page: what people did on the site, from what the database already records.
// Reading only. Each load scans the events table four times and writes nothing, so it must stay
// admin-only and must not refresh by itself: the free plan allows 5 million read rows a day.
import { DAY } from './gpi.js';

export const RANGES = [7, 30, 90];

// Which recorded actions make up each number. Accounts and listings come from their own tables.
export const METRICS = {
  opens: ['open', 'return'],       // one per person, app and day
  clicks: ['click', 'website'],
  shared: ['share', 'reshare'],
  votes: ['upvote', 'save'],
};
const inList = (types) => types.map((t) => `'${t}'`).join(',');

// me: { userId, visitorId, ipHash } of the admin who is looking, whose own visits are left out.
// offset: minutes to add to UTC to get the admin's local time, so days start at their midnight.
export async function activity(db, { days, offset = 0, me, t = Date.now() }) {
  const shift = offset * 60000;
  const dayOf = (ms) => Math.floor((ms + shift) / DAY);
  const last = dayOf(t);
  const first = last - days + 1;
  const start = first * DAY - shift;
  const before = start - days * DAY;
  const day = (col) => `CAST((${col} + ?2) / ${DAY} AS INTEGER)`;
  const binds = [start, shift, me.userId, me.visitorId, me.ipHash];
  // "IS NOT" and not "!=", which would also drop rows where the value is missing.
  const real = `created_at >= ?1 AND status = 'ok' AND user_id IS NOT ?3 AND visitor_id IS NOT ?4 AND ip_hash IS NOT ?5
    AND (visitor_id IS NULL OR visitor_id NOT IN (SELECT visitor_id FROM events WHERE user_id = ?3 AND visitor_id IS NOT NULL))`;
  const [people, actions, apps, sources, users, listings] = (await db.batch([
    // Signups sent by a maker's own site aren't visitors here.
    db.prepare(`WITH v AS MATERIALIZED (SELECT DISTINCT ${day('created_at')} d, visitor_id FROM events WHERE ${real} AND type != 'signup')
      SELECT d, COUNT(*) n FROM v WHERE d >= ?6 GROUP BY d
      UNION ALL SELECT -1, COUNT(DISTINCT visitor_id) FROM v WHERE d >= ?6
      UNION ALL SELECT -2, COUNT(DISTINCT visitor_id) FROM v WHERE d < ?6`).bind(before, ...binds.slice(1), first),
    db.prepare(`SELECT ${day('created_at')} d, type, COUNT(*) n FROM events WHERE ${real} GROUP BY d, type`).bind(before, ...binds.slice(1)),
    db.prepare(`WITH a AS MATERIALIZED (SELECT project_id, source, type, COUNT(*) n FROM events WHERE ${real} GROUP BY project_id, source, type)
      SELECT p.slug, p.name, ${Object.entries(METRICS).map(([k, types]) => `SUM(CASE WHEN type IN (${inList(types)}) THEN n ELSE 0 END) ${k}`).join(', ')}
      FROM a JOIN projects p ON p.id = a.project_id GROUP BY p.id
      ORDER BY opens + clicks + shared + votes DESC, p.name LIMIT 15`).bind(...binds),
    db.prepare(`SELECT source, COUNT(DISTINCT visitor_id) n FROM events
      WHERE ${real} AND type != 'signup' AND source != 'direct' AND source NOT LIKE 'code:%' GROUP BY source ORDER BY n DESC, source LIMIT 10`).bind(...binds),
    db.prepare(`SELECT ${day('created_at')} d, COUNT(*) n FROM users WHERE created_at >= ?1 AND id != ?3 GROUP BY d`).bind(before, shift, me.userId),
    db.prepare(`SELECT ${day('created_at')} d, COUNT(*) n FROM projects WHERE created_at >= ?1 AND submitted = 1 AND maker_id != ?3 GROUP BY d`).bind(before, shift, me.userId),
  ])).map((r) => r.results);

  const at = (rows, d) => rows.filter((r) => r.d === d).reduce((s, r) => s + r.n, 0);
  const series = (value) => Array.from({ length: days }, (_, i) => value(first + i));
  const metric = (rows) => ({
    days: series((d) => at(rows, d)),
    total: rows.filter((r) => r.d >= first).reduce((s, r) => s + r.n, 0),
    previous: rows.filter((r) => r.d < first).reduce((s, r) => s + r.n, 0),
  });
  return {
    days, firstDay: first,
    metrics: {
      // Someone who comes on three days is one person in the total, and one on each of those days.
      people: { days: series((d) => at(people, d)), total: at(people, -1), previous: at(people, -2) },
      ...Object.fromEntries(Object.entries(METRICS).map(([k, types]) => [k, metric(actions.filter((r) => types.includes(r.type)))])),
      accounts: metric(users),
      listings: metric(listings),
    },
    apps, sources,
  };
}
