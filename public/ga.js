// Google Analytics. Loaded only when GA_ID is set, never for admins, and never before the page is ready.
// People in Europe are asked first, and nothing from Google Analytics loads until they agree.
// Reports go straight from the browser to Google, so they never run the Worker.
const KEY = 'hg_ga'; // the answer: 'yes' or 'no'
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
const save = (v) => { try { localStorage.setItem(KEY, v); } catch { /* storage is off: ask again next time */ } };

// The address without anything after "?", because share codes sit there. Campaign tags stay: they say where people came from.
export function cleanUrl(href) {
  const u = new URL(href);
  const tags = [...u.searchParams].filter(([k]) => /^utm_(source|medium|campaign|content|term)$/.test(k));
  return u.origin + u.pathname + (tags.length ? `?${new URLSearchParams(tags)}` : '');
}
// Coming back from signing in isn't a visit from Google or GitHub.
export const isSignIn = (referrer) => /^https:\/\/(accounts\.google\.com|github\.com\/(login|sessions))/.test(referrer);

export function shareMethod(el) {
  const a = el.closest('[data-copy],[data-share],a[href]');
  if (!a) return null;
  if (a.dataset.copy) return a.dataset.copy.includes('?r=') && !a.dataset.copy.includes('<') ? 'copy' : null;
  if (a.dataset.share) return 'phone';
  const href = a.getAttribute('href');
  return href.includes('twitter.com/intent/') ? 'x' : href.includes('linkedin.com/sharing/') ? 'linkedin' : href.includes('reddit.com/submit') ? 'reddit' : null;
}

export function start({ id, ask }) {
  let on = false, last = '';
  function gtag() { window.dataLayer.push(arguments); }
  const appOf = (path) => path.match(/^\/(?:p|go)\/([a-z0-9-]+)/)?.[1];
  const event = (name, params = {}) => { if (on) gtag('event', name, params); };

  function page() {
    const url = cleanUrl(location.href);
    if (!on || url === last) return;
    const from = last || (isSignIn(document.referrer) ? '' : document.referrer);
    last = url;
    // Set for every later event as well, because the address in the bar can hold a share code.
    gtag('set', { page_location: url, page_referrer: from, page_title: document.title });
    event('page_view');
    const app = appOf(location.pathname);
    if (app) event('app_open', { app });
  }

  function turnOn() {
    window[`ga-disable-${id}`] = false;
    if (on) return;
    on = true;
    if (!window.dataLayer) {
      window.dataLayer = [];
      gtag('consent', 'default', { analytics_storage: 'granted', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied' });
      gtag('js', new Date());
      gtag('config', id, {
        send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false,
        cookie_expires: 395 * 86400, cookie_update: false, ...(isSignIn(document.referrer) && { ignore_referrer: 'true' }),
      });
      const load = () => {
        const s = document.createElement('script');
        s.async = true;
        s.src = `https://www.googletagmanager.com/gtag/js?id=${id}`;
        document.head.append(s);
      };
      const idle = () => (window.requestIdleCallback ? requestIdleCallback(load, { timeout: 4000 }) : setTimeout(load, 1500));
      if (document.readyState === 'complete') idle(); else addEventListener('load', idle, { once: true });
    }
    last = '';
    page();
  }
  function turnOff() {
    on = false;
    window[`ga-disable-${id}`] = true;
    for (const c of document.cookie.split('; ')) {
      const name = c.split('=')[0];
      if (/^_ga(_|$)/.test(name)) for (const d of ['', `; Domain=${location.hostname}`, `; Domain=.${location.hostname}`]) document.cookie = `${name}=; Path=/; Max-Age=0${d}`;
    }
  }
  function choose(v) {
    save(v);
    document.querySelector('#consent')?.remove();
    if (v === 'yes') turnOn(); else turnOff();
    showChoice();
  }
  function prompt() {
    const box = document.createElement('section');
    box.id = 'consent';
    box.setAttribute('aria-label', 'Cookies');
    box.innerHTML = `<p>Can we use Google Analytics cookies to see how people use Comuna? <a href="/privacy">Privacy</a></p>
      <div><button class="btn ghost" type="button" data-v="no">No thanks</button><button class="btn ghost" type="button" data-v="yes">Allow</button></div>`;
    box.querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => choose(b.dataset.v); });
    document.body.append(box);
  }
  // The privacy page shows the current choice and lets people change it.
  function showChoice() {
    const el = document.querySelector('#ga-choice');
    if (!el) return;
    el.innerHTML = `Google Analytics is <strong>${on ? 'on' : 'off'}</strong> in this browser. <button class="btn ghost" type="button">Turn it ${on ? 'off' : 'on'}</button>`;
    el.querySelector('button').onclick = () => choose(on ? 'no' : 'yes');
  }

  document.addEventListener('click', (e) => {
    if (!on || !(e.target instanceof Element)) return;
    const app = appOf(location.pathname);
    const go = e.target.closest('a[href^="/go/"]');
    if (go) return event('visit_click', { app: appOf(go.getAttribute('href')) });
    const method = shareMethod(e.target);
    if (method) event('share', { method, ...(app && { app }) });
  }, true);

  const answer = saved();
  // A browser that says "don't share my data" counts as a no.
  const no = answer === 'no' || (!answer && navigator.globalPrivacyControl === true);
  if (answer === 'yes' || (!no && !ask)) turnOn();
  else if (!no) prompt();
  showChoice();
  return { page, event };
}
