import test from 'node:test';
import assert from 'node:assert/strict';
import { placeFromOsm, samePlace, hoursText, schemaHours, overpassQuery } from '../src/local.js';

const el = { type: 'node', id: 42, lat: 29.21, lon: -81.02, tags: {
  name: "Stavro's Pizza", 'addr:housenumber': '262', 'addr:street': 'South Beach Street', 'addr:postcode': '32114',
  cuisine: 'pizza;italian', 'diet:vegetarian': 'yes', takeaway: 'yes', delivery: 'yes', phone: '+1 386-258-5041',
  opening_hours: 'Mo-Sa 11:00-21:00; Su off', website: 'https://example.com',
} };

test('OSM element becomes a place with only tagged facts', () => {
  const p = placeFromOsm(el, 'daytona-beach');
  assert.equal(p.osm, 'node/42');
  assert.equal(p.address, '262 South Beach Street');
  assert.equal(p.locality, 'Daytona Beach');
  assert.deepEqual(p.facts, ['Cuisine listed on OpenStreetMap: Pizza, Italian.', 'Vegetarian options marked as available.', 'Offers takeout and delivery.']);
  assert.equal(placeFromOsm({ type: 'node', id: 1, tags: {} }, 'daytona-beach'), null);
});

test('same business matched by phone or name', () => {
  assert.ok(samePlace({ name: "Stavro's Original Pizza House", phone: '(386) 258-5041' }, { name: 'Other', phone: '+1 386-258-5041' }));
  assert.ok(samePlace({ name: "Stavro's Original Pizza House" }, { name: "Stavro's" + ' Original Pizza House Daytona' }));
  assert.ok(!samePlace({ name: 'Aria Pizzeria' }, { name: 'Giovanni Pizzeria' }));
});

test('opening hours in plain words', () => {
  assert.equal(hoursText('Mo-Sa 11:00-21:00; Su off'), 'Mon-Sat 11:00-21:00; Sun closed');
  assert.equal(hoursText('24/7'), 'Open 24 hours, every day');
  assert.deepEqual(schemaHours('Mo-Fr 09:00-17:00'), ['Mo-Fr 09:00-17:00']);
  assert.equal(schemaHours('Mo-Sa 11:00-21:00; Su off'), undefined);
});

test('overpass query targets the city', () => {
  assert.match(overpassQuery('daytona-beach', 'pizza'), /area\["name"="Daytona Beach"\]/);
  assert.match(overpassQuery('daytona-beach', 'dentists', true), /\(29\.13,-81\.12,29\.27,-80\.98\)/);
});
