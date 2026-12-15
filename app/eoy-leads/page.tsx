"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import DateRange from "@/components/DateRange";

/**
 * End-of-Year sale leads: everyone who submitted the discount-code form on consentbit.com,
 * one row per person. Someone who asked for both a monthly and a yearly code shows both,
 * each with its own request date. Source: the Eoy26Code table (read-only).
 */

interface CodeEntry {
  code: string | null;
  createdAt: string | null;
  codeMissing: boolean;
  redeemedAt?: string | null;
  subscriptionStatus?: string | null;
  redeemedPlan?: string | null;
  emailSentAt?: string | null;
  /** ISO time the 10-day reminder went out, or "skipped:<reason>". Same on both codes of a lead. */
  reminderSentAt?: string | null;
}

interface Lead {
  email: string;
  name: string | null;
  /** The plan picked on the form — empty for requests made before it was recorded. */
  selectedPlan: string | null;
  billing: "monthly" | "yearly" | "both";
  monthly: CodeEntry | null;
  yearly: CodeEntry | null;
  firstAt: string | null;
  lastAt: string | null;
  testReason?: string | null;
}

interface Stats {
  leads?: number;
  both?: number;
  monthlyOnly?: number;
  yearlyOnly?: number;
  codes?: number;
  noCode?: number;
  real?: number;
  test?: number;
  redeemed?: number;
}

/** Why an account counts as test / internal — same labels as the Test accounts page. */
const REASONS: Record<string, { label: string; title: string }> = {
  internal: { label: "team", title: "Team mailbox (internal domain)" },
  "temp-mail": { label: "temp mail", title: "Disposable / temp-mail inbox" },
  marked: { label: "marked", title: "Added to the Test list by hand" },
  "test-name": { label: "test name", title: "Email starts with “test” or has a +test tag" },
};

const SHOW_OPTIONS = [
  { v: "real", label: "Real customers" },
  { v: "test", label: "Test / internal" },
  { v: "all", label: "Everyone" },
];

const BILLING_OPTIONS = [
  { v: "all", label: "Monthly + yearly" },
  { v: "monthly", label: "Monthly only" },
  { v: "yearly", label: "Yearly only" },
  { v: "both", label: "Asked for both" },
];

const REDEEMED_OPTIONS = [
  { v: "all", label: "Redeemed or not" },
  { v: "yes", label: "Redeemed" },
  { v: "no", label: "Not redeemed" },
];

const STATUS_LABEL: Record<string, string> = {
  active: "active",
  trialing: "on trial",
  past_due: "payment overdue",
  canceled: "canceled",
  cancelled: "canceled",
  unpaid: "unpaid",
};

function fmtDay(s: string | null) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}

const cap = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

/** One billing type for a lead: a badge, the date it was requested, and the code. */
function CodeLine({ label, entry }: { label: string; entry: CodeEntry }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, whiteSpace: "nowrap" }}>
      <span className={`badge ${label === "Monthly" ? "plan-essential" : "plan-growth"}`}>{label}</span>
      <span className="muted" style={{ fontSize: 12 }}>{fmtDay(entry.createdAt)}</span>
      {entry.code ? (
        <span className="mono" style={{ fontSize: 12 }}>{entry.code}</span>
      ) : (
        <span className="muted" style={{ fontSize: 12 }} title="The form was submitted but Stripe did not create the code">
          code not created
        </span>
      )}
    </div>
  );
}

/** Whether the code email was sent. Rows from before this was recorded show "Not recorded". */
function MailLine({ entry }: { entry: CodeEntry }) {
  if (entry.emailSentAt) return <div style={{ fontSize: 12, whiteSpace: "nowrap" }}>Yes · {fmtDay(entry.emailSentAt)}</div>;
  if (!entry.code) return <div className="muted" style={{ fontSize: 12 }}>No</div>;
  return <div className="muted" style={{ fontSize: 12 }} title="Sent before this was tracked, or the send failed">Not recorded</div>;
}

/** The 10-day reminder for one code (monthly and yearly are separate emails). */
function ReminderLine({ entry }: { entry: CodeEntry }) {
  const v = entry.reminderSentAt || null;
  if (v && v.startsWith("skipped:")) {
    return <div className="muted" style={{ fontSize: 12 }} title="Not sent: the address is unsubscribed or muted">Skipped · {v.slice(8)}</div>;
  }
  if (v) return <div style={{ fontSize: 12, whiteSpace: "nowrap" }}>Yes · {fmtDay(v)}</div>;
  if (entry.redeemedAt) return <div className="muted" style={{ fontSize: 12 }} title="Code already used, no reminder needed">Not needed</div>;
  if (!entry.emailSentAt) return <div className="muted" style={{ fontSize: 12 }}>No</div>;
  const due = new Date(String(entry.emailSentAt).replace(" ", "T") + (String(entry.emailSentAt).includes("Z") ? "" : "Z"));
  due.setDate(due.getDate() + 10);
  return <div className="muted" style={{ fontSize: 12, whiteSpace: "nowrap" }} title="Goes out 10 days after the code email">Due {fmtDay(due.toISOString())}</div>;
}

/** Whether one code was used, and where that subscription stands now. */
function RedeemedLine({ entry }: { entry: CodeEntry }) {
  if (!entry.redeemedAt) return <div className="muted" style={{ fontSize: 12 }}>No</div>;
  const s = entry.subscriptionStatus;
  return (
    <div style={{ fontSize: 12, whiteSpace: "nowrap" }}>
      Yes{entry.redeemedPlan ? ` · ${cap(entry.redeemedPlan)}` : ""} · {fmtDay(entry.redeemedAt)}
      {s && <span className="muted"> · {STATUS_LABEL[s] || s}</span>}
    </div>
  );
}

function EoyLeadsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const billing = params.get("billing") || "all";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const show = params.get("show") || "real";
  const redeemed = params.get("redeemed") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    leads?: Lead[];
    stats?: Stats;
    truncated?: boolean;
    planKnown?: boolean;
    redemptionKnown?: boolean;
    emailKnown?: boolean;
    reminderKnown?: boolean;
  }>("/api/eoy-leads?" + params.toString());

  const rows = data?.leads ?? [];
  const stats = data?.stats ?? {};
  const paged = usePaged(rows);
  const redemptionKnown = !!data?.redemptionKnown;
  const emailKnown = !!data?.emailKnown;
  const reminderKnown = !!data?.reminderKnown;

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all" || (key === "show" && value === "real")) qs.delete(key);
    else qs.set(key, value);
    router.push("/eoy-leads?" + qs.toString());
  }

  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/eoy-leads?" + qs.toString());
  }

  const activeFilters =
    (billing !== "all" ? 1 : 0) + (redeemed !== "all" ? 1 : 0) + (from || to ? 1 : 0) + (show !== "real" ? 1 : 0) + (params.get("search") ? 1 : 0);

  // Same pattern as the other exports: re-run server-side with the current filters.
  const exportHref = "/api/eoy-leads/export?" + params.toString();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>EOY Leads</h1>
          <p>
            People who submitted the End-of-Year discount-code form — name, email, plan, monthly or
            yearly, and when. Someone who asked for both shows both codes.
          </p>
        </div>
        <a className="btn" href={exportHref} download>Export CSV</a>
      </div>

      <div className="stat-strip">
        <Stat
          label="Real customers"
          value={(stats.real ?? 0).toLocaleString()}
          hint={`${stats.test ?? 0} test / internal`}
        />
        <Stat label="Monthly only" value={(stats.monthlyOnly ?? 0).toLocaleString()} hint="15% off, first month" />
        <Stat label="Yearly only" value={(stats.yearlyOnly ?? 0).toLocaleString()} hint="25% off, first year" />
        <Stat
          label="Asked for both"
          value={(stats.both ?? 0).toLocaleString()}
          hint={stats.noCode ? `${stats.noCode} with a code that was not created` : "monthly and yearly code"}
        />
      </div>

      {redemptionKnown && (
        <p className="muted">{stats.redeemed ?? 0} of the leads listed have redeemed a code.</p>
      )}

      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Requested" />
        <select className="select" value={billing} onChange={(e) => setParam("billing", e.target.value)}>
          {BILLING_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        {redemptionKnown && (
          <select className="select" value={redeemed} onChange={(e) => setParam("redeemed", e.target.value)}>
            {REDEEMED_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        )}
        <select className="select" value={show} onChange={(e) => setParam("show", e.target.value === "real" ? "" : e.target.value)}>
          {SHOW_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>

        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          className="filter-search"
        >
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email…"
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/eoy-leads"); }}>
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
      {data?.truncated && (
        <div className="notice">Showing the newest leads only — narrow the filters to see the rest.</div>
      )}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading leads…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">No leads for these filters.</div>
      ) : (
        <>
          <Pager {...paged} noun="lead" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Email</th>
                  <th title="The plan picked on the form. Empty for requests made before this was recorded.">Plan</th>
                  <th>Monthly / Yearly</th>
                  <th>Requested</th>
                  {emailKnown && <th>Mail sent</th>}
                  {reminderKnown && <th title="Reminder email, 10 days after the code email if the code was not used">Reminder sent</th>}
                  {redemptionKnown && <th>Redeemed</th>}
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((l) => (
                  <tr key={l.email} style={{ cursor: "default" }}>
                    <td>{l.name || <span className="muted">—</span>}</td>
                    <td className="mono">
                      {l.email}
                      {l.testReason && (
                        <span className="badge internal" style={{ marginLeft: 6 }} title={REASONS[l.testReason]?.title}>
                          test · {REASONS[l.testReason]?.label || l.testReason}
                        </span>
                      )}
                    </td>
                    <td>
                      {l.selectedPlan
                        ? <span className={`badge plan-${l.selectedPlan}`}>{cap(l.selectedPlan)}</span>
                        : <span className="muted">—</span>}
                    </td>
                    <td>
                      <div style={{ display: "grid", gap: 4 }}>
                        {l.monthly && <CodeLine label="Monthly" entry={l.monthly} />}
                        {l.yearly && <CodeLine label="Yearly" entry={l.yearly} />}
                      </div>
                    </td>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>
                      {l.billing === "both" ? (
                        <>
                          {fmtDay(l.firstAt)}
                          <div style={{ fontSize: 11 }}>latest {fmtDay(l.lastAt)}</div>
                        </>
                      ) : (
                        fmtDay(l.lastAt)
                      )}
                    </td>
                    {emailKnown && (
                      <td>
                        <div style={{ display: "grid", gap: 4 }}>
                          {l.monthly && <MailLine entry={l.monthly} />}
                          {l.yearly && <MailLine entry={l.yearly} />}
                        </div>
                      </td>
                    )}
                    {reminderKnown && <td>
                        <div style={{ display: "grid", gap: 4 }}>
                          {l.monthly && <ReminderLine entry={l.monthly} />}
                          {l.yearly && <ReminderLine entry={l.yearly} />}
                        </div>
                      </td>}
                    {redemptionKnown && (
                      <td>
                        <div style={{ display: "grid", gap: 4 }}>
                          {l.monthly && <RedeemedLine entry={l.monthly} />}
                          {l.yearly && <RedeemedLine entry={l.yearly} />}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="lead" onPage={paged.setPage} />
        </>
      )}
    </>
  );
}

export default function EoyLeadsPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <EoyLeadsInner />
      </Suspense>
    </Shell>
  );
}
