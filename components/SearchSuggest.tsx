"use client";

import { useEffect, useMemo, useRef, useState } from "react";

export interface Suggestion {
  id: string;
  /** Main line — the thing being matched, e.g. an email or a domain. */
  primary: string;
  /** Dimmed second line, e.g. the person's name or the owning org. */
  secondary?: string | null;
  /** Optional trailing badge, e.g. the platform. */
  badge?: string | null;
  badgeClass?: string;
  /** Every field a query may match against. */
  haystack: (string | null | undefined)[];
}

const MIN_CHARS = 2;
const MAX_SHOWN = 8;

/**
 * Ranks prefix matches above matches in the middle of a field, so typing "get"
 * offers getyellow.in before someone@widget.com.
 */
function rank(items: Suggestion[], query: string): Suggestion[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < MIN_CHARS) return [];

  const scored: { item: Suggestion; score: number }[] = [];
  for (const item of items) {
    let best = -1;
    for (const field of item.haystack) {
      if (!field) continue;
      const at = String(field).toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const score = at === 0 ? 0 : 1;
      if (best < 0 || score < best) best = score;
      if (best === 0) break;
    }
    if (best >= 0) scored.push({ item, score: best });
  }

  scored.sort((a, b) => a.score - b.score || a.item.primary.localeCompare(b.item.primary));
  return scored.slice(0, MAX_SHOWN).map((s) => s.item);
}

/**
 * Search box with a type-ahead list drawn from the rows already on the page, so
 * it costs no extra request. It therefore only ever suggests what the current
 * result set contains — submitting the search is still what queries the backend.
 */
export default function SearchSuggest({
  value,
  onChange,
  onSubmit,
  onPick,
  items,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  /** Run the normal search — used when nothing in the list is highlighted. */
  onSubmit: () => void;
  onPick: (s: Suggestion) => void;
  items: Suggestion[];
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const wrap = useRef<HTMLDivElement>(null);

  const matches = useMemo(() => rank(items, value), [items, value]);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, []);

  // A changed query invalidates whichever row was highlighted.
  useEffect(() => setActive(-1), [value]);

  const showing = open && matches.length > 0;

  function keyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") { setOpen(false); return; }
    // Enter always dismisses the list, whether it picks a row or falls through to
    // the form's own submit — otherwise the panel hangs over the fresh results.
    if (e.key === "Enter") setOpen(false);
    if (!showing) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => (i + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => (i <= 0 ? matches.length - 1 : i - 1));
    } else if (e.key === "Enter" && active >= 0) {
      // Only intercept Enter when a row is highlighted; otherwise the form
      // submits and runs the ordinary search.
      e.preventDefault();
      setOpen(false);
      onPick(matches[active]);
    }
  }

  return (
    <div className="suggest" ref={wrap}>
      <input
        className="input"
        placeholder={placeholder}
        value={value}
        autoComplete="off"
        role="combobox"
        aria-expanded={showing}
        aria-autocomplete="list"
        onChange={(e) => { onChange(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={keyDown}
      />

      {showing && (
        <div className="suggest-panel" role="listbox">
          {matches.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="option"
              aria-selected={i === active}
              className={`suggest-item${i === active ? " is-active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onClick={() => { setOpen(false); onPick(s); }}
            >
              <span className="suggest-main">
                <span className="suggest-primary">{s.primary}</span>
                {s.secondary && <span className="suggest-secondary">{s.secondary}</span>}
              </span>
              {s.badge && <span className={s.badgeClass || "badge muted"}>{s.badge}</span>}
            </button>
          ))}
          <button type="button" className="suggest-all" onClick={() => { setOpen(false); onSubmit(); }}>
            Search for “{value.trim()}” instead
          </button>
        </div>
      )}
    </div>
  );
}
