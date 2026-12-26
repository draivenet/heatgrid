import test from 'node:test';
import assert from 'node:assert/strict';
import { shorten } from '../src/meta.js';

test('short text stays as it is', () => assert.equal(shorten(' Notes for teams. ', 140), 'Notes for teams.'));
test('long text ends at a sentence when that keeps most of it', () => {
  assert.equal(shorten('Jot rough notes and we enhance them. Try it for free today.', 45), 'Jot rough notes and we enhance them.');
});
test('otherwise it ends after a whole word', () => {
  assert.equal(shorten('Studios are able to tell their stories', 16), 'Studios are…');
  assert.equal(shorten('Works with v4.5 of everything you own', 15), 'Works with…');
  assert.ok(shorten('word '.repeat(100), 140).length <= 140);
});
