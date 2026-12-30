# Phone page

`dashboard.html` on GitHub Pages, showing the last numbers this PC sent to Supabase. You sign in to see them.

**For your own copy** you need a free Supabase project (with an account for yourself in its Authentication page) and a
GitHub Pages site:
1. Run `schema.sql` once in the Supabase SQL Editor.
2. Copy `config.example.json` to `config.json` and fill in the project URL, the **publishable** key (never a secret
   key) and your page's address.
3. Run `node cloud/build.js` and publish the `cloud/dist` folder with GitHub Pages.
4. Set `"live": true`, restart ZincUsage, and choose **Phone page** in the tray menu. Sign in and click **Connect**.

The author's page is online since 2026-12-22 and shows each person only their own numbers. Its `gh-pages` branch holds
just the contents of `cloud/dist`.

| File | What it does |
|---|---|
| `schema.sql` / `schema.down.sql` | One table and three functions in the Supabase project / their removal |
| `push.js` | Sends the numbers every 5 minutes, once connected (called by `usage-json.js`) |
| `connect.js` | Makes this PC's key and opens the page to register its hash |
| `page.js`, `build.js` | Sign-in part; builds `dist/index.html` from `dashboard.html` |
| `office-schema.sql` / `office-schema.down.sql` | **A proposal, not applied and not used:** a read-only copy of Zinc Office for the phone |
| `icons/` | Home-screen icons: `brand-assets/zincusage-icon.svg` as square PNGs |
| `config.json` | Public values only: project URL, publishable key, page address, `live` |

Sent: usage %, reset times, forecasts, plan and Spotify dates, 7 days of % history.
Never sent: AI login tokens, email, prices, plan names, stop summaries.

## Cost: RM0
No new service or dependency. Supabase Free (500 MB database, 5 GB egress a month, shared with anything else in the project) restricts the
project when a limit is passed; it does not bill. GitHub Pages is free for public repos (100 GB a month, soft limit).
Checked 2026-12-22: https://supabase.com/pricing, https://supabase.com/docs/guides/platform/billing-on-supabase,
https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits

Tests: `node --test test/cloud.test.js` (real SQL on PGlite from `..\ZincLog\node_modules`).
