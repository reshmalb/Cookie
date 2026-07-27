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

## Roles & secrets (backend-stored, rotatable)

Two login secrets, two permission levels:

| Role | Can do | Cannot do |
| ---- | ------ | --------- |
| **Viewer** | browse, search, filter, view details | edit, delete |
| **Admin** | everything, incl. edit + delete users/sites, rotate secrets | — |

**Login is validated entirely on the backend.** The secrets live in the
`AdminDashboardCredential` table in the consent-webapp D1 database (managed by the
consent-manager worker) — never in a config file or the frontend. The worker seeds
the table once on first use (initial `admin` = a strong key, `viewer` = `snm-123`),
after which the table is authoritative.

Flow: browser → Next.js `/api/login` → worker `/api/admin/dashboard/auth` (checks the
table) → returns a role → Next.js sets a **signed HMAC session cookie** carrying the
role. The role gates edit/delete in the Next.js API layer; the worker admin key never
reaches the browser.

**Rotation:** an admin opens **Access & secrets** in the dashboard, views the current
secrets, and sets a new one for either role. It writes to the DB and takes effect
immediately for new logins (existing sessions last until they expire — 12h — or log out).

## Setup (local dev)

1. `npm install --legacy-peer-deps`
2. `cp .env.local.example .env.local` and fill in:
   - `WORKER_BASE_URL` — the worker URL (test or `https://manager.consentbit.com`).
   - `WORKER_ADMIN_KEY` — the **consent-manager Worker's** `ADMIN_SECRET`.
   - `SESSION_SIGNING_KEY` — any long random string (signs session cookies).
3. Deploy the worker so the new `/api/admin/dashboard/auth` + `/credentials` routes exist
   (`cd ../consent-manager && npx wrangler deploy`).
4. `npm run dev` → http://localhost:4000. Sign in with the seeded `snm-123` (viewer) or
   the seeded admin key, then rotate them on the Access page.

> No login secrets go in `.env.local` — they are in the backend DB.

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
   | `WORKER_BASE_URL` | `https://manager.consentbit.com` (prod) or the test worker URL |
   | `WORKER_ADMIN_KEY` | the consent-manager Worker's `ADMIN_SECRET` (mark as secret) |
   | `SESSION_SIGNING_KEY` | any long random string, signs session cookies (mark as secret) |
   | `NODE_VERSION` | `20` |

   Login secrets are **not** env vars — they're in the backend DB (rotate on the Access page).
6. Deploy. Re-deploys happen automatically on every push to the connected branch.

### Alternative: direct upload (needs a Linux/WSL/macOS machine)

```bash
npm run pages:build
npx wrangler pages deploy .vercel/output/static --project-name consentbit-admin
```

> **Put the deployment behind Cloudflare Access** (Settings → Access) — this tool can
> delete any user's data. The `ADMIN_SECRET` login is a second layer, not the only one.
