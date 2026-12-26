import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, trend, pickGems, assignTiers, trust, decay, DAY, isSpike, gpiFromPoints } from '../src/gpi.js';

const now = Date.UTC(2026, 11, 12, 12);
let id = 0;
const ev = (type, o = {}) => ({ id: ++id, type, created_at: now - 3600000, human: 1, source: 'direct', ...o });

test('decay halves every 7 days', () => {
  assert.ok(Math.abs(decay(7 * DAY) - 0.5) < 1e-9);
  assert.ok(Math.abs(decay(14 * DAY) - 0.25) < 1e-9);
});

test('trust grows with account age', () => {
  assert.equal(trust(null), 0.3);
  assert.ok(Math.abs(trust({ userId: 1, platformAgeDays: 0 }) - 0.2) < 1e-9);
  assert.equal(trust({ userId: 1, platformAgeDays: 30 }), 1);
  assert.equal(trust({ userId: 1, platformAgeDays: 0, githubAgeDays: 800 }), 0.6);
});

test('the maker cannot pump their own project', () => {
  const maker = { userIds: new Set([7]), visitorIds: new Set(['mv']), ipHashes: new Set(['mip']) };
  const evs = [ev('upvote', { user_id: 7 }), ev('click', { visitor_id: 'mv' }), ev('click', { visitor_id: 'x', ip_hash: 'mip' })];
  assert.equal(score(evs, { now, maker }).S, 0);
});

test('a small honest project beats 2,000 bought votes', () => {
  const actors = new Map();
  const honest = [];
  const sources = ['reddit', 'x.com', 'newsletter'];
  for (let i = 0; i < 30; i++) honest.push(ev('share', { visitor_id: 'v' + i, source: sources[i % 3] }));
  for (let i = 0; i < 8; i++) { actors.set(100 + i, { userId: 100 + i, platformAgeDays: 60 }); honest.push(ev('upvote', { user_id: 100 + i, source: sources[i % 3] })); }
  for (let i = 0; i < 10; i++) { actors.set(200 + i, { userId: 200 + i, platformAgeDays: 60 }); honest.push(ev('save', { user_id: 200 + i, source: sources[i % 3] })); }
  for (let i = 0; i < 5; i++) honest.push(ev('return', { visitor_id: 'v' + i, source: sources[i % 3] }));

  const bought = [];
  for (let i = 0; i < 2000; i++) {
    actors.set(10000 + i, { userId: 10000 + i, platformAgeDays: 0, githubAgeDays: 1 });
    bought.push(ev('upvote', { user_id: 10000 + i, asn: 64512 + (i % 3), source: 'direct' }));
  }
  const a = score(honest, { now, actors });
  const b = score(bought, { now, actors });
  assert.ok(a.gpi > b.gpi, `honest ${a.gpi} should beat bought ${b.gpi}`);
});

test('one person is capped at 8 points', () => {
  const actors = new Map([[1, { userId: 1, platformAgeDays: 90 }]]);
  const evs = [ev('upvote', { user_id: 1 }), ev('save', { user_id: 1 }), ev('return', { user_id: 1 }), ev('click', { user_id: 1 })];
  assert.ok(score(evs, { now, actors }).S <= 8 + 1e-9);
});

test('one source cannot dominate', () => {
  const evs = [];
  for (let i = 0; i < 500; i++) evs.push(ev('share', { visitor_id: 'a' + i, source: 'one-forum' }));
  for (let i = 0; i < 20; i++) evs.push(ev('share', { visitor_id: 'b' + i, source: 'other' }));
  const r = score(evs, { now });
  // other ≈ 20*2*0.3 = 12 points; forum capped near max(2/3*12, 20) = 20
  assert.ok(r.S < 40, `S=${r.S}`);
});

test('tiers: one hero, fixed share of big tiles', () => {
  const ps = Array.from({ length: 100 }, (_, i) => ({ id: i, gpi: 1000 - i, created_at: 0 }));
  const t = assignTiers(ps);
  const count = (s) => [...t.values()].filter((x) => x.tier === s).length;
  assert.equal(t.get(0).tier, 5);
  assert.equal(count(5), 1);
  assert.equal(count(4), 4);
  assert.equal(count(3), 10);
  assert.equal(count(2), 20);
});

test('spike detection', () => {
  assert.equal(isSpike(200, Array(168).fill(2)), true);
  assert.equal(isSpike(10, Array(168).fill(2)), false);
});

test('gpi is a log curve', () => {
  assert.equal(gpiFromPoints(0), 0);
  assert.equal(gpiFromPoints(99), 200);
});

test('trending counts only the last 3 days, with the same trust rules', () => {
  const fresh = ev('upvote', { visitor_id: 'a' });
  const old = ev('upvote', { visitor_id: 'b', created_at: now - 4 * DAY });
  assert.ok(trend([fresh, old], { now }) > 0);
  assert.equal(trend([fresh, old], { now }), trend([fresh], { now }));
  assert.equal(trend([old], { now }), 0);
  assert.equal(trend([ev('upvote', { user_id: 7 })], { now, maker: { userIds: new Set([7]) } }), 0);
});

test('gems are little-seen apps, change daily, and prefer unknown ones', () => {
  const apps = Array.from({ length: 40 }, (_, i) => ({ slug: `app${i}`, host: `app${i}.dev`, visitors: i < 30 ? 0 : 50, tier: 1 }));
  const a = pickGems(apps, now);
  assert.equal(a.length, 3);
  assert.ok(a.every((s) => Number(s.slice(3)) < 30));
  assert.deepEqual(pickGems(apps, now + 3600000), a);
  const week = new Set(Array.from({ length: 7 }, (_, d) => pickGems(apps, now + d * DAY)).flat());
  assert.ok(week.size > 9);
  assert.ok(pickGems([{ slug: 'suno', host: 'suno.com' }, { slug: 'poe', host: 'poe.com' }, { slug: 'x', host: 'www.suno.com' }, { slug: 'tiny', host: 'tiny.dev' }], now).includes('tiny'));
  assert.deepEqual(pickGems([], now), []);
});
