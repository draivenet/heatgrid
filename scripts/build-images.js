// Makes the images that ship with the site. Runs before every deploy (npm run build).
//   public/b/*.svg   a "Find us on Comuna" badge for every symbol and category color
//   gen/picture.bin  the letters and background that src/picture.js puts share pictures together from
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';
import { Resvg } from '@resvg/resvg-js';
import { CAT_COLORS, badgeFile } from '../public/look.js';
import { WIDTH, HEIGHT, HERO, LEVELS, STYLES } from '../src/picture.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const font = (weight, set = 'latin') => {
  const b = readFileSync(`${root}node_modules/@fontsource/figtree/files/figtree-${set}-${weight}-normal.woff`);
  return opentype.parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
};
const F = { 600: font(600), 800: font(800), 900: font(900) };
const EXT = { 600: font(600, 'latin-ext'), 800: font(800, 'latin-ext') };
// Path data in whole tenths of a pixel, each point relative to the last: half the size of plain path data.
function outline(f, text, x, y, size, spacing = 0) {
  let px = 0, py = 0, sx = 0, sy = 0, out = '';
  const r = (n) => Math.round(n * 10);
  for (const c of f.getPath(text, x, y, size, { letterSpacing: spacing }).commands) {
    if (c.type === 'Z') { out += 'z'; [px, py] = [sx, sy]; continue; }
    const points = [[c.x1, c.y1], [c.x2, c.y2], [c.x, c.y]].filter(([a]) => a !== undefined).map(([a, b]) => [r(a), r(b)]);
    out += c.type.toLowerCase() + points.map(([a, b]) => `${a - px} ${b - py}`).join(' ').replace(/ -/g, '-');
    [px, py] = points.at(-1);
    if (c.type === 'M') [sx, sy] = [px, py];
  }
  return out;
}
const ink = (fill, d) => `<path fill="${fill}" transform="scale(.1)" d="${d}"/>`;
const widthOf = (f, text, size, spacing = 0) => f.getAdvanceWidth(text, size, { letterSpacing: spacing });

// ---------- badges ----------
const UPPER = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'], LOWER = [...'abcdefghijklmnopqrstuvwxyz'], DIGITS = [...'0123456789'];
const wordmark = (x, y, size) => {
  const w = widthOf(F[900], 'comuna', size, -0.04);
  return ink('#fff', outline(F[900], 'comuna', x, y, size, -0.04)) + ink('#00c86f', outline(F[900], '.', x + w, y, size));
};
const words = ink('#fff', outline(F[600], 'Find us on', 58, 19, 13)) + wordmark(57, 38, 22);
rmSync(`${root}public/b`, { recursive: true, force: true });
mkdirSync(`${root}public/b`, { recursive: true });
let badges = 0;
for (const a of [...UPPER, ...DIGITS]) for (const b of ['', ...LOWER, ...DIGITS]) {
  const symbol = a + b;
  const size = Math.min(25, 25 * 36 / widthOf(F[800], symbol, 25, -0.03));
  const mark = outline(F[800], symbol, 25 - widthOf(F[800], symbol, size, -0.03) / 2, 25 + size * 0.34, size, -0.03);
  for (const [category, color] of Object.entries(CAT_COLORS)) {
    writeFileSync(`${root}public${badgeFile(symbol, category)}`, `<svg xmlns="http://www.w3.org/2000/svg" width="150" height="50" viewBox="0 0 150 50" role="img" aria-label="Find us on Comuna"><path fill="#04140d" d="M0 0h150v50H0z"/><path fill="none" stroke="#fff" stroke-opacity=".28" d="M.5.5h149v49H.5z"/><path fill="${color}" d="M3 3h44v44H3z"/>${ink('#fff', mark)}${words}</svg>`);
    badges++;
  }
}

// ---------- share pictures ----------
const render = (w, h, body, background) => new Resvg(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`, { background }).render().pixels;
// Runs of equal bytes: the value, then the length in groups of 7 bits.
function runs(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length;) {
    let n = 1;
    while (bytes[i + n] === bytes[i]) n++;
    out.push(bytes[i]);
    i += n;
    for (; n > 127; n >>= 7) out.push((n & 127) | 128);
    out.push(n);
  }
  return out;
}
const blob = [];
const add = (bytes) => { const r = runs(bytes); const at = blob.length; for (const b of r) blob.push(b); return [at, r.length]; };

// The background: the app's own tile on the left, the rest of the table on the right.
const x0 = HERO.x + HERO.w + 8, side = WIDTH - 12 - x0;
const cell = (side - 16) / 3;
const box = (x, y, w, h, fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"/>`;
const C = Object.values(CAT_COLORS);
const top = 190, mid = HERO.h - 2 * (top + 8);
const row = (mid - 8) / 2;
const right = box(x0, 12, side, top, '#101a15') + wordmark(x0 + 22, 126, 74)
  + [0, 1, 2, 3, 4, 5].map((i) => box(x0 + (i % 3) * (cell + 8), 12 + top + 8 + Math.floor(i / 3) * (row + 8), cell, row, [C[1], C[6], C[3], C[2], C[4], C[0]][i])).join('')
  + box(x0, HERO.y + HERO.h - top, side, top, '#101a15')
  + ['Placement is', 'earned, never', 'bought.'].map((t, i) => ink('#fff', outline(F[800], t, x0 + 22, HERO.y + HERO.h - top + 62 + i * 41, 34, -0.01))).join('');
const px = render(WIDTH, HEIGHT, right, '#050806');
const palette = [], index = new Map(), back = new Uint8Array(WIDTH * HEIGHT);
for (let i = 0; i < back.length; i++) {
  const x = i % WIDTH, y = Math.floor(i / WIDTH);
  if (x >= HERO.x && x < HERO.x + HERO.w && y >= HERO.y && y < HERO.y + HERO.h) continue; // 0 = the app's color
  // Slightly rounded, so the smooth edges of the letters fit in one palette.
  const rgb = [0, 1, 2].map((c) => px[i * 4 + c] & 0xfc);
  const key = rgb.join();
  if (!index.has(key)) { index.set(key, LEVELS + palette.length); palette.push(rgb); }
  back[i] = index.get(key);
}
if (palette.length + LEVELS > 256) throw new Error(`Too many colors: ${palette.length}`);

// The letters, already drawn at the sizes the pictures use.
const latin = Array.from({ length: 0x17f - 0x20 }, (_, i) => String.fromCharCode(0x20 + i)).filter((c) => !/[\x7f-\x9f\xad]/.test(c));
const TEXT = [...latin, ...'–—‘’“”•…€™'];
const glyphs = {};
for (const [name, s] of Object.entries(STYLES)) {
  glyphs[name] = {};
  for (const ch of name === 'symbol' ? [...UPPER, ...LOWER, ...DIGITS] : TEXT) {
    const f = [F[s.weight], EXT[s.weight]].find((x) => x?.charToGlyphIndex(ch) > 0);
    if (!f) continue;
    const g = f.charToGlyph(ch);
    const advance = Math.round((g.advanceWidth / f.unitsPerEm + s.spacing) * s.size * 10) / 10;
    const b = g.getPath(0, 0, s.size).getBoundingBox();
    const x = Math.floor(b.x1), y = Math.floor(b.y1), w = Math.ceil(b.x2) - x, h = Math.ceil(b.y2) - y;
    if (!(w > 0 && h > 0)) { glyphs[name][ch] = [advance]; continue; }
    const p = render(w, h, `<path fill="#fff" d="${g.getPath(-x, -y, s.size).toPathData(2)}"/>`);
    const levels = new Uint8Array(w * h).map((_, i) => Math.round((p[i * 4 + 3] / 255) * (LEVELS - 1)));
    glyphs[name][ch] = [advance, x, y, w, h, ...add(levels)];
  }
}
const head = new TextEncoder().encode(JSON.stringify({ palette, back: add(back), glyphs }));
const bin = new Uint8Array(4 + head.length + blob.length);
new DataView(bin.buffer).setUint32(0, head.length);
bin.set(head, 4);
bin.set(blob, 4 + head.length);
mkdirSync(`${root}gen`, { recursive: true });
writeFileSync(`${root}gen/picture.bin`, bin);
console.log(`${badges} badges, ${Math.round(bin.length / 1024)} KB of picture parts, ${palette.length} background colors`);
