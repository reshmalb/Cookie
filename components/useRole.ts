"use client";

import { useEffect, useState } from "react";

export type Role = "admin" | "viewer" | null;

/**
 * Fetches the current session (role + username) so components can show/hide
 * admin controls. The login key is never exposed here.
 */
export function useRole(): { role: Role; username: string | null; loading: boolean } {
  const [role, setRole] = useState<Role>(null);
  const [username, setUsername] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/session")
      .then((r) => (r.ok ? r.json() : { role: null }))
      .then((j: { role?: Role; username?: string }) => {
        if (!alive) return;
        setRole(j.role ?? null);
        setUsername(j.username ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { role, username, loading };
}
