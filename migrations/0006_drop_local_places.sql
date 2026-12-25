-- Ivan (2026-12-25): the old local places (Daytona pizza, coffee, brunch, dentists and the
-- pizza demo) are no longer needed. Delete them and everything that hangs off them.
-- The local code stays (switched off by LOCAL in src/worker.js) for a future rebuild.
DELETE FROM events WHERE project_id IN (SELECT id FROM projects WHERE kind = 'place');
DELETE FROM views WHERE project_id IN (SELECT id FROM projects WHERE kind = 'place');
DELETE FROM share_codes WHERE project_id IN (SELECT id FROM projects WHERE kind = 'place');
DELETE FROM projects WHERE kind = 'place';
DELETE FROM snapshots WHERE niche IN (SELECT slug FROM niches WHERE kind = 'places');
DELETE FROM niches WHERE kind = 'places';
