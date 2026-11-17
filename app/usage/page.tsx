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
  /**
   * This site's own quota month, anchored on the day it was installed
   * (Site.createdAt) — sent only in `window=anniversary`. Null on a row whose
   * createdAt could not be read, which renders as "—" rather than a guess.
   */
  siteCreatedAt?: string | null;
  quotaFrom?: string | null;
  quotaTo?: string | null;
  quotaRenewsOn?: string | null;
  quotaAnchorDay?: number | null;
  /** Which date the window was built from — the payment day, or the site's creation. */
  quotaAnchorSource?: "payment" | "install" | null;
  quotaAnchorDate?: string | null;
  /**
   * False when this site's per-day history does not reach back across its whole
   * window — pageviewsUsed then still holds the calendar-month figure, and the row
   * has to say so instead of showing a total that is quietly short.
   */
  quotaPageviewsExact?: boolean | null;
}

interface UsagePayload {
  from?: string;
  to?: string;
  months?: string[];
  /** True when the range doesn't cover whole months, so pageviews overshoot it. */
  pageviewsAreWholeMonths?: boolean;
  /** True only for a range of exactly one whole month — see the worker. */
  limitsApplicable?: boolean;
  /**
   * Which window the rows are measured over. 'anniversary' means each row carries
   * its own quota month and `from`/`to` above are only the span the queries covered.
   * Absent from an older Worker deploy, which the page reads as 'calendar'.
   */
  window?: "calendar" | "anniversary";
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

// "all" is the URL default (setParam drops it) and the worker reads a missing
// audience as real customers only — test / team / temp-mail accounts are hidden
// unless asked for. They have their own page under "Test accounts".
const AUDIENCE_OPTIONS = [
  { v: "all", label: "Real customers only" },
  { v: "everyone", label: "Customers + test accounts" },
  { v: "internal", label: "Test accounts only" },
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

/**
 * The site's own quota month — "10 Aug – 9 Sep 2026" — built from the day the
 * customer's month turns over, with when it next does.
 *
 * Unlike Plan period this one IS the window the figures beside it are summed over,
 * which is why it sits next to the meters rather than next to the plan. The anchor is
 * named on the second line because it differs by row: a paying customer turns over on
 * their payment day, a free one on the day the site was created.
 */
function QuotaMonth({ row }: { row: UsageRow }) {
  if (!row.quotaFrom || !row.quotaTo) {
    return (
      <span
        className="muted"
        title="No payment date and no readable creation date, so no quota month can be derived for this site."
      >
        —
      </span>
    );
  }

  const rolls = row.quotaRenewsOn ? renewsIn(row.quotaRenewsOn) : "";
  // A closed period rolled over in the past, and "rolls over 30 days ago" reads as a
  // mistake rather than as history.
  const closed = rolls.endsWith("ago");
  const anchor = row.quotaAnchorDate ? String(row.quotaAnchorDate).slice(0, 10) : "";
  const anchorNoun = row.quotaAnchorSource === "payment" ? "pays" : "created";

  return (
    <div>
      <div>
        {dayLabel(row.quotaFrom)} – {dayLabel(row.quotaTo)}
      </div>
      <div className="muted" style={{ fontSize: 12 }}>
        {anchor && `${anchorNoun} ${dayLabel(anchor)}`}
        {anchor && rolls && " · "}
        {rolls && (closed ? `closed ${rolls}` : `rolls over ${rolls}`)}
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
  const audience = (params.get("audience") || "all").replace(/^external$/, "all");
  const env = params.get("env") || "all";
  // Whole quota months back: 0 the one in progress, 1 the one before it.
  const period = params.get("period") || "0";
  const [search, setSearch] = useState(params.get("search") || "");

  // Always the site's own quota month — from the customer's payment day, or the site's
  // creation date when there is no subscription. Not a mode the operator has to find:
  // an allowance that turns over on the 10th is simply what this page is about, and a
  // calendar month would be the wrong window for every customer not billed on the 1st.
  // The worker still accepts from/to, so a calendar range remains reachable by URL for
  // the odd ad-hoc question; it is just not a control here.
  const query = useMemo(() => {
    const qs = new URLSearchParams(params.toString());
    qs.set("window", "anniversary");
    qs.delete("from");
    qs.delete("to");
    return qs.toString();
  }, [params]);

  const { data, error, loading, refreshing, refresh } =
    useCachedFetch<UsagePayload>("/api/usage?" + query);

  const rows = data?.rows ?? [];
  const totals = data?.totals ?? null;
  const months = data?.months ?? [];
  const limitsApplicable = data?.limitsApplicable ?? true;
  // Driven by what the worker actually answered, not by the URL — an older deploy
  // that ignores `window` must not have its calendar figures labelled as quota months.
  const anniversary = data?.window === "anniversary";
  // Rows whose daily history does not cover their whole window keep the calendar-month
  // figure; they are counted so the notice can name how many are affected.
  const inexactRows = anniversary
    ? rows.filter((r) => r.quotaPageviewsExact === false).length
    : 0;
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

  /** 0 is the default, so it stays out of the URL. */
  function setPeriod(next: string) {
    const qs = new URLSearchParams(params.toString());
    if (!next || next === "0") qs.delete("period");
    else qs.set("period", next);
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
            hint="each over its own quota month"
          />
          <Stat
            label="Scans used"
            value={num(totals.scans)}
            hint="exact for every quota month"
          />
          <Stat
            label="Pageviews used"
            value={num(totals.pageviews)}
            hint="summed per site from daily history"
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


      {/* The one thing an operator must not conclude from this view. The figures are
          summed over each site's own anniversary window, but consent-manager still
          enforces both allowances on the calendar month — so a site shown at 8,000 of
          7,500 here may be nowhere near being cut off, and vice versa. */}
      {anniversary && (
        <div className="notice">
          Each site is measured over its own <b>quota month</b> — from the day the customer
          pays if they pay, or the day the site was created if they don&apos;t. Someone billed
          on the 10th reads 10 Aug – 9 Sep; a yearly plan still gets monthly windows on its
          payment day. Scans are exact for every window; pageviews are summed from per-day
          history.
          {period !== "0" && (
            <>
              {" "}
              Showing <b>{period === "1" ? "1 month" : `${period} months`} back</b> — sites
              that did not exist that far back show no window.
            </>
          )}
          <br />
          <b>Reporting only:</b> the live limit in consent-manager still resets on the 1st
          (UTC), so these totals are not what the allowance gate is currently counting.
          {inexactRows > 0 && (
            <>
              {" "}
              {num(inexactRows)} {inexactRows === 1 ? "site has" : "sites have"} no per-day
              history reaching back across the whole window — those rows still show their
              calendar-month pageview figure, marked <b>≈</b>.
            </>
          )}
        </div>
      )}


      {/* Every filter is shown, as before — `compact` only shrinks the controls so
          eight of them fit on one line instead of wrapping onto a second. */}
      <div className="filter-bar">
        {/* Quota months are per site, so they can only be stepped through by offset —
            there is no single "August" when one customer's month runs 10 Aug – 9 Sep
            and the next runs 24 Aug – 23 Sep. Each row prints the dates it landed on. */}
        <select
          className="select"
          value={period}
          onChange={(e) => setPeriod(e.target.value)}
          title="Each site's allowance month runs from its own payment or creation date. Step back to see months that have closed — the Quota month column shows the exact window per row."
        >
          <option value="0">Current quota month</option>
          <option value="1">1 month back</option>
          {Array.from({ length: 10 }, (_, i) => i + 2).map((n) => (
            <option key={n} value={String(n)}>{n} months back</option>
          ))}
        </select>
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
          No sites match these filters{period !== "0" && ` ${period} month${period === "1" ? "" : "s"} back`}.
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
            windowed={anniversary}
          />

          <div className="section-title">Per-site usage</div>
          {/* Stated in the open rather than left in the column's tooltip: reading
              the usage bars as "what they have used this billing period" is the
              natural mistake once a period is on screen, and it is wrong by up to
              a month. */}
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            {anniversary ? (
              <>
                <b>Plan period</b> is when the customer is billed. <b>Quota month</b> is the
                window the bars are summed over — anchored on that payment day, or on the
                site&apos;s creation date when there is no subscription. Neither is what the
                live limit runs on: consent-manager still resets scans and pageviews on the
                1st (UTC).
              </>
            ) : (
              <>
                <b>Plan period</b> is when the customer is billed. The allowance runs on the
                calendar month instead — scans and pageviews reset on the 1st (UTC) whatever
                day the plan renews, so the bars below are this month&apos;s usage, not this
                billing period&apos;s.
              </>
            )}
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
                  {anniversary && (
                    <th
                      style={{ minWidth: 170 }}
                      title="This site's own allowance window — from the customer's payment day, or the site's creation date when there is no subscription. The figures to the right are summed over it, but the live limit in consent-manager still resets on the 1st (UTC)."
                    >
                      Quota month
                    </th>
                  )}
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
                    {anniversary && <td><QuotaMonth row={r} /></td>}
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
                      {/* This row's daily history does not span its window, so the
                          figure above is still the calendar month's. Marked rather
                          than hidden — the count is real, the window is not. */}
                      {r.quotaPageviewsExact === false && (
                        <div
                          className="muted"
                          style={{ fontSize: 12 }}
                          title="No per-day history across this site's whole quota month — showing the calendar-month figure instead."
                        >
                          ≈ calendar month
                        </div>
                      )}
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
