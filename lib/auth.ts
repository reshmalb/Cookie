/**
 * Session/role helpers for the admin dashboard.
 *
 * Login secrets are NOT stored here — they live in the backend (the worker's
 * AdminDashboardCredential D1 table) and are validated by the worker. This module
 * only reads the signed session cookie (set after a successful backend login) to
 * determine the current role.
 */
import { cookies } from "next/headers";
import { verifySessionToken, type Role } from "./session";

export const SESSION_COOKIE = "cb_admin_session";
export type { Role } from "./session";

/** Role of the current session, or null if not signed in / expired / tampered. */
export async function getRole(): Promise<Role | null> {
  const jar = await cookies();
  return verifySessionToken(jar.get(SESSION_COOKIE)?.value);
}

export async function isAuthed(): Promise<boolean> {
  return (await getRole()) !== null;
}

export async function isAdmin(): Promise<boolean> {
  return (await getRole()) === "admin";
}
