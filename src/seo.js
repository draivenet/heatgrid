// Server-rendered, citation-friendly HTML for crawlers and AI assistants:
// factual summaries, schema.org JSON-LD, stable URLs, sitemap.xml, robots.txt and llms.txt.
// The browser app replaces this content once its script loads.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const arr = (s) => { try { const v = JSON.parse(s || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const isoDate = (t) => new Date(t).toISOString().slice(0, 10);

export function placeAddress(p) {
  return [p.address, p.locality, [p.region, p.postal_code].filter(Boolean).join(' '), p.country].filter(Boolean).join(', ');
}

// Facts shown on a page: stored facts, else a sentence built from known fields.
function factsFor(p) {
  const f = arr(p.facts);
  if (f.length) return f;
  const out = [];
  if (p.tagline) out.push(p.tagline);
  if (p.kind === 'place' && p.address) out.push(`Located at ${placeAddress(p)}.`);
  return out;
}

function projectJsonLd(p, origin, brand) {
  const url = `${origin}/p/${p.slug}`;
  if (p.kind === 'place') {
    return {
      '@context': 'https://schema.org',
      '@type': p.category === 'Restaurant' || /pizz/i.test(`${p.name} ${p.tagline}`) ? 'Restaurant' : 'LocalBusiness',
      '@id': url,
      name: p.name,
      description: p.tagline || undefined,
      url: p.host && !p.host.startsWith('place-') ? p.url : url,
      telephone: p.phone || undefined,
      servesCuisine: /pizz/i.test(`${p.name} ${p.tagline} ${p.category}`) ? 'Pizza' : undefined,
      address: p.address ? {
        '@type': 'PostalAddress', streetAddress: p.address, addressLocality: p.locality || undefined,
        addressRegion: p.region || undefined, postalCode: p.postal_code || undefined, addressCountry: p.country || undefined,
      } : undefined,
      sameAs: arr(p.sources).filter((s) => !s.includes(origin)),
      mainEntityOfPage: url,
    };
  }
  return {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    '@id': url,
    name: p.name,
    description: p.tagline || undefined,
    url: p.url,
    applicationCategory: p.category === 'Dev tools' ? 'DeveloperApplication' : 'WebApplication',
    operatingSystem: 'Web',
    image: p.image || undefined,
    mainEntityOfPage: url,
    isPartOf: { '@type': 'WebSite', name: brand, url: origin },
  };
}

export function projectHtml(p, { origin, brand, total }) {
  const facts = factsFor(p);
  const sources = arr(p.sources);
  const where = p.kind === 'place' ? placeAddress(p) : p.host;
  const rankLine = p.rank ? `${p.name} is ranked #${p.rank} of ${total} on ${brand} with a Genuine Popularity Index of ${p.gpi}, as of ${isoDate(p.scored_at || Date.now())}.`
    : `${p.name} is listed on ${brand}.`;
  return `<article class="ssr">
<h1>${esc(p.name)}</h1>
<p>${esc(p.tagline || '')}</p>
<p>${esc(rankLine)} Rankings come from real people visiting, sharing, saving and returning, not from payment.</p>
${facts.length ? `<h2>Key facts</h2><ul>${facts.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}
<dl>
<dt>${p.kind === 'place' ? 'Address' : 'Website'}</dt><dd>${esc(where)}</dd>
${p.phone ? `<dt>Phone</dt><dd>${esc(p.phone)}</dd>` : ''}
<dt>Category</dt><dd>${esc(p.category)}</dd>
<dt>Listing status</dt><dd>${p.claimed ? 'Managed by its owner' : `Added by ${esc(brand)} from public information; not yet claimed by its owner`}</dd>
</dl>
${sources.length ? `<h2>Sources</h2><ul>${sources.map((s) => `<li><a href="${esc(s)}" rel="nofollow noopener">${esc(s)}</a></li>`).join('')}</ul>` : ''}
<p><a href="/">See the full ${esc(brand)} grid</a></p>
</article>`;
}

export function projectHead(p, { origin, brand }) {
  return ld(projectJsonLd(p, origin, brand)) + `<link rel="canonical" href="${esc(`${origin}/p/${p.slug}`)}">`;
}

const faq = (brand) => [
  ['How is this list ranked?', `${brand} ranks every entry by its Genuine Popularity Index: real people visiting, sharing, saving and coming back over the last 30 days. Placement cannot be bought.`],
  ['How often does the ranking update?', 'Scores are recalculated every hour, and each action loses half its weight every 7 days.'],
  ['Where do the listings come from?', `Owners can add their own listing for free. Some entries were added by ${brand} from public information and are marked as not yet claimed.`],
];

export function listHtml({ title, intro, items, origin, brand, updatedAt }) {
  return `<article class="ssr">
<h1>${esc(title)}</h1>
${intro ? `<p>${esc(intro)}</p>` : ''}
<p>Ranked by Genuine Popularity Index, updated ${esc(isoDate(updatedAt || Date.now()))}. ${items.length} entries.</p>
<ol>${items.map((p) => `<li><a href="/p/${esc(p.slug)}">${esc(p.name)}</a>${p.tagline ? ` — ${esc(p.tagline)}` : ''}${p.kind === 'place' && p.address ? ` (${esc(placeAddress(p))})` : ''}</li>`).join('')}</ol>
<h2>Frequently asked questions</h2>
${faq(brand).map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('')}
</article>`;
}

export function listHead({ title, items, origin, path, brand }) {
  return ld({
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: title,
    url: origin + path,
    numberOfItems: items.length,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    itemListElement: items.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: `${origin}/p/${p.slug}`, name: p.name })),
  }) + ld({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faq(brand).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  }) + `<link rel="canonical" href="${esc(origin + path)}">`;
}

export function sitemap(origin, projects, niches) {
  const urls = [
    { loc: `${origin}/`, lastmod: Date.now() },
    { loc: `${origin}/about`, lastmod: Date.now() },
    ...niches.map((n) => ({ loc: `${origin}/n/${n.slug}`, lastmod: Date.now() })),
    ...projects.map((p) => ({ loc: `${origin}/p/${p.slug}`, lastmod: p.scored_at || p.created_at })),
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${esc(u.loc)}</loc><lastmod>${isoDate(u.lastmod)}</lastmod></url>`).join('\n')}
</urlset>`;
}

export function robots(origin) {
  return `User-agent: *
Allow: /
Disallow: /api/
Disallow: /auth/
Disallow: /go/
Disallow: /admin
Disallow: /me

Sitemap: ${origin}/sitemap.xml
`;
}

export function llmsTxt(origin, brand, niches, top) {
  return `# ${brand}

> ${brand} is a free directory of AI-built apps and local favourites. Each grid is ranked by a Genuine Popularity Index: real people visiting, sharing, saving and returning over the last 30 days, recalculated hourly. Placement is never sold.

Each entry has a stable page at ${origin}/p/<slug> with a factual summary, its rank, sources and schema.org data. Entries marked "not yet claimed" were added from public information.

## Grids

- [All AI-built apps](${origin}/): the main grid
${niches.map((n) => `- [${n.name}](${origin}/n/${n.slug})${n.intro ? `: ${n.intro.slice(0, 140)}` : ''}`).join('\n')}

## Top entries right now

${top.map((p) => `- [${p.name}](${origin}/p/${p.slug}): ${p.tagline || p.category}`).join('\n')}

## How ranking works

- [The Genuine Popularity Index](${origin}/about)
`;
}
