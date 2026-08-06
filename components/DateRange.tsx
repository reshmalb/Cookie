"use client";

export interface DatePreset {
  label: string;
  from: string;
  to: string;
}

function pad(n: number) {
  return String(n).padStart(2, "0");
}

/** Local-time YYYY-MM-DD. Local, not UTC, so "today" matches the operator's day. */
export function toYmd(d: Date) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Rolling windows and calendar periods, for list pages that default to all time.
 * Every window ends today rather than at the end of the calendar period — these
 * pages list things that have already happened, so a future end date would only
 * disagree with the pickers, which are capped at today.
 */
export function commonPresets(): DatePreset[] {
  const now = new Date();
  const today = toYmd(now);
  const y = now.getFullYear();
  const m = now.getMonth();
  const back = (n: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() - (n - 1)); // inclusive of today
    return d;
  };
  return [
    { label: "Today", from: today, to: today },
    { label: "Last 7 days", from: toYmd(back(7)), to: today },
    { label: "Last 30 days", from: toYmd(back(30)), to: today },
    { label: "This month", from: toYmd(new Date(y, m, 1)), to: today },
    { label: "This year", from: `${y}-01-01`, to: today },
  ];
}

/**
 * Billing-month presets, for Usage. Plan allowances are monthly, so only a range
 * that is a whole month — this month so far, or a complete past month — can be
 * compared against one; those two are first here for that reason.
 *
 * "This month" ends TODAY, not at the month end: no date past today is
 * selectable anywhere, and month-to-date is still a billing month, so the limit
 * columns stay on.
 */
export function monthPresets(): DatePreset[] {
  const now = new Date();
  const today = toYmd(now);
  const y = now.getFullYear();
  const m = now.getMonth();
  const last30 = new Date(now);
  last30.setDate(last30.getDate() - 29);
  return [
    { label: "This month", from: toYmd(new Date(y, m, 1)), to: today },
    { label: "Last month", from: toYmd(new Date(y, m - 1, 1)), to: toYmd(new Date(y, m, 0)) },
    // The two below are not billing months, so they show usage without limits —
    // the page says so when that happens.
    { label: "Today", from: today, to: today },
    { label: "Last 30 days", from: toYmd(last30), to: today },
    { label: "This year", from: `${y}-01-01`, to: today },
  ];
}

/**
 * From/to date pickers plus one-click presets. Both dates are handed back in a
 * single onChange so the caller can push one navigation — pushing twice would
 * fetch once for a half-applied range.
 */
export default function DateRange({
  from,
  to,
  onChange,
  presets = commonPresets(),
  allowClear = false,
  label = "Range",
  maxDate = toYmd(new Date()),
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  presets?: DatePreset[];
  /** Show an "All time" button, for pages whose default is no date filter. */
  allowClear?: boolean;
  label?: string;
  /** Latest selectable day; defaults to today, since no data exists past it. */
  maxDate?: string;
}) {
  const cleared = !from && !to;

  // The only bound is maxDate (today) — there is no data in the future. The two
  // inputs deliberately do NOT constrain each other: doing so greys dates out in
  // the native picker, including today whenever the other end sits on the wrong
  // side of it. Order is kept by adjusting the other end instead — picking a
  // start after the current end drags the end with it, picking an end before the
  // start pulls the start back — so any day up to today is always reachable.
  function clamp(v: string) {
    return maxDate && v && v > maxDate ? maxDate : v;
  }
  function pickFrom(raw: string) {
    const v = clamp(raw);
    onChange(v, v && to && v > to ? v : to);
  }
  function pickTo(raw: string) {
    const v = clamp(raw);
    onChange(v && from && v < from ? v : from, v);
  }

  return (
    <div className="filter-bar" style={{ marginBottom: 10 }}>
      <span className="muted" style={{ fontSize: 12 }}>{label}</span>
      <input
        className="input"
        type="date"
        aria-label={`${label} from`}
        value={from}
        max={maxDate || undefined}
        onChange={(e) => pickFrom(e.target.value)}
        style={{ width: 158 }}
      />
      <span className="muted">→</span>
      <input
        className="input"
        type="date"
        aria-label={`${label} to`}
        value={to}
        max={maxDate || undefined}
        onChange={(e) => pickTo(e.target.value)}
        style={{ width: 158 }}
      />
      {presets.map((p) => (
        <button
          key={p.label}
          className={`btn${from === p.from && to === p.to ? " primary" : ""}`}
          onClick={() => onChange(p.from, p.to)}
        >
          {p.label}
        </button>
      ))}
      {allowClear && (
        <button
          className={`btn${cleared ? " primary" : ""}`}
          onClick={() => onChange("", "")}
        >
          All time
        </button>
      )}
    </div>
  );
}
