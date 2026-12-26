import test from 'node:test';
import assert from 'node:assert/strict';
import { tileRows, coverSvg } from '../public/look.js';

const text = (name) => tileRows(name).rows.map((r) => r.join(''));
test('names keep whole words on a row', () => {
  assert.deepEqual(text('Construction Graffiti Translator'), ['CONSTRUCTION', 'GRAFFITI', 'TRANSLATOR']);
  assert.equal(text('bujo').join(), 'BUJO');
});
test('every name fits inside the picture', () => {
  for (const name of ['Wm', 'Donaudampfschifffahrtsgesellschaft', 'A really long app name that goes on and on until it hits sixty', 'x'.repeat(60), 'Å 🔥 日本語', '']) {
    const { size, rows } = tileRows(name);
    assert.ok(rows.length * size <= 630, name);
    assert.ok(rows.every((r) => r.length * size <= 1200), name);
  }
});
test('names can not break out of the drawing', () => {
  const svg = coverSvg({ name: '<b> "&', slug: 'x', category: 'Fun' });
  assert.ok(!svg.includes('<B>') && !svg.includes('<b>'));
});
