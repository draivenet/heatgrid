# Heatgrid

A free marketplace for indie apps built with AI. The front page is a grid where every project holds a tile, and tile size is earned by real engagement through the **Genuine Popularity Index (GPI)**, never bought.

Runs entirely on Cloudflare's free tier: one Worker (API + static assets), a D1 database, and an hourly cron that rescores everything.

## How it works

- `public/` is the static front end (grid, project profiles, URL-only submission, maker tools, admin).
- `src/worker.js` handles the API, Google and GitHub sign-in, tracked outbound links (`/go/<slug>`), share links (`/p/<slug>?r=<code>`), share pictures (`/picture/<slug>.png`), the signup webhook (`/api/hook/<slug>`), and the hourly rescoring.
- `src/gpi.js` is the scoring algorithm, as pure functions with unit tests in `test/`.
- `src/meta.js` reads a submitted site's name, description, icon and social image.
- `scripts/build-images.js` runs before every deploy and makes the badges and the parts for the share pictures.
- Niches: add one in `/admin`; it gets its own grid at `/n/<slug>`, and at `<slug>.<ROOT_DOMAIN>` once `ROOT_DOMAIN` is set.

### Genuine Popularity Index

`GPI = 100 × log10(1 + S)`, where `S` sums, over the last 30 days, `weight × genuineness × decay` for each action:

| Action | Weight |
| --- | --- |
| Outbound click (once per person per day) | 1 |
| New visitor through the maker's share link | 2 |
| New visitor through someone else's reshared link | 3 |
| Upvote | 3 |
| Return visit on another day | 3 |
| Save | 4 |
| Confirmed signup (maker webhook) | 8 |

Genuineness = account trust × human check × independence from the maker. Decay halves every 7 days. Caps: 8 points per person per project, 40% per source, and spikes from new accounts are held for review. Rank percentiles set tile size (hero 1%, large 4%, medium 10%, wide 20%, pixel the rest); new listings spend 72 hours in the launch lane.

### App finder

`src/finder.js` finds small AI-built apps on GitHub, through its official search API: projects whose makers tagged them `vibe-coded`, `lovable` and similar, with 1 to 300 stars and a website on a real domain, not free hosting such as `vercel.app` or `github.io`. It is off until an admin switches it on in `/admin`, either with approval for each app or live after the AI check.

It runs at minute 37 of each hour and takes one step: one search, or one check. It uses at most 10 of the 25 daily AI checks, and each site is looked at once. We store the site and project address, never anything about the maker, and nobody is contacted.

Makers can claim or remove an unclaimed listing on its page. Proof is a meta tag on their site, or signing in as the GitHub account behind a `<name>.github.io` address. A removed listing (`status = 'withdrawn'`) is never added again.

### Spam check

Every submitted site is checked before it goes live (`src/review.js`): a few fixed rules, then a Workers AI model that reads the page. Only a clear "ok" is published. Everything else, including AI errors, waits in `/admin` for Approve or Reject. `/api/waiting` returns two numbers for a daily reminder: apps waiting, and submitted apps listed in the last day. The same call picks the category; keyword matching is the fallback. The Worker stops asking the AI after 25 checks a day, about a fifth of the free allowance this Cloudflare account shares with its other projects. Sites beyond that wait for approval.

Listing needs a signed-in account as well as the human check.

### Limits

| What | Limit |
| --- | --- |
| New sites, per person | 5 a day |
| New sites, everyone together | 100 a day |
| AI checks | 25 a day |
| Submissions, per address | 5 a minute |
| Votes, shares and other actions, per address | 40 a minute |
| Page and data loads, per address | 200 a minute |

Shared page data is kept in memory to save database reads. On the Workers Free plan Cloudflare stops at its daily limits and never bills. On Workers Paid, also set a spending limit under Billing > Spend limits.

### Staying inside the free plan

Cloudflare's free plan allows, per day and for all projects in the account together: 100,000 Worker requests, 100,000 written and 5 million read database rows. Each run gets 10 ms of CPU. When a limit is reached, the site stops until midnight UTC. What keeps a visit cheap:

- **One request per page.** The page arrives with its data inside (`bootTag` in `src/worker.js`), and moving around the site reuses the grid for 5 minutes. A first visit takes 1 request, opening an app 1, and landing on an app's page 2.
- **Few written rows.** Every index entry counts as a written row, so `events` has only the indexes it needs. An open or a click writes 2 rows. The hourly rescore writes only the apps that changed.
- **A light rescore.** The database adds up the points of people who aren't signed in (`src/visitors.js`). When there is a lot to count, it does that less often than every hour, to stay within 1.5 million read rows a day.

### Discovery

- **Surprise me** opens a random app from the grid. Every app has the same chance, whatever its size.
- **Undiscovered gems** shows three apps that fewer people have opened than most, a new set each day (`pickGems` in `src/gpi.js`). Apps on its list of famous names only fill empty spots. Neither feature adds points or changes a rank.

### Activity

`/admin/activity` shows admins how many people opened apps, clicked through, voted, shared, joined and listed, per day, with the busiest apps and the sites people came from. `src/activity.js` works it out from the `events`, `users` and `projects` tables, so visits cost nothing extra. It leaves out the admin's own visits and doesn't refresh by itself, because each load reads the whole `events` table.

It covers app pages only. Visits to every page, with countries and devices, are in Cloudflare Web Analytics. Cloudflare adds that script to the pages itself, and its reports never reach the Worker.

### Google Analytics

Set `GA_ID` in `wrangler.jsonc` to turn it on (`public/ga.js`). Visitors in Europe are asked first (`src/consent.js`), and nothing from Google Analytics loads until they agree. Everyone can switch it off on `/privacy`. Admins aren't counted.

It sends page views, `app_open`, `visit_click`, `upvote`, `save`, `share` and `app_submit`, without share codes or anything about the account. Keep Enhanced measurement off in the property: the site sends its own page views, so they would count twice, and its link tracking would send share codes to Google.

### Badges, share pictures and history

- **Badge:** a fixed "Find us on Comuna" image with the app's symbol, one ready-made file per symbol and color (`/b/wa-fun.svg`). Cloudflare serves static files free and without a limit, so badges on busy sites never use up the 100,000 Worker requests a day. It is optional, carries no keywords and links with `rel="nofollow"`, as Google asks for widget links. Keep old badge addresses working: they are pasted on other people's sites.
- **Share picture:** a PNG for every app, made on request by `src/picture.js` and cached for a day. It is also the preview picture of the app's link.
- **History:** the `history` table keeps the grid as it was at the end of each day, for a later time-lapse.

## Local development

```
npm install
cp .dev.vars.example .dev.vars   # enables /auth/dev sign-in and a dev human check
npm run dev
npm run seed:local               # optional demo projects, local only
npm test
```

## Deploy

Cloudflare Workers Builds deploys every push to `main` with `npm run deploy` (applies D1 migrations, then deploys).

Settings (Cloudflare dashboard → the Worker → Settings → Variables and secrets):

- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`: a GitHub OAuth app with callback `https://<your-worker-host>/auth/callback`.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (both as type Secret): a Google OAuth web client with redirect URI `https://<your-worker-host>/auth/google/callback`. Until both are set, only GitHub is offered. Google accounts can't be admins and start at the lowest trust, because Google gives no account age.
- `CONTACT_EMAIL`: shown on `/privacy`, which Google requires.
- `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET`: a Turnstile widget for the site's host. Until set, Cloudflare's always-pass test keys are used.
- `ROOT_DOMAIN`: the real domain once chosen (enables niche subdomains).
- `ADMIN_LOGINS`: GitHub logins that can open `/admin`.
