"use client";

import { useEffect, useState } from "react";

export const PAGE_SIZE = 20;

/**
 * Paging over an already-fetched result set.
 *
 * Deliberately client-side. listUsers() and listSites() apply platform, audience,
 * plan and status filters in JS *after* their SQL query, so a SQL OFFSET would
 * page the pre-filter set and silently return the wrong rows. Every list here is
 * already capped by the worker (200–2000 rows), so the whole page is in hand.
 *
 * Returns the current slice plus the state a <Pager> needs.
 */
export function usePaged<T>(rows: T[], pageSize = PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const total = rows.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  // A different-sized result set (a filter changed, or a delete landed) must not
  // strand you on a page past the end.
  useEffect(() => setPage(1), [total]);

  // Belt and braces for the case where the count is unchanged but the rows are
  // not — page is still clamped into range before it is used to slice.
  const current = Math.min(Math.max(page, 1), pageCount);
  const start = (current - 1) * pageSize;
  const slice = rows.slice(start, start + pageSize);

  return {
    slice,
    page: current,
    pageCount,
    total,
    pageSize,
    setPage,
    /** 1-based inclusive range being shown, for "Showing 1–20 of 137". */
    from: total === 0 ? 0 : start + 1,
    to: Math.min(start + pageSize, total),
  };
}

export default function Pager({
  page,
  pageCount,
  total,
  from,
  to,
  noun,
  nounPlural,
  onPage,
}: {
  page: number;
  pageCount: number;
  total: number;
  from: number;
  to: number;
  /** Singular noun, e.g. "user". */
  noun: string;
  /** Plural form. Defaults to noun + "s"; pass it for irregulars ("entries"). */
  nounPlural?: string;
  onPage: (p: number) => void;
}) {
  const plural = total === 1 ? noun : nounPlural || `${noun}s`;

  return (
    <div
      className="row-between"
      style={{ margin: "10px 0 4px", flexWrap: "wrap", gap: 8 }}
    >
      <p className="muted" style={{ margin: 0 }}>
        {total === 0
          ? `No ${plural}`
          : `Showing ${from}–${to} of ${total} ${plural}`}
      </p>

      {pageCount > 1 && (
        <div className="chip-row" style={{ alignItems: "center" }}>
          <button
            className="btn"
            style={{ padding: "2px 10px" }}
            onClick={() => onPage(1)}
            disabled={page === 1}
            aria-label="First page"
          >
            «
          </button>
          <button
            className="btn"
            style={{ padding: "2px 10px" }}
            onClick={() => onPage(page - 1)}
            disabled={page === 1}
          >
            Previous
          </button>
          <span className="muted" style={{ fontSize: 13, padding: "0 4px" }}>
            Page {page} of {pageCount}
          </span>
          <button
            className="btn"
            style={{ padding: "2px 10px" }}
            onClick={() => onPage(page + 1)}
            disabled={page === pageCount}
          >
            Next
          </button>
          <button
            className="btn"
            style={{ padding: "2px 10px" }}
            onClick={() => onPage(pageCount)}
            disabled={page === pageCount}
            aria-label="Last page"
          >
            »
          </button>
        </div>
      )}
    </div>
  );
}
