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

// Breaks a name into rows of tiles, as large as the picture allows. Words longer than a row are split.
export function tileRows(name, width = 1200, height = 630) {
  const words = [...String(name).toUpperCase().trim().split(/\s+/)].map((w) => [...w]);
  for (let across = 7; ; across++) {
    const size = width / across, room = across - 1, rows = [];
    for (const word of words) {
      const last = rows.at(-1);
      if (last && last.length + 1 + word.length <= room) { last.push(' ', ...word); continue; }
      for (let i = 0; i < word.length; i += room) rows.push(word.slice(i, i + room));
    }
    // Rather make the tiles smaller than split a word, until they get too small to read.
    const split = words.some((w) => w.length > room);
    if (rows.length * size <= height * 0.9 && (!split || across >= 14)) return { size, rows };
  }
}
const escXml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// The picture for an app whose site has none: its name spelled in tiles. Drawn by the page, so it costs no request.
export function coverSvg(p) {
  const W = 1200, H = 630, { size, rows } = tileRows(p.name);
  const shade = dayShuffle(0); // always the same pattern for the same app
  const longest = Math.max(...rows.map((r) => r.length));
  const x0 = (W - longest * size) / 2, y0 = (H - rows.length * size) / 2, gap = size * 0.06;
  let tiles = '';
  for (let r = -Math.ceil(y0 / size); y0 + r * size < H; r++) for (let c = -Math.ceil(x0 / size); x0 + c * size < W; c++) {
    const ch = rows[r]?.[c]?.trim(), x = x0 + c * size, y = y0 + r * size;
    const box = `x="${(x + gap / 2).toFixed(1)}" y="${(y + gap / 2).toFixed(1)}" width="${(size - gap).toFixed(1)}" height="${(size - gap).toFixed(1)}"`;
    tiles += ch ? `<rect ${box} fill="#050806"/><text x="${(x + size / 2).toFixed(1)}" y="${(y + size * 0.71).toFixed(1)}">${escXml(ch)}</text>`
      : `<rect ${box} fill="#fff" opacity="${(shade(`${p.slug}|${r}|${c}`) % 5 * 0.035 + 0.03).toFixed(3)}"/>`;
  }
  return `<svg class="shot cover" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escXml(p.name)} spelled in tiles" style="background:${catColor(p.category)}"><g fill="#fff" text-anchor="middle" font-weight="800" font-size="${(size * 0.6).toFixed(1)}">${tiles}</g></svg>`;
}
