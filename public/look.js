// What an app looks like everywhere: its color, its symbol and its badge.
// Used by the page, the Worker and scripts/build-images.js.
export const CAT_COLORS = { Productivity: '#0a4a35', 'Dev tools': '#0b7f56', Design: '#0d6e74', Writing: '#43206f', Finance: '#566b12', Health: '#2a7d2e', Fun: '#e0115f', Other: '#333436' };
const catOf = (c) => (Object.hasOwn(CAT_COLORS, c) ? c : 'Other');
export const catColor = (c) => CAT_COLORS[catOf(c)];

const cap = (a) => a.charAt(0).toUpperCase() + a.slice(1).toLowerCase();
export function symbolOptions(name) {
  const ch = [...String(name).replace(/[^\p{L}\p{N}]/gu, '')];
  return ch.length > 1 ? [...new Set(ch.slice(1).map((c) => cap(ch[0] + c)))] : [cap(ch[0] || '?')];
}
// One- or two-letter symbols. When two apps want the same one, the later takes its next free letter, as elements do (Mg, Mn).
export function pickSymbol(name, used = new Set()) {
  const options = symbolOptions(name);
  return options.find((o) => !used.has(o)) || options[0];
}

// The symbol in plain letters, for images that only have those. Other alphabets fall back to the web address.
export function plainSymbol(p) {
  const plain = (s) => cap(String(s || '').normalize('NFKD').replace(/[^a-z0-9]/gi, '').slice(0, 2));
  return plain(p.symbol) || plain(p.host) || 'Co';
}

// Badges are ready-made files, one for every symbol and color, so showing one never runs the Worker.
export const badgeFile = (symbol, category) => `/b/${symbol.toLowerCase()}-${catOf(category).toLowerCase().replace(' ', '-')}.svg`;
export const badgePath = (p) => badgeFile(plainSymbol(p), p.category);

// Shuffles the same way for everyone, and differently each day (UTC). FNV-1a.
export function dayShuffle(now = Date.now()) {
  const day = Math.floor(now / 86400000);
  return (slug) => {
    let h = 2166136261;
    for (const c of `${day}|${slug}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
    h ^= h >>> 15;
    return Math.imul(h, 2246822519) >>> 0;
  };
}

// The front page shows about this many apps, so it stays one short page however many are listed.
export const FRONT_TILES = 70;
export const FRONT_SLACK = 5; // a few more or less when that fills the last row better
// Which apps those are, most deserving first: everyone with genuine points by rank, then a daily rotation of the rest.
export function frontOrder(list, now = Date.now()) {
  const order = dayShuffle(now);
  const earned = list.filter((p) => p.gpi > 0).sort((a, b) => a.rank - b.rank);
  const rest = list.filter((p) => !(p.gpi > 0)).sort((a, b) => order(a.slug) - order(b.slug));
  return [...earned, ...rest];
}
