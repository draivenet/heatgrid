import test from 'node:test';
import assert from 'node:assert/strict';
import { betterAddress } from '../src/address.js';

test('http on the main address goes to https and keeps the path', () => {
  assert.equal(betterAddress('http://comuna.si/', 'comuna.si'), 'https://comuna.si/');
  assert.equal(betterAddress('http://comuna.si/p/devin?ref=abc', 'comuna.si'), 'https://comuna.si/p/devin?ref=abc');
});
test('www and workers.dev go to the main address', () => {
  assert.equal(betterAddress('http://www.comuna.si/new', 'comuna.si'), 'https://comuna.si/new');
  assert.equal(betterAddress('https://heatgrid.cleanlocal.workers.dev/', 'comuna.si'), 'https://comuna.si/');
});
test('the main address over https and local servers are left alone', () => {
  assert.equal(betterAddress('https://comuna.si/trending', 'comuna.si'), null);
  assert.equal(betterAddress('http://localhost:8787/trending', 'comuna.si'), null);
  assert.equal(betterAddress('http://localhost:8787/', ''), null);
});
