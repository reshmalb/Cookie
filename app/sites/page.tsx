"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import RegulationBadge from "@/components/RegulationBadge";
import MultiSelect from "@/components/MultiSelect";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import DateRange from "@/components/DateRange";

interface SiteRow {
  id: string;
  name: string | null;
  domain: string;
  /** Tier of the subscription currently governing this site; "free" when none. */
  plan: string;
  planStatus: string | null;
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

/**
 * The tier of the subscription governing each site. Multi-select, so "Essential
 * + Growth" is one list. Nothing ticked means every plan.
 */
const PLAN_OPTIONS = [
  { v: "free", label: "Free" },
  { v: "basic", label: "Basic" },
  { v: "essential", label: "Essential" },
  { v: "growth", label: "Growth" },
];

/**
 * Site.isLegacy — carried over from the old Webflow/Framer system rather than
 * registered in the current app. Separate from the audience filter, which is
 * about our own internal / test accounts.
 */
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

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}


function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value.toLocaleString()}</div>
    </div>
  );
}

function SitesInner() {
  const router = useRouter();
  const params = useSearchParams();

  const platform = params.get("platform") || "all";
  const banner = params.get("banner") || "all";
  const regulation = params.get("regulation") || "all";
  const plans = (params.get("plan") || "").split(",").filter(Boolean);
  const legacy = params.get("legacy") || "all";
  // Registration-date window. Empty means all time, which is the default.
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const audience = params.get("audience") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } = useCachedFetch<{
    sites?: SiteRow[];
    stats?: Stats;
  }>("/api/sites?" + params.toString());

  const sites = data?.sites ?? [];
  const stats = data?.stats ?? null;
  const paged = usePaged(sites);

  // Built from the loaded rows, so suggesting costs no extra request. There is no
  // per-site page, so picking one runs the search narrowed to that exact domain.
  const suggestions: Suggestion[] = useMemo(
    () =>
      sites.map((s) => ({
        id: s.id,
        primary: s.domain,
        secondary: s.orgName || s.ownerEmail || undefined,
        badge: s.plan,
        badgeClass: `badge plan-${s.plan}`,
        haystack: [s.domain, s.name, s.orgName, s.ownerEmail, s.id],
      })),
    [sites]
  );

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/sites?" + qs.toString());
  }

  /** Both dates move in one navigation, so no fetch sees a half-applied range. */
  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom); else qs.delete("from");
    if (nextTo) qs.set("to", nextTo); else qs.delete("to");
    router.push("/sites?" + qs.toString());
  }

  const activeFilters =
    (platform !== "all" ? 1 : 0) + (banner !== "all" ? 1 : 0) + (audience !== "all" ? 1 : 0) +
    (regulation !== "all" ? 1 : 0) + (plans.length ? 1 : 0) + (legacy !== "all" ? 1 : 0) +
    (from || to ? 1 : 0) +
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
        <div className="stat-strip">
          <Stat label="Total sites" value={stats.totalSites} />
          <Stat label="Banner live (verified)" value={stats.bannerLive} />
          <Stat label="Banner configured" value={stats.bannerConfigured} />
          <Stat label="Configured but not live" value={Math.max(stats.bannerConfigured - stats.bannerLive, 0)} />
        </div>
      )}

      {/* Registered-between range, above the rest of the filters. */}
      <DateRange from={from} to={to} onChange={setRange} allowClear label="Registered" />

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
        <MultiSelect
          options={PLAN_OPTIONS}
          value={plans}
          onChange={(next) => setParam("plan", next.join(","))}
          allLabel="All plans"
          noun="plans"
        />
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
                  <th>Current plan</th>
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
                      <span className={`badge plan-${s.plan}`}>{s.plan}</span>
                      {/* Status only earns a second badge when it isn't a plain
                          paid-and-running subscription. */}
                      {s.planStatus && s.planStatus !== "active" && s.plan !== "free" ? (
                        <span className={`badge st-${s.planStatus}`} style={{ marginLeft: 6 }}>
                          {s.planStatus === "canceled" ? "cancelled" : s.planStatus}
                        </span>
                      ) : null}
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
          <li>
            <b>Current plan</b> is the tier of the subscription governing this site: one pinned to
            it by <span className="mono">Subscription.siteId</span> wins, otherwise its
            organization&apos;s, preferring a live subscription over a cancelled one. A site with no
            subscription at all shows as <b>free</b>. The second badge appears only when the status
            is something other than active — trialing, past due or cancelled.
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
