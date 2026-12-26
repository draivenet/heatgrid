-- An app keeps its symbol once it has one, because badges on other sites show it.
ALTER TABLE projects ADD COLUMN symbol TEXT;
-- How the grid looked at the end of each day (UTC), for a later time-lapse. One row a day.
CREATE TABLE history (
  day INTEGER PRIMARY KEY,     -- days since 1970-01-01
  json TEXT NOT NULL           -- [[slug, name, symbol, category, rank, tier, gpi], ...]; rank is null in the launch lane
);
