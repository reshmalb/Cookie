"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import { useCachedFetch } from "@/components/useCachedFetch";
import { useRole } from "@/components/useRole";
import TagAgencyModal from "@/components/TagAgencyModal";
import { AgencyRow, fmtDay } from "@/lib/agency";

/**
 * Agencies — user accounts tagged as agencies, and the sites they have brought in
 * SINCE that tag.
 *
 * The split is the whole point. Sites an account already had are its own history
 * and earn nothing; only sites created on or after the effective date count
 * towards a volume discount. Both numbers are shown so the boundary is visible
 * rather than implied.
 */
const STATUS_OPTIONS = [
  { v: "active", label: "Active agencies" },
  { v: "removed", label: "Ended" },
  { v: "all", label: "All" },
];

function AgenciesInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { role } = useRole();
  const canManage = role === "admin";

  const status = params.get("status") || "active";
  const [search, setSearch] = useState(params.get("search") || "");
  const [tagging, setTagging] = useState(false);
  const [notice, setNotice] = useState("");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{ agencies?: AgencyRow[] }>(
    "/api/agencies?" + params.toString()
  );
  const agencies = data?.agencies ?? [];

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/agencies?" + qs.toString());
  }

  // What the discounts will be based on, so it is not left to be added up by eye.
  const totals = agencies.reduce(
    (acc, a) => {
      acc.after += a.sitesAfter;
      acc.paying += a.payingSitesAfter;
      acc.before += a.sitesBefore;
      return acc;
    },
    { after: 0, paying: 0, before: 0 }
  );

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Agencies</h1>
          <p>
            Accounts tagged as agencies, and the sites each has brought in since. Sites the
            account already had are listed separately and never counted.
          </p>
        </div>
        <button
          className="btn primary"
          disabled={!canManage}
          title={canManage ? "Tag a user as an agency" : "Admin role required"}
          onClick={() => setTagging(true)}
        >
          Tag a user as agency
        </button>
      </div>

      {agencies.length > 0 && (
        <div className="stat-strip">
          <Stat label="Agencies" value={agencies.length} />
          <Stat label="Sites since tagging" value={totals.after} hint="what discounts are based on" />
          <Stat label="Of those, on a paid plan" value={totals.paying} />
          <Stat label="Sites predating the tag" value={totals.before} hint="not counted" />
        </div>
      )}

      {notice && (
        <div className="notice ok">
          {notice}
          <button
            className="btn"
            style={{ padding: "1px 8px", fontSize: 12, marginLeft: 10 }}
            onClick={() => setNotice("")}
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="filter-bar">
        <select className="select" value={status} onChange={(e) => setParam("status", e.target.value)}>
          {STATUS_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          className="filter-search"
        >
          <input
            className="input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search agency name or email…"
          />
          <button className="btn" type="submit">Search</button>
        </form>
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading agencies…</div>
      ) : agencies.length === 0 ? (
        <div className="card empty">
          {status === "active"
            ? "No agencies tagged yet. Use “Tag a user as agency” to mark an account — its existing sites stay out of the count."
            : "Nothing here."}
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Agency</th>
                <th>Account</th>
                <th>Tagged on</th>
                {/* The discount number, given its own emphasis. */}
                <th title="Sites created on or after the effective date">Sites since tagging</th>
                <th title="Of the sites since tagging, those on a live paid plan">Paid</th>
                <th title="Sites the account already had — recorded, never counted">Before</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {agencies.map((a) => (
                <tr
                  key={a.id}
                  style={{ cursor: "pointer" }}
                  onClick={() => router.push(`/agencies/${a.id}`)}
                >
                  <td>
                    <b>{a.name || "—"}</b>
                    {a.notes && (
                      <div className="muted" style={{ fontSize: 12 }}>{a.notes}</div>
                    )}
                  </td>
                  <td>
                    <a
                      href={`/users/${a.userId}`}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                        e.preventDefault();
                        e.stopPropagation();
                        router.push(`/users/${a.userId}`);
                      }}
                    >
                      {a.email || a.userId}
                    </a>
                  </td>
                  <td className="muted">
                    {fmtDay(a.taggedAt)}
                    {a.taggedBy && (
                      <div style={{ fontSize: 12 }}>by {a.taggedBy}</div>
                    )}
                  </td>
                  <td>
                    <b style={{ fontSize: 15 }}>{a.sitesAfter}</b>
                  </td>
                  <td>
                    {a.payingSitesAfter > 0
                      ? <span className="badge ok">{a.payingSitesAfter}</span>
                      : <span className="badge muted">0</span>}
                  </td>
                  <td className="muted">{a.sitesBefore}</td>
                  <td>
                    {a.status === "active"
                      ? <span className="badge ok">active</span>
                      : <span className="badge muted">ended {fmtDay(a.removedAt)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tagging && (
        <TagAgencyModal
          onClose={() => setTagging(false)}
          onSaved={(msg) => { setTagging(false); setNotice(msg); refresh(); }}
        />
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value.toLocaleString()}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}

export default function AgenciesPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <AgenciesInner />
      </Suspense>
    </Shell>
  );
}
