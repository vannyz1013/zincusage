# Phone page

`dashboard.html` on GitHub Pages, showing the last numbers this PC sent to Supabase. Sign in with the ZincLog account.

**Status: ONLINE since 2026-12-22** at https://vannyz1013.github.io/zincusage/ (schema run once on ZincLog; `gh-pages` holds only `index.html` and `.nojekyll`).

| File | What it does |
|---|---|
| `schema.sql` / `schema.down.sql` | One table and three functions in the ZincLog project / their removal |
| `push.js` | Sends the numbers every 5 minutes, once connected (called by `usage-json.js`) |
| `connect.js` | Makes this PC's key and opens the page to register its hash |
| `page.js`, `build.js` | Sign-in part; builds `dist/index.html` from `dashboard.html` |
| `config.json` | Public values only: project URL, publishable key, page address, `live` |

Sent: usage %, reset times, forecasts, plan and Spotify dates, 7 days of % history.
Never sent: AI login tokens, email, prices, plan names, stop summaries.

## How it went online
1. Run `schema.sql` once in the ZincLog project's SQL Editor.
2. `node cloud/build.js`, then publish only `cloud/dist` as the `gh-pages` branch of `zincusage`; turn on Pages for it.
3. Set `"live": true`, restart the widget, tray menu "Phone page", sign in, Connect.

## Cost: RM0
No new service or dependency. Supabase Free (500 MB database, 5 GB egress a month, shared with ZincLog) restricts the
project when a limit is passed; it does not bill. GitHub Pages is free for public repos (100 GB a month, soft limit).
Checked 2026-12-22: https://supabase.com/pricing, https://supabase.com/docs/guides/platform/billing-on-supabase,
https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits

Tests: `node --test test/cloud.test.js` (real SQL on PGlite from `..\ZincLog\node_modules`).
