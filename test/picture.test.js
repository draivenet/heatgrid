import test from 'node:test';
import assert from 'node:assert/strict';
import { badgePath, pickSymbol, plainSymbol } from '../public/look.js';
import { wrap } from '../src/picture.js';

test('two apps never share a symbol while a free letter is left', () => {
  assert.equal(pickSymbol('Warmer'), 'Wa');
  assert.equal(pickSymbol('Warp', new Set(['Wa'])), 'Wr');
  assert.equal(pickSymbol('X'), 'X');
  assert.equal(pickSymbol(''), '?');
});

test('every app gets a badge that exists, whatever its alphabet', () => {
  assert.equal(badgePath({ symbol: 'Wa', category: 'Fun' }), '/b/wa-fun.svg');
  assert.equal(badgePath({ symbol: 'Bo', category: 'Dev tools' }), '/b/bo-dev-tools.svg');
  assert.equal(badgePath({ symbol: 'Če', category: 'Restaurant' }), '/b/ce-other.svg');
  assert.equal(plainSymbol({ symbol: '微信', host: 'weixin.qq.com' }), 'We');
  for (const symbol of ['?', null, 'ß', '😀']) assert.match(badgePath({ symbol, host: null, category: 'Fun' }), /^\/b\/[a-z0-9]{1,2}-fun\.svg$/);
});

test('long text is cut to the lines there are', () => {
  const set = Object.fromEntries([...'abcdefghijklmnopqrstuvwxyz …'].map((c) => [c, [10]]));
  assert.deepEqual(wrap(set, 'one two', 100, 2), ['one two']);
  assert.deepEqual(wrap(set, 'one two three four', 80, 3), ['one two', 'three', 'four']);
  assert.deepEqual(wrap(set, 'one two three four', 80, 2), ['one two', 'three…']);
  assert.deepEqual(wrap(set, 'abcdefghijkl', 80, 2), ['abcdefg…']);
  assert.deepEqual(wrap(set, '', 80, 2), []);
});
