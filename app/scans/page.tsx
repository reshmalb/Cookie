"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import { BackLink } from "@/components/CrossLink";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import DateRange from "@/components/DateRange";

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
  /** Every address that claimed this domain, newest-first is not guaranteed. */
  claimEmails?: string[];
  envType?: "live" | "staging" | "unknown";
  stagingKind?: StagingKind | null;
}

type StagingKind = "webflow" | "framer" | "host" | "subdomain" | "local";

interface Stats {
  totalScans: number;
  uniqueDomains: number;
  scansLast7Days: number;
  totalClaims: number;
  uniqueClaimants: number;
  stagingScans: number;
  liveScans: number;
  stagingByKind?: Partial<Record<StagingKind, number>>;
  /** Still returned by the worker; the date range replaced the year dropdown. */
  years: string[];
}

const CLAIMED_OPTIONS = [
  { v: "all", label: "All scans" },
  { v: "claimed", label: "Claimed (known email)" },
  { v: "anonymous", label: "Anonymous only" },
];

/**
 * `count` names the stat each option can show a number for, so the dropdown says
 * how much is behind a filter before you pick it. "Other staging" is the sum of
 * the three non-platform groups — host previews, dev subdomains, local/IP.
 */
const ENV_OPTIONS: Array<{
  v: string;
  label: string;
  count?: (s: Stats) => number;
}> = [
  { v: "all", label: "Live + staging" },
  { v: "live", label: "Live domains", count: (s) => s.liveScans },
  { v: "staging", label: "Staging — any", count: (s) => s.stagingScans },
  { v: "staging-webflow", label: "Staging — Webflow (.webflow.io)", count: (s) => s.stagingByKind?.webflow ?? 0 },
  { v: "staging-framer", label: "Staging — Framer (.framer.website)", count: (s) => s.stagingByKind?.framer ?? 0 },
  {
    v: "staging-other",
    label: "Staging — other / local",
    count: (s) =>
      (s.stagingByKind?.host ?? 0) + (s.stagingByKind?.subdomain ?? 0) + (s.stagingByKind?.local ?? 0),
  },
];

const STAGING_LABELS: Record<StagingKind, string> = {
  webflow: "webflow",
  framer: "framer",
  host: "preview",
  subdomain: "dev URL",
  local: "local",
};

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function EnvBadge({ row }: { row: ScanRow }) {
  if (row.envType === "live") return <span className="badge ok">live</span>;
  if (row.envType !== "staging") return <span className="badge muted">—</span>;
  // Naming the platform is the whole point — "staging" alone doesn't tell you
  // whether it's a Webflow customer still on webflow.io or someone's localhost.
  const kind = row.stagingKind ? STAGING_LABELS[row.stagingKind] : null;
  return (
    <span className="badge internal" title={row.siteUrl || undefined}>
      {kind ? `${kind} staging` : "staging"}
    </span>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value.toLocaleString()}</div>
    </div>
  );
}

function ScansInner() {
  const router = useRouter();
  const params = useSearchParams();

  // Submission-date window. Empty means all time, which is the default. It
  // replaces the old rolling "last N days" plus year/month trio, which described
  // the same axis three ways and had to clear each other to stay coherent.
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const claimed = params.get("claimed") || "all";
  const env = params.get("env") || "all";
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

  /** Both dates move in one navigation, so no fetch sees a half-applied range. */
  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/scans?" + qs.toString());
  }

  const activeFilters =
    (from || to ? 1 : 0) +
    (claimed !== "all" ? 1 : 0) + (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  // The export re-runs the same query server-side with a much higher row cap, so
  // it is a link rather than a dump of the rows already on screen — otherwise it
  // would only ever contain the first 200 the table happens to be holding.
  const exportHref = "/api/scans/export?" + params.toString();

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Cookie checker</h1>
          <p>Every URL put through the public cookie checker, newest first.</p>
        </div>
        <a
          className="btn"
          href={exportHref}
          // download alone isn't enough: the response sets its own filename via
          // Content-Disposition, and this keeps the click from navigating away.
          download
        >
          Export CSV
        </a>
      </div>

      {stats && (
        <div className="stat-strip">
          <Stat label="Total scans" value={stats.totalScans} />
          <Stat label="Unique domains" value={stats.uniqueDomains} />
          <Stat label="Scans (last 7 days)" value={stats.scansLast7Days} />
          <Stat label="Claimed by a signed-up email" value={stats.uniqueClaimants} />
          <Stat label="Live domains" value={stats.liveScans} />
          <Stat label="Staging / preview URLs" value={stats.stagingScans} />
        </div>
      )}


      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Submitted" />
        <select className="select" value={claimed} onChange={(e) => setParam("claimed", e.target.value)}>
          {CLAIMED_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={env} onChange={(e) => setParam("env", e.target.value)}>
          {ENV_OPTIONS.map((o) => (
            <option key={o.v} value={o.v}>
              {stats && o.count ? `${o.label} (${o.count(stats)})` : o.label}
            </option>
          ))}
        </select>
        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          className="filter-search"
        >
          <input
            className="input"
            placeholder="Search URL, domain or email…"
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
        <div className="card empty">
          No scans match these filters.
          <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          <Pager {...paged} noun="scan" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>URL submitted</th>
                  <th>Domain</th>
                  <th>Env</th>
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
                    {/* Kept the "unparseable" badge for rows whose submitted URL
                        never resolved to a host — there is nothing to open. */}
                    <td>
                      {r.siteUrl
                        ? <SiteLink domain={r.siteUrl} />
                        : <span className="badge muted">unparseable</span>}
                    </td>
                    <td><EnvBadge row={r} /></td>
                    <td className="muted">{fmt(r.submittedAt)}</td>
                    <td>{r.country || "—"}</td>
                    <td>{r.grade ? <span className="badge ok">{r.grade}</span> : <span className="badge muted">—</span>}</td>
                    <td>{r.totalCookies ?? "—"}</td>
                    <td>
                      {/* Every claimer is listed, not just the latest — with more
                          than one, "+2" told you a number you then couldn't see. */}
                      {r.claimEmails?.length ? (
                        <div style={{ display: "grid", gap: 2 }}>
                          {r.claimEmails.map((address) => (
                            <a key={address} className="mono" href={`mailto:${address}`}>
                              {address}
                            </a>
                          ))}
                        </div>
                      ) : r.claimedBy ? (
                        <span className="mono">{r.claimedBy}</span>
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

      {/* Column explainers hidden — kept here so the wording is not lost if they are wanted back. */}
      {/*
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
            people who never signed up, stay anonymous — and cannot be attributed retroactively. If this
            column is empty for every row, the sign-up hand-off is not wired into the public checker page.
          </li>
          <li>
            <b>Env</b> is a guess from the hostname, not something the visitor told us. Platform preview
            domains (<span className="mono">.webflow.io</span>, <span className="mono">.framer.website</span>,{" "}
            <span className="mono">.vercel.app</span>, <span className="mono">.pages.dev</span>, …),
            conventional prefixes (<span className="mono">staging.</span>, <span className="mono">dev.</span>,{" "}
            <span className="mono">test.</span>, …), and local/IP hosts read as <b>staging</b>. Anything
            unrecognised reads as <b>live</b>, so a real customer domain is never hidden by the filter.
          </li>
          <li>
            <b>Export CSV</b> downloads the rows matching the filters currently applied — not just the
            page on screen — up to 10,000 rows.
          </li>
          <li>
            <b>Grade</b> and <b>Cookies</b> come from the latest report for that <i>domain</i>, not from
            this particular submission — a re-scan overwrites the stored report. The row&apos;s own date
            is always its submission time.
          </li>
        </ul>
      </div>
      */}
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
