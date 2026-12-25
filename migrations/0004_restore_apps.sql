-- Heatgrid is back to the AI-app grid. Restore the archived app listings.
-- Local place pages stay as they are.
UPDATE projects SET status = 'live' WHERE status = 'archived' AND kind = 'site';

-- The local pilot (Daytona Beach, including the pizza demo) comes off the public site.
-- Its data is archived, not deleted.
UPDATE projects SET status = 'archived' WHERE kind = 'place' AND status = 'live';
