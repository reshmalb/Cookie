# ConsentBit Admin Dashboard

A standalone Next.js app for administering **consent-webapp** users. It does **not**
touch the database directly — every DB operation is proxied to the **consent-manager
Worker**, which owns the `CONSENT_WEBAPP` D1 database and now exposes a dedicated
admin-dashboard API.

```
Browser ──(session cookie)──▶ Next.js admin API routes ──(X-Admin-User + X-Admin-Key)──▶ consent-manager Worker ──▶ D1
```

**There is no deployment-level admin key.** The username and key you type at login are an
account row in the `AdminDashboardAccount` table in D1, and *are* the credentials this app
sends to the Worker — read server-side out of the httpOnly, signed session cookie, so they
never reach browser JavaScript. The Worker re-validates them, and the role they grant, on
every request. Consequence: **this app needs no environment variables at all** to run.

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
`consent-manager/src/index.js`. Authorization is in `adminDashboard/auth.js`:
`X-Admin-User` + `X-Admin-Key` must match an `AdminDashboardAccount` row (granting that
account's role), **or** `X-Admin-Key` alone may be `env.ADMIN_SECRET` (granting admin, kept
for server-to-server tooling). Writes require the admin role.

| Method | Path | Purpose | Role |
| ------ | ---- | ------- | ---- |
| POST | `/api/admin/dashboard/auth` | login — `{ username, secret }` → role | *(none — this is the login check)* |
| GET | `/api/admin/dashboard/stats` | overview counts | viewer |
| GET | `/api/admin/dashboard/users?platform=&search=` | list users | viewer |
| GET | `/api/admin/dashboard/user?id=` | user detail | viewer |
| PATCH | `/api/admin/dashboard/user?id=` | edit `{ name?, email? }` | admin |
| DELETE | `/api/admin/dashboard/user?id=&confirm=<email>` | cascade delete | admin |
| DELETE | `/api/admin/dashboard/site?ids=` | delete sites + children | admin |
| GET | `/api/admin/dashboard/accounts` | list logins (never keys) | viewer (own row only) |
| POST | `/api/admin/dashboard/accounts` | `{action:'create'}` / `{action:'change-key'}` | admin / self |
| DELETE | `/api/admin/dashboard/accounts?username=` | remove a viewer | admin |

### Cascade delete

`deleteUserEverywhere` walks User → Organizations → Sites → child rows, then the
user's own rows, then the `User` record. Beyond the obvious tables it also clears
`OwnershipTransfer` (by `userId` **and** by `currentEmail`/`newEmail`),
`ScanTopupRequest`, `WebflowOAuthSite`, and any `WebflowOAuthToken` left orphaned once
those site rows are gone — a token is kept if another site still points at its `userKey`.
Row counts come from D1's `meta.changes` (rows actually deleted), and the handler
re-reads the `User` row afterwards: if a foreign key kept it alive, the response is an
error, never a silent success. Tables with no user link — `Plan`, `PromoCode`,
`ProcessedPaymentIntent`, `WebflowOAuthState` — are deliberately untouched.

## Accounts & roles (backend-stored)

| Role | Can do | Cannot do |
| ---- | ------ | --------- |
| **Viewer** | browse, search, filter, view details; change **their own** key | edit, delete, manage accounts |
| **Admin** | everything, incl. edit + delete users/sites, add and remove viewer accounts | change someone else's key |

**Login is validated entirely on the backend.** Accounts live in the
`AdminDashboardAccount` table in the consent-webapp D1 database (managed by the
consent-manager worker) — never in a config file or the frontend. On first use the worker
creates the table and carries over the old role-keyed `AdminDashboardCredential` rows
(`admin` → username `admin`, `viewer` → username `viewer`), or seeds those two accounts if
there was nothing to migrate.

Flow: browser → Next.js `/api/login` → worker `/api/admin/dashboard/auth` (checks the
table) → returns a role → Next.js sets a **signed HMAC session cookie** carrying the role,
username and key. The role gates edit/delete in the Next.js API layer *and* again in the
worker, which is what actually enforces it.

**Keys are write-only.** No endpoint or page ever returns a stored key. To change one you
must supply the current key, and only the account holder can change their own — an admin
cannot set someone else's. A forgotten key therefore has no reset: an admin removes the
account and adds it again. Changing your own key re-issues your session cookie, so you stay
signed in; other sessions holding the old key stop working at once.

## Setup (local dev)

1. `npm install --legacy-peer-deps`
2. *(optional)* `cp .env.local.example .env.local` — only if you want to point at the
   test worker instead of the `https://manager.consentbit.com` default.
3. Deploy the worker so the `/api/admin/dashboard/*` routes exist — **both scripts**:

   ```bash
   cd ../consent-manager
   npx wrangler deploy                    # consent-webapp-manager  → *.workers.dev (test)
   npx wrangler deploy --env production   # consent-webapp-manager-production → manager.consentbit.com
   ```

   `[env.production]` in `wrangler.toml` is a **separate Worker script**. A plain
   `wrangler deploy` leaves `manager.consentbit.com` — which is what this dashboard
   actually calls — on the previous code. Symptom: the workers.dev URL behaves as
   expected while the dashboard 404s or authenticates with the old rules.
4. `npm run dev` → http://localhost:4000. Sign in as the seeded `viewer` / `admin`
   account, then change the key on the Access page.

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
