import test from 'node:test';
import assert from 'node:assert/strict';
import { frontOrder, FRONT_TILES } from '../public/look.js';
import { DAY } from '../src/gpi.js';

const apps = Array.from({ length: 200 }, (_, i) => ({ slug: `app-${i}`, rank: i + 1, gpi: i < 30 ? 100 - i : 0 }));
const front = (day) => frontOrder(apps, day * DAY + 5).slice(0, FRONT_TILES).map((p) => p.slug);

test('apps with genuine points always come first, by rank', () => {
  assert.deepEqual(front(1).slice(0, 30), apps.slice(0, 30).map((p) => p.slug));
});
test('the remaining spots are the same all day and change the next day', () => {
  assert.deepEqual(front(1), front(1));
  assert.notDeepEqual(front(1), front(2));
});
test('every app without points gets a spot within a few weeks', () => {
  const seen = new Set();
  for (let d = 0; d < 40; d++) front(d).forEach((s) => seen.add(s));
  assert.equal(seen.size, apps.length);
});
