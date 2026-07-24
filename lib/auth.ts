/**
 * Simple shared-secret gate for the admin dashboard.
 * The secret is compared against ADMIN_SECRET; on success a signed-ish session
 * cookie (the secret itself, httpOnly) is set. This is an internal tool behind
 * a secret — keep the deployment private (Cloudflare Access recommended on top).
 */
import { cookies } from "next/headers";

export const SESSION_COOKIE = "cb_admin_session";

export function getAdminSecret(): string | undefined {
  return process.env.ADMIN_SECRET;
}

/** True when the incoming request carries a valid admin session cookie. */
export async function isAuthed(): Promise<boolean> {
  const secret = getAdminSecret();
  if (!secret) return false;
  const jar = await cookies();
  return jar.get(SESSION_COOKIE)?.value === secret;
}

/** Constant-time-ish comparison to avoid trivial timing leaks. */
export function secretMatches(provided: string): boolean {
  const secret = getAdminSecret();
  if (!secret) return false;
  if (provided.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) {
    diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i);
  }
  return diff === 0;
}
