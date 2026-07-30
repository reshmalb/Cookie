"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import RegulationBadge from "@/components/RegulationBadge";

interface SiteRow {
  id: string;
  name: string | null;
  domain: string;
  platform: string;
  rawPlatform: string | null;
  verified: number;
  verifiedAt: string | null;
  createdAt: string | null;
  bannerType: string | null;
  regionMode: string | null;
  regulation: string;
  isLegacy: number;
  legacySource: string | null;
  organizationId: string | null;
  orgName: string | null;
  ownerId: string | null;
  ownerEmail: string | null;
  hasCustomization: boolean;
  internal: boolean;
}

interface Stats {
  totalSites: number;
  bannerLive: number;
  bannerConfigured: number;
  years: string[];
}

const PLATFORM_OPTIONS = [
  { v: "all", label: "All platforms" },
  { v: "webflow", label: "Webflow" },
  { v: "framer", label: "Framer" },
  { v: "webapp", label: "Webapp" },
];

/**
 * "Banner live" is Site.verified — the script confirmed on the domain. It is
 * deliberately not "a customization row exists", which Webflow free signup
 * creates with defaults before anyone has installed anything.
 */
const BANNER_OPTIONS = [
  { v: "all", label: "All sites" },
  { v: "live", label: "Banner live" },
  { v: "not-live", label: "Banner not live" },
];

/**
 * Derived from banner_type + region_mode together — see deriveRegulation() in
 * the worker. "Both" is a real stored state (region_mode='both'), where the CDN
 * serves GDPR to EU visitors and CCPA to US visitors off one configuration.
 */
const REGULATION_OPTIONS = [
  { v: "all", label: "All regulations" },
  { v: "gdpr", label: "GDPR only" },
  { v: "ccpa", label: "CCPA only" },
  { v: "both", label: "GDPR + CCPA" },
  { v: "iab", label: "IAB TCF" },
];

const AUDIENCE_OPTIONS = [
  { v: "all", label: "Everyone" },
  { v: "external", label: "Exclude internal / test" },
  { v: "internal", label: "Only internal / test" },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}


function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <div className="muted" style={{ fontSize: 12 }}>{label}</div>
      <div style={{ fontSize: 26, fontWeight: 600, marginTop: 4 }}>{value.toLocaleString()}</div>
    </div>
  );
}

function SitesInner() {
  const router = useRouter();
  const params = useSearchParams();

  const platform = params.get("platform") || "all";
  const banner = params.get("banner") || "all";
  const regulation = params.get("regulation") || "all";
  const year = params.get("year") || "";
  const month = params.get("month") || "";
  const audience = params.get("audience") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    sites?: SiteRow[];
    stats?: Stats;
  }>("/api/sites?" + params.toString());

  const sites = data?.sites ?? [];
  const stats = data?.stats ?? null;
  const paged = usePaged(sites);

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/sites?" + qs.toString());
  }

  const yearOptions = Array.from(
    new Set([...(stats?.years ?? []), ...(year ? [year] : [])])
  ).sort((a, b) => b.localeCompare(a));

  const activeFilters =
    (platform !== "all" ? 1 : 0) + (banner !== "all" ? 1 : 0) + (audience !== "all" ? 1 : 0) +
    (regulation !== "all" ? 1 : 0) + (year ? 1 : 0) + (month ? 1 : 0) +
    (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Sites</h1>
          <p>Every registered site, who owns it, and whether its banner is live.</p>
        </div>
      </div>

      {stats && (
        <div className="grid cols-2" style={{ marginBottom: 16 }}>
          <Stat label="Total sites" value={stats.totalSites} />
          <Stat label="Banner live (verified)" value={stats.bannerLive} />
          <Stat label="Banner configured" value={stats.bannerConfigured} />
          <Stat label="Configured but not live" value={Math.max(stats.bannerConfigured - stats.bannerLive, 0)} />
        </div>
      )}

      <div className="filter-bar">
        <select className="select" value={banner} onChange={(e) => setParam("banner", e.target.value)}>
          {BANNER_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={regulation} onChange={(e) => setParam("regulation", e.target.value)}>
          {REGULATION_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={platform} onChange={(e) => setParam("platform", e.target.value)}>
          {PLATFORM_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={year} onChange={(e) => setParam("year", e.target.value)}>
          <option value="">All years</option>
          {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="select" value={month} onChange={(e) => setParam("month", e.target.value)}>
          <option value="">All months</option>
          {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
        </select>
        <select className="select" value={audience} onChange={(e) => setParam("audience", e.target.value)}>
          {AUDIENCE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>

        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          style={{ display: "flex", gap: 8, flex: 1, minWidth: 220 }}
        >
          <input
            className="input"
            placeholder="Search domain, site, org or owner email…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilters > 0 && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/sites"); }}>
            Clear ({activeFilters})
          </button>
        )}
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {/* A failed refresh keeps the stale table below rather than blanking it. */}
      {error && (
        <div className="notice err">
          {error}
          {sites.length > 0 && " — showing the last data that loaded."}
        </div>
      )}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading sites…</div>
      ) : sites.length === 0 ? (
        <div className="card empty">No sites match these filters.</div>
      ) : (
        <>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Name</th>
                  <th>Owner</th>
                  <th>Platform</th>
                  <th>Regulation</th>
                  <th>Banner</th>
                  <th>Configured</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((s) => (
                  <tr key={s.id} style={{ cursor: "default" }}>
                    <td className="mono"><SiteLink domain={s.domain} /></td>
                    <td>{s.name || <span className="muted">—</span>}</td>
                    <td>
                      {s.ownerEmail ? (
                        <a
                          href={`/users/${s.ownerId}`}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                            e.preventDefault();
                            router.push(`/users/${s.ownerId}`);
                          }}
                        >
                          {s.ownerEmail}
                        </a>
                      ) : (
                        <span className="badge muted">no owner</span>
                      )}
                    </td>
                    <td>
                      <span className={`badge ${s.platform}`}>{s.rawPlatform || s.platform}</span>
                      {s.isLegacy ? (
                        <span className="badge internal" style={{ marginLeft: 6 }}>
                          {s.legacySource || "legacy"}
                        </span>
                      ) : null}
                    </td>
                    <td><RegulationBadge regulation={s.regulation} /></td>
                    <td>
                      {s.verified ? (
                        <span className="badge ok" title={s.verifiedAt ? `Verified ${fmtDate(s.verifiedAt)}` : undefined}>
                          live
                        </span>
                      ) : (
                        <span className="badge muted">not live</span>
                      )}
                    </td>
                    <td>
                      {s.hasCustomization
                        ? <span className="badge ok">yes</span>
                        : <span className="badge muted">no</span>}
                    </td>
                    <td className="muted">{fmtDate(s.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
        </>
      )}

      <div className="section-title">About these columns</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            <b>Banner</b> is <span className="mono">Site.verified</span> — the ConsentBit script was
            actually detected on the live domain. This is the &quot;has added a banner&quot; filter.
          </li>
          <li>
            <b>Configured</b> only means a <span className="mono">BannerCustomization</span> row exists.
            Webflow free registration creates one with default values at signup, so
            <b> configured does not imply installed</b> — the gap between the two counters above is
            where sites were set up but never went live.
          </li>
          <li>
            <b>Regulation</b> is derived from <span className="mono">banner_type</span> and
            <span className="mono"> region_mode</span> together, not from either alone — GDPR-only and
            GDPR+CCPA sites both store <span className="mono">banner_type=&apos;gdpr&apos;</span> and differ
            only in region mode. <b>GDPR + CCPA</b> means one configuration where the CDN serves GDPR to
            EU visitors and CCPA to US visitors. <b>IAB TCF</b> replaces the standard banner and skips
            region routing entirely.
          </li>
          <li>Owner is the organization&apos;s owner. A site whose organization has no owner shows as <b>no owner</b>.</li>
        </ul>
      </div>
    </>
  );
}

export default function SitesPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <SitesInner />
      </Suspense>
    </Shell>
  );
}
