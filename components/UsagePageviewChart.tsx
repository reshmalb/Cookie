"use client";

import { useMemo, useState } from "react";

/**
 * Pageview volume across sites, on ONE shared scale, with a per-site daily
 * breakdown on click.
 *
 * The shared scale is the reading the table underneath cannot give: every meter
 * there is normalised to its own site's allowance, so bar length says "how full",
 * not "how much". Ranking on a common axis answers where the traffic actually is,
 * and the status colour keeps the who-is-in-trouble reading alongside it.
 *
 * The table is this chart's table-view twin: every monthly value here is also a row
 * there, so nothing is gated behind a hover.
 */

/** Only the fields the chart reads, so this doesn't couple to the page's full row type. */
export interface PageviewChartRow {
  siteId: string;
  domain: string;
  plan: string;
  pageviewsUsed: number;
  pageviewsLimit: number | null;
  pageviewsOver: boolean;
  pageviewsBlocked: number;
  /** month -> day -> count, e.g. {"2026-08": {"01": 412}}. null = no daily history. */
  pageviewsDaily?: Record<string, Record<string, number>> | null;
  pageviewsDailyBlocked?: Record<string, Record<string, number>> | null;
  /**
   * This site's quota month, when the page asked for one. Each row's differs, which is
   * why the window travels on the row rather than as one prop for the whole chart.
   */
  quotaFrom?: string | null;
  quotaTo?: string | null;
}

export function num(n: number) {
  return n.toLocaleString();
}

/** 412 / 41.2k / 1.2M — for axis ticks and value labels. */
export function compact(n: number) {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 1_000) {
    const v = n / 1_000;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")}k`;
  }
  return String(n);
}

/** Round an axis maximum up to a clean 1/2/2.5/5/10 × 10ⁿ, so ticks land on real numbers. */
export function niceMax(v: number) {
  if (v <= 0) return 1;
  const mag = Math.pow(10, Math.floor(Math.log10(v)));
  const norm = v / mag;
  const step = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  return step * mag;
}

/** Days in a YYYY-MM. Day 0 of the next month is the last day of this one. */
function daysInMonth(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "2026-08" → "August 2026". */
export function monthLabel(ym: string) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(Date.UTC(y, (m || 1) - 1, 1));
  return isNaN(d.getTime())
    ? ym
    : d.toLocaleDateString(undefined, { month: "long", year: "numeric", timeZone: "UTC" });
}

/* ------------------------------------------------------------------ */
/* Daily breakdown for one site                                        */
/* ------------------------------------------------------------------ */

/** UTC 'YYYY-MM-DD' + n days. */
function addDays(ymd: string, n: number) {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** "2026-08" → "Aug". */
function monthShort(ym: string) {
  return monthLabel(ym).split(" ")[0].slice(0, 3);
}

/** "2026-08-10" → "10 Aug 2026", for the window header. */
function dateLabel(ymd: string) {
  return `${Number(ymd.slice(8, 10))} ${monthShort(ymd.slice(0, 7))} ${ymd.slice(0, 4)}`;
}

/**
 * Stacked columns, one per day. Two series, not a per-day status: colouring every
 * column with the site's overall state would claim the site was already over its cap
 * on the first day. "Counted" and "served past the cap" is what actually varies by
 * day, and the seam is the day the allowance ran out.
 *
 * Plots either a whole calendar month (`monthKey`) or an explicit window (`from`/`to`).
 * The window form is what a quota month needs: it opens on the customer's payment or
 * creation day and runs into the next calendar month, so it cannot be expressed as a
 * month key. Day numbers restart mid-chart when it crosses the boundary, so the 1st of
 * each month is labelled with its name to mark the seam.
 */
export function DailyBreakdown({
  row,
  monthKey,
  from,
  to,
}: {
  row: PageviewChartRow;
  monthKey: string;
  from?: string | null;
  to?: string | null;
}) {
  const windowed = Boolean(from && to);

  // Every month the chart touches. One for a month key, one or two for a window.
  const touchedMonths = useMemo(() => {
    if (!windowed) return [monthKey];
    const out: string[] = [];
    for (let d = from as string; d <= (to as string); d = addDays(d, 1)) {
      const m = d.slice(0, 7);
      if (out[out.length - 1] !== m) out.push(m);
    }
    return out;
  }, [windowed, monthKey, from, to]);

  // null (column absent / site predates it) is NOT the same as an empty object
  // (the month is being tracked and simply had no traffic).
  const hasHistory = touchedMonths.some(
    (m) => (row.pageviewsDaily?.[m] ?? null) !== null || (row.pageviewsDailyBlocked?.[m] ?? null) !== null
  );

  const counted = row.pageviewsDaily ?? null;
  const blocked = row.pageviewsDailyBlocked ?? null;

  const model = useMemo(() => {
    const todayUtc = new Date().toISOString().slice(0, 10);

    // Stop at today: days that have not happened yet are not "zero traffic", and a
    // chart that is two-thirds empty reads as a collapse rather than as a month in
    // progress. Applies to both forms — a quota month runs into the future too.
    const start = windowed ? (from as string) : `${monthKey}-01`;
    const hardEnd = windowed
      ? (to as string)
      : `${monthKey}-${String(daysInMonth(monthKey)).padStart(2, "0")}`;
    const end = hardEnd > todayUtc ? todayUtc : hardEnd;
    const inProgress = hardEnd > todayUtc;

    const days: {
      key: string; day: number; month: string; label: string; full: string;
      counted: number; blocked: number; total: number;
    }[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      const month = d.slice(0, 7);
      const dd = d.slice(8, 10);
      const day = Number(dd);
      const c = Number(counted?.[month]?.[dd] ?? 0);
      const b = Number(blocked?.[month]?.[dd] ?? 0);
      days.push({
        key: d,
        day,
        month,
        // The 1st carries its month name so a window's boundary is visible.
        label: day === 1 ? `1 ${monthShort(month)}` : String(day),
        full: `${day} ${monthLabel(month)}`,
        counted: c,
        blocked: b,
        total: c + b,
      });
    }

    const empty = { key: "", day: 0, month: "", label: "", full: "", counted: 0, blocked: 0, total: 0 };
    const peak = days.reduce((a, d) => (d.total > a.total ? d : a), days[0] ?? empty);
    const sumCounted = days.reduce((s, d) => s + d.counted, 0);
    const sumBlocked = days.reduce((s, d) => s + d.blocked, 0);
    const yMax = niceMax(Math.max(...days.map((d) => d.total), 1));
    const spanDays =
      Math.round((Date.parse(`${hardEnd}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;

    return { days, peak, sumCounted, sumBlocked, yMax, spanDays, inProgress, start, hardEnd };
  }, [counted, blocked, monthKey, windowed, from, to]);

  const spanLabel = windowed
    ? `${dateLabel(from as string)} – ${dateLabel(to as string)}`
    : monthLabel(monthKey);

  if (!hasHistory) {
    return (
      <div className="uchart-daily empty-daily">
        No daily history for {spanLabel} — this site has only monthly totals. Per-day
        figures cannot be backfilled, so they start from the day daily tracking was
        switched on.
      </div>
    );
  }

  const { days, peak, sumCounted, sumBlocked, yMax, spanDays, inProgress } = model;

  if (sumCounted + sumBlocked === 0) {
    return (
      <div className="uchart-daily empty-daily">
        No pageviews recorded on any day of {spanLabel}.
      </div>
    );
  }

  const yTicks = [yMax, yMax / 2, 0];
  // Label the ends, every 5th column, and the 1st of any month, so ~31 columns don't
  // collide but a window's month boundary is never unlabelled.
  const labelled = (i: number) =>
    i === 0 || i === days.length - 1 || days[i].day === 1 || days[i].day % 5 === 0;

  return (
    <div className="uchart-daily">
      <div className="uchart-daily-head">
        <div>
          <b>{spanLabel}</b>{" "}
          <span className="muted">
            {inProgress ? `day 1–${days.length} of ${spanDays}` : `${spanDays} days`}
          </span>
        </div>
        <div className="uchart-daily-legend">
          <span className="uchart-key"><i className="uchart-sw counted" />counted</span>
          {sumBlocked > 0 && (
            <span className="uchart-key"><i className="uchart-sw blocked" />past the cap</span>
          )}
          {/* Direct-labelled selectively: the peak, not every column. */}
          <span className="muted">
            peak {peak.day} {monthShort(peak.month)} · {num(peak.total)}
          </span>
        </div>
      </div>

      <div className="uchart-daily-plot">
        <div className="uchart-daily-y">
          {yTicks.map((t, i) => (
            <div key={i} className="uchart-daily-ytick">{compact(Math.round(t))}</div>
          ))}
        </div>

        <div className="uchart-daily-cols">
          <div className="uchart-daily-grid" aria-hidden="true">
            {yTicks.map((_, i) => <div key={i} className="uchart-gridline-h" />)}
          </div>

          {days.map((d, i) => {
            const cH = (d.counted / yMax) * 100;
            const bH = (d.blocked / yMax) * 100;
            return (
              <div
                className="uchart-daily-col"
                key={d.key}
                tabIndex={0}
                aria-label={`${d.full}: ${num(d.counted)} counted${d.blocked > 0 ? `, ${num(d.blocked)} past the cap` : ""}`}
              >
                <div className="uchart-daily-stack">
                  {bH > 0 && (
                    <div
                      className="uchart-daily-seg blocked"
                      style={{ height: `${bH}%` }}
                    />
                  )}
                  {cH > 0 && (
                    <div
                      className={`uchart-daily-seg counted${bH > 0 ? " has-above" : ""}`}
                      style={{ height: `${cH}%` }}
                    />
                  )}
                </div>
                <div className={`uchart-daily-x${labelled(i) ? "" : " hide"}`}>{d.label}</div>

                <div className="uchart-tip uchart-tip-day" role="tooltip">
                  <b>{d.full}</b>
                  <div>{num(d.counted)} counted</div>
                  {d.blocked > 0 && (
                    <div className="uchart-tip-blocked">+{num(d.blocked)} past the cap</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="uchart-daily-foot muted">
        {num(sumCounted)} counted
        {sumBlocked > 0 && <> · {num(sumBlocked)} served past the cap</>}
        {" "}across {days.filter((d) => d.total > 0).length} day
        {days.filter((d) => d.total > 0).length === 1 ? "" : "s"} with traffic
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Cross-site volume                                                   */
/* ------------------------------------------------------------------ */

export default function UsagePageviewChart({
  rows,
  limitsApplicable,
  months,
  refreshing = false,
  windowed = false,
}: {
  rows: PageviewChartRow[];
  /**
   * True in quota-month mode, where each row's day-by-day breakdown opens on that
   * site's own window. The rows carry a window in either mode — the worker computes
   * it always — so without this flag calendar mode would quietly plot quota windows
   * under totals that are calendar months.
   */
  windowed?: boolean;
  /** Allowances are monthly — when the range isn't one month, limits and status are meaningless. */
  limitsApplicable: boolean;
  /** The YYYY-MM buckets the range covers; the last one is the month drilled into. */
  months: string[];
  refreshing?: boolean;
}) {
  const [openSite, setOpenSite] = useState<string | null>(null);

  const monthKey =
    months && months.length > 0
      ? months[months.length - 1]
      : new Date().toISOString().slice(0, 7);

  const model = useMemo(() => {
    // Rank on real traffic (counted + refused), which is what "biggest site" means.
    // Ranking on the counted figure alone would push a site 10x past its cap DOWN
    // the list, because its counter stopped at the allowance.
    const withTotals = rows
      .map((r) => ({ ...r, total: (r.pageviewsUsed || 0) + (r.pageviewsBlocked || 0) }))
      .filter((r) => r.total > 0)
      .sort((a, b) => b.total - a.total);

    const axisMax = niceMax(Math.max(...withTotals.map((r) => r.total), 1));
    const idle = rows.length - withTotals.length;

    return { shown: withTotals, axisMax, idle };
  }, [rows]);

  const { shown, axisMax, idle } = model;

  if (shown.length === 0) {
    return (
      <>
        <div className="section-title">Pageview volume</div>
        <div className="card empty">No site recorded a pageview in this range.</div>
      </>
    );
  }

  function pctOf(r: PageviewChartRow) {
    const limit = r.pageviewsLimit;
    if (!limit || limit <= 0) return 0;
    return (r.pageviewsUsed / limit) * 100;
  }
  function toneOf(r: PageviewChartRow) {
    if (!limitsApplicable) return "neutral";
    if (r.pageviewsOver) return "over";
    return pctOf(r) >= 80 ? "warn" : "ok";
  }
  function toneWord(tone: string) {
    return tone === "over" ? "over limit"
      : tone === "warn" ? "near limit"
      : tone === "ok" ? "within limits" : "";
  }

  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => f * axisMax);
  const anyWarn = limitsApplicable && shown.some((r) => !r.pageviewsOver && pctOf(r) >= 80);
  const anyOver = limitsApplicable && shown.some((r) => r.pageviewsOver);
  const anyBlocked = shown.some((r) => (r.pageviewsBlocked || 0) > 0);

  return (
    <>
      <div className="section-title">Pageview volume</div>
      <div className="card uchart" style={refreshing ? { opacity: 0.6 } : undefined}>
        <div className="uchart-head">
          <div className="uchart-sub">
            All {shown.length} site{shown.length === 1 ? "" : "s"} with traffic, on a shared
            scale — select one for its day-by-day breakdown.
            {/* No silent caps: idle sites are omitted, so say so. */}
            {idle > 0 && <> {num(idle)} more had no pageviews and are not plotted.</>}
          </div>

          {/* Legend is always present — identity is never colour-alone. */}
          <div className="uchart-legend">
            {limitsApplicable ? (
              <>
                <span className="uchart-key"><i className="uchart-sw ok" />within limits</span>
                {anyWarn && <span className="uchart-key"><i className="uchart-sw warn" />near limit (80%+)</span>}
                {anyOver && <span className="uchart-key"><i className="uchart-sw over" />over limit</span>}
              </>
            ) : (
              <span className="uchart-key"><i className="uchart-sw neutral" />pageviews</span>
            )}
            {anyBlocked && (
              <span className="uchart-key"><i className="uchart-sw blocked" />served past the cap</span>
            )}
          </div>
        </div>

        <div className="uchart-plot">
          {/* Hairline, solid, one step off the surface — behind the bars. */}
          <div className="uchart-grid" aria-hidden="true">
            {ticks.map((t, i) => (
              <div key={i} className="uchart-gridline" style={{ left: `${(t / axisMax) * 100}%` }} />
            ))}
          </div>

          <div className="uchart-rows">
            {shown.map((r) => {
              const tone = toneOf(r);
              const countedPct = (r.pageviewsUsed / axisMax) * 100;
              const blockedPct = ((r.pageviewsBlocked || 0) / axisMax) * 100;
              const limit = r.pageviewsLimit;
              // The allowance marker only lands on this axis when it's within range;
              // a site whose cap dwarfs every bar would otherwise push a tick off the
              // right edge or silently clamp to it, which would read as "at its limit".
              const showLimitTick =
                limitsApplicable && limit !== null && limit > 0 && limit <= axisMax;
              const open = openSite === r.siteId;

              return (
                <div key={r.siteId}>
                  <div
                    className={`uchart-row${open ? " open" : ""}`}
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    onClick={() => setOpenSite(open ? null : r.siteId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setOpenSite(open ? null : r.siteId);
                      }
                    }}
                    aria-label={
                      `${r.domain}: ${num(r.pageviewsUsed)} pageviews` +
                      (limitsApplicable && limit ? ` of ${num(limit)}` : "") +
                      (r.pageviewsBlocked > 0 ? `, plus ${num(r.pageviewsBlocked)} served past the cap` : "") +
                      (toneWord(tone) ? `, ${toneWord(tone)}` : "")
                    }
                  >
                    <div className="uchart-name mono" title={r.domain}>
                      <span className="uchart-caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
                      {r.domain}
                    </div>

                    <div className="uchart-track">
                      {showLimitTick && (
                        <div
                          className="uchart-limit"
                          style={{ left: `${(limit! / axisMax) * 100}%` }}
                          aria-hidden="true"
                        />
                      )}
                      {countedPct > 0 && (
                        <div className={`uchart-bar ${tone}`} style={{ width: `${countedPct}%` }} />
                      )}
                      {blockedPct > 0 && (
                        // A real 2px gap in the surface colour separates the two segments —
                        // not a stroke drawn around them. The seam is where the cap sits.
                        <div
                          className="uchart-bar blocked"
                          style={{
                            left: `calc(${countedPct}% + 2px)`,
                            width: `max(3px, calc(${blockedPct}% - 2px))`,
                          }}
                        />
                      )}
                    </div>

                    {/* Value rides the bar end rather than sitting in every mark. */}
                    <div className="uchart-val">
                      <span className={tone === "over" ? "over" : undefined}>{compact(r.pageviewsUsed)}</span>
                      {limitsApplicable && limit !== null && (
                        <span className="muted"> / {limit > 0 ? compact(limit) : "—"}</span>
                      )}
                    </div>

                    {!open && (
                      <div className="uchart-tip" role="tooltip">
                        <b>{r.domain}</b>
                        <span className={`badge plan-${r.plan}`}>{r.plan}</span>
                        <div>{num(r.pageviewsUsed)} counted{limitsApplicable && limit ? ` of ${num(limit)}` : ""}</div>
                        {r.pageviewsBlocked > 0 && (
                          <div className="uchart-tip-blocked">
                            +{num(r.pageviewsBlocked)} served past the cap · real traffic {num(r.total)}
                          </div>
                        )}
                        {toneWord(tone) && <div className={`uchart-tip-tone ${tone}`}>{toneWord(tone)}</div>}
                      </div>
                    )}
                  </div>

                  {/* Each row carries its own window in quota-month mode, so the
                      breakdown opens on that site's dates rather than on the calendar
                      month the rest of the chart is bucketed by. Falls back to the
                      month key when the page is in calendar mode. */}
                  {open && (
                    <DailyBreakdown
                      row={r}
                      monthKey={monthKey}
                      from={windowed ? r.quotaFrom : null}
                      to={windowed ? r.quotaTo : null}
                    />
                  )}
                </div>
              );
            })}
          </div>

          <div className="uchart-axis" aria-hidden="true">
            {ticks.map((t, i) => (
              <div key={i} className="uchart-tick" style={{ left: `${(t / axisMax) * 100}%` }}>
                {compact(Math.round(t))}
              </div>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
