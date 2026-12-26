import test from 'node:test';
import assert from 'node:assert/strict';
import { asksFirst } from '../src/consent.js';
import { cleanUrl, isSignIn } from '../public/ga.js';
import { privacyHtml } from '../src/seo.js';

test('people in Europe, or in an unknown place, are asked before Google Analytics loads', () => {
  for (const c of ['SI', 'DE', 'GB', 'CH', 'NO', 'RE', 'XX', 'T1', '', undefined]) assert.equal(asksFirst(c), true, String(c));
  for (const c of ['US', 'CA', 'IN']) assert.equal(asksFirst(c), false, c);
});
test('share codes never reach Google, campaign tags do', () => {
  assert.equal(cleanUrl('https://comuna.si/p/warp?r=ab12cd34&via=x.com#top'), 'https://comuna.si/p/warp');
  assert.equal(cleanUrl('https://comuna.si/?utm_source=x&r=ab12cd34'), 'https://comuna.si/?utm_source=x');
});
test('coming back from signing in is not a visit from Google or GitHub', () => {
  assert.equal(isSignIn('https://accounts.google.com/'), true);
  assert.equal(isSignIn('https://github.com/login/oauth/authorize'), true);
  assert.equal(isSignIn('https://www.google.com/'), false);
  assert.equal(isSignIn('https://github.com/someone/app'), false);
});
test('the privacy page mentions Google Analytics only when it is on', () => {
  assert.match(privacyHtml('Comuna', '', true), /Google Analytics/);
  assert.doesNotMatch(privacyHtml('Comuna', ''), /Google Analytics/);
});
