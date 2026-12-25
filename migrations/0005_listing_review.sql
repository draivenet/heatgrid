-- New listings are checked by AI before they go live. projects.status gains two values:
-- pending (waiting for an admin) and rejected (kept so the same site can't be resubmitted).
ALTER TABLE projects ADD COLUMN review_reason TEXT;                     -- why it is waiting, or why it passed
ALTER TABLE projects ADD COLUMN submitted INTEGER NOT NULL DEFAULT 0;   -- 1 = someone submitted it, 0 = preloaded
ALTER TABLE projects ADD COLUMN submit_visitor TEXT;                    -- submitter's device and network, so their
ALTER TABLE projects ADD COLUMN submit_ip TEXT;                         -- own traffic counts zero
UPDATE projects SET submitted = 1 WHERE claimed = 1 AND kind = 'site';
CREATE INDEX projects_submit_ip ON projects(submit_ip, created_at);
