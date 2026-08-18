/**
 * The subscription's billing period — "Jul 7 – Aug 6, 2026".
 *
 * IMPORTANT, and the reason this is labelled everywhere it appears: the billing
 * period is NOT the window a usage allowance runs in. Scans and pageviews are
 * counted per calendar month (ScanUsage / PageviewUsage are keyed by yearMonth,
 * UTC), so a customer billed on the 7th still has their allowance reset on the
 * 1st. Read together the two answer different questions — "when do they pay
 * again" and "how much of this month's quota is gone".
 */

const DAY_MS = 86_400_000;

/** D1 stores both 'YYYY-MM-DD HH:MM:SS' and ISO; both are UTC. */
function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  const s = String(value);
  const d = new Date(s.replace(" ", "T") + (/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? "" : "Z"));
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Formatted in UTC, not the viewer's zone: a period ending at midnight UTC on the
 * 6th would otherwise read as the 5th to anyone west of Greenwich, which is the
 * kind of off-by-one that gets argued about with a customer.
 */
function part(d: Date, withYear: boolean): string {
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/**
 * "Jul 7 – Aug 6, 2026", or "Dec 20, 2026 – Jan 19, 2027" when the period spans a
 * year end. Returns "" when there is nothing to show — a free site, or a
 * subscription Stripe never gave us a period for.
 */
export function formatPeriod(
  start: string | null | undefined,
  end: string | null | undefined
): string {
  const from = parse(start);
  const rawTo = parse(end);
  if (!from && !rawTo) return "";
  if (!from) return `ends ${part(lastDay(rawTo!, null), true)}`;
  if (!rawTo) return `from ${part(from, true)}`;
  const to = lastDay(rawTo, from);
  const sameYear = from.getUTCFullYear() === to.getUTCFullYear();
  return `${part(from, !sameYear)} – ${part(to, true)}`;
}

/**
 * The last day covered, from the renewal instant.
 *
 * currentPeriodEnd is when the customer is charged again, not the last day of
 * service: a cycle anchored on the 7th stores Jul 7 → Aug 7 and covers Jul 7
 * through Aug 6. Printing the stored value shows the 7th at both ends and reads
 * as a 32-day month. `renewsIn` still counts to the true end, since that is the
 * day the charge lands.
 *
 * Held back to the renewal itself when stepping back a day would land on or
 * before the start — a same-day period is bad data, and "Jul 7 – Jul 6" would
 * look like a bug in the dashboard rather than in the row.
 */
function lastDay(renewal: Date, start: Date | null): Date {
  const prior = new Date(renewal.getTime() - DAY_MS);
  return start && prior <= start ? renewal : prior;
}

/** ISO date only, for CSV columns — the time of day is never the question. */
export function periodDate(value: string | null | undefined): string {
  const d = parse(value);
  return d ? d.toISOString().slice(0, 10) : "";
}

/**
 * How far through the billing period today is. Null when the period is unknown or
 * malformed, so a caller can leave the cell empty rather than print "NaN days".
 */
export function periodProgress(
  start: string | null | undefined,
  end: string | null | undefined,
  now: Date = new Date()
): { totalDays: number; daysLeft: number; dayOf: number; pct: number } | null {
  const from = parse(start);
  const to = parse(end);
  if (!from || !to || to <= from) return null;
  const totalDays = Math.max(1, Math.round((to.getTime() - from.getTime()) / DAY_MS));
  const elapsed = (now.getTime() - from.getTime()) / DAY_MS;
  const dayOf = Math.min(totalDays, Math.max(1, Math.ceil(elapsed)));
  const daysLeft = Math.max(0, Math.ceil((to.getTime() - now.getTime()) / DAY_MS));
  return {
    totalDays,
    daysLeft,
    dayOf,
    pct: Math.min(100, Math.max(0, Math.round((elapsed / totalDays) * 100))),
  };
}

/** "in 12 days" / "today" / "6 days ago" — the renewal, read at a glance. */
export function renewsIn(end: string | null | undefined, now: Date = new Date()): string {
  const to = parse(end);
  if (!to) return "";
  const days = Math.ceil((to.getTime() - now.getTime()) / DAY_MS);
  if (days === 0) return "today";
  if (days > 0) return `in ${days} day${days === 1 ? "" : "s"}`;
  return `${-days} day${days === -1 ? "" : "s"} ago`;
}
