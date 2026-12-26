import test from 'node:test';
import assert from 'node:assert/strict';
import { safeNext, isAdminUser, readGoogleToken, googleAuthUrl } from '../src/signin.js';
import { trust, isNewAccount } from '../src/gpi.js';

const O = 'https://comuna.si';
test('sign-in only returns to pages on this site', () => {
  assert.equal(safeNext('/?submit=1', O), `${O}/?submit=1`);
  assert.equal(safeNext('/p/warmer?r=ab', O), `${O}/p/warmer?r=ab`);
  assert.equal(safeNext('/.//evil.com', O), `${O}//evil.com`);
  for (const bad of ['//evil.com', '/\\evil.com', '/\t/evil.com', 'https://evil.com', 'javascript:alert(1)', '', null]) assert.equal(safeNext(bad, O), `${O}/`);
});

test('a Google account can never be an admin, whatever its login says', () => {
  const env = { ADMIN_LOGINS: 'draivenet, other' };
  assert.equal(isAdminUser({ login: 'Draivenet', github_id: 1 }, env), true);
  assert.equal(isAdminUser({ login: 'someone', github_id: 2 }, env), false);
  assert.equal(isAdminUser({ login: 'draivenet', google_id: '1' }, env), false);
  assert.equal(isAdminUser({ login: 'draivenet', google_id: '1' }, { ...env, DEV_LOGIN: '1' }), false);
  assert.equal(isAdminUser({ login: 'draivenet' }, env), false);
  assert.equal(isAdminUser({ login: 'draivenet' }, { ...env, DEV_LOGIN: '1' }), true);
  assert.equal(isAdminUser({ login: '', github_id: 3 }, {}), false);
});

const token = (c) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
const good = { iss: 'https://accounts.google.com', aud: 'us', exp: 2000, sub: '12345678901234567890', name: 'Žiga Č' };
test('Google tokens are checked for issuer, audience, expiry and id', () => {
  assert.deepEqual(readGoogleToken(token(good), 'us', 1e6), { id: good.sub, name: 'Žiga Č' });
  for (const change of [{ iss: 'https://evil.com' }, { aud: 'them' }, { exp: 1 }, { exp: undefined }, { sub: '' }, { sub: undefined }]) {
    assert.equal(readGoogleToken(token({ ...good, ...change }), 'us', 1e6), null);
  }
  assert.equal(readGoogleToken('rubbish', 'us'), null);
  assert.equal(readGoogleToken(undefined, 'us'), null);
});

test('Google is asked only for the basic profile', async () => {
  const q = new URL(await googleAuthUrl({ clientId: 'us', redirectUri: `${O}/auth/google/callback`, state: 's', verifier: 'v' })).searchParams;
  assert.equal(q.get('scope'), 'openid profile');
  assert.equal(q.get('code_challenge_method'), 'S256');
});

test('a new Google account starts at the lowest trust and counts as new', () => {
  const fresh = { userId: 1, platformAgeDays: 0, githubAgeDays: 0 };
  assert.ok(trust(fresh) < trust(null));
  assert.equal(isNewAccount(fresh), true);
});
