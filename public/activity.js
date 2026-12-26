// The private Activity page (/admin/activity). Loaded only when an admin opens it.
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const METRICS = [
  ['people', 'People', 'Different people who opened an app page, clicked or voted'],
  ['opens', 'App pages opened', 'Once per person, app and day'],
  ['clicks', 'Clicks to apps', "People who went on to an app's own site"],
  ['shared', 'Visits from shared links', 'New people who came through a share link'],
  ['votes', 'Votes and saves', 'Upvotes and saves added'],
  ['accounts', 'New accounts', 'People who signed in for the first time'],
  ['listings', 'Apps submitted', 'Sent in by people, not added by us'],
];
const RANGES = [7, 30, 90];
const num = (n) => n.toLocaleString('en-US');
const date = (day, opts = { month: 'short', day: 'numeric' }) => new Date(day * 86400000).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
const change = (m, days) => (!m.previous ? (m.total ? `None in the ${days} days before` : 'None yet')
  : m.total === m.previous ? `Same as the ${days} days before` : `${num(Math.abs(m.total - m.previous))} ${m.total > m.previous ? 'more' : 'fewer'} than the ${days} days before`);

// Round steps for the scale, always whole numbers.
function scale(max) {
  const raw = Math.max(1, max / 4);
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * pow).find((s) => s >= raw && Number.isInteger(s));
  const top = Math.max(step, Math.ceil(max / step) * step);
  return Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
}

function chart(d, key, width) {
  const values = d.metrics[key].days;
  const ticks = scale(Math.max(...values));
  const top = ticks.at(-1);
  const H = 220, left = Math.max(28, String(num(top)).length * 8 + 10), right = 4, up = 10, down = 26;
  const plot = H - up - down;
  const band = (width - left - right) / values.length;
  const w = Math.min(24, Math.max(2, band - 2));
  const y = (v) => up + plot * (1 - v / top);
  const every = Math.ceil(80 / band);
  const bars = values.map((v, i) => {
    const x = left + band * i + (band - w) / 2, h = y(0) - y(v), r = Math.min(4, w / 2, h);
    return `<g class="day" data-i="${i}"><rect class="hit" x="${left + band * i}" y="${up}" width="${band}" height="${plot}"/>${v ? `<path d="M${x} ${y(0)}V${y(v) + r}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}V${y(0)}z"/>` : ''}</g>`;
  }).join('');
  // Dates count back from today, so today always has its label.
  const dates = values.map((_, i) => ((values.length - 1 - i) % every ? '' : `<text x="${left + band * (i + 0.5)}" y="${H - 6}" text-anchor="${i === values.length - 1 && band < 40 ? 'end' : 'middle'}">${date(d.firstDay + i)}</text>`)).join('');
  return `<svg viewBox="0 0 ${width} ${H}" width="${width}" height="${H}" aria-hidden="true">
    ${ticks.map((t) => `<line x1="${left}" x2="${width - right}" y1="${y(t)}" y2="${y(t)}"/><text x="${left - 8}" y="${y(t) + 4}" text-anchor="end">${num(t)}</text>`).join('')}${bars}${dates}</svg>`;
}

export async function viewActivity(app, api) {
  document.title = 'Activity · Comuna';
  let days = 7, key = 'people', d;
  const load = async () => {
    d = await api(`/api/admin/activity?days=${days}&offset=${-new Date().getTimezoneOffset()}`);
    render();
  };
  const render = () => {
    const [, name, what] = METRICS.find(([k]) => k === key);
    app.innerHTML = `<div class="activity"><section class="hero"><h1>Activity</h1></section>
      <div class="row ranges" role="group" aria-label="Period">${RANGES.map((n) => `<button class="btn ${n === days ? 'em' : 'ghost'}" type="button" data-days="${n}" aria-pressed="${n === days}">${n} days</button>`).join('')}</div>
      <div class="nums">${METRICS.map(([k, label]) => `<button type="button" data-metric="${k}" aria-pressed="${k === key}"><span>${label}</span><strong>${num(d.metrics[k].total)}</strong><small>${change(d.metrics[k], days)}</small></button>`).join('')}</div>
      <h2 class="sec">${name} per day <small>${what}</small></h2>
      <div class="plot"><div id="plot"></div><div id="tip" hidden><b></b><span></span></div></div>
      <details><summary>Show as a table</summary><table><tr><th>Day</th>${METRICS.map(([, l]) => `<th>${l}</th>`).join('')}</tr>
        ${d.metrics.people.days.map((_, i) => i).reverse().map((i) => `<tr><td>${date(d.firstDay + i)}</td>${METRICS.map(([k]) => `<td>${num(d.metrics[k].days[i])}</td>`).join('')}</tr>`).join('')}</table></details>
      <h2 class="sec">Busiest apps</h2>
      ${d.apps.length ? `<div class="scroll"><table><tr><th>App</th><th>Opened</th><th>Clicks</th><th>Shared links</th><th>Votes and saves</th></tr>${d.apps.map((a) => `<tr><td><a href="/p/${esc(a.slug)}" data-nav>${esc(a.name)}</a></td><td>${num(a.opens)}</td><td>${num(a.clicks)}</td><td>${num(a.shared)}</td><td>${num(a.votes)}</td></tr>`).join('')}</table></div>` : '<p class="muted">Nobody has opened an app in this period.</p>'}
      <h2 class="sec">Where people came from <small>People who then clicked, voted or used a shared link</small></h2>
      ${d.sources.length ? `<table><tr><th>Site</th><th>People</th></tr>${d.sources.map((s) => `<tr><td>${esc(s.source)}</td><td>${num(s.n)}</td></tr>`).join('')}</table>` : '<p class="muted">No other sites yet.</p>'}
      <p class="muted">Your own visits are left out: this device, this network, and anywhere you were signed in. Countries, devices and visits to every page are in <a href="https://dash.cloudflare.com/?to=/:account/web-analytics" target="_blank" rel="noopener noreferrer">Cloudflare Web Analytics</a>.</p></div>`;
    app.querySelectorAll('[data-metric]').forEach((b) => b.onclick = () => { key = b.dataset.metric; render(); app.querySelector(`[data-metric="${key}"]`).focus({ preventScroll: true }); });
    app.querySelectorAll('[data-days]').forEach((b) => b.onclick = async () => {
      app.firstElementChild.style.opacity = 0.5;
      const was = days;
      days = Number(b.dataset.days);
      try { await load(); } catch { days = was; render(); }
    });
    draw();
  };
  const draw = () => {
    const box = app.querySelector('#plot');
    const tip = app.querySelector('#tip');
    box.innerHTML = chart(d, key, box.clientWidth);
    box.querySelectorAll('.day').forEach((g) => {
      g.onpointerenter = () => {
        const i = Number(g.dataset.i);
        tip.firstChild.textContent = num(d.metrics[key].days[i]);
        tip.lastChild.textContent = date(d.firstDay + i, { weekday: 'short', month: 'short', day: 'numeric' });
        tip.hidden = false;
        const at = g.getBoundingClientRect(), base = box.getBoundingClientRect();
        tip.style.left = `${Math.max(0, Math.min(base.width - tip.offsetWidth, at.left - base.left + at.width / 2 - tip.offsetWidth / 2))}px`;
      };
    });
    box.onpointerleave = () => { tip.hidden = true; };
  };
  const onResize = () => { if (app.querySelector('#plot')) draw(); else removeEventListener('resize', onResize); };
  addEventListener('resize', onResize);
  await load();
}
