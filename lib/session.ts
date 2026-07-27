/**
 * Stateless signed session tokens (HMAC-SHA256 over Web Crypto — works in the
 * Edge runtime and in middleware).
 *
 * The token carries the role, the username, the expiry, and the login key the
 * operator typed. Username + key are the credentials this app presents to the
 * worker on every subsequent call (X-Admin-User / X-Admin-Key), which is why the
 * app needs no server-side key of its own: accounts live in the backend's
 * AdminDashboardAccount table.
 *
 * The cookie is httpOnly + HMAC-signed, and — crucially — the worker re-validates
 * the embedded secret (and its role) against the DB on every request, so a forged
 * token is worthless without a real secret.
 *
 * Signing key: SESSION_SIGNING_KEY if set; otherwise a constant. Not a login
 * secret, and not what authorization ultimately rests on.
 *
 * This module must NOT import next/headers so middleware can use it too.
 */

export type Role = "admin" | "viewer";

/** What a valid session proves: who you are, your role, and the key to call the worker with. */
export interface Session {
  role: Role;
  username: string;
  key: string;
}

const enc = new TextEncoder();

function signingSecret(): string {
  return process.env.SESSION_SIGNING_KEY || "cb-admin-session-v1";
}

// Cast helper — Web Crypto wants BufferSource; TS's default lib narrows the
// Uint8Array generic in a way that trips strict mode.
const buf = (u: Uint8Array): BufferSource => u as unknown as BufferSource;

async function getKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    buf(enc.encode(signingSecret())),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

function toB64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(str: string): Uint8Array {
  const b = str.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

const TWELVE_HOURS = 12 * 60 * 60 * 1000;

export async function createSessionToken(
  role: Role,
  username: string,
  loginKey: string
): Promise<string> {
  const payload = toB64url(
    enc.encode(JSON.stringify({ role, u: username, k: loginKey, exp: Date.now() + TWELVE_HOURS }))
  );
  const key = await getKey();
  const sig = await crypto.subtle.sign("HMAC", key, buf(enc.encode(payload)));
  return `${payload}.${toB64url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<Session | null> {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  try {
    const key = await getKey();
    const ok = await crypto.subtle.verify("HMAC", key, buf(fromB64url(sig)), buf(enc.encode(payload)));
    if (!ok) return null;
    const obj = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!obj || typeof obj.exp !== "number" || Date.now() > obj.exp) return null;
    if (obj.role !== "admin" && obj.role !== "viewer") return null;
    // Sessions minted before the username/key moved into the token can't call the
    // worker — treat them as expired so the operator simply signs in again.
    if (typeof obj.k !== "string" || !obj.k) return null;
    if (typeof obj.u !== "string" || !obj.u) return null;
    return { role: obj.role as Role, username: obj.u, key: obj.k };
  } catch {
    return null;
  }
}
