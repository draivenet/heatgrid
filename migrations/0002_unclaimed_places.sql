-- Listings added by Heatgrid from public information, waiting for their owner to claim them,
-- and listings for local places that may not have a website.
ALTER TABLE projects ADD COLUMN kind TEXT NOT NULL DEFAULT 'site';      -- site | place
ALTER TABLE projects ADD COLUMN claimed INTEGER NOT NULL DEFAULT 1;     -- 0 = preloaded, owner can claim
ALTER TABLE projects ADD COLUMN claim_code TEXT;
ALTER TABLE projects ADD COLUMN address TEXT;
ALTER TABLE projects ADD COLUMN locality TEXT;
ALTER TABLE projects ADD COLUMN region TEXT;
ALTER TABLE projects ADD COLUMN postal_code TEXT;
ALTER TABLE projects ADD COLUMN country TEXT;
ALTER TABLE projects ADD COLUMN phone TEXT;
ALTER TABLE projects ADD COLUMN facts TEXT;    -- JSON array of short factual sentences
ALTER TABLE projects ADD COLUMN sources TEXT;  -- JSON array of URLs the facts came from

ALTER TABLE niches ADD COLUMN kind TEXT NOT NULL DEFAULT 'apps';        -- apps | places
ALTER TABLE niches ADD COLUMN intro TEXT;

-- Owner of preloaded listings until claimed.
INSERT OR IGNORE INTO users (id, login, name, created_at) VALUES (0, 'heatgrid', 'Heatgrid', 0);
