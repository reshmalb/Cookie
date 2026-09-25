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
import PaymentEmailModal, { PaymentEmailTarget } from "@/components/PaymentEmailModal";
import { useRole } from "@/components/useRole";

interface Transaction {
  id: string;
  kind: "refund" | "failed" | "cancelling" | "cancelled";
  status: string;
  occurredAt: string | null;
  occurredAtApprox: boolean;
  /** 'refunded' | 'requested' | 'ended' | 'updated' — which timestamp occurredAt is. */
  dateSource: string | null;
  endsAt: string | null;
  periodLapsed?: boolean;
  siteId: string | null;
  siteName: string | null;
  domain: string | null;
  siteInferred: boolean;
  accountDeleted: boolean;
  email: string | null;
  stripeSubscriptionId: string | null;
  stripeCustomerId: string | null;
  stripeChargeId: string | null;
  stripeRefundId: string | null;
  plan: string | null;
  interval: string | null;
  amountCents: number | null;
  chargeAmountCents: number | null;
  currency: string | null;
  reason: string | null;
  subscriptionCancelled: boolean;
  refunded: boolean;
  /** Failed payments only. */
  stripeInvoiceId?: string | null;
  attempts?: number | null;
  blocked?: boolean;
  subscriptionStatusNow?: string | null;
  customerName?: string | null;
  emails?: { total: number; autoReminders: number[]; manual: number; lastAt: string | null };
}

interface Stats {
  total?: number;
  refunds?: number;
  refundedCents?: number;
  fullRefunds?: number;
  failed?: number;
  failedCents?: number;
  failedNoEmail?: number;
  blocked?: number;
  cancelling?: number;
  cancellingCents?: number;
  cancelled?: number;
  unpaid?: number;
  lapsedButLive?: number;
}

const KINDS: Record<string, { label: string; cls: string }> = {
  refund: { label: "Refund", cls: "badge st-past_due" },
  failed: { label: "Payment failed", cls: "badge st-past_due" },
  cancelling: { label: "Cancelling", cls: "badge st-pending" },
  cancelled: { label: "Cancelled", cls: "badge st-canceled" },
};

const KIND_OPTIONS = [
  { v: "all", label: "All transactions" },
  { v: "refund", label: "Refunds" },
  { v: "failed", label: "Failed payments" },
  { v: "cancelling", label: "Cancelling (scheduled)" },
  { v: "cancelled", label: "Cancelled" },
];

/** What each fallback date actually is, for the tooltip on an approximate date. */
const DATE_SOURCE: Record<string, string> = {
  refunded: "When the refund was recorded",
  failed: "The latest failed attempt on this invoice",
  requested: "When the customer cancelled (Stripe canceled_at)",
  ended: "Not recorded when the customer cancelled — this is when the paid period ended",
  updated: "Not recorded when the customer cancelled — this is the subscription's last update",
};

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function fmtDay(s: string | null) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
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

function Id({ value }: { value: string | null }) {
  if (!value) return <span className="muted">—</span>;
  return (
    <span
      className="mono"
      title="Click to copy"
      style={{ cursor: "copy", whiteSpace: "nowrap" }}
      onClick={() => navigator.clipboard?.writeText(value).catch(() => {})}
    >
      {value}
    </span>
  );
}

function TransactionsInner() {
  const router = useRouter();
  const params = useSearchParams();
  const kind = params.get("kind") || "all";
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const env = params.get("env") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    transactions?: Transaction[];
    stats?: Stats;
  }>("/api/transactions?" + params.toString());

  const rows = data?.transactions ?? [];
  const stats = data?.stats ?? {};
  const paged = usePaged(rows);
  const { role } = useRole();
  const [emailTarget, setEmailTarget] = useState<PaymentEmailTarget | null>(null);
  const [flash, setFlash] = useState("");

  const suggestions: Suggestion[] = useMemo(
    () =>
      rows.map((t) => ({
        id: t.id,
        primary: t.domain || t.email || t.stripeSubscriptionId || t.id,
        secondary: t.email && t.domain ? t.email : undefined,
        badge: KINDS[t.kind]?.label,
        haystack: [t.domain, t.siteName, t.email, t.stripeSubscriptionId, t.stripeCustomerId],
      })),
    [rows]
  );

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/transactions?" + qs.toString());
  }

  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/transactions?" + qs.toString());
  }

  const activeFilters =
    (kind !== "all" ? 1 : 0) + (from || to ? 1 : 0) + (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  // Same pattern as the other exports: re-run server-side with a higher cap rather
  // than dumping the rows this page happens to hold.
  const exportHref = "/api/transactions/export?" + params.toString();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Transactions</h1>
          <p>
            Refunds, scheduled cancellations and ended subscriptions — with the site, Stripe
            subscription, customer and owner email for each.
          </p>
        </div>
        <a className="btn" href={exportHref} download>Export CSV</a>
      </div>

      <div className="stat-strip">
        <Stat
          label="Refunds"
          value={(stats.refunds ?? 0).toLocaleString()}
          hint={`${stats.fullRefunds ?? 0} full · ${(stats.refunds ?? 0) - (stats.fullRefunds ?? 0)} partial`}
        />
        <Stat
          label="Failed payments"
          value={(stats.failed ?? 0).toLocaleString()}
          hint={`${stats.failedNoEmail ?? 0} never emailed · one per invoice`}
        />
        <Stat
          label="Cancelling"
          value={(stats.cancelling ?? 0).toLocaleString()}
          hint={
            stats.lapsedButLive
              ? `${stats.lapsedButLive} past their end date but still live`
              : "still served until period end"
          }
        />
        <Stat
          label="Cancelled"
          value={(stats.cancelled ?? 0).toLocaleString()}
          hint={`${stats.unpaid ?? 0} ended unpaid`}
        />
      </div>

      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Happened" />
        <select className="select" value={kind} onChange={(e) => setParam("kind", e.target.value)}>
          {KIND_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <EnvFilter value={env} onChange={(v) => setParam("env", v)} />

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
            placeholder="Search site, email, subscription or customer id…"
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/transactions"); }}>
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

      {flash && <div className="notice ok">{flash}</div>}
      {emailTarget && (
        <PaymentEmailModal
          target={emailTarget}
          onClose={() => setEmailTarget(null)}
          onSent={(msg) => {
            setEmailTarget(null);
            setFlash(msg);
            refresh(); // pick up the new count
          }}
        />
      )}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading transactions…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">
          No transactions for these filters.
          {kind === "refund" && (
            <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
              Refunds appear here once Stripe sends a refund event to the billing webhook.
            </div>
          )}
          <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          <Pager {...paged} noun="transaction" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Type</th>
                  <th>Site</th>
                  <th>Email</th>
                  <th>Subscription ID</th>
                  <th>Customer ID</th>
                  <th>Plan</th>
                  <th title="Failed payments: automatic reminders plus emails sent from here">Emails</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((t) => (
                  <tr key={t.id} style={{ cursor: "default" }}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>
                      <span title={DATE_SOURCE[t.dateSource || ""] || undefined}>
                        {t.occurredAtApprox ? "≈ " : ""}{fmt(t.occurredAt)}
                      </span>
                      {t.kind === "failed" && (
                        <div style={{ fontSize: 11 }}>
                          {t.endsAt ? <>next retry {fmtDay(t.endsAt)}</> : "no retry scheduled"}
                        </div>
                      )}
                      {t.kind === "cancelling" && t.endsAt && (
                        <div style={{ fontSize: 11 }}>
                          {t.periodLapsed ? (
                            <span style={{ color: "var(--on-red)" }} title="The end date has passed but the subscription still reads live">
                              ended {fmtDay(t.endsAt)} · still live
                            </span>
                          ) : (
                            <>ends {fmtDay(t.endsAt)}</>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <div className="chip-row">
                        <span className={KINDS[t.kind]?.cls || "badge muted"}>{KINDS[t.kind]?.label || t.kind}</span>
                        {t.refunded && t.kind !== "refund" && <span className="badge st-past_due">refunded</span>}
                        {t.blocked && <span className="badge st-canceled" title="Stripe Radar refused the payment — a retry won't clear it, only a new card">blocked</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                        {t.status}
                        {t.reason
                          ? ` · ${t.reason.replace(/_/g, " ")}`
                          : t.kind === "failed" ? " · reason not recorded" : ""}
                      </div>
                      {t.kind === "failed" && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          {t.subscriptionStatusNow ? `subscription now: ${t.subscriptionStatusNow}` : "no matching subscription"}
                          {t.stripeInvoiceId && <> · <Id value={t.stripeInvoiceId} /></>}
                        </div>
                      )}
                    </td>
                    <td className="mono">
                      {t.domain ? (
                        <>
                          {t.siteName && t.siteName !== t.domain && (
                            <div style={{ fontFamily: "inherit" }}>{t.siteName}</div>
                          )}
                          <SiteLink domain={t.domain} />
                          {t.siteInferred && (
                            <span className="badge muted" title="Account-level subscription — this is the account's first site" style={{ marginLeft: 4 }}>
                              account
                            </span>
                          )}
                          {!t.accountDeleted && (
                            <SiteJumps domain={t.domain} siteId={t.siteId || undefined} />
                          )}
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                      {t.accountDeleted && (
                        <div>
                          <span className="badge muted" title="The account was deleted after this; only the Stripe ids remain">
                            account deleted
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="mono">{t.email || <span className="muted">—</span>}</td>
                    <td><Id value={t.stripeSubscriptionId} /></td>
                    <td><Id value={t.stripeCustomerId} /></td>
                    <td>
                      {t.plan ? (
                        <span className="chip-row">
                          <span className={`badge plan-${t.plan.toLowerCase()}`}>{t.plan.toLowerCase()}</span>
                          {t.interval && <span className="badge muted">{t.interval}</span>}
                        </span>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      {t.kind === "failed" && t.emails ? (
                        <>
                          <b>{t.emails.total}</b>
                          <span className="muted"> sent</span>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {t.emails.autoReminders.length
                              ? `auto #${t.emails.autoReminders.join(", #")}`
                              : "no auto reminder"}
                            {t.emails.manual > 0 && ` · ${t.emails.manual} manual`}
                          </div>
                          {t.emails.lastAt && (
                            <div className="muted" style={{ fontSize: 11 }}>last {fmtDay(t.emails.lastAt)}</div>
                          )}
                          {role === "admin" && (
                            <button
                              className="btn"
                              style={{ marginTop: 4, padding: "3px 10px", fontSize: 12 }}
                              disabled={!t.stripeInvoiceId}
                              onClick={() =>
                                setEmailTarget({
                                  invoiceId: t.stripeInvoiceId!,
                                  email: t.email,
                                  customerName: t.customerName ?? null,
                                  domain: t.domain,
                                  sentSoFar: t.emails!.total,
                                })
                              }
                            >
                              ✉ Send email
                            </button>
                          )}
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="transaction" onPage={paged.setPage} />
        </>
      )}
    </>
  );
}

export default function TransactionsPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <TransactionsInner />
      </Suspense>
    </Shell>
  );
}
