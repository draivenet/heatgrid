-- Two preloaded apps moved to a new address, and Poe's link pointed at its sign-in page.
-- Only the name and address change, so engagement, symbols and page links stay.
-- OR IGNORE: if someone has already listed the new address, keep both rows as they are.
UPDATE OR IGNORE projects SET host = 'devin.ai', name = 'Devin Desktop' WHERE slug = 'devin' AND host = 'windsurf.com' AND claimed = 0;
UPDATE OR IGNORE projects SET host = 'runway.com' WHERE slug = 'runway' AND host = 'runwayml.com' AND claimed = 0;
UPDATE projects SET url = 'https://poe.com/', sources = '["https://poe.com/"]' WHERE slug = 'poe' AND host = 'poe.com' AND claimed = 0;
