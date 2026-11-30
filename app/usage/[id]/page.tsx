"use client";

// Dynamic routes must opt into the Edge runtime explicitly or @cloudflare/next-on-pages
// refuses the build. Static pages are prerendered and exempt, which is why the other
// sections build without it — this one takes a param, so it is server-rendered.
export const runtime = "edge";

import { Suspense, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import { useCachedFetch } from "@/components/useCachedFetch";
import { formatPeriod, periodProgress, renewsIn } from "@/lib/period";
import SiteLink from "@/components/SiteLink";
import { SiteJumps, BackLink } from "@/components/CrossLink";
import {
  DailyBreakdown,
  compact,
  monthLabel,
  niceMax,
  num,
  type PageviewChartRow,
} from "@/components/UsagePageviewChart";

/**
 * Everything known about one site's usage, in one place.
 *
 * Two fetches rather than one, because they answer different questions and the
 * worker's own rules make them incompatible in a single range:
 *
 *  - the CURRENT month, which is the only window a monthly plan allowance can
 *    legitimately be compared against (the worker sets limitsApplicable=false for
 *    anything else, so a 12-month request comes back with every limit nulled);
 *  - the last 12 months, for the history charts, where limits are irrelevant.
 *
 * Both hit the existing /api/usage with search=<siteId>, which listUsage matches
 * against s.id — so this page needs no new endpoint.
 */

interface UsageRow extends PageviewChartRow {
  name: string | null;
  platform: string;
  rawPlatform: string | null;
  isLegacy: number;
  verified: number;
  orgName: string | null;
  ownerId: string | null;
  ownerEmail: string | null;
  scansUsed: number;
  scansLimit: number | null;
  scansPct: number | null;
  scansOver: boolean;
  pageviewsPct: number | null;
  pageviewsTotal: number;
  scanLimitNotified: boolean;
  /** Billing window — not the window the figures below are counted over. */
  planStatus?: string | null;
  planPeriodStart?: string | null;
  planPeriodEnd?: string | null;
  planInterval?: string | null;
  /**
   * The site's quota month — the customer's payment day, or the site's creation date
   * when there is no subscription. Sent in both window modes, so it is available here
   * even though this page counts by calendar month.
   */
  quotaFrom?: string | null;
  quotaTo?: string | null;
  quotaAnchorDate?: string | null;
  quotaAnchorSource?: "payment" | "install" | null;
}

/** "2026-08-10" → "10 Aug 2026". Parsed as parts to avoid a UTC/local shift. */
function qDay(ymd: string) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return isNaN(dt.getTime())
    ? ymd
    : dt.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

interface Payload {
  months?: string[];
  limitsApplicable?: boolean;
  rows?: UsageRow[];
}

/** YYYY-MM for a date offset by `back` whole months from today, in UTC. */
function monthsAgo(back: number) {
  const d = new Date();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() - back);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value" style={tone ? { color: `var(${tone})` } : undefined}>{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

/** used / limit with a proportional bar — same encoding as the list's Meter. */
function Meter({ used, limit, over, blocked = 0 }: { used: number; limit: number | null; over: boolean; blocked?: number }) {
  if (limit === null || limit <= 0) {
    return <div className="meter-nums"><span className="meter-used">{num(used)}</span></div>;
  }
  const pct = Math.min((used / limit) * 100, 100);
  const tone = over ? "over" : pct >= 80 ? "warn" : "ok";
  const total = used + blocked;
  const hasOverflow = blocked > 0 && total > 0;
  const remaining = limit - used;

  return (
    <div className="meter-cell">
      <div className="meter-nums">
        <span className={over ? "meter-used over" : "meter-used"}>{num(used)}</span>
        <span className="muted"> / {num(limit)}</span>
        <span className={`meter-remain ${tone}`}>
          {remaining > 0 ? `${num(remaining)} left` : remaining === 0 ? "at cap" : `+${num(-remaining)} over`}
        </span>
        {blocked > 0 && <span className="meter-blocked">+{num(blocked)} blocked</span>}
      </div>
      <div className={hasOverflow ? "meter-track has-overflow" : "meter-track"}>
        <div className={`meter-fill ${tone}`} style={{ width: `${hasOverflow ? (used / total) * 100 : pct}%` }} />
        {hasOverflow && <div className="meter-fill blocked" style={{ width: `${(blocked / total) * 100}%` }} />}
      </div>
    </div>
  );
}

/**
 * Monthly totals as columns. Separate from the daily chart because the question is
 * different — "is this site growing" rather than "what happened this month" — and
 * because the two cannot share a y-axis without one of them being unreadable.
 */
function MonthlyHistory({
  daily,
  dailyBlocked,
  months,
  selected,
  onSelect,
}: {
  daily: Record<string, Record<string, number>> | null | undefined;
  dailyBlocked: Record<string, Record<string, number>> | null | undefined;
  months: string[];
  selected: string;
  onSelect: (m: string) => void;
}) {
  const bars = useMemo(
    () =>
      months.map((m) => {
        const sum = (o?: Record<string, number> | null) =>
          o ? Object.values(o).reduce((a, b) => a + b, 0) : 0;
        const counted = sum(daily?.[m]);
        const blocked = sum(dailyBlocked?.[m]);
        // A month with no JSON at all predates daily tracking — distinct from a
        // tracked month that genuinely saw nothing, and it must not read as zero.
        const tracked = Boolean(daily?.[m] || dailyBlocked?.[m]);
        return { month: m, counted, blocked, total: counted + blocked, tracked };
      }),
    [daily, dailyBlocked, months]
  );

  const yMax = niceMax(Math.max(...bars.map((b) => b.total), 1));
  const anyTracked = bars.some((b) => b.tracked);

  if (!anyTracked) {
    return (
      <div className="card empty">
        No month in this range has per-day history yet. Daily figures cannot be
        backfilled, so they begin the day tracking was switched on.
      </div>
    );
  }

  return (
    <div className="card uchart">
      <div className="uchart-head">
        <div className="uchart-sub">
          Monthly totals by calendar month — select one to point the day-by-day chart at
          it instead of the quota month.
        </div>
        <div className="uchart-daily-legend">
          <span className="uchart-key"><i className="uchart-sw counted" />counted</span>
          <span className="uchart-key"><i className="uchart-sw blocked" />past the cap</span>
        </div>
      </div>

      <div className="uchart-daily-plot">
        <div className="uchart-daily-y">
          {[yMax, yMax / 2, 0].map((t, i) => (
            <div key={i} className="uchart-daily-ytick">{compact(Math.round(t))}</div>
          ))}
        </div>
        <div className="uchart-daily-cols uchart-months">
          <div className="uchart-daily-grid" aria-hidden="true">
            {[0, 1, 2].map((i) => <div key={i} className="uchart-gridline-h" />)}
          </div>
          {bars.map((b) => {
            const cH = (b.counted / yMax) * 100;
            const bH = (b.blocked / yMax) * 100;
            return (
              <div
                key={b.month}
                className={`uchart-daily-col${b.month === selected ? " sel" : ""}`}
                tabIndex={0}
                role="button"
                aria-pressed={b.month === selected}
                onClick={() => onSelect(b.month)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(b.month); }
                }}
                aria-label={`${monthLabel(b.month)}: ${b.tracked ? `${num(b.counted)} counted` : "no daily history"}`}
              >
                <div className="uchart-daily-stack">
                  {bH > 0 && <div className="uchart-daily-seg blocked" style={{ height: `${bH}%` }} />}
                  {cH > 0 && <div className={`uchart-daily-seg counted${bH > 0 ? " has-above" : ""}`} style={{ height: `${cH}%` }} />}
                  {!b.tracked && <div className="uchart-daily-untracked" title="No daily history for this month" />}
                </div>
                <div className="uchart-daily-x">{b.month.slice(5)}</div>
                <div className="uchart-tip uchart-tip-day" role="tooltip">
                  <b>{monthLabel(b.month)}</b>
                  {b.tracked ? (
                    <>
                      <div>{num(b.counted)} counted</div>
                      {b.blocked > 0 && <div className="uchart-tip-blocked">+{num(b.blocked)} past the cap</div>}
                    </>
                  ) : (
                    <div className="muted">no daily history</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function DetailInner() {
  const routeParams = useParams();
  const router = useRouter();
  const search = useSearchParams();
  const siteId = String(routeParams?.id || "");

  // The customer's own quota month — from their payment day, or the site's creation
  // date when there is no subscription. Asked for explicitly rather than defaulting to
  // the calendar month, because that is the window this page is about: a customer
  // billed on the 10th is a third of the way through their allowance on the 20th, not
  // two thirds. The worker returns the window it used on every row.
  const current = useCachedFetch<Payload>(
    `/api/usage?search=${encodeURIComponent(siteId)}&window=anniversary&audience=everyone`
  );
  // Twelve months back, for the history charts. Limits come back null here by design.
  const histFrom = `${monthsAgo(11)}-01`;
  const histTo = new Date().toISOString().slice(0, 10);
  const history = useCachedFetch<Payload>(
    `/api/usage?search=${encodeURIComponent(siteId)}&from=${histFrom}&to=${histTo}&audience=everyone`
  );

  const row = current.data?.rows?.[0] ?? null;
  const histRow = history.data?.rows?.[0] ?? null;
  const months = history.data?.months ?? [];
  const thisMonth = current.data?.months?.[months.length ? months.length - 1 : 0] ?? new Date().toISOString().slice(0, 7);

  const [month, setMonth] = useState<string | null>(null);
  const shownMonth = month ?? (current.data?.months?.[0] ?? thisMonth);

  if (current.loading && !row) {
    return <div className="loading-block"><span className="spinner" /> Loading usage…</div>;
  }
  if (current.error && !row) {
    return <div className="notice err">{current.error}</div>;
  }
  if (!row) {
    return (
      <>
        <BackLink />
        <div className="card empty">
          No site matches <span className="mono">{siteId}</span>. It may have been deleted or archived.
          <div style={{ marginTop: 10 }}>
            <a href="/usage" onClick={(e) => { e.preventDefault(); router.push("/usage"); }}>
              Back to Usage &amp; limits
            </a>
          </div>
        </div>
      </>
    );
  }

  // The daily blobs live on the 12-month row; the current-month row only covers one.
  const dailySource: PageviewChartRow = {
    ...row,
    pageviewsDaily: histRow?.pageviewsDaily ?? row.pageviewsDaily,
    pageviewsDailyBlocked: histRow?.pageviewsDailyBlocked ?? row.pageviewsDailyBlocked,
  };

  return (
    <>
      <BackLink />

      <div className="page-head">
        <div>
          <h1 className="mono" style={{ fontSize: 22 }}>{row.domain}</h1>
          <p>
            {row.name ? <>{row.name} · </> : null}
            {row.orgName || <span className="muted">no organization</span>}
            {row.ownerEmail && (
              <>
                {" · "}
                <a
                  href={`/users/${row.ownerId}`}
                  onClick={(e) => {
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    router.push(`/users/${row.ownerId}`);
                  }}
                >
                  {row.ownerEmail}
                </a>
              </>
            )}
          </p>
          <div className="chip-row" style={{ marginTop: 6 }}>
            <span className={`badge plan-${row.plan}`}>{row.plan}</span>
            <span className={`badge ${row.platform}`}>{row.rawPlatform || row.platform}</span>
            {row.isLegacy ? <span className="badge internal">legacy</span> : null}
            <span className={`badge ${row.verified ? "ok" : "muted"}`}>
              {row.verified ? "verified" : "not verified"}
            </span>
          </div>
          <SiteJumps domain={row.domain} exclude={["usage"]} />
        </div>
      </div>

      {/* The billing window, stated before the monthly figures below it. The two
          windows differ — usage resets on the 1st (UTC), billing on the renewal
          day — so the labels below say "this month" and this one does not. */}
      {formatPeriod(row.planPeriodStart, row.planPeriodEnd) && (
        <div className="muted" style={{ fontSize: 13, marginBottom: 12 }}>
          <b>Plan period</b> {formatPeriod(row.planPeriodStart, row.planPeriodEnd)}
          {(() => {
            const p = periodProgress(row.planPeriodStart, row.planPeriodEnd);
            const rel = renewsIn(row.planPeriodEnd);
            const verb = rel.endsWith("ago")
              ? "ended"
              : row.planStatus === "canceled" || row.planStatus === "unpaid"
                ? "ends"
                : "renews";
            return ` — ${p ? `day ${p.dayOf} of ${p.totalDays}, ` : ""}${verb} ${rel}`;
          })()}
          . The allowances below run on the calendar month instead, resetting on the 1st.
        </div>
      )}

      <div className="stat-strip">
        <Stat
          label="Pageviews this quota month"
          value={num(row.pageviewsUsed)}
          hint={row.pageviewsLimit ? `of ${num(row.pageviewsLimit)} allowed` : "no allowance on this plan"}
          tone={row.pageviewsOver ? "--on-red" : undefined}
        />
        <Stat
          label="Served past the cap"
          value={num(row.pageviewsBlocked)}
          hint={row.pageviewsBlocked > 0 ? "recorded, not counted or billed" : "none refused"}
          tone={row.pageviewsBlocked > 0 ? "--on-red" : undefined}
        />
        <Stat
          label="Real traffic"
          value={num(row.pageviewsTotal)}
          hint="counted + refused"
        />
        <Stat
          label="Scans this quota month"
          value={num(row.scansUsed)}
          hint={row.scansLimit ? `of ${num(row.scansLimit)} allowed` : "no allowance on this plan"}
          tone={row.scansOver ? "--on-red" : undefined}
        />
      </div>

      <div className="section-title">
        Allowances —{" "}
        {row.quotaFrom && row.quotaTo
          ? `${qDay(row.quotaFrom)} – ${qDay(row.quotaTo)}`
          : monthLabel(shownMonth)}
      </div>
      <div className="card">
        <div className="kv" style={{ gridTemplateColumns: "110px 1fr", gap: "14px 14px" }}>
          <div className="k">Pageviews</div>
          <Meter used={row.pageviewsUsed} limit={row.pageviewsLimit} over={row.pageviewsOver} blocked={row.pageviewsBlocked} />
          <div className="k">Scans</div>
          <Meter used={row.scansUsed} limit={row.scansLimit} over={row.scansOver} />
        </div>
        {row.scanLimitNotified && (
          <div className="notice warn" style={{ marginTop: 14, marginBottom: 0 }}>
            The owner has already been emailed about the scan cap this month.
          </div>
        )}
      </div>

      <div className="section-title">Day by day</div>
      {/* Named above the chart because the window is the point: the bars start on the
          customer's own day, not the 1st, and the dates are what makes that legible. */}
      {row.quotaFrom && row.quotaTo && (
        <div className="muted" style={{ fontSize: 12, marginBottom: 8 }}>
          <b>Quota month</b> {qDay(row.quotaFrom)} – {qDay(row.quotaTo)}
          {row.quotaAnchorDate &&
            ` — from the ${row.quotaAnchorSource === "payment" ? "payment" : "creation"} date, ${qDay(
              String(row.quotaAnchorDate).slice(0, 10)
            )}`}
          . The live limit still resets on the 1st (UTC).
        </div>
      )}
      <div className="card uchart" style={{ padding: 14 }}>
        {/* The quota month is the default view. Picking a month in the 12-month chart
            below switches to that calendar month instead — `month` is null until
            someone does, which is what distinguishes the two.
            Also falls back to the calendar month when no window could be derived: a
            site with no subscription and no readable creation date. */}
        <DailyBreakdown
          row={dailySource}
          monthKey={shownMonth}
          from={month ? null : row.quotaFrom}
          to={month ? null : row.quotaTo}
        />
      </div>

      <div className="section-title">Last 12 months</div>
      {history.loading && !histRow ? (
        <div className="loading-block"><span className="spinner" /> Loading history…</div>
      ) : (
        <MonthlyHistory
          daily={dailySource.pageviewsDaily}
          dailyBlocked={dailySource.pageviewsDailyBlocked}
          months={months}
          selected={shownMonth}
          onSelect={setMonth}
        />
      )}
    </>
  );
}

export default function UsageDetailPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <DetailInner />
      </Suspense>
    </Shell>
  );
}
