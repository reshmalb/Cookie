/**
 * Server-side client for the Admin Dashboard backend Worker
 * (../../Admin-Dashboard-Server — deployed as `consentbit-admin-server`).
 *
 * All DB operations go through the Worker (which owns the CONSENT_WEBAPP D1 binding).
 * These helpers run exclusively in Next.js route handlers (server-to-server), so
 * there is no CORS involved.
 *
 * Auth: there is NO deployment-level admin key. The X-Admin-User / X-Admin-Key
 * headers carry the username and key the operator typed at login — an account in
 * the backend's AdminDashboardAccount table — read here out of the httpOnly session
 * cookie. The Worker re-checks them (and the role they grant) on every call.
 *
 * Env (both optional):
 *   WORKER_BASE_URL   backend origin, no trailing slash. Defaults to
 *                     DEFAULT_WORKER_BASE_URL below.
 *   WORKER_ADMIN_KEY  legacy fallback — the Worker's ADMIN_SECRET. Only used for
 *                     calls made outside a session; unset in normal deployments.
 */
import { getSessionCredentials } from "./auth";

/**
 * The Admin Dashboard backend.
 *
 * This MUST NOT point at manager.consentbit.com any more. The admin routes moved
 * out of the consent-manager worker into their own (../Admin-Dashboard-Server),
 * and consent-manager was redeployed without them — so that host now 404s every
 * path here. A 404 is reported to the user as "Incorrect username or key" (see
 * the status mapping in app/api/login/route.ts), which makes the failure look
 * like a bad password rather than a misconfigured backend.
 */
const DEFAULT_WORKER_BASE_URL = "https://consentbit-admin-server.web-8fb.workers.dev";

function baseUrl(): string {
  const raw = process.env.WORKER_BASE_URL || DEFAULT_WORKER_BASE_URL;
  return raw.replace(/\/+$/, "");
}

/**
 * Decode the Worker's transport envelope { d: "<base64 UTF-8 JSON>" } if present,
 * else return the parsed body unchanged. Admin-dashboard routes are registered as
 * "public transport" on the Worker (plain JSON), but this stays tolerant in case
 * that ever changes.
 */
function decodeEnvelope(parsed: any): any {
  if (parsed && typeof parsed.d === "string") {
    try {
      const binary = atob(parsed.d);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      /* fall through */
    }
  }
  return parsed;
}

export interface WorkerResult {
  ok: boolean;
  status: number;
  data: any;
}

export async function workerFetch(
  endpoint: string,
  options: {
    method?: string;
    body?: unknown;
    query?: Record<string, string | undefined>;
    /** Explicit credentials — used by the login route, before a session exists. */
    adminUser?: string;
    adminKey?: string;
  } = {}
): Promise<WorkerResult> {
  const session = options.adminKey ? null : await getSessionCredentials();
  const adminKey = options.adminKey || session?.key || process.env.WORKER_ADMIN_KEY || "";
  const adminUser = options.adminUser || session?.username || "";
  if (!adminKey) {
    return {
      ok: false,
      status: 401,
      data: { error: "Your session has expired. Please sign in again." },
    };
  }

  const url = new URL(baseUrl() + endpoint);
  if (options.query) {
    for (const [k, v] of Object.entries(options.query)) {
      if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, v);
    }
  }

  const headers: Record<string, string> = {
    "X-Admin-User": adminUser,
    "X-Admin-Key": adminKey,
    // Satisfies the Worker CSRF guard for mutating methods (defense in depth;
    // these routes are also CSRF-exempt as PUBLIC transport).
    "X-Requested-With": "XMLHttpRequest",
  };

  const init: RequestInit = {
    method: options.method || "GET",
    headers,
    signal: AbortSignal.timeout(20000),
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(options.body);
  }

  let res: Response;
  try {
    res = await fetch(url.toString(), init);
  } catch (e: any) {
    return { ok: false, status: 502, data: { error: e?.message || "Worker unreachable" } };
  }

  const text = await res.text().catch(() => "");
  let parsed: any;
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: text?.trim().startsWith("<") ? `Worker error (${res.status})` : text };
  }
  return { ok: res.ok, status: res.status, data: decodeEnvelope(parsed) };
}
