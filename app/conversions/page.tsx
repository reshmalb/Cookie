"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import { SiteJumps, BackLink } from "@/components/CrossLink";
import DateRange from "@/components/DateRange";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import EnvFilter from "@/components/EnvFilter";

interface Transition {
  id: string;
  kind: string;
  fromPlan: string | null;
  toPlan: string | null;
  fromInterval: string | null;
  toInterval: string | null;
  organizationId: string | null;
  siteId: string | null;
  domain: string | null;
  userEmail: string | null;
  stripeSubscriptionId: string | null;
  amountCents: number | null;
  currency: string | null;
  /** Monthly-normalised change, so yearly and monthly plans are comparable. */
  mrrDeltaCents: number | null;
  source: string;
  occurredAt: string | null;
}

interface Stats {
  total?: number;
  byKind?: Record<string, number>;
  newPaid?: number;
  upgrades?: number;
  downgrades?: number;
  cancelled?: number;
  mrrUpCents?: number;
  mrrDownCents?: number;
  mrrNetCents?: number;
  trialConversionRate?: number | null;
  trialStarted?: number;
  trialConverted?: number;
}

/** Label and badge tone per transition kind. */
const KINDS: Record<string, { label: string; cls: string }> = {
  signup_paid: { label: "Free → paid", cls: "badge st-active" },
  trial_started: { label: "Trial started", cls: "badge st-trialing" },
  trial_converted: { label: "Trial → paid", cls: "badge st-active" },
  trial_abandoned: { label: "Trial abandoned", cls: "badge st-canceled" },
  upgrade: { label: "Upgrade", cls: "badge plan-growth" },
  downgrade: { label: "Downgrade", cls: "badge st-pending" },
  interval_change: { label: "Interval change", cls: "badge muted" },
  cancelled: { label: "Cancelled", cls: "badge st-canceled" },
  reactivated: { label: "Reactivated", cls: "badge st-active" },
};

const KIND_OPTIONS = [
  { v: "all", label: "All conversions" },
  ...Object.entries(KINDS).map(([v, k]) => ({ v, label: k.label })),
];

const PLAN_OPTIONS = [
  { v: "all", label: "All plans" },
  { v: "free", label: "Free" },
  { v: "basic", label: "Basic" },
  { v: "essential", label: "Essential" },
  { v: "growth", label: "Growth" },
];

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function money(cents: number | null | undefined) {
  if (cents == null) return "—";
  const sign = cents < 0 ? "−" : "";
  return `${sign}$${Math.abs(cents / 100).toFixed(2)}`;
}

function signedMoney(cents: number | null | undefined) {
  if (cents == null || cents === 0) return <span className="muted">—</span>;
  const up = cents > 0;
  return (
    <span style={{ color: up ? "var(--on-green)" : "var(--on-red)", fontWeight: 600 }}>
      {up ? "+" : "−"}${Math.abs(cents / 100).toFixed(2)}
    </span>
  );
}

function PlanMove({ t }: { t: Transition }) {
  const from = (t.fromPlan || "free").toLowerCase();
  const to = (t.toPlan || "free").toLowerCase();
  return (
    <span className="chip-row" style={{ alignItems: "center" }}>
      <span className={`badge plan-${from}`}>{from}</span>
      <span className="muted">→</span>
      <span className={`badge plan-${to}`}>{to}</span>
      {t.fromInterval && t.toInterval && t.fromInterval !== t.toInterval && (
        <span className="badge muted">{t.fromInterval} → {t.toInterval}</span>
      )}
    </span>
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

function ConversionsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = params.get("kind") || "all";
  const plan = params.get("plan") || "all";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const env = params.get("env") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    transitions?: Transition[];
    stats?: Stats;
  }>("/api/conversions?" + params.toString());

  const rows = data?.transitions ?? [];
  const stats = data?.stats ?? {};
  const paged = usePaged(rows);

  const suggestions: Suggestion[] = useMemo(
    () =>
      rows.map((t) => ({
        id: t.id,
        primary: t.domain || t.userEmail || t.organizationId || t.id,
        secondary: t.userEmail && t.domain ? t.userEmail : undefined,
        badge: KINDS[t.kind]?.label,
        haystack: [t.domain, t.userEmail, t.stripeSubscriptionId, t.organizationId],
      })),
    [rows]
  );

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/conversions?" + qs.toString());
  }

  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/conversions?" + qs.toString());
  }


  const activeFilters =
    (kind !== "all" ? 1 : 0) + (plan !== "all" ? 1 : 0) + (from || to ? 1 : 0) + (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Plan conversions</h1>
          <p>
            Every move between plans — free to paid, trial to paid, upgrades, downgrades and
            cancellations — with the date it happened.
          </p>
        </div>
      </div>


      <div className="stat-strip">
        <Stat
          label="New paid"
          value={(stats.newPaid ?? 0).toLocaleString()}
          hint={`${stats.byKind?.signup_paid ?? 0} direct · ${stats.trialConverted ?? 0} from trial`}
        />
        <Stat
          label="Upgrades"
          value={(stats.upgrades ?? 0).toLocaleString()}
          hint={`${stats.downgrades ?? 0} downgrades`}
        />
        <Stat
          label="Cancelled"
          value={(stats.cancelled ?? 0).toLocaleString()}
          hint={`${stats.byKind?.trial_abandoned ?? 0} abandoned in trial`}
        />
        <Stat
          label="Net monthly change"
          value={money(stats.mrrNetCents ?? 0)}
          hint={`${money(stats.mrrUpCents ?? 0)} gained · ${money(stats.mrrDownCents ?? 0)} lost`}
        />
        <Stat
          label="Trial conversion"
          value={stats.trialConversionRate == null ? "—" : `${stats.trialConversionRate}%`}
          hint={`${stats.trialConverted ?? 0} of ${stats.trialStarted ?? 0} started`}
        />
      </div>


      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Happened" />
        <select className="select" value={kind} onChange={(e) => setParam("kind", e.target.value)}>
          {KIND_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <EnvFilter value={env} onChange={(v) => setParam("env", v)} />
        <select className="select" value={plan} onChange={(e) => setParam("plan", e.target.value)}>
          {PLAN_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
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
            placeholder="Search domain, email or subscription…"
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/conversions"); }}>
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
        <div className="loading-block"><span className="spinner" /> Loading conversions…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">
          No plan changes recorded for these filters.
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            Conversions are recorded as Stripe reports them, so this section fills up from the day
            the billing worker shipped rather than showing past history. Widen the date range, or
            wait for the next subscription change.
          </div>
        <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          <Pager {...paged} noun="conversion" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Conversion</th>
                  <th>Plan move</th>
                  <th>Site</th>
                  <th>Customer</th>
                  <th>Monthly change</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((t) => (
                  <tr key={t.id} style={{ cursor: "default" }}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{fmt(t.occurredAt)}</td>
                    <td>
                      <span className={KINDS[t.kind]?.cls || "badge muted"}>
                        {KINDS[t.kind]?.label || t.kind}
                      </span>
                    </td>
                    <td><PlanMove t={t} /></td>
                    <td className="mono">
                      {t.domain ? (
                        <>
                          <SiteLink domain={t.domain} />
                          <SiteJumps domain={t.domain} exclude={["conversions"]} />
                        </>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td className="mono">{t.userEmail || <span className="muted">—</span>}</td>
                    <td>{signedMoney(t.mrrDeltaCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="conversion" onPage={paged.setPage} />
        </>
      )}

      {/* Explainer hidden — kept here so the wording is not lost if it is wanted back. */}
      {/*
      <div className="section-title">How this is measured</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            Transitions are written when Stripe tells us a subscription changed. That is the only
            moment both the old and the new plan are known — subscription rows are updated in place,
            so the previous tier is otherwise overwritten and lost.
          </li>
          <li>
            <b>Everything here was observed, nothing is inferred.</b> There is no backfill: deriving
            history from existing subscriptions would have counted one conversion per subscription
            row rather than per customer, dated every trial as a direct purchase, attributed each to
            its <i>current</i> tier rather than the one first bought, and shown no churn at all. Each
            figure would have read better than the truth, so past conversions are simply absent
            rather than approximated.
          </li>
          <li>
            <b>Monthly change</b> normalises yearly plans to a month (÷12) so a yearly upgrade and a
            monthly one are comparable. It is the change in recurring value, not money collected.
          </li>
          <li>
            <b>Trial conversion</b> only counts trials that both started and converted inside the
            selected range. Widen the range if a trial began before it, or the rate will read low.
          </li>
        </ul>
      </div>
      */}
    </>
  );
}

export default function ConversionsPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <ConversionsInner />
      </Suspense>
    </Shell>
  );
}
