"use client";

import { useCachedFetch, invalidateCache } from "./useCachedFetch";

export type Role = "admin" | "viewer" | null;

const SESSION_URL = "/api/session";

/**
 * The current session's role + username, for showing/hiding admin-only controls.
 * The login key is never exposed here.
 *
 * Cached, and that is the point. Shell renders inside every page rather than in
 * the root layout, so it unmounts and remounts on every tab change — an uncached
 * fetch here meant a fresh /api/session round trip per navigation, with
 * `loading: true` in between. That is what made each tab switch flash a spinner
 * (the Activity page gates its entire render on this flag) and made the
 * admin-only nav links pop in late.
 *
 * With the shared cache the role is known synchronously from the second render
 * onward, and is still revalidated in the background so a changed or expired
 * session corrects itself within one request.
 */
export function useRole(): { role: Role; username: string | null; loading: boolean } {
  const { data, loading } = useCachedFetch<{ role?: Role; username?: string }>(SESSION_URL);
  return {
    role: data?.role ?? null,
    username: data?.username ?? null,
    loading,
  };
}

/**
 * Drop the cached session. Call on sign-out — otherwise the next operator to use
 * this tab would briefly render the previous one's role before revalidation.
 */
export function clearRoleCache() {
  invalidateCache(SESSION_URL);
}
