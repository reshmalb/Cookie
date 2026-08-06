"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Module-level response cache, keyed by full request URL.
 *
 * Next's app router unmounts a page component when you navigate away, so per-page
 * useState is gone by the time you come back and every tab switch re-ran the
 * fetch from nothing — a full-page spinner each time, even for data fetched
 * seconds earlier. This Map lives outside React, so it survives client-side
 * navigation (but not a hard reload, which is the correct scope: a reload should
 * get fresh data).
 *
 * Unbounded on purpose. Entries are one JSON list per filter combination, an
 * operator generates a handful per session, and the whole thing dies with the tab.
 */
const cache = new Map<string, unknown>();

const STORE_PREFIX = "cb_admin_cache:";

/**
 * sessionStorage backing for the same entries.
 *
 * The Map alone is lost whenever the module is re-evaluated — which happens on
 * every Fast Refresh in dev, and on any full page load — putting the spinner
 * back. sessionStorage survives both and is scoped to the tab, so it expires
 * exactly when the operator closes it.
 *
 * Never read during SSR or in a useState initializer: the server has no
 * sessionStorage, so seeding initial state from it would make the server and
 * client render different HTML. It is only ever read inside an effect.
 */
function readStore<T>(url: string): T | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    const raw = window.sessionStorage.getItem(STORE_PREFIX + url);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined; // disabled, or unparseable — the memory cache still works
  }
}

function writeStore(url: string, value: unknown) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORE_PREFIX + url, JSON.stringify(value));
  } catch {
    /* quota exceeded or storage disabled — non-fatal, memory cache still works */
  }
}

/**
 * Mounted hooks, so a write in one component can refresh a number rendered by
 * another.
 *
 * Dropping the cached entry is NOT enough on its own: each hook keeps its last
 * response in React state, and clearing a Map cannot re-render anything. That is
 * why marking notifications read used to leave the sidebar's unread badge showing
 * the old count — the notifications page refreshed itself, and the badge, being a
 * different component, sat on a stale number until the next remount.
 */
const listeners = new Set<{ url: string; notify: () => void }>();

/** Drop cached responses whose URL contains `fragment` — call after a write. */
export function invalidateCache(fragment: string) {
  for (const key of [...cache.keys()]) {
    if (key.includes(fragment)) cache.delete(key);
  }
  // Wake every mounted hook that was showing the now-dropped data, so counts
  // elsewhere on the page refetch rather than contradicting what just happened.
  // Iterate a copy: a notified hook may unmount and mutate the set.
  for (const l of [...listeners]) {
    if (l.url.includes(fragment)) l.notify();
  }
  if (typeof window === "undefined") return;
  try {
    const store = window.sessionStorage;
    for (let i = store.length - 1; i >= 0; i--) {
      const key = store.key(i);
      if (key?.startsWith(STORE_PREFIX) && key.includes(fragment)) store.removeItem(key);
    }
  } catch {
    /* storage disabled */
  }
}

export interface CachedFetch<T> {
  data: T | null;
  error: string;
  /** No data to show yet — the only time a full-page spinner is warranted. */
  loading: boolean;
  /** Showing cached data while fresh data is in flight. */
  refreshing: boolean;
  /** Refetch this URL, bypassing the cache. */
  refresh: () => void;
}

/**
 * Fetch JSON with stale-while-revalidate.
 *
 * A cached response renders immediately and is refreshed in the background, so
 * switching tabs shows the previous data instead of a spinner. A failed refresh
 * keeps the stale data on screen and surfaces the error alongside it — a blank
 * table is worse than slightly old numbers plus a visible warning.
 */
export function useCachedFetch<T>(url: string): CachedFetch<T> {
  const cached = cache.get(url) as T | undefined;
  const [data, setData] = useState<T | null>(cached ?? null);
  const [error, setError] = useState("");
  const [inFlight, setInFlight] = useState(true);
  const [nonce, setNonce] = useState(0);

  // Guards against a slow response for an old URL landing after a newer one and
  // overwriting it.
  const latest = useRef(0);

  // The URL whose data is currently on screen, so a same-URL refetch can be told
  // apart from a navigation to a different filter.
  const shownUrl = useRef<string | null>(null);

  // Subscribe to invalidateCache() for as long as this hook is mounted. Without
  // this a write elsewhere in the tab clears the cache but leaves this hook
  // rendering its old response — see the note on `listeners`.
  useEffect(() => {
    if (!url) return;
    const entry = { url, notify: () => setNonce((n) => n + 1) };
    listeners.add(entry);
    return () => {
      listeners.delete(entry);
    };
  }, [url]);

  useEffect(() => {
    const seq = ++latest.current;

    // An empty URL means "not ready to fetch yet" (e.g. the role is still
    // resolving, or the caller isn't allowed). Stay idle rather than requesting.
    if (!url) {
      setInFlight(false);
      return;
    }

    // Memory first; fall back to the tab's sessionStorage, which survives the
    // module re-evaluation that Fast Refresh and full reloads cause.
    let hit = cache.get(url) as T | undefined;
    if (hit === undefined) {
      const stored = readStore<T>(url);
      if (stored !== undefined) {
        cache.set(url, stored);
        hit = stored;
      }
    }

    // Paint the cached value straight away on a URL change. A same-URL refetch
    // (refresh(), or an invalidateCache() from another component) keeps whatever
    // is already on screen and swaps it when the new response lands — otherwise
    // the sidebar badge would blink to zero and back on every revalidation.
    if (shownUrl.current !== url) {
      setData(hit ?? null);
      shownUrl.current = url;
    } else if (hit !== undefined) {
      setData(hit);
    }
    setError("");
    setInFlight(true);

    (async () => {
      try {
        const res = await fetch(url);
        const j = (await res.json()) as T & { error?: string };
        if (seq !== latest.current) return;
        if (!res.ok) throw new Error(j?.error || "Failed to load");
        cache.set(url, j);
        writeStore(url, j);
        setData(j);
      } catch (e: any) {
        if (seq !== latest.current) return;
        setError(e?.message || "Failed to load");
      } finally {
        if (seq === latest.current) setInFlight(false);
      }
    })();
  }, [url, nonce]);

  const refresh = useCallback(() => {
    cache.delete(url);
    try {
      window.sessionStorage.removeItem(STORE_PREFIX + url);
    } catch {
      /* storage disabled */
    }
    setNonce((n) => n + 1);
  }, [url]);

  return {
    data,
    error,
    loading: inFlight && data === null,
    refreshing: inFlight && data !== null,
    refresh,
  };
}
