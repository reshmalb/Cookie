"use client";

import React, { useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import SiteLink from "@/components/SiteLink";
import DateRange from "@/components/DateRange";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";

interface Notification {
  id: string;
  type: string;
  severity: string;
  title: string;
  message: string | null;
  siteId: string | null;
  domain: string | null;
  organizationId: string | null;
  userEmail: string | null;
  subscriptionId: string | null;
  stripeSubscriptionId: string | null;
  stripeCustomerId: string | null;
  stripeChargeId: string | null;
  stripeRefundId: string | null;
  amountCents: number | null;
  currency: string | null;
  detail: any;
  readAt: string | null;
  readBy: string | null;
  createdAt: string | null;
}

/**
 * Every counter is optional. The dashboard and the Worker deploy separately, so a
 * page built against a newer stats query can be talking to a Worker that predates
 * it — reading a field it doesn't send yet must render 0, not crash the page.
 */
interface Stats {
  total?: number;
  unread?: number;
  refunds?: number;
  refundsUnread?: number;
  refundedCents?: number;
  cancellations?: number;
  cancellationsUnread?: number;
  /** Per-period value of the cancelled subscriptions — recurring revenue lost. */
  cancelledCents?: number;
  limits?: number;
  limitsUnread?: number;
}

/** Reads a counter that an older Worker may not send at all. */
function n(v: number | undefined) {
  return (v ?? 0).toLocaleString();
}

/** `type` filters by PREFIX server-side, so "refund" also matches "refund.full". */
const TYPES = [
  { v: "all", label: "All alerts" },
  { v: "refund", label: "Refunds" },
  { v: "refund.full", label: "Refunds — full (cancelled)" },
  { v: "refund.partial", label: "Refunds — partial" },
  { v: "subscription", label: "Cancellations" },
  { v: "subscription.cancelled", label: "Cancellations — cancelled" },
  { v: "subscription.unpaid", label: "Cancellations — unpaid" },
  { v: "limit", label: "Limits reached" },
  { v: "limit.scans", label: "Limits — scans" },
  { v: "limit.pageviews", label: "Limits — pageviews" },
];

const STATUSES = [
  { v: "unread", label: "Unread" },
  { v: "all", label: "All" },
  { v: "read", label: "Read" },
];

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function money(cents: number | null, currency: string | null) {
  if (cents == null) return "—";
  return `${(cents / 100).toFixed(2)} ${(currency || "USD").toUpperCase()}`;
}

function typeBadge(n: Notification) {
  if (n.type === "refund.full") return <span className="badge st-canceled">full refund</span>;
  if (n.type === "refund.partial") return <span className="badge st-pending">partial refund</span>;
  if (n.type === "subscription.cancelled") return <span className="badge st-canceled">cancelled</span>;
  if (n.type === "subscription.unpaid") return <span className="badge st-past_due">unpaid</span>;
  if (n.type === "limit.scans") return <span className="badge st-pending">scan limit</span>;
  if (n.type === "limit.pageviews") return <span className="badge st-pending">pageview limit</span>;
  return <span className="badge muted">{n.type}</span>;
}

export default function NotificationsPage() {
  // Customers by default. Alerts on our own test / temp-mail accounts live on the
  // Test tab so they never inflate the real numbers or the sidebar badge.
  const [audience, setAudience] = useState<"external" | "internal">("external");
  const [type, setType] = useState("all");
  // Unread first: this page exists to be cleared, not browsed.
  const [status, setStatus] = useState("unread");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const qs = new URLSearchParams();
  if (audience === "internal") qs.set("audience", "internal");
  if (type !== "all") qs.set("type", type);
  if (status !== "all") qs.set("status", status);
  if (query) qs.set("search", query);
  if (from) qs.set("from", from);
  if (to) qs.set("to", to);

  const { data, error, loading: firstLoad, refreshing, refresh } =
    useCachedFetch<{ notifications?: Notification[]; stats?: Stats; testUnread?: number | null }>(
      "/api/notifications?" + qs.toString()
    );

  const rows = data?.notifications ?? null;
  const stats = data?.stats;
  // Unread count for the Test tab badge, kept from the last customers-tab load.
  const [testUnread, setTestUnread] = useState<number | null>(null);
  React.useEffect(() => {
    if (typeof data?.testUnread === "number") setTestUnread(data.testUnread);
    else if (audience === "internal" && stats) setTestUnread(stats.unread ?? 0);
  }, [data, audience, stats]);
  const paged = usePaged(rows ?? []);

  async function mark(body: Record<string, unknown>) {
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || "Could not update");
      // Every cached notification list is now stale — including the sidebar count.
      invalidateCache("/api/notifications");
      refresh();
    } catch (e: any) {
      setErr(e?.message || "Could not update");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Notifications</h1>
        </div>
        <button
          className="btn"
          onClick={() => mark({ all: true, read: true, audience })}
          disabled={busy || !stats?.unread}
        >
          {busy ? <span className="spinner" /> : `Mark all read${stats?.unread ? ` (${stats.unread})` : ""}`}
        </button>
      </div>

      <div className="tabs" role="tablist">
        <button
          role="tab"
          aria-selected={audience === "external"}
          className={`tab ${audience === "external" ? "active" : ""}`}
          onClick={() => { setAudience("external"); setOpen(null); }}
        >
          Customers
        </button>
        <button
          role="tab"
          aria-selected={audience === "internal"}
          className={`tab ${audience === "internal" ? "active" : ""}`}
          onClick={() => { setAudience("internal"); setOpen(null); }}
          title="Alerts on our own team, temp-mail and dummy test accounts"
        >
          Test accounts
          {testUnread ? <span className="nav-count" style={{ marginLeft: 6 }}>{testUnread > 99 ? "99+" : testUnread}</span> : null}
        </button>
      </div>

      {stats && (
        <div className="stat-strip">
          <div className="card">
            <div className="stat-label">Unread</div>
            <div className="stat-value">{n(stats.unread)}</div>
          </div>
          <div className="card">
            <div className="stat-label">Refunds</div>
            <div className="stat-value">{n(stats.refunds)}</div>
            <div className="stat-hint">{money(stats.refundedCents ?? 0, "USD")} · {n(stats.refundsUnread)} unread</div>
          </div>
          <div className="card">
            <div className="stat-label">Cancellations</div>
            <div className="stat-value">{n(stats.cancellations)}</div>
            {/* Per-period value of what was cancelled — recurring revenue lost,
                which is a different number from money refunded. */}
            <div className="stat-hint">{money(stats.cancelledCents ?? 0, "USD")}/period · {n(stats.cancellationsUnread)} unread</div>
          </div>
          <div className="card">
            <div className="stat-label">Limits reached</div>
            <div className="stat-value">{n(stats.limits)}</div>
            <div className="stat-hint">{n(stats.limitsUnread)} unread</div>
          </div>
          <div className="card">
            <div className="stat-label">All alerts</div>
            <div className="stat-value">{n(stats.total)}</div>
          </div>
        </div>
      )}

      <div className="filter-bar">
        <select className="select" value={type} onChange={(e) => setType(e.target.value)}>
          {TYPES.map((t) => <option key={t.v} value={t.v}>{t.label}</option>)}
        </select>
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          {STATUSES.map((s) => <option key={s.v} value={s.v}>{s.label}</option>)}
        </select>
        <form
          onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}
          className="filter-search"
        >
          <input
            className="input"
            placeholder="Search domain, email or Stripe id…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn" type="submit">Search</button>
        </form>
        <button className="btn" onClick={refresh} disabled={refreshing || firstLoad}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      <DateRange
        from={from}
        to={to}
        onChange={(f, t) => { setFrom(f); setTo(t); }}
        allowClear
        label="Raised"
      />

      {(error || err) && <div className="notice err">{err || error}</div>}

      {!rows ? (
        firstLoad ? (
          <div className="loading-block"><span className="spinner" /> Loading notifications…</div>
        ) : (
          <div className="card empty">No notifications.</div>
        )
      ) : rows.length === 0 ? (
        <div className="card empty">
          {status === "unread" ? "Nothing unread — you are all caught up." : "No notifications match these filters."}
        </div>
      ) : (
        <>
          <Pager {...paged} noun="alert" onPage={(p) => { setOpen(null); paged.setPage(p); }} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Alert</th>
                  <th>Site</th>
                  <th>Customer</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((n) => (
                  <tr
                    key={n.id}
                    onClick={() => setOpen(open === n.id ? null : n.id)}
                    style={n.readAt ? undefined : { fontWeight: 600 }}
                  >
                    <td className="muted" style={{ whiteSpace: "nowrap", fontWeight: 400 }}>
                      {fmt(n.createdAt)}
                    </td>
                    <td>{typeBadge(n)}</td>
                    <td>{n.domain ? <SiteLink domain={n.domain} /> : <span className="muted">—</span>}</td>
                    <td className="mono" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {n.userEmail ? (
                        <Link
                          href={`/users?search=${encodeURIComponent(n.userEmail)}`}
                          onClick={(e) => e.stopPropagation()}
                        >
                          {n.userEmail}
                        </Link>
                      ) : "—"}
                    </td>
                    <td style={{ whiteSpace: "nowrap" }}>{money(n.amountCents, n.currency)}</td>
                    <td>
                      {n.readAt
                        ? <span className="badge muted">read</span>
                        : <span className="badge st-past_due">new</span>}
                    </td>
                    <td className="muted" style={{ fontSize: 11, fontWeight: 400 }}>
                      {open === n.id ? "hide" : "details"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="alert" onPage={(p) => { setOpen(null); paged.setPage(p); }} />

          {open && (() => {
            const n = rows.find((x) => x.id === open);
            if (!n) return null;
            return (
              <>
                <div className="section-title">Alert details</div>
                <div className="card">
                  <div className="kv" style={{ marginBottom: 12 }}>
                    <div className="k">Raised</div><div>{fmt(n.createdAt)}</div>
                    <div className="k">What happened</div><div>{n.title}</div>
                    {n.message && (<><div className="k">Detail</div><div>{n.message}</div></>)}
                    <div className="k">Site</div>
                    <div>{n.domain ? <SiteLink domain={n.domain} /> : <span className="muted">not matched to a site</span>}</div>
                    <div className="k">Customer</div><div className="mono">{n.userEmail || "—"}</div>

                    {/* Limit alerts carry no Stripe identifiers, and a refund's
                        amount means something different from a subscription's, so
                        each type shows only the fields it actually has. */}
                    {n.type.startsWith("limit.") ? (
                      <>
                        <div className="k">Resource</div>
                        <div>{(n.detail as any)?.resource || n.type.replace("limit.", "")}</div>
                        <div className="k">Used</div>
                        <div>
                          {Number((n.detail as any)?.used ?? 0).toLocaleString()}
                          {" of "}
                          {Number((n.detail as any)?.limit ?? 0).toLocaleString()}
                        </div>
                        <div className="k">Month</div><div>{(n.detail as any)?.yearMonth || "—"}</div>
                        {(n.detail as any)?.plan && (
                          <>
                            <div className="k">Plan</div>
                            <div><span className={`badge plan-${(n.detail as any).plan}`}>{(n.detail as any).plan}</span></div>
                          </>
                        )}
                      </>
                    ) : (
                      <>
                        <div className="k">
                          {n.type.startsWith("refund.") ? "Amount refunded" : "Subscription amount"}
                        </div>
                        <div>{money(n.amountCents, n.currency)}</div>
                        <div className="k">Subscription</div>
                        <div className="mono">{n.stripeSubscriptionId || "—"}</div>
                        {n.type.startsWith("refund.") && (
                          <>
                            <div className="k">Stripe charge</div>
                            <div className="mono">{n.stripeChargeId || "—"}</div>
                            <div className="k">Stripe refund</div>
                            <div className="mono">{n.stripeRefundId || "—"}</div>
                          </>
                        )}
                      </>
                    )}
                    <div className="k">Read</div>
                    <div>{n.readAt ? `${fmt(n.readAt)}${n.readBy ? ` by ${n.readBy}` : ""}` : "not yet"}</div>
                  </div>

                  <div className="chip-row" style={{ marginBottom: 12 }}>
                    <button
                      className="btn"
                      disabled={busy}
                      onClick={() => mark({ ids: [n.id], read: !n.readAt })}
                    >
                      {n.readAt ? "Mark unread" : "Mark read"}
                    </button>
                    {n.siteId && (
                      <Link className="btn" href={`/sites?search=${encodeURIComponent(n.domain || n.siteId)}`}>
                        Open in Sites
                      </Link>
                    )}
                  </div>

                  {n.detail && (
                    <pre
                      className="mono"
                      style={{
                        background: "var(--surface-2)", padding: 14, borderRadius: 8,
                        overflowX: "auto", margin: 0, fontSize: 12,
                      }}
                    >
                      {JSON.stringify(n.detail, null, 2)}
                    </pre>
                  )}
                </div>
              </>
            );
          })()}
        </>
      )}
    </Shell>
  );
}
