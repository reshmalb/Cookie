"use client";

import { useEffect, useState } from "react";

export type Role = "admin" | "viewer" | null;

/** Fetches the current session role so components can show/hide admin controls. */
export function useRole(): { role: Role; loading: boolean } {
  const [role, setRole] = useState<Role>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    fetch("/api/session")
      .then((r) => (r.ok ? r.json() : { role: null }))
      .then((j: { role?: Role }) => {
        if (alive) setRole(j.role ?? null);
      })
      .catch(() => {})
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  return { role, loading };
}
