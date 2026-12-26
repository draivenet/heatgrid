-- Apps the finder saw on GitHub (src/finder.js). One row per site, so a site is looked at only once.
CREATE TABLE finds (
  host TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  repo TEXT NOT NULL,                  -- owner/name on GitHub: where the address came from
  found_at INTEGER NOT NULL,
  checked_at INTEGER,
  status TEXT NOT NULL DEFAULT 'new',  -- new | listed | waiting | skipped
  reason TEXT
);
CREATE INDEX finds_status ON finds(status, found_at);
CREATE INDEX finds_checked ON finds(checked_at);
-- When an admin corrects a listing's address, the old one keeps working.
CREATE TABLE old_slugs (
  slug TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id)
);
-- projects.status gains 'withdrawn': its maker took it down, so it is never listed again without them.
