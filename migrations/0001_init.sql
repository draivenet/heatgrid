-- Niches let the same app serve focused grids later (games.example.com, /n/games).
CREATE TABLE niches (
  slug TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  github_id INTEGER UNIQUE,
  login TEXT NOT NULL,
  name TEXT,
  avatar TEXT,
  github_created_at INTEGER,
  created_at INTEGER NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  url TEXT NOT NULL,
  host TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  tagline TEXT,
  description TEXT,
  icon TEXT,
  image TEXT,
  category TEXT NOT NULL DEFAULT 'Other',
  niche TEXT REFERENCES niches(slug),
  for_sale INTEGER NOT NULL DEFAULT 0,
  maker_id INTEGER NOT NULL REFERENCES users(id),
  webhook_secret TEXT NOT NULL,
  color TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'live', -- live | hidden
  is_demo INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  gpi INTEGER NOT NULL DEFAULT 0,
  rank INTEGER,
  tier INTEGER NOT NULL DEFAULT 1,
  breakdown TEXT,                       -- JSON from the hourly scorer
  scored_at INTEGER
);
CREATE INDEX projects_niche ON projects(niche, status);
CREATE INDEX projects_maker ON projects(maker_id);

-- Every device/session the maker used, so their own traffic counts zero.
CREATE TABLE maker_marks (
  user_id INTEGER NOT NULL,
  kind TEXT NOT NULL, -- visitor | ip
  value TEXT NOT NULL,
  PRIMARY KEY (user_id, kind, value)
);

-- A share link: /p/<slug>?r=<code>. The sharer may be the maker or anyone else.
CREATE TABLE share_codes (
  code TEXT PRIMARY KEY,
  project_id INTEGER NOT NULL REFERENCES projects(id),
  user_id INTEGER,
  visitor_id TEXT,
  is_maker INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX share_codes_owner ON share_codes(project_id, user_id, visitor_id);

-- One row per visitor per project per day; powers return-visit detection.
CREATE TABLE views (
  project_id INTEGER NOT NULL,
  visitor_id TEXT NOT NULL,
  day INTEGER NOT NULL,
  PRIMARY KEY (project_id, visitor_id, day)
);

CREATE TABLE events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  type TEXT NOT NULL,          -- click | share | reshare | upvote | return | save | signup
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
CREATE INDEX events_project_time ON events(project_id, created_at);
CREATE INDEX events_user ON events(user_id, created_at);
-- One upvote / save per person per project.
CREATE UNIQUE INDEX events_one_vote ON events(project_id, user_id, type) WHERE type IN ('upvote', 'save');

CREATE TABLE snapshots (
  niche TEXT PRIMARY KEY,      -- '_all' for the main grid
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE config (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
