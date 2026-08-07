"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import MultiSelect from "@/components/MultiSelect";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import DateRange, { monthPresets } from "@/components/DateRange";
import EnvFilter from "@/components/EnvFilter";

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
  scansUsed: number;
  scansLimit: number | null;
  scansPct: number | null;
  scansOver: boolean;
  pageviewsUsed: number;
  pageviewsLimit: number | null;
  pageviewsPct: number | null;
  pageviewsOver: boolean;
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
  totals?: { scans: number; pageviews: number; scansOver: number; pageviewsOver: number };
}

const STATE_OPTIONS = [
  { v: "all", label: "All sites" },
  { v: "over", label: "Over a limit" },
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
 */
function Meter({
  used, limit, pct, over,
}: { used: number; limit: number | null; pct: number | null; over: boolean }) {
  const width = pct === null ? 0 : Math.min(pct, 100);
  const tone = over ? "over" : pct !== null && pct >= 80 ? "warn" : "ok";
  // A null limit means the chosen range isn't comparable to a monthly allowance,
  // so the number stands alone rather than beside a figure it doesn't relate to.
  return (
    <div className="meter-cell">
      <div className="meter-nums">
        <span className={over ? "meter-used over" : "meter-used"}>{num(used)}</span>
        {limit !== null && <span className="muted"> / {limit > 0 ? num(limit) : "—"}</span>}
        {pct !== null && <span className={`meter-pct ${tone}`}>{pct}%</span>}
      </div>
      {limit !== null && limit > 0 && (
        <div className="meter-track">
          <div className={`meter-fill ${tone}`} style={{ width: `${width}%` }} />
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

      {/* No "All time" here: usage is always for a bounded window, and the worker
          defaults to the current month so far when nothing is set. maxDate is
          left at its default of today, like every other section. */}
      <DateRange
        from={shownFrom}
        to={shownTo}
        onChange={setRange}
        presets={monthPresets()}
      />

      <div className="filter-bar">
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
          style={{ display: "flex", gap: 8, flex: 1, minWidth: 220 }}
        >
          <SearchSuggest
            value={search}
            onChange={setSearch}
            onSubmit={() => setParam("search", search)}
            onPick={(s) => { setSearch(s.primary); setParam("search", s.primary); }}
            items={suggestions}
            placeholder="Search domain, site, org or owner email…"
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
        </div>
      ) : (
        <>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Owner</th>
                  <th>Plan</th>
                  <th>Platform</th>
                  <th style={{ minWidth: 190 }}>Scans</th>
                  <th style={{ minWidth: 190 }}>Pageviews</th>
                  <th>Limit status</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((r) => (
                  <tr key={r.siteId} style={{ cursor: "default" }}>
                    <td className="mono">
                      <SiteLink domain={r.domain} />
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
