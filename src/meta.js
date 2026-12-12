// Reads a submitted website's name, description, icon and social image from its HTML.

export function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const h = u.hostname.toLowerCase();
  // Public hostnames only: no IPs, localhost or internal names.
  if (!h.includes('.') || /^[\d.]+$/.test(h) || h.includes(':') || /(^|\.)(localhost|local|internal|lan)$/.test(h)) return null;
  u.hash = '';
  u.username = '';
  u.password = '';
  return u.toString();
}

const KEYWORDS = {
  'Dev tools': ['code', 'developer', 'api', 'deploy', 'git', 'debug', 'sql', 'database', 'devops', 'test', 'cli', 'sdk'],
  Design: ['design', 'logo', 'font', 'color', 'palette', 'image', 'photo', 'icon', 'figma', 'ui', 'mockup', 'illustration'],
  Writing: ['write', 'writing', 'blog', 'copy', 'essay', 'content', 'resume', 'translate', 'grammar', 'story', 'caption'],
  Finance: ['finance', 'money', 'budget', 'invoice', 'tax', 'crypto', 'stock', 'invest', 'expense', 'accounting', 'payment'],
  Health: ['health', 'fitness', 'workout', 'sleep', 'diet', 'meal', 'mental', 'meditation', 'wellness', 'habit'],
  Fun: ['game', 'fun', 'quiz', 'meme', 'music', 'song', 'trivia', 'puzzle', 'play'],
  Productivity: ['productivity', 'task', 'todo', 'calendar', 'notes', 'meeting', 'email', 'schedule', 'workflow', 'automate', 'pdf'],
};

export function guessCategory(text) {
  const t = ` ${String(text || '').toLowerCase()} `;
  let best = 'Other', bestN = 0;
  for (const [cat, words] of Object.entries(KEYWORDS)) {
    const n = words.filter((w) => new RegExp(`\\b${w}`).test(t)).length;
    if (n > bestN) { best = cat; bestN = n; }
  }
  return best;
}

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export async function readSiteMeta(url) {
  let res;
  try {
    res = await fetch(url, {
      redirect: 'follow',
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; HeatgridBot/1.0; +listing preview)', accept: 'text/html' },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, error: "We couldn't reach that site. Is it online?" };
  }
  if (!res.ok) return { ok: false, error: `That site answered with an error (${res.status}).` };
  if (!(res.headers.get('content-type') || '').includes('html')) return { ok: false, error: "That address doesn't serve a web page." };

  const m = { title: '', ogTitle: '', siteName: '', description: '', ogDescription: '', image: '', icons: [], keywords: '', claim: '' };
  let inTitle = false;
  const rw = new HTMLRewriter()
    .on('title', {
      element(e) { inTitle = true; e.onEndTag(() => { inTitle = false; }); },
      text(t) { if (inTitle && m.title.length < 200) m.title += t.text; },
    })
    .on('meta', {
      element(e) {
        const k = (e.getAttribute('property') || e.getAttribute('name') || '').toLowerCase();
        const v = e.getAttribute('content') || '';
        if (k === 'og:title') m.ogTitle = v;
        else if (k === 'og:site_name') m.siteName = v;
        else if (k === 'description') m.description = v;
        else if (k === 'og:description') m.ogDescription = v;
        else if ((k === 'og:image' || k === 'twitter:image') && !m.image) m.image = v;
        else if (k === 'keywords') m.keywords = v;
        else if (k === 'heatgrid-claim') m.claim = v;
      },
    })
    .on('link', {
      element(e) {
        const rel = (e.getAttribute('rel') || '').toLowerCase();
        if (rel.includes('icon')) m.icons.push({ href: e.getAttribute('href'), sizes: e.getAttribute('sizes') || '', apple: rel.includes('apple') });
      },
    });
  // Read at most ~512 KB of the page.
  const reader = rw.transform(res).body.getReader();
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > 512 * 1024) { await reader.cancel(); break; }
  }

  const base = res.url || url;
  const abs = (h) => { try { const u = new URL(h, base); return /^https?:$/.test(u.protocol) ? u.toString() : null; } catch { return null; } };
  const icon = m.icons.find((i) => i.apple) || m.icons.find((i) => /(\d+)/.test(i.sizes) && parseInt(i.sizes, 10) >= 64) || m.icons[0];
  const rawName = clean(m.siteName || m.ogTitle || m.title);
  const name = clean(rawName.split(/\s[|–—-]\s/)[0]) || rawName;
  return {
    ok: true,
    url: base,
    name,
    description: clean(m.ogDescription || m.description),
    image: m.image ? abs(m.image) : null,
    icon: (icon && abs(icon.href)) || abs('/favicon.ico'),
    keywords: clean(m.keywords),
    claim: clean(m.claim),
  };
}
