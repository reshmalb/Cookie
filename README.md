# ConsentBit Admin Dashboard

A standalone Next.js app for administering **consent-webapp** users. It does **not**
touch the database directly — every DB operation is proxied to the **consent-manager
Worker**, which owns the `CONSENT_WEBAPP` D1 database and now exposes a dedicated
admin-dashboard API.

```
Browser ──(session cookie)──▶ Next.js admin API routes ──(X-Admin-Key)──▶ consent-manager Worker ──▶ D1
```

The Worker admin key lives only in this app's **server** env — it never reaches the browser.

## What it does

- **Overview** — user & site counts, broken down by platform (Webflow / Framer / Webapp).
- **Users** — tabs to filter **All / Webflow / Framer / Webapp**, plus search by email, name or ID.
  A user's platform is derived from the `platform` column of the Sites owned by their Organizations.
- **User detail** — owned organizations, their sites, subscriptions, memberships, session count.
- **Edit** — change a user's name and email (with uniqueness validation).
- **Delete everywhere** — cascade-delete a user and **all** related rows across every table.
  Requires typing the user's email to confirm.

## Worker API (in consent-manager)

Handlers live in `consent-manager/src/handlers/adminDashboard/` and are registered in
`consent-manager/src/index.js`. All are authorized by the `X-Admin-Key` header
(`=== env.ADMIN_SECRET`):

| Method | Path | Purpose |
| ------ | ---- | ------- |
| GET | `/api/admin/dashboard/stats` | overview counts |
| GET | `/api/admin/dashboard/users?platform=&search=` | list users |
| GET | `/api/admin/dashboard/user?id=` | user detail |
| PATCH | `/api/admin/dashboard/user?id=` | edit `{ name?, email? }` |
| DELETE | `/api/admin/dashboard/user?id=&confirm=<email>` | cascade delete |

The cascade-delete order and table list mirror
`consent-manager/src/handlers/adminClearWebappData.js` and `src/services/db.js`.

## Setup (local dev)

1. `npm install --legacy-peer-deps`
2. `cp .env.local.example .env.local` and fill in:
   - `ADMIN_SECRET` — the password to log into this dashboard.
   - `WORKER_BASE_URL` — usually `https://manager.consentbit.com`.
   - `WORKER_ADMIN_KEY` — the **consent-manager Worker's** `ADMIN_SECRET`
     (`cd ../consent-manager && wrangler secret list` to confirm it's set).
3. `npm run dev` → open http://localhost:4000 and sign in with `ADMIN_SECRET`.

> Restart the dev server after editing `.env.local` — Next.js reads env vars at startup.

## Deploy (Cloudflare Pages — Git integration, recommended)

This project builds with `@cloudflare/next-on-pages`, which requires a Linux build
environment. **On Windows the local `next-on-pages` build fails** (it can't spawn the
Vercel CLI), so deploy via Cloudflare's Git integration, which builds on Linux.

The repo root **is** this app (git was initialised inside `Admin dashboard/`), so the
Pages "root directory" is `/`.

1. Push this branch (e.g. `admin` on `reshmalb/Cookie`).
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
   pick the repo and the branch.
3. Build settings:
   - **Framework preset:** None
   - **Build command:** `npx @cloudflare/next-on-pages@1`
   - **Build output directory:** `.vercel/output/static`
   - **Root directory:** `/`
4. Settings → **Functions → Compatibility flags:** add `nodejs_compat_v2`
   (Compatibility date `2026-03-23` or later). These also live in `wrangler.toml`.
5. Settings → **Environment variables** (Production and Preview):
   | Name | Value |
   | ---- | ----- |
   | `ADMIN_SECRET` | login password for this dashboard (mark as secret) |
   | `WORKER_BASE_URL` | `https://manager.consentbit.com` (prod) or the test worker URL |
   | `WORKER_ADMIN_KEY` | the consent-manager Worker's `ADMIN_SECRET` (mark as secret) |
   | `NODE_VERSION` | `20` |
6. Deploy. Re-deploys happen automatically on every push to the connected branch.

### Alternative: direct upload (needs a Linux/WSL/macOS machine)

```bash
npm run pages:build
npx wrangler pages deploy .vercel/output/static --project-name consentbit-admin
```

> **Put the deployment behind Cloudflare Access** (Settings → Access) — this tool can
> delete any user's data. The `ADMIN_SECRET` login is a second layer, not the only one.
