-- Sign in with Google. google_id is Google's "sub": unique, never reused, unlike an email address.
-- Google gives no account age, so these users have no github_created_at and start at the lowest trust.
ALTER TABLE users ADD COLUMN google_id TEXT;
CREATE UNIQUE INDEX users_google ON users(google_id) WHERE google_id IS NOT NULL;
