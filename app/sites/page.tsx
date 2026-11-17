"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import { SiteJumps, BackLink } from "@/components/CrossLink";
import RegulationBadge from "@/components/RegulationBadge";
import MultiSelect from "@/components/MultiSelect";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import DateRange from "@/components/DateRange";
import EnvFilter from "@/components/EnvFilter";
import SiteEditModal from "@/components/SiteEditModal";
import SiteAltDomains from "@/components/SiteAltDomains";
import BannerSweepPanel from "@/components/BannerSweepPanel";
import { useRole } from "@/components/useRole";
import { formatPeriod } from "@/lib/period";

interface SiteRow {
  id: string;
  name: string | null;
  domain: string;
  /**
   * Hosts the site also runs on. `domain` is frozen at signup, so a site that
   * registered with its builder's staging URL keeps that here forever — the real
   * domain lands in customDomain once the worker confirms it with the platform.
   * Optional: an older Worker deploy does not send them.
   */
  customDomain?: string | null;
  stagingUrl?: string | null;
  customDomainSource?: string | null;
  customDomainDetectedAt?: string | null;
  /** Tier of the subscription currently governing this site; "free" when none. */
  plan: string;
  planStatus: string | null;
  /**
   * That subscription's billing window. Optional: an older Worker deploy does not
   * send them. Not the usage window — allowances run on the calendar month.
   */
  planPeriodStart?: string | null;
  planPeriodEnd?: string | null;
  platform: string;
  rawPlatform: string | null;
  verified: number;
  verifiedAt: string | null;
  /**
   * Post-cancellation script re-check. Only populated once the site's paid period
   * has lapsed, so null means "still paying, or never checked" — never "missing".
   */
  scriptStatus: "present" | "removed" | "unknown" | null;
  scriptCheckedAt: string | null;
  scriptRemovedAt: string | null;
  /**
   * The twice-monthly sweep over the whole list (BannerSweepPanel). Unlike the
   * fields above it covers every site, not only lapsed ones. `foundIn` is where
   * in the document the embed was — 'head' is where it belongs, 'body' still
   * works but is worth knowing about. Optional: an older Worker does not send them.
   */
  bannerSweepAt?: string | null;
  bannerSweepFoundIn?: "head" | "body" | null;
  /**
   * Worker-derived: serving now, and why not if not. Optional because the
   * dashboard and the Worker deploy separately — an older Worker does not send
   * them, and the helpers below fall back to `verified` + `scriptStatus`, which
   * it has always sent. Treating "absent" as false marked every site not live.
   */
  bannerLive?: boolean;
  bannerReason?: string | null;
  /** Set when an operator overrode the status by hand, rather than the probe. */
  bannerStatusOverride?: string | null;
  bannerReasonOverride?: string | null;
  bannerOverrideBy?: string | null;
  bannerOverrideAt?: string | null;
  /** Recorded cancellation date; the approx one is the period end instead. */
  cancelledAt?: string | null;
  cancelledAtApprox?: string | null;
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
  // Rows an operator moved out of this list; nothing was deleted.
  { v: "excluded", label: "Not using ConsentBit" },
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

// "all" is the URL default (setParam drops it) and the worker reads a missing
// audience as real customers only — test / team / temp-mail accounts are hidden
// unless asked for. They have their own page under "Test accounts".
const AUDIENCE_OPTIONS = [
  { v: "all", label: "Real customers only" },
  { v: "everyone", label: "Customers + test accounts" },
  { v: "internal", label: "Test accounts only" },
];

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}


/**
 * Why a banner isn't serving. Empty when it is — a reason on a live row would
 * only be noise.
 *
 * The worker derives the reason so this and any other view can't disagree; the
 * page only chooses the wording. "Script removed" beats a cancelled subscription
 * because it is the more specific fact: plenty of cancelled sites still have the
 * script sitting on the page, and those are a different conversation.
 */
const REASONS: Record<string, { label: string; cls: string; title: string }> = {
  "script-removed-after-cancel": {
    label: "script removed",
    cls: "badge st-canceled",
    title: "Subscription cancelled and the script has since been taken off the page",
  },
  "script-removed": {
    label: "script removed",
    cls: "badge st-past_due",
    title: "The script is no longer on the page, though the subscription has not lapsed",
  },
  "cancelled-never-installed": {
    label: "cancelled, never installed",
    cls: "badge st-canceled",
    title: "The subscription is cancelled and the script was never detected on the domain",
  },
  "script-not-added": {
    label: "script not added",
    cls: "badge muted",
    title: "Marked by an operator: the customer never added the script",
  },
  "other-tool": {
    label: "uses another tool",
    cls: "badge muted",
    title: "Marked by an operator: the customer uses a different consent tool",
  },
  "cancelled": {
    label: "cancelled",
    cls: "badge st-canceled",
    title: "Marked by an operator: subscription cancelled",
  },
  "other": {
    label: "other",
    cls: "badge muted",
    title: "Marked by an operator",
  },
  "never-installed": {
    label: "never installed",
    cls: "badge muted",
    title: "The script has never been detected on this domain",
  },
};

/**
 * Prefer what the Worker derived; compute the same thing locally when it didn't
 * send it. Both inputs — Site.verified and the post-cancellation script re-check
 * — are fields every version of the Worker returns, so the fallback is exact
 * rather than a guess.
 */
function isBannerLive(site: SiteRow) {
  if (typeof site.bannerLive === "boolean") return site.bannerLive;
  return site.verified === 1 && site.scriptStatus !== "removed";
}

function bannerReasonOf(site: SiteRow) {
  if (site.bannerReason !== undefined) return site.bannerReason;
  const cancelled = site.planStatus === "canceled" || site.planStatus === "unpaid";
  if (site.scriptStatus === "removed") {
    return cancelled ? "script-removed-after-cancel" : "script-removed";
  }
  if (site.verified !== 1) return cancelled ? "cancelled-never-installed" : "never-installed";
  return null;
}

/**
 * Where the Banner value came from: a person, or the automated probe. Without
 * this the two are indistinguishable, and an operator cannot tell whether a row
 * still needs checking or has already been settled by hand.
 */
function VerifiedBy({ site }: { site: SiteRow }) {
  if (site.bannerStatusOverride) {
    const who = site.bannerOverrideBy ? ` by ${site.bannerOverrideBy}` : "";
    const when = site.bannerOverrideAt ? ` on ${fmtDate(site.bannerOverrideAt)}` : "";
    return (
      <span className="badge internal" title={`Verified manually${who}${when}`}>
        manually
      </span>
    );
  }
  if (site.scriptCheckedAt) {
    // Where the sweep found the embed rides along in the tooltip: a banner loaded
    // from the body works, but it is the answer to "why is it slow to appear".
    const where = site.bannerSweepFoundIn
      ? site.bannerSweepFoundIn === "head"
        ? " — script found in <head>"
        : " — script found in the body, not <head>"
      : "";
    return (
      <span className="badge ok" title={`Checked automatically on ${fmtDate(site.scriptCheckedAt)}${where}`}>
        auto-checked
      </span>
    );
  }
  return <span className="muted">not checked</span>;
}

function BannerReason({ site }: { site: SiteRow }) {
  const reason = bannerReasonOf(site);
  if (isBannerLive(site) || !reason) return <span className="muted">—</span>;
  const r = REASONS[reason];
  if (!r) return <span className="badge muted">{reason}</span>;
  // The re-check date is the useful follow-up question, so it rides along.
  const when = site.scriptRemovedAt
    ? ` · gone since ${fmtDate(site.scriptRemovedAt)}`
    : site.scriptCheckedAt
      ? ` · checked ${fmtDate(site.scriptCheckedAt)}`
      : "";
  return <span className={r.cls} title={r.title + when}>{r.label}</span>;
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
  const audience = (params.get("audience") || "all").replace(/^external$/, "all");
  const env = params.get("env") || "all";
  const { role } = useRole();
  const canManage = role === "admin";
  const [editing, setEditing] = useState<SiteRow | null>(null);
  const [search, setSearch] = useState(params.get("search") || "");
  /** Site id whose on-demand check is in flight, and the last result to report. */
  const [checking, setChecking] = useState<string | null>(null);
  const [checkNote, setCheckNote] = useState<{ ok: boolean; text: string } | null>(null);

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

  /**
   * Re-check one site right now, without waiting for the scheduled sweep.
   *
   * The same probe and the same columns the sweep writes, so a site checked by
   * hand and one checked by the schedule are indistinguishable afterwards —
   * there is one answer per site, never two that disagree.
   */
  async function checkOne(site: SiteRow) {
    setChecking(site.id);
    setCheckNote(null);
    try {
      const res = await fetch(`/api/sites/${site.id}/check`, { method: "POST" });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error || "Check failed");
      const verdict =
        j.status === "present" ? "script found — live"
        : j.status === "removed" ? "no script on the page — not live"
        : "could not be reached, status left unchanged";
      setCheckNote({ ok: j.status !== "removed", text: `${site.domain}: ${verdict}` });
      refresh();
    } catch (e: any) {
      setCheckNote({ ok: false, text: `${site.domain}: ${e?.message || "check failed"}` });
    } finally {
      setChecking(null);
    }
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
    (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Domain Activated Sites</h1>
          <p>Every registered site, who owns it, and whether its banner is live.</p>
        </div>
        {/* Re-runs the same query server-side with a higher row cap, so it is a
            link rather than a dump of the rows the table happens to be holding,
            and carries the plan detail there is no room for in a badge. */}
        <a className="btn" href={"/api/sites/export?" + params.toString()} download>
          Export CSV
        </a>
      </div>

      {stats && (
        <div className="stat-strip">
          <Stat label="Total sites" value={stats.totalSites} />
          <Stat label="Banner live (verified)" value={stats.bannerLive} />
          <Stat label="Banner configured" value={stats.bannerConfigured} />
          <Stat label="Configured but not live" value={Math.max(stats.bannerConfigured - stats.bannerLive, 0)} />
        </div>
      )}

      {/* The re-check that keeps the Banner column honest. Above the filters
          because a run rewrites what every row below says, and `refresh` so the
          table reloads the moment one finishes rather than showing pre-sweep
          statuses until the operator notices. */}
      <BannerSweepPanel onFinished={refresh} />


      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Registered" />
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
        <EnvFilter value={env} onChange={(v) => setParam("env", v)} />
        <select className="select" value={legacy} onChange={(e) => setParam("legacy", e.target.value)}>
          {LEGACY_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={audience} onChange={(e) => setParam("audience", e.target.value)}>
          {AUDIENCE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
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

      {/* Outcome of a per-row Check. The Banner cell updates on its own via the
          refresh, but the verdict is worth stating: "not live" and "could not be
          reached" look identical in the table and mean very different things. */}
      {checkNote && (
        <div className={checkNote.ok ? "notice ok" : "notice warn"}>
          {checkNote.text}
          <button
            className="btn"
            style={{ padding: "1px 8px", fontSize: 12, marginLeft: 10 }}
            onClick={() => setCheckNote(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading sites…</div>
      ) : sites.length === 0 ? (
        <div className="card empty">
          No sites match these filters.
          <div style={{ marginTop: 10 }}><BackLink /></div>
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
                  <th>Current plan</th>
                  <th>Banner</th>
                  <th>Reason</th>
                  <th>Verified</th>
                  <th>Created</th>
                  {/* Always rendered. Hiding the whole column for viewers made a
                      missing Edit button ambiguous between "no permission" and
                      "stale page"; the buttons below say which. */}
                  <th style={{ width: 132 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((s) => (
                  <tr key={s.id} style={{ cursor: "default" }}>
                    <td className="mono">
                      <SiteLink domain={s.domain} />
                      <SiteAltDomains
                        domain={s.domain}
                        customDomain={s.customDomain}
                        stagingUrl={s.stagingUrl}
                        customDomainSource={s.customDomainSource}
                        customDomainDetectedAt={s.customDomainDetectedAt}
                      />
                      <SiteJumps domain={s.domain} siteId={s.id} exclude={["sites"]} />
                    </td>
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
                      {/* The billing window this site's subscription is in. Blank
                          on free sites and on migrated rows Stripe never gave a
                          period for, rather than a made-up range. */}
                      {formatPeriod(s.planPeriodStart, s.planPeriodEnd) && (
                        <div
                          className="muted"
                          style={{ fontSize: 12, marginTop: 3 }}
                          title="Billing period. Usage allowances reset on the 1st of the calendar month, not on this date."
                        >
                          {formatPeriod(s.planPeriodStart, s.planPeriodEnd)}
                        </div>
                      )}
                    </td>
                    <td>
                      {isBannerLive(s) ? (
                        <span className="badge ok" title={s.verifiedAt ? `Verified ${fmtDate(s.verifiedAt)}` : undefined}>
                          live
                        </span>
                      ) : (
                        <span className="badge muted">not live</span>
                      )}
                    </td>
                    <td><BannerReason site={s} /></td>
                    <td><VerifiedBy site={s} /></td>
                    <td className="muted">{fmtDate(s.createdAt)}</td>
                    <td>
                        <span className="chip-row">
                          {/* On-demand version of the scheduled sweep, for one
                              row. Admin-only for the same reason the sweep is:
                              it writes the banner status and makes an outbound
                              request to the customer's site. Not rendered at all
                              for viewers, matching the hidden sweep panel. */}
                          {canManage && (
                            <button
                              className="btn"
                              style={{ padding: "3px 9px", fontSize: 12 }}
                              disabled={checking !== null}
                              title="Fetch this site now and re-check whether the banner script is on it"
                              onClick={() => checkOne(s)}
                            >
                              {checking === s.id ? <span className="spinner" /> : "Check"}
                            </button>
                          )}
                          <button
                            className="btn"
                            style={{ padding: "3px 9px", fontSize: 12 }}
                            disabled={!canManage}
                            title={canManage ? "Edit this site" : "Admin role required"}
                            onClick={() => setEditing(s)}
                          >
                            Edit
                          </button>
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

      {editing && (
        <SiteEditModal
          site={editing}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); refresh(); }}
        />
      )}

      {/* Column explainers hidden — kept here so the wording is not lost if they are wanted back. */}
      {/*
      <div className="section-title">About these columns</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            <b>Banner</b> is <span className="mono">Site.verified</span> — the ConsentBit script was
            actually detected on the live domain. This is the &quot;has added a banner&quot; filter.
          </li>
          <li>
            <b>Script after cancel</b> is only asked once a site&apos;s paid period has actually
            lapsed — which is a different moment from when they pressed cancel, since they keep
            the banner until the period they paid for runs out. An empty cell means the question
            does not apply yet. <b>still on</b> means they stopped paying but the script is still
            being served; <b>removed</b> means it is gone. The check reads the custom domain if
            there is one, otherwise the platform domain, and recognises every generation of the
            embed including the old inline <span className="mono">api.consentbit.com</span> loader.
            A site that cannot be reached several times running also reads as removed.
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
      */}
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
