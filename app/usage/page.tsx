"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import { SiteJumps, BackLink } from "@/components/CrossLink";
import MultiSelect from "@/components/MultiSelect";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import DateRange, { monthPresets } from "@/components/DateRange";
import EnvFilter from "@/components/EnvFilter";
import UsagePageviewChart from "@/components/UsagePageviewChart";
import { formatPeriod, periodProgress, renewsIn } from "@/lib/period";

interface UsageRow {
  siteId: string;
  name: string | null;
  domain: string;
  platform: string;
  rawPlatform: string | null;
  isLegacy: number;
  verified: number;
  organizationId: string | null;
  orgName: string | null;
  ownerId: string | null;
  ownerEmail: string | null;
  plan: string;
  /**
   * The subscription's billing window, and the status it is in. Optional: an
   * older Worker deploy does not send them, and the column then reads "—" rather
   * than inventing a period. NOT the window the usage figures cover — those are
   * calendar months. See lib/period.ts.
   */
  planStatus?: string | null;
  planPeriodStart?: string | null;
  planPeriodEnd?: string | null;
  planInterval?: string | null;
  scansUsed: number;
  scansLimit: number | null;
  scansPct: number | null;
  scansOver: boolean;
  pageviewsUsed: number;
  pageviewsLimit: number | null;
  pageviewsPct: number | null;
  pageviewsOver: boolean;
  /** Views served after the allowance ran out — recorded, but not counted or billed. */
  pageviewsBlocked: number;
  pageviewsTotal: number;
  /** month -> day -> count. null when the site predates per-day tracking, which is
      not the same as a month that genuinely saw no traffic. */
  pageviewsDaily: Record<string, Record<string, number>> | null;
  pageviewsDailyBlocked: Record<string, Record<string, number>> | null;
  scanLimitNotified: boolean;
}

interface UsagePayload {
  from?: string;
  to?: string;
  months?: string[];
  /** True when the range doesn't cover whole months, so pageviews overshoot it. */
  pageviewsAreWholeMonths?: boolean;
  /** True only for a range of exactly one whole month — see the worker. */
  limitsApplicable?: boolean;
  rows?: UsageRow[];
  totals?: {
    scans: number;
    pageviews: number;
    pageviewsBlocked: number;
    scansOver: number;
    pageviewsOver: number;
    sitesWithBlocked: number;
  };
}

const STATE_OPTIONS = [
  { v: "all", label: "All sites" },
  { v: "over", label: "Over a limit" },
  { v: "blocked", label: "Serving past the cap" },
  { v: "near", label: "Near a limit (80%+)" },
  { v: "active", label: "Used something" },
  { v: "idle", label: "No usage" },
];

const PLATFORM_OPTIONS = [
  { v: "all", label: "All platforms" },
  { v: "webflow", label: "Webflow" },
  { v: "framer", label: "Framer" },
  { v: "webapp", label: "Webapp" },
];

const PLAN_OPTIONS = [
  { v: "free", label: "Free" },
  { v: "basic", label: "Basic" },
  { v: "essential", label: "Essential" },
  { v: "growth", label: "Growth" },
];

const LEGACY_OPTIONS = [
  { v: "all", label: "All customers" },
  { v: "legacy", label: "Legacy customers" },
  { v: "new", label: "New customers" },
];

const AUDIENCE_OPTIONS = [
  { v: "all", label: "All accounts" },
  { v: "external", label: "Real customers only" },
  { v: "internal", label: "Internal / test only" },
];

function num(n: number) {
  return n.toLocaleString();
}

/** "2026-08" → "August 2026". */
function monthLabel(ym: string) {
  const [y, m] = String(ym).split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return isNaN(d.getTime())
    ? ym
    : d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** "2026-08-05" → "5 Aug 2026". Parsed as parts to avoid a UTC/local shift. */
function dayLabel(ymd: string) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return isNaN(dt.getTime())
    ? ymd
    : dt.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}


/**
 * The subscription's billing window — "Jul 7 – Aug 6, 2026" — with how far
 * through it today is.
 *
 * Sits beside the plan rather than beside the meters on purpose: the allowance
 * does NOT run on this window. Scans and pageviews are counted per calendar month
 * in UTC, so a customer billed on the 7th still resets on the 1st. Next to the
 * bars it would read as the period they are measured over, which is the one thing
 * it must not be mistaken for.
 */
function PlanPeriod({ row }: { row: UsageRow }) {
  const label = formatPeriod(row.planPeriodStart, row.planPeriodEnd);
  if (!label) {
    return (
      <span
        className="muted"
        title={
          row.plan === "free"
            ? "Free sites have no billing period."
            : "Stripe has not given us a period for this subscription — common on migrated legacy rows."
        }
      >
        —
      </span>
    );
  }

  const progress = periodProgress(row.planPeriodStart, row.planPeriodEnd);
  const rel = renewsIn(row.planPeriodEnd);
  const verb = rel.endsWith("ago")
    ? "ended"
    : row.planStatus === "canceled" || row.planStatus === "unpaid"
      ? "ends"
      : "renews";

  return (
    <div>
      <div>{label}</div>
      <div className="muted" style={{ fontSize: 12 }}>
        {progress && `day ${progress.dayOf} of ${progress.totalDays} · `}
        {rel && `${verb} ${rel}`}
        {row.planInterval === "yearly" && " · yearly"}
      </div>
    </div>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

/**
 * used / limit with a proportional bar. A zero limit means the plan grants none
 * of that resource, which is shown as "—" rather than a divide-by-zero bar.
 *
 * `blocked` is traffic served after the allowance ran out. The manager worker stops
 * incrementing the counter at the limit, so `used` can never exceed it and a bar drawn
 * from `used` alone shows a site 10x over its plan identically to one exactly at it.
 * When there is blocked traffic the track is rescaled to used+blocked and split: the
 * solid segment is still exactly the allowance, and the light-red one is what was
 * refused. The seam between them is the limit.
 */
function Meter({
  used, limit, pct, over, blocked = 0,
}: {
  used: number; limit: number | null; pct: number | null; over: boolean; blocked?: number;
}) {
  const width = pct === null ? 0 : Math.min(pct, 100);
  const tone = over ? "over" : pct !== null && pct >= 80 ? "warn" : "ok";
  const total = used + blocked;

  // Counts rather than a percentage: "1333%" is unreadable at a glance and says
  // nothing about scale, whereas the headroom (or the overshoot) is the number an
  // operator actually acts on. Scans can genuinely exceed their allowance — they are
  // counted from ScanHistory, not from a gated counter — so the over case is real.
  const remaining = limit === null || limit <= 0 ? null : limit - used;
  const remainLabel =
    remaining === null ? null
      : remaining > 0 ? `${num(remaining)} left`
      : remaining === 0 ? "at cap"
      : `+${num(-remaining)} over`;
  // Needs a real bar to extend, and a total to divide by.
  const hasOverflow = blocked > 0 && limit !== null && limit > 0 && total > 0;
  const countedWidth = hasOverflow ? (used / total) * 100 : width;
  const blockedWidth = hasOverflow ? (blocked / total) * 100 : 0;

  // A null limit means the chosen range isn't comparable to a monthly allowance,
  // so the number stands alone rather than beside a figure it doesn't relate to.
  return (
    <div className="meter-cell">
      <div className="meter-nums">
        <span className={over ? "meter-used over" : "meter-used"}>{num(used)}</span>
        {limit !== null && <span className="muted"> / {limit > 0 ? num(limit) : "—"}</span>}
        {remainLabel && (
          <span className={`meter-remain ${tone}`} title={pct !== null ? `${pct}% of the allowance` : undefined}>
            {remainLabel}
          </span>
        )}
        {blocked > 0 && (
          <span
            className="meter-blocked"
            title={`${num(blocked)} pageviews were served after the allowance ran out. They are recorded for reporting but are not counted against the plan and are not billed. Real traffic: ${num(total)}.`}
          >
            +{num(blocked)} blocked
          </span>
        )}
      </div>
      {limit !== null && limit > 0 && (
        <div className={hasOverflow ? "meter-track has-overflow" : "meter-track"}>
          <div
            className={`meter-fill ${tone}`}
            style={{ width: `${hasOverflow ? countedWidth : width}%` }}
          />
          {hasOverflow && (
            <div className="meter-fill blocked" style={{ width: `${blockedWidth}%` }} />
          )}
        </div>
      )}
    </div>
  );
}

function UsageInner() {
  const router = useRouter();
  const params = useSearchParams();

  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const state = params.get("state") || "all";
  const platform = params.get("platform") || "all";
  const plans = (params.get("plan") || "").split(",").filter(Boolean);
  const legacy = params.get("legacy") || "all";
  const audience = params.get("audience") || "all";
  const env = params.get("env") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } =
    useCachedFetch<UsagePayload>("/api/usage?" + params.toString());

  const rows = data?.rows ?? [];
  const totals = data?.totals ?? null;
  const months = data?.months ?? [];
  // The worker resolves and echoes the effective window, so the labels below
  // always describe what was actually queried rather than what was typed.
  const shownFrom = data?.from || from;
  const shownTo = data?.to || to;
  const limitsApplicable = data?.limitsApplicable ?? true;
  const pageviewsAreWholeMonths = data?.pageviewsAreWholeMonths ?? false;
  const paged = usePaged(rows);

  const suggestions: Suggestion[] = useMemo(
    () =>
      rows.map((r) => ({
        id: r.siteId,
        primary: r.domain,
        secondary: r.orgName || r.ownerEmail || undefined,
        badge: r.plan,
        badgeClass: `badge plan-${r.plan}`,
        haystack: [r.domain, r.name, r.orgName, r.ownerEmail, r.siteId],
      })),
    [rows]
  );

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/usage?" + qs.toString());
  }

  /** from and to move together so the list is never fetched for a half-applied range. */
  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/usage?" + qs.toString());
  }

  const activeFilters =
    (state !== "all" ? 1 : 0) + (platform !== "all" ? 1 : 0) + (plans.length ? 1 : 0) +
    (legacy !== "all" ? 1 : 0) + (audience !== "all" ? 1 : 0) + (from || to ? 1 : 0) +
    (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);


  return (
    <>
      <div className="page-head">
        <div>
          <h1>Usage</h1>
          <p>
            Scans and pageviews consumed per site this month, against each site&apos;s plan
            allowance.
          </p>
        </div>
      </div>

      {totals && (
        <div className="stat-strip">
          <Stat
            label="Sites shown"
            value={num(rows.length)}
            hint={`${dayLabel(shownFrom)} – ${dayLabel(shownTo)}`}
          />
          <Stat label="Scans used" value={num(totals.scans)} hint="exact for this range" />
          <Stat
            label="Pageviews used"
            value={num(totals.pageviews)}
            hint={pageviewsAreWholeMonths
              ? months.map(monthLabel).join(", ")
              : "across the sites shown"}
          />
          <Stat
            label={limitsApplicable ? "Over a limit" : "Limits"}
            value={limitsApplicable ? num(totals.scansOver + totals.pageviewsOver) : "n/a"}
            hint={limitsApplicable
              ? `${num(totals.scansOver)} scans · ${num(totals.pageviewsOver)} pageviews`
              : "allowances are monthly"}
          />
        </div>
      )}

      {/* Pageviews are stored per month only, so a range that doesn't start on the
          1st and end on the last day returns more than the dates ask for. Saying
          so beats printing a number that quietly disagrees with the picker. */}
      {pageviewsAreWholeMonths && (
        <div className="notice warn">
          Pageviews are only counted per calendar month, so the pageview figures cover all of{" "}
          <b>{months.map(monthLabel).join(", ")}</b> — not just {dayLabel(shownFrom)} –{" "}
          {dayLabel(shownTo)}. Scan counts are exact for the dates chosen.
        </div>
      )}

      {!limitsApplicable && (
        <div className="notice warn">
          Plan allowances are monthly, so they can&apos;t be compared against this range. Limit
          columns, the over/near filters and the over-limit counters are hidden — use
          <b> This month</b> (the month so far) or <b>Last month</b> (a complete month) to see them.
        </div>
      )}

      {/* Every filter is shown, as before — `compact` only shrinks the controls so
          eight of them fit on one line instead of wrapping onto a second. */}
      <div className="filter-bar">
        <DateRange from={shownFrom} to={shownTo} onChange={setRange} presets={monthPresets()} />
        <select className="select" value={state} onChange={(e) => setParam("state", e.target.value)}>
          {STATE_OPTIONS.map((o) => (
            <option
              key={o.v}
              value={o.v}
              // Limit-based states need a monthly allowance to compare against.
              disabled={!limitsApplicable && (o.v === "over" || o.v === "near")}
            >
              {o.label}
            </option>
          ))}
        </select>
        <select className="select" value={platform} onChange={(e) => setParam("platform", e.target.value)}>
          {PLATFORM_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <MultiSelect
          options={PLAN_OPTIONS}
          value={plans}
          onChange={(next) => setParam("plan", next.join(","))}
          allLabel="All plans"
          noun="plans"
        />
        <EnvFilter value={env} onChange={(v) => setParam("env", v)} />
        <select className="select" value={legacy} onChange={(e) => setParam("legacy", e.target.value)}>
          {LEGACY_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={audience} onChange={(e) => setParam("audience", e.target.value)}>
          {AUDIENCE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>

        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          className="filter-search"
        >
          <SearchSuggest
            value={search}
            onChange={setSearch}
            onSubmit={() => setParam("search", search)}
            onPick={(s) => { setSearch(s.primary); setParam("search", s.primary); }}
            items={suggestions}
            placeholder="Search domain, org, owner…"
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/usage"); }}>
            Clear ({activeFilters})
          </button>
        )}
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="notice err">
          {error}
          {rows.length > 0 && " — showing the last data that loaded."}
        </div>
      )}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading usage…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">
          No sites match these filters for {dayLabel(shownFrom)} – {dayLabel(shownTo)}.
        <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          {/* Scoped by the same filter row above, so the chart and the table always
              describe the same slice. The table doubles as this chart's table view. */}
          <UsagePageviewChart
            rows={rows}
            limitsApplicable={limitsApplicable}
            months={months}
            refreshing={refreshing}
          />

          <div className="section-title">Per-site usage</div>
          {/* Stated in the open rather than left in the column's tooltip: reading
              the usage bars as "what they have used this billing period" is the
              natural mistake once a period is on screen, and it is wrong by up to
              a month. */}
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            <b>Plan period</b> is when the customer is billed. The allowance runs on the
            calendar month instead — scans and pageviews reset on the 1st (UTC) whatever
            day the plan renews, so the bars below are this month&apos;s usage, not this
            billing period&apos;s.
          </div>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Owner</th>
                  <th>Plan</th>
                  <th
                    style={{ minWidth: 170 }}
                    title="The subscription's billing window. Allowances do NOT run on it — scans and pageviews are counted per calendar month in UTC, so they reset on the 1st whatever day the plan renews."
                  >
                    Plan period
                  </th>
                  <th>Platform</th>
                  <th style={{ minWidth: 190 }}>Scans</th>
                  <th style={{ minWidth: 190 }}>Pageviews</th>
                  <th>Limit status</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((r) => (
                  // The whole row opens that site's full usage page. The jump links
                  // and the owner link inside stopPropagation, so they still win.
                  <tr
                    key={r.siteId}
                    style={{ cursor: "pointer" }}
                    onClick={() => {
                      const here = new URLSearchParams(params.toString());
                      here.delete("from");
                      const origin = "/usage" + (here.toString() ? `?${here}` : "");
                      router.push(`/usage/${r.siteId}?from=${encodeURIComponent(origin)}`);
                    }}
                  >
                    <td className="mono">
                      <SiteLink domain={r.domain} />
                      <SiteJumps domain={r.domain} siteId={r.siteId} exclude={["usage"]} />
                      {r.isLegacy ? (
                        <span className="badge internal" style={{ marginLeft: 6 }}>legacy</span>
                      ) : null}
                    </td>
                    <td>
                      {r.ownerEmail ? (
                        <a
                          href={`/users/${r.ownerId}`}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                            e.preventDefault();
                            router.push(`/users/${r.ownerId}`);
                          }}
                        >
                          {r.ownerEmail}
                        </a>
                      ) : (
                        <span className="badge muted">no owner</span>
                      )}
                    </td>
                    <td><span className={`badge plan-${r.plan}`}>{r.plan}</span></td>
                    <td><PlanPeriod row={r} /></td>
                    <td><span className={`badge ${r.platform}`}>{r.rawPlatform || r.platform}</span></td>
                    <td>
                      <Meter used={r.scansUsed} limit={r.scansLimit} pct={r.scansPct} over={r.scansOver} />
                    </td>
                    <td>
                      <Meter
                        used={r.pageviewsUsed}
                        limit={r.pageviewsLimit}
                        pct={r.pageviewsPct}
                        over={r.pageviewsOver}
                        blocked={r.pageviewsBlocked}
                      />
                    </td>
                    <td>
                      <span className="chip-row">
                        {!limitsApplicable && (
                          <span className="badge muted" title="Allowances are monthly — pick one whole month">
                            n/a for range
                          </span>
                        )}
                        {r.scansOver && <span className="badge st-past_due">scans over</span>}
                        {r.pageviewsOver && <span className="badge st-past_due">pageviews over</span>}
                        {r.pageviewsBlocked > 0 && (
                          <span
                            className="badge st-past_due"
                            title={`Still serving traffic — ${num(r.pageviewsBlocked)} pageviews recorded past the cap (real traffic ${num(r.pageviewsTotal)})`}
                          >
                            {num(r.pageviewsBlocked)} blocked
                          </span>
                        )}
                        {limitsApplicable && !r.scansOver && !r.pageviewsOver && (
                          <span className="badge ok">within limits</span>
                        )}
                        {r.scanLimitNotified && (
                          <span className="badge internal" title="Owner was emailed about the scan cap this month">
                            notified
                          </span>
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
        </>
      )}

      {/* Column explainers hidden — kept here so the wording is not lost if they are wanted back. */}
      {/*
      <div className="section-title">About these numbers</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            <b>Scans</b> come from <span className="mono">ScanHistory</span>, one row per scan, so
            any date range is counted exactly.
          </li>
          <li>
            <b>Pageviews</b> come from <span className="mono">PageviewUsage</span>, which stores a
            single counter per site per <b>calendar month in UTC</b> — there is no per-day pageview
            record, historically or now. A range that does not start on the 1st and end on the last
            day therefore returns the whole month, and the page says so above the table when that
            happens.
          </li>
          <li>
            The allowance is the <span className="mono">Plan</span> row for that site&apos;s tier —
            the same source the customer-facing usage endpoint reads, so these figures match what the
            customer sees. A site with no subscription is on <b>free</b>.
          </li>
          <li>
            Allowances are <b>monthly</b>, so limits are only shown for a billing month — this month
            so far, or a complete past month. <b>Over</b> then means used ≥ allowance, the same comparison the scan job
            makes before it refuses a scan. <b>Notified</b> means the owner already had the scan-cap
            email for a month in this range (<span className="mono">Site.scanLimitNotifiedMonth</span>)
            — it is set once per site per month, so its absence on an over-limit site means the email
            has not gone yet.
          </li>
          <li>
            Rows are ordered by whichever allowance the site is furthest through, so anything close to
            trouble is on the first page.
          </li>
        </ul>
      </div>
      */}
    </>
  );
}

export default function UsagePage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <UsageInner />
      </Suspense>
    </Shell>
  );
}
