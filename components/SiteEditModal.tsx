"use client";

import { useState } from "react";
import SiteLink from "./SiteLink";
import { formatPeriod } from "@/lib/period";

/**
 * Fixed reasons, so the Reason column is groupable and filterable rather than a
 * field of free text that never matches itself twice. Values are the stored
 * strings; the worker keys its exclusion rule off the first two.
 */
export const OVERRIDE_REASONS = [
  { v: "script-not-added", label: "Script not added" },
  { v: "other-tool", label: "Added another consent tool" },
  { v: "cancelled", label: "Subscription cancelled" },
  { v: "other", label: "Other" },
];

/** The reasons that take a site out of the Domain Activated Sites list. */
export const MOVES_OUT = ["script-not-added", "other-tool"];

/** Tiers, matching SITE_PLAN_IDS in the Worker's queries.js. */
export const SITE_PLANS = ["free", "basic", "essential", "growth"];

export interface EditableSite {
  id: string;
  /** Nullable: the sites list allows an unnamed site, the detail page does not. */
  name: string | null;
  domain: string;
  customDomain?: string | null;
  stagingUrl?: string | null;
  platform: string;
  rawPlatform?: string | null;
  /**
   * Tier of the subscription governing this site — not a Site column, which is
   * why it saves through its own path. Optional: an older Worker deploy does not
   * send it on the user detail page, and the dropdown then starts on free.
   */
  plan?: string | null;
  planStatus?: string | null;
  /** That subscription's billing window, shown read-only beside the dropdown. */
  planPeriodStart?: string | null;
  planPeriodEnd?: string | null;
  bannerType: string | null;
  regionMode: string | null;
  verified: number;
  /** Operator override of the banner status; null = follow the automated probe. */
  bannerStatusOverride?: string | null;
  bannerReasonOverride?: string | null;
  bannerOverrideBy?: string | null;
  scriptStatus?: string | null;
  scriptCheckedAt?: string | null;
}

/**
 * Edits a site's own columns. Subscriptions, licence keys, apiKey and
 * cdnScriptId are deliberately absent: the first two are Stripe's state and the
 * last two are what the installed embed resolves itself by.
 */
export default function SiteEditModal({
  site,
  onClose,
  onSaved,
}: {
  site: EditableSite;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  // Sent back unchanged: read-only in the dialog, but omitting them from the
  // PATCH would clear columns the form no longer shows.
  const name = site.name || "";
  const domain = site.domain || "";
  const [customDomain, setCustomDomain] = useState(site.customDomain || "");
  const [stagingUrl, setStagingUrl] = useState(site.stagingUrl || "");
  // Platform and regulation are no longer editable here, but are still sent back
  // unchanged so a save cannot null columns the dialog no longer shows.
  const platform = (site.rawPlatform || site.platform || "webapp").toLowerCase();
  const bannerType = (site.bannerType || "gdpr").toLowerCase();
  const regionMode = (site.regionMode || "gdpr").toLowerCase();
  const [verified, setVerified] = useState(Boolean(site.verified));
  const currentPlan = (site.plan || "free").toLowerCase();
  const [plan, setPlan] = useState(currentPlan);
  const planChanged = plan !== currentPlan;
  const [statusOverride, setStatusOverride] = useState(site.bannerStatusOverride || "");
  const [reasonOverride, setReasonOverride] = useState(site.bannerReasonOverride || "");
  const movesOut = statusOverride === "not-live" && MOVES_OUT.includes(reasonOverride);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  /**
   * Archive-and-remove. Separate from save() because it deletes the live rows —
   * the domain is echoed back as confirmation, which the Worker checks, so a
   * mis-click cannot remove a site.
   */
  async function archive() {
    setSaving(true);
    setError("");
    try {
      const qs = new URLSearchParams({ confirm: site.domain, reason: reasonOverride });
      const res = await fetch(`/api/sites/${site.id}/archive?${qs}`, { method: "POST" });
      const j = (await res.json()) as { archivedConsents?: number; error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Archive failed");
      onSaved(
        `Archived ${site.domain}${j.archivedConsents ? ` with ${j.archivedConsents} consent record${j.archivedConsents === 1 ? "" : "s"}` : ""}.`
      );
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/sites/${site.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          domain,
          customDomain,
          stagingUrl,
          platform,
          banner_type: bannerType,
          region_mode: regionMode,
          verified: verified ? 1 : 0,
          // "" clears the override and hands the row back to the automated probe.
          bannerStatusOverride: statusOverride,
          bannerReasonOverride: statusOverride ? reasonOverride : "",
          // Sent only when actually changed: the plan writes to a Subscription
          // row, so an unrelated save must not touch billing at all.
          ...(planChanged ? { plan } : {}),
        }),
      });
      const j = (await res.json()) as { error?: string; plan?: { message?: string } };
      if (!res.ok || j.error) throw new Error(j.error || "Save failed");
      // The Worker decides which subscription row a plan change lands on, so its
      // account of what happened is the one worth showing.
      onSaved(
        `Saved ${domain.trim() || site.domain}.` +
          (j.plan?.message ? ` ${j.plan.message}` : "")
      );
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <div className="overlay" onClick={() => !saving && onClose()}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "85vh", overflowY: "auto" }}
      >
        <h3>Edit site</h3>
        <p className="muted mono" style={{ marginTop: 0 }}>{site.id}</p>

        {error && <div className="notice err">{error}</div>}

        {/* Name and domain are read-only here. The domain is the CDN's
            authorisation key — editing it takes the banner offline on the old
            host the instant it saves — and the name is set by the platform. */}
        <div className="kv" style={{ marginBottom: 14 }}>
          <div className="k">Name</div>
          <div>{site.name || <span className="muted">—</span>}</div>
          <div className="k">Domain</div>
          <div className="mono"><SiteLink domain={site.domain} /></div>
        </div>

        <label className="field">
          <span className="lbl">Custom domain (optional)</span>
          <input className="input" value={customDomain} onChange={(e) => setCustomDomain(e.target.value)} />
        </label>

        <label className="field">
          <span className="lbl">Staging URL (optional)</span>
          <input className="input" value={stagingUrl} onChange={(e) => setStagingUrl(e.target.value)} />
        </label>

        <label className="field" style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          <span className="lbl" style={{ margin: 0 }}>Verified</span>
        </label>

        <div className="section-title" style={{ marginTop: 4 }}>Plan</div>

        <label className="field">
          <span className="lbl">
            Tier of the subscription governing this site
            {site.planStatus && site.planStatus !== "active" && (
              <span className={`badge st-${site.planStatus}`} style={{ marginLeft: 8 }}>
                {site.planStatus === "canceled" ? "cancelled" : site.planStatus}
              </span>
            )}
          </span>
          <select className="select" value={plan} onChange={(e) => setPlan(e.target.value)}>
            {(SITE_PLANS.includes(currentPlan) ? SITE_PLANS : [currentPlan, ...SITE_PLANS]).map(
              (p) => <option key={p} value={p}>{p}</option>
            )}
          </select>
        </label>

        {/* Read-only: the period comes from Stripe with the subscription, and is
            here because "which plan" and "until when" are usually the same
            question. Absent on free sites and on migrated rows without one. */}
        {formatPeriod(site.planPeriodStart, site.planPeriodEnd) && (
          <div className="kv" style={{ marginBottom: 12 }}>
            <div className="k">Plan period</div>
            <div>
              {formatPeriod(site.planPeriodStart, site.planPeriodEnd)}
              <div className="muted" style={{ fontSize: 12 }}>
                Billing window. Usage allowances reset on the 1st of the calendar month,
                not on this date.
              </div>
            </div>
          </div>
        )}

        {/* Only worth saying once they have actually moved it — the two things an
            operator cannot see from here are which row it lands on and whether
            Stripe will overwrite it. The save confirms which of them happened. */}
        {planChanged && (
          <div className="notice warn">
            Changing the plan writes to the subscription governing <b>{site.domain}</b>, not to the
            site. If that subscription also covers other sites in the same organisation, this site
            gets its own plan instead and the others keep theirs. On a Stripe-backed subscription
            this is a local override — the next webhook for it restores Stripe&apos;s value, so use
            it to correct a drifted or legacy record, not to change what a customer is billed.
          </div>
        )}

        <div className="section-title" style={{ marginTop: 4 }}>Banner status</div>

        {/* What the automated probe last found, shown for context. The override
            below wins over it, so seeing both is the point — otherwise it looks
            as though the check simply didn't run. */}
        <div className="kv" style={{ marginBottom: 12 }}>
          <div className="k">Last check</div>
          <div className="muted">
            {site.scriptStatus
              ? `${site.scriptStatus}${site.scriptCheckedAt ? ` · ${new Date(site.scriptCheckedAt).toLocaleString()}` : ""}`
              : "never checked"}
          </div>
        </div>

        <label className="field">
          <span className="lbl">Override — leave on “Follow the check” to use the probe</span>
          <select
            className="select"
            value={statusOverride}
            onChange={(e) => setStatusOverride(e.target.value)}
          >
            <option value="">Follow the check</option>
            <option value="live">Force: live</option>
            <option value="not-live">Force: not live</option>
          </select>
        </label>

        {/* Only "not live" needs explaining. A reason on a site being forced live
            would go in the Reason column, which is blank for live rows anyway. */}
        {statusOverride === "not-live" && (
          <>
            <label className="field">
              <span className="lbl">Reason (shown in the Reason column)</span>
              <select
                className="select"
                value={reasonOverride}
                onChange={(e) => setReasonOverride(e.target.value)}
              >
                <option value="">Choose a reason…</option>
                {OVERRIDE_REASONS.map((r) => (
                  <option key={r.v} value={r.v}>{r.label}</option>
                ))}
              </select>
            </label>

            {/* The two "not using ConsentBit" reasons take the site out of the
                Domain Activated list entirely — worth saying before Save, since
                the row disappears from the view they are looking at. */}
            {MOVES_OUT.includes(reasonOverride) && (
              <div className="notice err">
                <b>{site.domain}</b> and all its data will be moved to the archive and removed
                from the live tables — it will vanish from Sites, Usage and the owner&apos;s
                detail page. Its consent records are copied to the archive first, so nothing is
                lost, but the live rows do not come back.
              </div>
            )}
          </>
        )}

        {site.bannerOverrideBy && (
          <div className="notice warn">
            Currently overridden by <b>{site.bannerOverrideBy}</b>. An override wins over the
            automated check until it is set back to “Follow the check”.
          </div>
        )}

        <div className="chip-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
          {/* Moving a site out of the list is the consequential action here, so
              it gets its own wording and danger styling rather than hiding behind
              a generic Save. */}
          <button
            className={movesOut ? "btn danger" : "btn primary"}
            onClick={movesOut ? archive : save}
            disabled={saving || (statusOverride === "not-live" && !reasonOverride)}
          >
            {saving
              ? <span className="spinner" />
              : movesOut ? "Confirm and remove" : "Save site"}
          </button>
        </div>
      </div>
    </div>
  );
}
