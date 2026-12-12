-- Local citation engine: cities and categories, OpenStreetMap data, local actions.
ALTER TABLE niches ADD COLUMN city TEXT;       -- e.g. daytona-beach
ALTER TABLE niches ADD COLUMN category TEXT;   -- e.g. pizza

ALTER TABLE projects ADD COLUMN lat REAL;
ALTER TABLE projects ADD COLUMN lon REAL;
ALTER TABLE projects ADD COLUMN osm TEXT;            -- node/123, way/456
ALTER TABLE projects ADD COLUMN hours TEXT;          -- OpenStreetMap opening_hours
ALTER TABLE projects ADD COLUMN menu_url TEXT;
ALTER TABLE projects ADD COLUMN neighborhood TEXT;
CREATE INDEX IF NOT EXISTS projects_osm ON projects(osm);

-- Move the demo pizza niche to the city/category structure, with cleaner slugs.
INSERT OR IGNORE INTO niches (slug, name, description, created_at, kind, intro, city, category)
  SELECT 'daytona-beach-pizza', 'Best pizza in Daytona Beach', description, created_at, 'places', intro, 'daytona-beach', 'pizza'
  FROM niches WHERE slug = 'pizza-daytona-beach';
UPDATE projects SET niche = 'daytona-beach-pizza',
  slug = replace(replace(slug, '-daytona-beach', ''), '-s-', 's-')
  WHERE niche = 'pizza-daytona-beach';
DELETE FROM niches WHERE slug = 'pizza-daytona-beach';
DELETE FROM snapshots WHERE niche = 'pizza-daytona-beach';

-- Heatgrid now focuses on local places. The AI-app listings are archived, not deleted.
UPDATE projects SET status = 'archived' WHERE kind = 'site' AND status = 'live';
