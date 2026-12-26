-- The free plan allows 100,000 written rows a day, and every index entry counts as one.
-- Opening an app for the first time used to write 6 rows and now writes 2.

-- The old table stays as events_before_0012, as a backup. Only its indexes go, because the new table needs their names.
DROP INDEX events_project_time;
DROP INDEX events_user;
DROP INDEX events_one_vote;
ALTER TABLE events RENAME TO events_before_0012;

-- Same table without AUTOINCREMENT, which writes a counter row next to every event.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  project_id INTEGER NOT NULL,
  type TEXT NOT NULL,          -- see WEIGHTS in src/gpi.js
  user_id INTEGER,
  visitor_id TEXT,
  ip_hash TEXT,
  asn INTEGER,
  source TEXT,                 -- referrer host, share code owner, or 'direct'
  human INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  held_until INTEGER,          -- spike hold
  status TEXT NOT NULL DEFAULT 'ok' -- ok | rejected
);
INSERT INTO events (id, project_id, type, user_id, visitor_id, ip_hash, asn, source, human, created_at, held_until, status)
  SELECT id, project_id, type, user_id, visitor_id, ip_hash, asn, source, human, created_at, held_until, status FROM events_before_0012;

-- Stops the migration, and with it the release, unless every row was copied.
CREATE TABLE copy_check (complete INTEGER CHECK (complete = 1));
INSERT INTO copy_check SELECT (SELECT COUNT(*) FROM events) = (SELECT COUNT(*) FROM events_before_0012);
DROP TABLE copy_check;

-- One upvote / save per person per project.
CREATE UNIQUE INDEX events_one_vote ON events(project_id, user_id, type) WHERE type IN ('upvote', 'save');
-- Only signed-in people are looked up by account, and most visitors aren't signed in.
CREATE INDEX events_user ON events(user_id, created_at) WHERE user_id IS NOT NULL;
-- "Did this visitor do this before?" used to read everything the app got that day, which grows with every visitor.
CREATE INDEX events_visitor ON events(project_id, visitor_id);

-- The views table is no longer used: a visitor's first day is an 'open' event and every later day a 'return' event.
-- It stays for now, so that going back to an older version of the site keeps working.
