// Draws public/share.png, the picture X and others show for the front page and other shared pages.
// Run by hand when it should change: node scripts/share-picture.js (needs Playwright). The result is committed.
// Real indie apps from the grid; the larger ones were the highest ranked of them on 2026-12-26.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { CAT_COLORS } from '../public/look.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const P = 'Productivity', T = 'Dev tools', D = 'Design', W = 'Writing', F = 'Finance', H = 'Health', U = 'Fun', O = 'Other';
const apps = [
  ['Wo', 'Workout Tracker', H, 'big'], ['Me', 'MERGE / FALL', U, 'wide'], ['Ar', 'ArcadeLab', T], ['Sc', 'Scenarist', W],
  ['Dp', 'departs.app', O], ['We', 'WeebPaint', D], ['Pc', 'Pockity', F], ['Ba', 'BagBuddy', P],
  ['Cs', 'CSV Cleaver', P], ['Ya', 'Yarn Planet', U], ['Co', 'Cookable', H, 'big'], ['Vi', 'VibeGraph', T], ['No', 'Now Playing', U],
  ['Cr', 'Chromapick', D], ['Tr', 'Trawl', O], ['Pa', 'Pagefern', P], ['Ed', 'EditStatic', T],
  ['Ai', 'AI Kids Games', U, 'wide'], ['Sl', 'SleepSense', H], ['Bu', 'bujo', P], ['Cn', 'Construction Graffiti', O, 'wide'],
  ['St', 'StrumPad', U], ['Re', 'Reckon', P], ['Ti', 'Tiny Tirana', O], ['Sk', 'SkateGoals', H], ['Vo', 'Vocal Trainer', U], ['Wt', 'Weather', O],
];
const face = (w) => `@font-face{font-family:F;font-weight:${w};src:url(data:font/woff;base64,${readFileSync(new URL(`../node_modules/@fontsource/figtree/files/figtree-latin-${w}-normal.woff`, import.meta.url)).toString('base64')})}`;
const html = `<style>${[600, 800, 900].map(face).join('')}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:#050806;color:#fff;font-family:F;display:flex;overflow:hidden}
.left{width:566px;padding:46px 20px 0 48px}.logo{font-weight:900;font-size:50px;letter-spacing:-.04em;line-height:1}.logo s{color:#00c86f;text-decoration:none}
h1{font-weight:900;font-size:76px;line-height:.98;letter-spacing:-.035em;margin-top:54px}p{font-weight:600;font-size:31px;line-height:1.25;margin-top:28px;text-wrap:balance;color:#cfe3d8}
.grid{flex:1;display:grid;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(6,1fr);grid-auto-flow:dense;gap:5px;padding:5px}
.t{display:flex;flex-direction:column;justify-content:center;align-items:center;overflow:hidden;min-width:0;min-height:0}.t i{font-style:normal;font-weight:800;font-size:46px;letter-spacing:-.03em;line-height:1}
.t b{font-weight:600;font-size:13px;margin-top:7px;white-space:nowrap}
.big{grid-area:span 2/span 2;align-items:flex-start;justify-content:space-between;padding:16px}.big i{font-size:100px}.big b{font-weight:800;font-size:23px}
.wide{grid-column:span 2;align-items:flex-start;padding:0 16px}.wide b{font-size:16px;font-weight:800}
</style><div class="left"><div class="logo">comuna<s>.</s></div><h1>The periodic table of <span style="white-space:nowrap">AI-built</span> apps.</h1><p>The home for indie apps built with AI.</p></div>
<div class="grid">${apps.map(([s, n, c, k = '']) => `<div class="t ${k}" style="background:${CAT_COLORS[c]}"><i>${s}</i><b>${n}</b></div>`).join('')}</div>`;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
const cut = await page.$$eval('.t b', (els) => els.filter((e) => e.scrollWidth > e.parentElement.clientWidth).map((e) => e.textContent));
if (cut.length) throw new Error(`These names do not fit: ${cut.join(', ')}`);
await page.screenshot({ path: new URL('../public/share.png', import.meta.url).pathname });
await browser.close();
