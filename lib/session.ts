/**
 * Stateless signed session tokens (HMAC-SHA256 over Web Crypto — works in the
 * Edge runtime and in middleware). The token carries the role + expiry so we
 * never re-hit the backend to know the role on each request, and it can't be
 * forged without the signing key.
 *
 * Signing key: SESSION_SIGNING_KEY, falling back to WORKER_ADMIN_KEY (a stable
 * server secret). Neither is a login secret — those live in the backend DB.
 *
 * This module must NOT import next/headers so middleware can use it too.
 */

export type Role = "admin" | "viewer";

const enc = new TextEncoder();

function signingSecret(): string {
  return process.env.SESSION_SIGNING_KEY || process.env.WORKER_ADMIN_KEY || "insecure-dev-key";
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

export async function createSessionToken(role: Role): Promise<string> {
  const payload = toB64url(enc.encode(JSON.stringify({ role, exp: Date.now() + TWELVE_HOURS })));
  const key = await getKey();
  const sig = await crypto.subtle.sign("HMAC", key, buf(enc.encode(payload)));
  return `${payload}.${toB64url(new Uint8Array(sig))}`;
}

export async function verifySessionToken(token: string | undefined | null): Promise<Role | null> {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  try {
    const key = await getKey();
    const ok = await crypto.subtle.verify("HMAC", key, buf(fromB64url(sig)), buf(enc.encode(payload)));
    if (!ok) return null;
    const obj = JSON.parse(new TextDecoder().decode(fromB64url(payload)));
    if (!obj || typeof obj.exp !== "number" || Date.now() > obj.exp) return null;
    if (obj.role !== "admin" && obj.role !== "viewer") return null;
    return obj.role as Role;
  } catch {
    return null;
  }
}
