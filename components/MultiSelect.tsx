"use client";

import { useEffect, useRef, useState } from "react";

export interface MultiSelectOption {
  v: string;
  label: string;
}

/**
 * A checkbox dropdown used in place of a `<select multiple>` — the native one
 * needs ctrl/cmd-click to combine values, which is not discoverable in a filter
 * bar. An empty `value` means "no filter" and renders as `allLabel`.
 */
export default function MultiSelect({
  options,
  value,
  onChange,
  allLabel,
  noun,
}: {
  options: MultiSelectOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Shown on the trigger when nothing is selected, e.g. "All statuses". */
  allLabel: string;
  /** Pluralised noun for the ">1 selected" summary, e.g. "statuses". */
  noun: string;
}) {
  const [open, setOpen] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  // Close on a click anywhere outside the widget, or on Escape.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(v: string) {
    onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  }

  // Driven by `options` order, so the summary reads the same regardless of the
  // order the boxes were ticked in.
  const chosen = options.filter((o) => value.includes(o.v));
  const summary =
    chosen.length === 0
      ? allLabel
      : chosen.length === 1
        ? chosen[0].label
        : `${chosen.length} ${noun}`;

  return (
    <div className="multiselect" ref={wrap}>
      <button
        type="button"
        className={`select multiselect-trigger${chosen.length ? " is-set" : ""}`}
        aria-haspopup="true"
        aria-expanded={open}
        title={chosen.length ? chosen.map((o) => o.label).join(", ") : allLabel}
        onClick={() => setOpen((o) => !o)}
      >
        {summary}
      </button>

      {open && (
        <div className="multiselect-panel" role="group" aria-label={allLabel}>
          {options.map((o) => (
            <label key={o.v} className="multiselect-item">
              <input
                type="checkbox"
                checked={value.includes(o.v)}
                onChange={() => toggle(o.v)}
              />
              <span>{o.label}</span>
            </label>
          ))}
          {chosen.length > 0 && (
            <button
              type="button"
              className="multiselect-clear"
              onClick={() => onChange([])}
            >
              Clear
            </button>
          )}
        </div>
      )}
    </div>
  );
}
