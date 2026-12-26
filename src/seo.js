// Server-rendered, citation-friendly HTML for crawlers and AI assistants:
// factual summaries, schema.org JSON-LD, stable URLs, sitemap.xml, robots.txt and llms.txt.
import { CITIES, CATS, hoursText, schemaHours } from './local.js';
import { WEIGHTS } from './gpi.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const arr = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const isoDate = (t) => new Date(t).toISOString().slice(0, 10);
const OSM_NOTE = 'Place data © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap contributors</a>, available under the Open Database License.';

export function placeAddress(p) {
  return [p.address, p.locality, [p.region, p.postal_code].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ');
}

export const hasWebsite = (p) => !!p.host && !p.host.startsWith('place-');
export const directionsUrl = (p) => (p.lat != null && p.lon != null
  ? `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lon}`
  : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${p.name} ${placeAddress(p)}`)}`);

// Facts shown on a page: stored facts, else a sentence built from known fields.
function factsFor(p) {
  const f = arr(p.facts);
  if (f.length) return f;
  const out = [];
  if (p.tagline) out.push(p.tagline);
  if (p.kind === 'place' && p.address) out.push(`Located at ${placeAddress(p)}.`);
  return out;
}

function placeLd(p, url, cat) {
  return {
    '@type': CATS[cat]?.schema || 'LocalBusiness',
    '@id': url,
    name: p.name,
    description: p.tagline || undefined,
    url: hasWebsite(p) ? p.url : url,
    telephone: p.phone || undefined,
    servesCuisine: cat === 'pizza' ? 'Pizza' : undefined,
    hasMenu: p.menu_url || undefined,
    openingHours: schemaHours(p.hours),
    address: p.address || p.locality ? {
      '@type': 'PostalAddress', streetAddress: p.address || undefined, addressLocality: p.locality || undefined,
      addressRegion: p.region || undefined, postalCode: p.postal_code || undefined, addressCountry: p.country || undefined,
    } : undefined,
    geo: p.lat != null ? { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lon } : undefined,
    sameAs: [...arr(p.sources), p.osm ? `https://www.openstreetmap.org/${p.osm}` : null].filter((s) => s && /^https:/.test(s)),
  };
}

export function projectHtml(p, { brand, total, path, nicheName, cityName, cat, noun, leads = [] }) {
  const facts = factsFor(p);
  const sources = arr(p.sources);
  const place = p.kind === 'place';
  const rankLine = p.rank
    ? `${p.name} is ranked #${p.rank} of ${total} in ${nicheName || brand} on ${brand}, with a Genuine Popularity Index of ${p.gpi}, as of ${isoDate(p.scored_at || Date.now())}.`
    : `${p.name} is new on ${brand} and not ranked yet.${p.gpi > 0 ? ` Its Genuine Popularity Index so far is ${p.gpi}, as of ${isoDate(p.scored_at || Date.now())}.` : ''}`;
  const hours = hoursText(p.hours);
  const back = path.split('/').slice(0, -1).join('/') || '/';
  return `<article class="ssr">
<h1>${esc(p.name)}</h1>
${p.tagline ? `<p>${esc(p.tagline)}</p>` : ''}
${place ? `<h2>About</h2><p>${esc(placeSummary(p, { cat, cityName }))}</p>` : ''}
<h2>Why it ranks here</h2>
<p>${esc(place && noun ? rankReason(p, { total, noun, asOf: p.scored_at }) : rankLine)} Rankings come from what real people do: ${place ? 'calling, asking for directions, ' : 'visiting, '}sharing, saving and coming back. Placement is never sold.</p>
${leads.length ? `<ul>${leads.map((l) => `<li><strong>${esc(l.text)}</strong></li>`).join('')}</ul>` : ''}
${place ? activityTable(p) : ''}
<h2>Details</h2>
<dl>
${place ? `<dt>Address</dt><dd>${esc(placeAddress(p))}</dd>` : `<dt>Website</dt><dd>${esc(p.host)}</dd>`}
${p.neighborhood ? `<dt>Neighborhood</dt><dd>${esc(p.neighborhood)}</dd>` : ''}
${p.phone ? `<dt>Phone</dt><dd>${esc(p.phone)}</dd>` : ''}
${hours ? `<dt>Opening hours</dt><dd>${esc(hours)}</dd>` : ''}
${place && hasWebsite(p) ? `<dt>Website</dt><dd><a href="${esc(p.url)}" rel="nofollow noopener">${esc(p.host)}</a></dd>` : ''}
${p.menu_url ? `<dt>Menu</dt><dd><a href="${esc(p.menu_url)}" rel="nofollow noopener">View menu</a></dd>` : ''}
<dt>Listing status</dt><dd>${p.claimed ? 'Managed by its owner' : p.submitted ? 'Submitted by a visitor; not yet claimed by its owner' : `Added by ${esc(brand)} from public data; not yet claimed by its owner`}</dd>
</dl>
${facts.length ? `<h2>Key facts</h2><ul>${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
${sources.length || p.osm ? `<h2>Sources</h2><ul>${sources.map((s) => `<li><a href="${esc(s)}" rel="nofollow noopener">${esc(s)}</a></li>`).join('')}${p.osm ? `<li><a href="https://www.openstreetmap.org/${esc(p.osm)}" rel="noopener">OpenStreetMap ${esc(p.osm)}</a></li>` : ''}</ul>` : ''}
${p.osm ? `<p class="muted">${OSM_NOTE}</p>` : ''}
<p><a href="${esc(back)}">All ${esc(nicheName || 'listings')}</a>${cityName ? ` · <a href="${esc(back.split('/').slice(0, 2).join('/'))}">${esc(cityName)}</a>` : ''} · <a href="/methodology">How the ranking works</a></p>
</article>`;
}

export function projectHead(p, { origin, brand, path, cat }) {
  const url = origin + path;
  const body = p.kind === 'place'
    ? { '@context': 'https://schema.org', ...placeLd(p, url, cat), mainEntityOfPage: url }
    : { '@context': 'https://schema.org', '@type': 'SoftwareApplication', '@id': url, name: p.name, description: p.tagline || undefined, url: p.url, operatingSystem: 'Web', mainEntityOfPage: url, isPartOf: { '@type': 'WebSite', name: brand, url: origin } };
  return ld(body) + `<link rel="canonical" href="${esc(url)}">`;
}

function activityTable(p) {
  const a = activityOf(p);
  return `<h2>Activity in the last 30 days</h2>
<table><tr><th>Recorded action</th><th>Count</th></tr>${ACTIVITY_ORDER.map((k) => `<tr><td>${esc(NOUNS[k][1][0].toUpperCase() + NOUNS[k][1].slice(1))}</td><td>${a.counts[k] || 0}</td></tr>`).join('')}
<tr><td>Unique visitors to this page</td><td>${a.visitors}</td></tr></table>
<p class="muted">Counts as of ${esc(isoDate(p.scored_at || Date.now()))}, updated hourly. Raw counts before weighting; search engine and preview bots are excluded. See <a href="/methodology">how points are weighted</a>.</p>`;
}

const faqApps = (brand) => [
  [`Which apps belong on ${brand}?`, `${brand} is the home for indie apps built with AI: apps made by one person or a small team, with AI doing some or all of the coding. While the grid is young, it also shows some well-known AI tools added from public information. Being listed does not mean those were made with AI.`],
  ['How is this grid ranked?', `${brand} ranks every app by its Genuine Popularity Index: real people visiting, sharing, saving and coming back over the last 30 days, weighted by how genuine each person looks. Tile size follows rank, and placement cannot be bought.`],
  ['How often does the ranking update?', 'Every hour. Each action loses half its weight every 7 days.'],
  ['How do I list my app?', `Paste its website address. Listing is free. Some apps were added by ${brand} from public information and are marked as not yet claimed; their makers can claim or remove them.`],
];
const faq = (brand, noun, cityName) => (noun === 'apps' ? faqApps(brand) : [
  [`How are these ${noun} ranked?`, `${brand} ranks each place by its Genuine Popularity Index: what real people did in the last 30 days, such as calling, asking for directions, opening the menu, sharing, saving and coming back. Each action is weighted by how genuine the person looks, and placement cannot be bought.`],
  ['How often does the ranking update?', 'Every hour. Each action loses half its weight every 7 days, so the list shows what is popular now.'],
  ['Where does the information come from?', `Names, addresses, hours and other facts come from OpenStreetMap and other public sources, linked on each page. ${brand} does not publish reviews or star ratings.`],
  [`Can a business in ${cityName || 'the city'} pay to rank higher?`, 'No. Owners can claim their listing and share it, and people who arrive through those links count like any other visitor, within the same limits.'],
]);

export function listHtml({ title, intro, items, brand, updatedAt, noun, cityName, cityPath, cat }) {
  const asOf = updatedAt || Date.now();
  const total = items.length;
  // New listings have no rank until they leave the launch lane, so a rank is out of the ranked ones only.
  const rankedTotal = items.reduce((m, p) => Math.max(m, p.rank || 0), 0);
  const totals = totalsText(items);
  const these = noun === 'apps' ? 'app' : 'place';
  const leads = leaders(items, { noun: noun || 'entries', cityName, asOf });
  const ranked = items.filter((p) => p.gpi > 0).length;
  return `<article class="ssr">
<h1>${esc(title)}</h1>
${intro ? `<p>${esc(intro)}</p>` : ''}
<p>${total} ${esc(noun || 'entries')} listed, ${ranked} with recorded activity. Ranked by Genuine Popularity Index as of ${esc(isoDate(asOf))}. ${totals ? `In the last 30 days, ${esc(brand)} recorded ${esc(totals)} across these ${these}s.` : `No activity has been recorded yet in the last 30 days, so every ${these} starts equal.`}</p>
${leads.length ? `<h2>Leaders right now</h2><ul>${leads.map((l) => `<li>${esc(l.text)}: <a href="${esc(l.p.path)}">${esc(l.p.name)}</a></li>`).join('')}</ul>` : ''}
<h2>The list</h2>
<ol class="placelist">${items.map((p) => `<li><h3><a href="${esc(p.path)}">${esc(p.name)}</a>${p.neighborhood ? ` <small>${esc(p.neighborhood)}</small>` : ''}</h3>
<p>${esc(p.kind === 'place' ? placeSummary(p, { cat, cityName }) : p.tagline || '')}</p>
<p class="muted">${esc(p.kind === 'place' ? rankReason(p, { total: rankedTotal, noun: noun || 'entries', asOf }) : !p.rank ? `New, not ranked yet.${p.gpi > 0 ? ` Genuine Popularity Index so far: ${p.gpi}.` : ''}` : p.gpi > 0 ? `Ranked #${p.rank} of ${rankedTotal} with a Genuine Popularity Index of ${p.gpi}.` : 'No genuine engagement recorded yet; listed alphabetically after ranked entries.')}</p></li>`).join('')}</ol>
<h2>Frequently asked questions</h2>
${faq(brand, noun || 'entries', cityName).map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
${items.some((p) => p.osm) ? `<p class="muted">${OSM_NOTE}</p>` : ''}
<p>${cityPath ? `<a href="${esc(cityPath)}">More in ${esc(cityName)}</a> · ` : ''}<a href="/methodology">How the ranking works</a></p>
</article>`;
}

export function listHead({ title, items, origin, path, brand, noun, cityName, cat }) {
  return ld({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: title,
    url: origin + path,
    numberOfItems: items.length,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, item: p.kind === 'place' ? placeLd(p, origin + p.path, cat)
      : { '@type': 'SoftwareApplication', '@id': origin + p.path, name: p.name, description: p.tagline || undefined, url: p.url, operatingSystem: 'Web', applicationCategory: p.category === 'Dev tools' ? 'DeveloperApplication' : 'WebApplication' } })),
  }) + ld({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq(brand, noun || 'entries', cityName).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  }) + `<link rel="canonical" href="${esc(origin + path)}">`;
}

// A city: each category with its current top places.
export function cityHtml({ city, cats, brand }) {
  const c = CITIES[city];
  return `<article class="ssr">
<h1>${esc(c.name)}, ${esc(c.state)}: where locals actually go</h1>
<p>${esc(brand)} ranks ${esc(c.name)} businesses by what real people do: calling, asking for directions, opening menus, sharing, saving and coming back. No reviews, no paid placement. Updated hourly.</p>
${cats.map((k) => `<section class="citycat"><h2><a href="/${esc(city)}/${esc(k.cat)}">${esc(CATS[k.cat].title(c.name))}</a></h2>
<p class="muted">${k.count} ${esc(CATS[k.cat].noun)} listed.</p>
${k.top.length ? `<ol>${k.top.map((p) => `<li><a href="${esc(p.path)}">${esc(p.name)}</a>${p.address ? `, ${esc(p.address)}` : ''}</li>`).join('')}</ol>` : ''}
<p><a href="/${esc(city)}/${esc(k.cat)}">See all ${esc(CATS[k.cat].noun)}</a></p></section>`).join('')}
<p class="muted">${OSM_NOTE}</p>
<p><a href="/methodology">How the ranking works</a></p>
</article>`;
}

export function cityHead({ city, cats, origin }) {
  const c = CITIES[city];
  return ld({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${c.name}, ${c.state}: local rankings`,
    url: `${origin}/${city}`,
    about: { '@type': 'City', name: c.name, containedInPlace: { '@type': 'State', name: c.state }, geo: { '@type': 'GeoCoordinates', latitude: c.lat, longitude: c.lon } },
    hasPart: cats.map((k) => ({ '@type': 'ItemList', name: CATS[k.cat].title(c.name), url: `${origin}/${city}/${k.cat}`, numberOfItems: k.count })),
  }) + `<link rel="canonical" href="${esc(`${origin}/${city}`)}">`;
}

export function homeHtml({ cities, brand }) {
  return `<article class="ssr home">
<h1>Where locals actually go</h1>
<p class="lead">${esc(brand)} ranks local businesses by what real people do, not by reviews or ads. Every call, request for directions, share, save and return visit counts, weighted by how genuine the person looks. Placement is never sold.</p>
${cities.map((ci) => `<section class="citycard"><h2><a href="/${esc(ci.city)}">${esc(CITIES[ci.city].name)}, ${esc(CITIES[ci.city].state)}</a></h2>
<div class="cats">${ci.cats.map((k) => `<a class="catlink" href="/${esc(ci.city)}/${esc(k.cat)}"><b>${esc(CATS[k.cat].name)}</b><span>${k.count} listed${k.top[0] ? ` · #1 ${esc(k.top[0].name)}` : ''}</span></a>`).join('')}</div></section>`).join('')}
<section><h2>Own a business?</h2><p>Your listing is free. Claim it, then share your "find us on ${esc(brand)}" link or print the QR code for your counter. People who arrive through it count like everyone else.</p></section>
<p><a href="/methodology">How the ranking works</a></p>
</article>`;
}

export function homeHead({ origin, brand, cities }) {
  return ld({
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: brand,
    url: origin,
    description: 'Local businesses ranked by genuine engagement, not reviews or ads.',
    hasPart: cities.map((ci) => ({ '@type': 'CollectionPage', name: CITIES[ci.city].name, url: `${origin}/${ci.city}` })),
  }) + `<link rel="canonical" href="${esc(origin + '/')}">`;
}

const SIGNAL_ROWS = [
  ['call', 'Taps to call the business'], ['directions', 'Requests for directions'], ['menu', 'Opens the menu'],
  ['website', 'Taps through to the website'], ['open', 'Opens the page for the first time'], ['return', 'Comes back on another day'],
  ['share', "Arrives through the business's own link or QR code"], ['reshare', 'Arrives through a link someone else shared'],
  ['upvote', 'Upvotes (signed in)'], ['save', 'Saves (signed in)'],
];

const GA_PRIVACY = (brand) => `
<h2>Google Analytics</h2>
<p>We use Google Analytics to see how people find and use ${esc(brand)}. In Europe it starts only if you allow it. It sets cookies named _ga, which last up to 13 months, and tells Google which pages you open, the site you came from, your rough location, your browser and device, and when you open, visit, upvote, save, share or submit an app. We never send your name, email address or account. Its advertising features are off. Google explains <a href="https://policies.google.com/technologies/partner-sites" rel="noopener">how it uses this data</a>.</p>
<p id="ga-choice"></p>`;

export function privacyHtml(brand, contact, ga = false) {
  return `<article class="ssr prose"><h1>Privacy</h1>
<p class="lead">${esc(brand)} keeps as little as it needs to run sign-in and an honest ranking. There are no ads, and we never sell your data.</p>
<h2>When you sign in</h2>
<ul><li><strong>Google:</strong> we receive your name, profile picture and Google account ID. We store the name and the ID. We don't ask for your email address, contacts or files.</li>
<li><strong>GitHub:</strong> we store your public username, name, picture address, account ID and the date your account was created.</li></ul>
<p>We use this only to sign you in, to connect you to the apps you list, save and vote for, and to tell real accounts from fake ones. We never see your password.</p>
<h2>When you use the site</h2>
<ul><li>We record opens, clicks, shares, votes and saves on each app, with a random visitor ID, a scrambled form of your internet address, your network provider's number and the site you came from. This stops people from inflating a ranking.</li>
<li>${ga ? 'The site needs three cookies' : 'We use only the cookies the site needs'}: the visitor ID, your sign-in, and a note that you passed the human check. Sign-in lasts 30 days.</li>
<li>Cloudflare Web Analytics counts page visits for us: the page, the site you came from, your country, and your browser and device type. It uses no cookies and doesn't follow you to other sites.</li></ul>${ga ? GA_PRIVACY(brand) : ''}
<h2>If we added your app</h2>
<p>Some apps are listed from public information: the app's own page, and the public GitHub project that links to it. We keep the addresses of both and never write to makers. If an app is yours, its page here has buttons to claim it or remove it.${contact ? ` You can also write to <a href="mailto:${esc(contact)}">${esc(contact)}</a>.` : ''}</p>
<h2>Who helps run it</h2>
<p>Cloudflare hosts the site and its database and runs the human check. An AI model at Cloudflare reads the public page of each app that is submitted or that we add. Fonts load from Google Fonts. We don't pass your account details to anyone else.</p>
<h2>Seeing or deleting your data</h2>
<p>${contact ? `Write to <a href="mailto:${esc(contact)}">${esc(contact)}</a> and we will send you or delete what we hold about you.` : 'You can ask us to send you or delete what we hold about you.'} You can also remove ${esc(brand)} at any time in your <a href="https://myaccount.google.com/connections" rel="noopener">Google</a> or <a href="https://github.com/settings/applications" rel="noopener">GitHub</a> settings.</p></article>`;
}

export function methodologyHtml(brand) {
  return `<article class="ssr prose">
<h1>How ${esc(brand)} ranks local businesses</h1>
<p>Every listing gets a Genuine Popularity Index each hour: <strong>GPI = 100 × log10(1 + genuine points)</strong>, counted over the last 30 days. Rank within a category decides how big a place's tile is. Nobody can pay for placement, and ${esc(brand)} has no reviews or star ratings.</p>
<h2>What earns points</h2>
<table><tr><th>What a person does</th><th>Points</th></tr>${SIGNAL_ROWS.map(([k, l]) => `<tr><td>${esc(l)}</td><td>${WEIGHTS[k]}</td></tr>`).join('')}</table>
<p>Each action counts once per person per day. Calls and directions count most because they show someone actually intends to go.</p>
<h2>What makes points count</h2>
<p>Each action is multiplied by how genuine the person looks. A visitor who is not signed in counts 0.3, and half that again until they pass a human check. Signed-in accounts earn more weight with age and with activity across many listings. A business's own staff, devices and networks count zero once they claim the listing. Groups of new accounts acting together from the same network share a single vote. Search engine and preview bots are ignored.</p>
<h2>Limits</h2>
<p>One person adds at most 8 points to a listing. No single source, such as one website, one shared link or one QR code, can supply more than 40% of a listing's points. Sudden spikes from new accounts are held for review. Every point halves after 7 days and is gone after 30.</p>
<h2>Where the data comes from</h2>
<p>Names, addresses, phone numbers, opening hours, cuisine, dietary options and services come from OpenStreetMap and other public sources linked on each page. Neighborhood names are the nearest OpenStreetMap neighborhood within 1.5 km. Descriptions are assembled only from those facts, and each page shows its raw activity counts so the rank can be checked. Owners can claim their listing to correct it.</p>
<p class="muted">${OSM_NOTE}</p>
</article>`;
}

export function sitemap(origin, urls) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${esc(origin + u.path)}</loc><lastmod>${isoDate(u.lastmod || Date.now())}</lastmod></url>`).join('\n')}
</urlset>`;
}

// Link preview crawlers are named because Facebook's debugger asks for it when it reports a robots.txt block.
export function robots(origin) {
  return `User-agent: facebookexternalhit
User-agent: facebookcatalog
User-agent: Twitterbot
User-agent: LinkedInBot
User-agent: WhatsApp
Allow: /

User-agent: *
Allow: /
Disallow: /api/
Disallow: /auth/
Disallow: /go/
Disallow: /admin
Disallow: /me

Sitemap: ${origin}/sitemap.xml
`;
}

export function llmsTxt(origin, brand, cities, apps = []) {
  const local = cities.length ? `
## Local rankings (pilot)

${cities.map((ci) => `### ${CITIES[ci.city].name}, ${CITIES[ci.city].state}

- [${CITIES[ci.city].name} overview](${origin}/${ci.city})
${ci.cats.map((k) => `- [${CATS[k.cat].title(CITIES[ci.city].name)}](${origin}/${ci.city}/${k.cat}): ${k.count} ${CATS[k.cat].noun}`).join('\n')}`).join('\n\n')}

- [How local ranking works](${origin}/methodology)

Place data © OpenStreetMap contributors, available under the Open Database License (https://www.openstreetmap.org/copyright).
` : '';
  return `# ${brand}

> ${brand} is the home for indie apps built with AI. While the grid is young, it also shows some well-known AI tools, which were not necessarily made with AI. Every app holds a tile on the grid, and real engagement (people visiting, sharing, saving and coming back over the last 30 days) decides how big it is. Recalculated hourly. Placement is never sold.

Each app has a stable page at ${origin}/p/<slug> with its description, rank and schema.org data. Apps marked "not yet claimed" were added from public information and can be claimed by their makers.

## The grid

- [Main grid](${origin}/)
- [How the Genuine Popularity Index works](${origin}/about)
${apps.map((p) => `- [${p.name}](${origin}/p/${p.slug}): ${p.tagline || p.category}`).join('\n')}
${local}`;
}

// ---------- plain-text numbers and explanations, built only from recorded data and sourced facts ----------
const NOUNS = {
  call: ['call', 'calls'], directions: ['direction request', 'direction requests'], website: ['website or map tap', 'website or map taps'],
  menu: ['menu view', 'menu views'], open: ['first-time visitor', 'first-time visitors'], return: ['return visit', 'return visits'],
  share: ["visitor from the owner's own link", "visitors from the owner's own link"], reshare: ['visitor from a shared link', 'visitors from shared links'],
  upvote: ['upvote', 'upvotes'], save: ['save', 'saves'],
};
export const ACTIVITY_ORDER = ['call', 'directions', 'menu', 'website', 'save', 'upvote', 'return', 'open', 'share', 'reshare'];
const plural = (n, k) => `${n} ${NOUNS[k][n === 1 ? 0 : 1]}`;
const andList = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
export const monthYear = (t) => new Date(t).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

export function activityOf(p) {
  let b = {};
  try { b = typeof p.breakdown === 'string' ? JSON.parse(p.breakdown || '{}') : (p.breakdown || {}); } catch {}
  const counts = { ...(b.counts || {}) };
  // Early listings had one "visit" button that opened the website or Google Maps.
  if (counts.click) { counts.website = (counts.website || 0) + counts.click; delete counts.click; }
  return { counts, visitors: b.visitors || 0, people: b.people || 0 };
}

export function countsText(counts, max = 4) {
  const parts = ACTIVITY_ORDER.filter((k) => counts[k] > 0).slice(0, max).map((k) => plural(counts[k], k));
  return andList(parts);
}

// Why a place sits where it does, from its own recorded numbers.
export function rankReason(p, { total, noun, asOf }) {
  const a = activityOf(p);
  const what = countsText(a.counts);
  if (!p.rank && p.gpi > 0) return `New, not ranked yet. Genuine Popularity Index so far: ${p.gpi}.`;
  if (!p.gpi || !what) return `No activity recorded in the 30 days to ${isoDate(asOf || Date.now())}, so it has not earned a rank yet. Unranked places are listed alphabetically.`;
  return `Ranked #${p.rank} of ${total} ${noun} with a Genuine Popularity Index of ${p.gpi}: ${what} in the 30 days to ${isoDate(asOf || Date.now())}${a.people ? `, from ${a.people} ${a.people === 1 ? 'person' : 'different people'}` : ''}.`;
}

// A factual description: only fields we hold, each traceable to OpenStreetMap or a listed source.
export function placeSummary(p, { cat, cityName }) {
  const single = (CATS[cat]?.single || 'business').toLowerCase();
  const article = /^[aeiou]/.test(single) ? 'an' : 'a';
  const where = [p.address ? `at ${p.address}` : '', p.neighborhood ? `in the ${p.neighborhood} area` : ''].filter(Boolean).join(' ');
  const out = [`${p.name} is ${article} ${single}${where ? ` ${where}` : ''}${cityName ? ` in ${cityName}` : ''}.`];
  const facts = arr(p.facts).filter((f) => !/^Located at/.test(f));
  out.push(...facts);
  const h = hoursText(p.hours);
  if (h) out.push(`Opening hours listed on OpenStreetMap: ${h}.`);
  if (p.phone) out.push(`Phone: ${p.phone}.`);
  return out.join(' ');
}

// Category leaders per action, only where someone actually did something.
export function leaders(items, { noun, cityName, asOf }) {
  const out = [];
  for (const k of ['directions', 'call', 'menu', 'save', 'return']) {
    let best = null, n = 0, tie = false;
    for (const p of items) {
      const c = activityOf(p).counts[k] || 0;
      if (c > n) { best = p; n = c; tie = false; } else if (c === n && c > 0) tie = true;
    }
    if (best && n > 0 && !tie) out.push({ key: k, p: best, n, text: `Most ${NOUNS[k][1]} among ${noun}${cityName ? ` in ${cityName}` : ''}, 30 days to ${isoDate(asOf || Date.now())} (${n})` });
  }
  return out;
}

export function totalsText(items) {
  const sum = {};
  for (const p of items) for (const [k, v] of Object.entries(activityOf(p).counts)) sum[k] = (sum[k] || 0) + v;
  return countsText(sum, 6);
}
