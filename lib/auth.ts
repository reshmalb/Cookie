/**
 * Session/role helpers for the admin dashboard.
 *
 * Login secrets are NOT stored here — they live in the backend (the worker's
 * AdminDashboardCredential D1 table) and are validated by the worker. This module
 * only reads the signed session cookie (set after a successful backend login) to
 * determine the current role and the key used to call the worker.
 */
import { cookies } from "next/headers";
import { verifySessionToken, type Role, type Session } from "./session";

export const SESSION_COOKIE = "cb_admin_session";
export type { Role, Session } from "./session";

/** The current session, or null if not signed in / expired / tampered. */
export async function getSession(): Promise<Session | null> {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

/** Role of the current session, or null if not signed in / expired / tampered. */
export async function getRole(): Promise<Role | null> {
  return (await getSession())?.role ?? null;
}

/** The credentials of the current session — sent to the worker as X-Admin-User/Key. */
export async function getSessionCredentials(): Promise<{ username: string; key: string } | null> {
  const s = await getSession();
  return s ? { username: s.username, key: s.key } : null;
}

export async function isAuthed(): Promise<boolean> {
  return (await getRole()) !== null;
}

export async function isAdmin(): Promise<boolean> {
  return (await getRole()) === "admin";
}
