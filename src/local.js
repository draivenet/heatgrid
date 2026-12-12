// Cities, categories and OpenStreetMap import for the local citation engine.
// Pure functions, so they can be unit-tested without Cloudflare.

export const CITIES = {
  'daytona-beach': {
    name: 'Daytona Beach', region: 'FL', state: 'Florida', country: 'US', lat: 29.2108, lon: -81.0228,
    // Overpass: the city's administrative boundary, and a bounding box (south, west, north, east) as a fallback.
    area: 'area["name"="Daytona Beach"]["boundary"="administrative"]["admin_level"="8"]',
    bbox: '29.13,-81.12,29.27,-80.98',
  },
};

// Each category: display names, schema.org type and the OpenStreetMap filters that find it.
export const CATS = {
  pizza: {
    name: 'Pizza', single: 'Pizza place', title: (c) => `Best pizza in ${c}`, noun: 'pizza places', schema: 'Restaurant',
    osm: ['nwr["amenity"~"^(restaurant|fast_food)$"]["cuisine"~"pizza"]'],
  },
  coffee: {
    name: 'Coffee', single: 'Cafe', title: (c) => `Best coffee in ${c}`, noun: 'coffee shops and cafes', schema: 'CafeOrCoffeeShop',
    osm: ['nwr["amenity"="cafe"]', 'nwr["shop"="coffee"]'],
  },
  brunch: {
    name: 'Breakfast and brunch', single: 'Breakfast and brunch spot', title: (c) => `Best breakfast and brunch in ${c}`, noun: 'breakfast and brunch spots', schema: 'Restaurant',
    osm: ['nwr["amenity"~"^(restaurant|cafe)$"]["cuisine"~"breakfast|brunch|pancake|diner"]'],
  },
  plumbers: {
    name: 'Plumbers', single: 'Plumber', title: (c) => `Plumbers in ${c}`, noun: 'plumbers', schema: 'Plumber',
    osm: ['nwr["craft"="plumber"]', 'nwr["shop"="plumber"]'],
  },
  dentists: {
    name: 'Dentists', single: 'Dental practice', title: (c) => `Dentists in ${c}`, noun: 'dental practices', schema: 'Dentist',
    osm: ['nwr["amenity"="dentist"]', 'nwr["healthcare"="dentist"]'],
  },
};

export const nicheSlug = (city, cat) => `${city}-${cat}`;
export const placePath = (city, cat, slug) => `/${city}/${cat}/${slug}`;

export function overpassQuery(city, cat, useBbox = false) {
  const c = CITIES[city], k = CATS[cat];
  if (!c || !k) throw new Error('Unknown city or category');
  const scope = useBbox ? `(${c.bbox})` : '(area.a)';
  return `[out:json][timeout:25];${useBbox ? '' : `${c.area}->.a;`}(${k.osm.map((f) => `${f}${scope};`).join('')});out center tags 300;`;
}

const yes = (v) => v === 'yes' || v === 'only' || v === 'designated';
const title = (s) => s.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());

// Turn one Overpass element into a place record. Only facts stated in OpenStreetMap tags.
export function placeFromOsm(el, cityKey) {
  const t = el.tags || {};
  const city = CITIES[cityKey];
  if (!t.name) return null;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const facts = [];
  if (t.cuisine) facts.push(`Cuisine listed on OpenStreetMap: ${t.cuisine.split(';').map((x) => title(x.trim())).join(', ')}.`);
  const diets = [['vegetarian', 'Vegetarian'], ['vegan', 'Vegan'], ['gluten_free', 'Gluten-free'], ['halal', 'Halal'], ['kosher', 'Kosher']]
    .filter(([k]) => yes(t[`diet:${k}`])).map(([, l]) => l);
  if (diets.length) facts.push(`${diets.join(', ')} options marked as available.`);
  const svc = [];
  if (yes(t.takeaway)) svc.push('takeout');
  if (yes(t.delivery)) svc.push('delivery');
  if (yes(t.drive_through)) svc.push('a drive-through');
  if (yes(t.outdoor_seating)) svc.push('outdoor seating');
  if (svc.length) facts.push(`Offers ${svc.join(', ').replace(/, ([^,]*)$/, ' and $1')}.`);
  if (t.wheelchair === 'yes') facts.push('Marked as wheelchair accessible.');
  if (t['healthcare:speciality']) facts.push(`Specialty: ${title(t['healthcare:speciality'].split(';').join(', '))}.`);
  if (t.brand && t.brand !== t.name) facts.push(`Part of the ${t.brand} chain.`);
  else if (t.brand) facts.push(`A location of the ${t.brand} chain.`);
  const phone = t.phone || t['contact:phone'] || null;
  const website = t.website || t['contact:website'] || t.url || null;
  return {
    name: t.name.slice(0, 80),
    osm: `${el.type}/${el.id}`,
    lat: typeof lat === 'number' ? lat : null,
    lon: typeof lon === 'number' ? lon : null,
    address: street || null,
    locality: t['addr:city'] || city?.name || null,
    region: t['addr:state'] || city?.region || null,
    postal_code: t['addr:postcode'] || null,
    country: city?.country || 'US',
    phone: phone ? phone.split(';')[0].trim() : null,
    website: website ? website.split(';')[0].trim() : null,
    menu_url: t['website:menu'] || t['menu:url'] || null,
    hours: t.opening_hours || null,
    neighborhood: t['addr:suburb'] || t['addr:neighbourhood'] || null,
    brand: t.brand || null,
    facts,
  };
}

// Places whose names or phone numbers match are the same business.
export const normName = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
export const normPhone = (s) => String(s || '').replace(/\D/g, '').slice(-10);
export function samePlace(a, b) {
  if (a.osm && b.osm && a.osm === b.osm) return true;
  if (normPhone(a.phone).length === 10 && normPhone(a.phone) === normPhone(b.phone)) return true;
  const x = normName(a.name), y = normName(b.name);
  if (x.length < 5 || y.length < 5) return x === y;
  return x === y || x.startsWith(y) || y.startsWith(x);
}

// OpenStreetMap opening_hours in plain English, for the simple common forms.
const DAYS = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'public holidays' };
export function hoursText(h) {
  if (!h) return null;
  if (h.trim() === '24/7') return 'Open 24 hours, every day';
  return h.split(';').map((part) => part.trim().replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, (d) => DAYS[d]).replace(/\boff\b/g, 'closed')).filter(Boolean).join('; ');
}

// schema.org openingHours accepts the same short form when it is simple.
export const schemaHours = (h) => (h && /^[A-Za-z, \-:0-9;]+$/.test(h) && !/PH|off/.test(h) ? h.split(';').map((s) => s.trim()).filter(Boolean) : undefined);
