"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";

interface ScanRow {
  id: string;
  submittedUrl: string;
  siteUrl: string | null;
  submittedAt: string | null;
  country: string | null;
  referer: string | null;
  reportId: string | null;
  scanDate: string | null;
  timingMs: number | null;
  emailedAt: string | null;
  grade: string | null;
  totalCookies: number | null;
  claimCount: number;
  claimedBy: string | null;
}

interface Stats {
  totalScans: number;
  uniqueDomains: number;
  scansLast7Days: number;
  totalClaims: number;
  uniqueClaimants: number;
  /** Years that actually contain scans, newest first. */
  years: string[];
}

const RANGE_OPTIONS = [
  { v: "", label: "All time" },
  { v: "1", label: "Last 24 hours" },
  { v: "7", label: "Last 7 days" },
  { v: "30", label: "Last 30 days" },
  { v: "90", label: "Last 90 days" },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const CLAIMED_OPTIONS = [
  { v: "all", label: "All scans" },
  { v: "claimed", label: "Claimed (known email)" },
  { v: "anonymous", label: "Anonymous only" },
];

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <div className="muted" style={{ fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 600, marginTop: 4 }}>{value.toLocaleString()}</div>
    </div>
  );
}

function ScansInner() {
  const router = useRouter();
  const params = useSearchParams();

  const days = params.get("days") || "";
  const year = params.get("year") || "";
  const month = params.get("month") || "";
  const claimed = params.get("claimed") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    events?: ScanRow[];
    stats?: Stats;
  }>("/api/scans?" + params.toString());

  const rows = data?.events ?? [];
  const stats = data?.stats ?? null;
  const paged = usePaged(rows);

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/scans?" + qs.toString());
  }

  /**
   * A rolling range and a calendar month describe the same axis, so combining
   * them ("last 7 days" AND "March") mostly yields a confusing empty table.
   * Each one clears the other instead of quietly intersecting.
   */
  function setRange(value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value) qs.delete("days");
    else qs.set("days", value);
    if (value) { qs.delete("year"); qs.delete("month"); }
    router.push("/scans?" + qs.toString());
  }

  function setCalendar(key: "year" | "month", value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value) qs.delete(key);
    else qs.set(key, value);
    if (value) qs.delete("days");
    router.push("/scans?" + qs.toString());
  }

  // Offer the years that actually hold scans; keep whatever is in the URL even
  // if it isn't one of them, so a hand-typed filter still shows its own value.
  const yearOptions = Array.from(
    new Set([...(stats?.years ?? []), ...(year ? [year] : [])])
  ).sort((a, b) => b.localeCompare(a));

  const activeFilters =
    (days ? 1 : 0) + (year ? 1 : 0) + (month ? 1 : 0) +
    (claimed !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Cookie checker</h1>
          <p>Every URL put through the public cookie checker, newest first.</p>
        </div>
      </div>

      {stats && (
        <div className="grid cols-2" style={{ marginBottom: 16 }}>
          <Stat label="Total scans" value={stats.totalScans} />
          <Stat label="Unique domains" value={stats.uniqueDomains} />
          <Stat label="Scans (last 7 days)" value={stats.scansLast7Days} />
          <Stat label="Claimed by a signed-up email" value={stats.uniqueClaimants} />
        </div>
      )}

      <div className="filter-bar">
        <select className="select" value={days} onChange={(e) => setRange(e.target.value)}>
          {RANGE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={year} onChange={(e) => setCalendar("year", e.target.value)}>
          <option value="">All years</option>
          {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="select" value={month} onChange={(e) => setCalendar("month", e.target.value)}>
          <option value="">All months</option>
          {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
        </select>
        <select className="select" value={claimed} onChange={(e) => setParam("claimed", e.target.value)}>
          {CLAIMED_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          style={{ display: "flex", gap: 8, flex: 1, minWidth: 220 }}
        >
          <input
            className="input"
            placeholder="Search URL or domain…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn" type="submit">Search</button>
        </form>
        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/scans"); }}>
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
        <div className="loading-block"><span className="spinner" /> Loading scans…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">No scans match these filters.</div>
      ) : (
        <>
          <Pager {...paged} noun="scan" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>URL submitted</th>
                  <th>Domain</th>
                  <th>Submitted</th>
                  <th>Country</th>
                  <th>Grade</th>
                  <th>Cookies</th>
                  <th>Claimed by</th>
                  <th>Report emailed</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((r) => (
                  <tr key={r.id} style={{ cursor: "default" }}>
                    <td className="mono" style={{ maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {r.submittedUrl}
                    </td>
                    <td>{r.siteUrl || <span className="badge muted">unparseable</span>}</td>
                    <td className="muted">{fmt(r.submittedAt)}</td>
                    <td>{r.country || "—"}</td>
                    <td>{r.grade ? <span className="badge ok">{r.grade}</span> : <span className="badge muted">—</span>}</td>
                    <td>{r.totalCookies ?? "—"}</td>
                    <td>
                      {r.claimedBy ? (
                        <>
                          <span className="mono">{r.claimedBy}</span>
                          {r.claimCount > 1 && (
                            <span className="badge muted" style={{ marginLeft: 6 }}>
                              +{r.claimCount - 1}
                            </span>
                          )}
                        </>
                      ) : (
                        <span className="muted">anonymous</span>
                      )}
                    </td>
                    <td className="muted">{r.emailedAt ? fmt(r.emailedAt) : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="scan" onPage={paged.setPage} />
        </>
      )}

      <div className="section-title">About this data</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            The checker is <b>public and anonymous</b> — no IP address is stored, only the country
            Cloudflare reports.
          </li>
          <li>
            <b>Claimed by</b> is filled in only when someone signs up or logs in straight from a scan,
            which is the one moment the email can be tied to the URL. Scans run before that flow, or by
            people who never signed up, stay anonymous — and cannot be attributed retroactively.
          </li>
          <li>
            <b>Grade</b> and <b>Cookies</b> come from the latest report for that <i>domain</i>, not from
            this particular submission — a re-scan overwrites the stored report. The row&apos;s own date
            is always its submission time.
          </li>
        </ul>
      </div>
    </>
  );
}

export default function ScansPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <ScansInner />
      </Suspense>
    </Shell>
  );
}
