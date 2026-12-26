// The share picture of an app: a 1200 x 630 PNG showing its tile.
// The free plan allows about 10 ms of computing per request, too little to draw text from fonts.
// So the letters and the background are drawn before each deploy (scripts/build-images.js),
// and here they are only copied into place. The app's color is a change of palette.
import { deflateSync } from 'node:zlib';
import { catColor, plainSymbol } from '../public/look.js';

export const WIDTH = 1200, HEIGHT = 630;
export const HERO = { x: 12, y: 12, w: 826, h: 606 };
export const LEVELS = 16; // palette entries 0 to 15 run from the app's color to white
export const STYLES = {
  symbol: { weight: 800, size: 270, spacing: -0.03 },
  name: { weight: 800, size: 84, spacing: -0.02 },
  small: { weight: 800, size: 58, spacing: -0.02 },
  text: { weight: 600, size: 34, spacing: 0 },
};
const PAD = 40;

export function readParts(buffer) {
  const n = new DataView(buffer).getUint32(0);
  const { palette, back, glyphs } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  return { palette, back, glyphs, blob: new Uint8Array(buffer, 4 + n) };
}

const widthOf = (set, text) => { let w = 0; for (const c of text) w += set[c]?.[0] || 0; return w; };
// Some sites escape their description twice, hence the &amp;.
const clean = (set, text) => [...String(text || '').replace(/&amp;/g, '&').normalize('NFC').replace(/\s+/g, ' ').trim()].filter((c) => set[c]).join('').replace(/ +/g, ' ').trim();
// Most of the letters are missing from the font: another alphabet.
const readable = (set, text) => { const letters = [...String(text || '').normalize('NFC')].filter((c) => /[\p{L}\p{N}]/u.test(c)); return letters.length > 0 && letters.filter((c) => set[c]).length >= letters.length * 0.9; };

// Breaks text into lines that fit, ending with "…" when it doesn't all fit.
export function wrap(set, text, width, max) {
  const lines = [];
  let line = '';
  const words = text.split(' ').filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (widthOf(set, next) <= width) { line = next; continue; }
    if (line) lines.push(line);
    line = words[i];
    if (lines.length === max || widthOf(set, line) > width) {
      let cut = lines.length === max ? lines.pop() : line;
      const whole = cut;
      while (cut && widthOf(set, `${cut}…`) > width) cut = cut.slice(0, -1);
      if (cut !== whole && !whole.startsWith(`${cut} `) && cut.includes(' ')) cut = cut.slice(0, cut.lastIndexOf(' '));
      return [...lines, `${cut.replace(/[\s,.;:–—-]+$/, '')}…`];
    }
  }
  return line ? [...lines, line] : lines;
}

function drawText(px, parts, style, text, x, y) {
  const set = parts.glyphs[style], blob = parts.blob;
  for (const c of text) {
    const g = set[c];
    if (!g) continue;
    const [advance, gx, gy, w, , at, length] = g;
    if (length) {
      const left = Math.round(x) + gx;
      let row = (y + gy) * (WIDTH + 1) + 1 + left, col = 0;
      for (let i = at, end = at + length; i < end;) {
        const level = blob[i++];
        let n = 0, shift = 0, b;
        do { b = blob[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128);
        while (n > 0) {
          const step = Math.min(n, w - col);
          // Neighboring letters can overlap by a pixel: the brighter one wins.
          const from = row + col;
          if (level === LEVELS - 1) px.fill(level, from, from + step);
          else if (level) for (let k = from; k < from + step; k++) if (px[k] < level) px[k] = level;
          col += step; n -= step;
          if (col === w) { col = 0; row += WIDTH + 1; }
        }
      }
    }
    x += advance;
  }
}

const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n; });
function chunk(type, data) {
  const out = new Uint8Array(12 + data.length), view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  let crc = -1;
  for (let i = 4; i < 8 + data.length; i++) crc = CRC[(crc ^ out[i]) & 255] ^ (crc >>> 8);
  view.setUint32(8 + data.length, ~crc);
  return out;
}

export function drawPixels(p, parts) {
  const px = new Uint8Array((WIDTH + 1) * HEIGHT); // each row starts with PNG's filter byte, 0
  const { blob, back: [at, length] } = parts;
  for (let i = at, o = 0; i < at + length;) {
    const v = blob[i++];
    let n = 0, shift = 0, b;
    do { b = blob[i++]; n |= (b & 127) << shift; shift += 7; } while (b & 128);
    while (n > 0) {
      const x = o % WIDTH, step = Math.min(n, WIDTH - x);
      const start = o + Math.floor(o / WIDTH) + 1;
      if (v) px.fill(v, start, start + step);
      o += step; n -= step;
    }
  }

  const { glyphs } = parts;
  const left = HERO.x + PAD, room = HERO.w - 2 * PAD;
  const name = readable(glyphs.name, p.name) ? clean(glyphs.name, p.name) : p.host || 'comuna.si';
  const style = widthOf(glyphs.name, name) <= room ? 'name' : 'small';
  const title = wrap(glyphs[style], name, room, style === 'name' ? 1 : 2);
  const tagline = readable(glyphs.text, p.tagline) ? clean(glyphs.text, p.tagline) : '';
  const lines = wrap(glyphs.text, tagline, room, title.length > 1 ? 2 : 3);

  drawText(px, parts, 'symbol', plainSymbol(p), left - 8, HERO.y + PAD + 194);
  const category = p.category || 'Other';
  drawText(px, parts, 'text', category, HERO.x + HERO.w - PAD - widthOf(glyphs.text, category), HERO.y + PAD + 26);
  let y = HERO.y + HERO.h - PAD - 8;
  for (const line of [...lines].reverse()) { drawText(px, parts, 'text', line, left, y); y -= 43; }
  y -= lines.length ? 14 : 0;
  for (const line of [...title].reverse()) { drawText(px, parts, style, line, left - 3, y); y -= 62; }
  return px;
}

export function picture(p, parts) {
  const px = drawPixels(p, parts);
  const zipped = deflateSync(px, { level: 1 }); // the fastest level; still about 35 KB
  const header = new Uint8Array(13), view = new DataView(header.buffer);
  view.setUint32(0, WIDTH); view.setUint32(4, HEIGHT);
  header[8] = 8; header[9] = 3; // 8 bits per pixel, palette
  const color = [1, 3, 5].map((i) => parseInt(catColor(p.category).slice(i, i + 2), 16));
  const ramp = Array.from({ length: LEVELS }, (_, i) => color.map((c) => Math.round(c + (255 - c) * i / (LEVELS - 1))));
  return new Blob([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header),
    chunk('PLTE', new Uint8Array([...ramp, ...parts.palette].flat())), chunk('IDAT', zipped), chunk('IEND', new Uint8Array(0))], { type: 'image/png' });
}
