# ConsentBit Admin Dashboard

A standalone Next.js app for administering **consent-webapp** users. It does **not**
touch the database directly — every DB operation is proxied to the **consent-manager
Worker**, which owns the `CONSENT_WEBAPP` D1 database and now exposes a dedicated
admin-dashboard API.

```
Browser ──(session cookie)──▶ Next.js admin API routes ──(X-Admin-Key)──▶ consent-manager Worker ──▶ D1
```

**There is no deployment-level admin key.** The secret you type at login lives in the
`AdminDashboardCredential` table in D1 (seeded once, rotatable from the Access page) and
*is* the credential this app sends to the Worker as `X-Admin-Key` — read server-side out of
the httpOnly, signed session cookie, so it never reaches browser JavaScript. The Worker
re-validates it, and the role it grants, against the table on every request. Consequence:
**this app needs no environment variables at all** to run.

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
`consent-manager/src/index.js`. Authorization is in `adminDashboard/auth.js`: the
`X-Admin-Key` header must carry **either** a live secret from the
`AdminDashboardCredential` table (granting that row's role) **or** `env.ADMIN_SECRET`
(granting admin, kept for server-to-server tooling). Writes require the admin role.

| Method | Path | Purpose | Role |
| ------ | ---- | ------- | ---- |
| POST | `/api/admin/dashboard/auth` | login — `{ secret }` → role | *(none — this is the login check)* |
| GET | `/api/admin/dashboard/stats` | overview counts | viewer |
| GET | `/api/admin/dashboard/users?platform=&search=` | list users | viewer |
| GET | `/api/admin/dashboard/user?id=` | user detail | viewer |
| PATCH | `/api/admin/dashboard/user?id=` | edit `{ name?, email? }` | admin |
| DELETE | `/api/admin/dashboard/user?id=&confirm=<email>` | cascade delete | admin |
| DELETE | `/api/admin/dashboard/site?ids=` | delete sites + children | admin |
| GET/POST | `/api/admin/dashboard/credentials` | view / rotate login secrets | admin |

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
2. *(optional)* `cp .env.local.example .env.local` — only if you want to point at the
   test worker instead of the `https://manager.consentbit.com` default.
3. Deploy the worker so the `/api/admin/dashboard/*` routes exist
   (`cd ../consent-manager && npx wrangler deploy`).
4. `npm run dev` → http://localhost:4000. Sign in with the seeded `snm-123` (viewer) or
   the seeded admin key, then rotate them on the Access page.

> No secrets go in `.env.local` — the login secrets are in the backend DB, and the app
> has no key of its own.

## Deploy (Cloudflare Pages — Git integration, recommended)

This project builds with `@cloudflare/next-on-pages`, which requires a Linux build
environment. **On Windows the local `next-on-pages` build fails** (it can't spawn the
Vercel CLI), so deploy via Cloudflare's Git integration, which builds on Linux.

The repo root **is** this app (git was initialised inside `Admin dashboard/`), so the
Pages "root directory" is `/`.

**Live setup:** the Pages project `admin-consentbit` (→ `admin.consentbit.com`) builds the
`admin` branch of the **`production`** remote (`SeattleNewMedia/ConsentBit-Webapp-Frontend`).
`git push production admin` is what triggers a redeploy — pushing to `origin`
(`reshmalb/Cookie`) does nothing.

To set up a project from scratch:

1. Push this branch.
2. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git** →
   pick the repo and the branch.
3. Build settings:
   - **Framework preset:** None
   - **Build command:** `npx @cloudflare/next-on-pages@1`
   - **Build output directory:** `.vercel/output/static`
   - **Root directory:** `/`
4. Settings → **Functions → Compatibility flags:** add `nodejs_compat_v2`
   (Compatibility date `2026-03-23` or later). These also live in `wrangler.toml`.
5. Settings → **Environment variables** (Production and Preview): only `NODE_VERSION` = `20`
   is needed. No admin key, no login secret — those live in the D1 credential table.

   Optional: `WORKER_BASE_URL` (defaults to `https://manager.consentbit.com`) and
   `SESSION_SIGNING_KEY` (any long random string; hardens cookie signing, but the worker
   re-validates the login secret on every request regardless).

   Note the live Pages project is **`admin-consentbit`** → `admin.consentbit.com`.
6. Deploy. Re-deploys happen automatically on every push to the connected branch.

### Alternative: direct upload (needs a Linux/WSL/macOS machine)

```bash
npm run pages:build
npx wrangler pages deploy .vercel/output/static --project-name consentbit-admin
```

> **Put the deployment behind Cloudflare Access** (Settings → Access) — this tool can
> delete any user's data. The `ADMIN_SECRET` login is a second layer, not the only one.
