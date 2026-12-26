import test from 'node:test';
import assert from 'node:assert/strict';
import { listHtml, listHead, projectHtml, projectHead, llmsTxt } from '../src/seo.js';

const app = (x) => ({ slug: x.name.toLowerCase(), path: `/p/${x.name.toLowerCase()}`, host: 'a.test', url: 'https://a.test', kind: 'app', category: 'Other', tagline: null, gpi: 0, rank: null, breakdown: null, ...x });
const items = [
  app({ name: 'Top', gpi: 60, rank: 1, breakdown: '{"counts":{"save":2,"share":1}}' }),
  app({ name: 'Quiet', rank: 2 }),
  app({ name: 'Fresh', gpi: 49 }),
  app({ name: 'Newest', gpi: null }),
];
const opts = { title: 'Grid', items, brand: 'Comuna', noun: 'apps', origin: 'https://c.test', path: '/' };
const clean = (s) => assert.doesNotMatch(s, /\b(null|undefined|NaN)\b|\[object/);

test('new apps read as not ranked yet, and ranks count ranked apps only', () => {
  const html = listHtml(opts);
  assert.match(html, /Ranked #1 of 2 with/);
  assert.match(html, /New, not ranked yet\. Genuine Popularity Index so far: 49\./);
  assert.match(html, /Most saves among apps, 30 days/);
  assert.match(html, /4 apps listed/);
});

test('no page text or structured data shows an empty value', () => {
  clean(listHtml(opts));
  clean(listHead(opts));
  clean(llmsTxt('https://c.test', 'Comuna', [], items));
  for (const p of items) {
    clean(projectHtml(p, { brand: 'Comuna', total: 2, path: p.path }));
    clean(projectHead(p, { origin: 'https://c.test', brand: 'Comuna', path: p.path }));
  }
  assert.match(projectHtml(items[2], { brand: 'Comuna', total: 2, path: '/p/fresh' }), /Fresh is new on Comuna and not ranked yet/);
});
