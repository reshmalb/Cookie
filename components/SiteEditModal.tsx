"use client";

import { useState } from "react";

export interface EditableSite {
  id: string;
  name: string;
  domain: string;
  customDomain?: string | null;
  stagingUrl?: string | null;
  platform: string;
  rawPlatform?: string | null;
  bannerType: string | null;
  regionMode: string | null;
  verified: number;
}

const PLATFORMS = ["webflow", "framer", "webapp"];

/**
 * A handful of rows carry a platform string outside the three buckets. Keeping it
 * in the list means opening the dialog and pressing Save can't silently rewrite it
 * to whichever option happened to render first.
 */
function platformOptions(current: string) {
  return PLATFORMS.includes(current) ? PLATFORMS : [current, ...PLATFORMS];
}
const BANNER_TYPES = [
  { v: "gdpr", label: "GDPR" },
  { v: "ccpa", label: "CCPA" },
  { v: "iab", label: "IAB TCF" },
];
const REGION_MODES = [
  { v: "gdpr", label: "GDPR — shown everywhere" },
  { v: "ccpa", label: "CCPA — US visitors only" },
  { v: "both", label: "Both — routed by visitor region" },
];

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
  const [name, setName] = useState(site.name || "");
  const [domain, setDomain] = useState(site.domain || "");
  const [customDomain, setCustomDomain] = useState(site.customDomain || "");
  const [stagingUrl, setStagingUrl] = useState(site.stagingUrl || "");
  const [platform, setPlatform] = useState((site.rawPlatform || site.platform || "webapp").toLowerCase());
  const [bannerType, setBannerType] = useState((site.bannerType || "gdpr").toLowerCase());
  const [regionMode, setRegionMode] = useState((site.regionMode || "gdpr").toLowerCase());
  const [verified, setVerified] = useState(Boolean(site.verified));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const domainChanged = domain.trim().toLowerCase() !== (site.domain || "").toLowerCase();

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
        }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Save failed");
      onSaved(`Saved ${domain.trim() || site.domain}.`);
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

        <label className="field">
          <span className="lbl">Name</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </label>

        <label className="field">
          <span className="lbl">Domain</span>
          <input className="input" value={domain} onChange={(e) => setDomain(e.target.value)} />
        </label>

        {/* The CDN authorises each request by comparing the calling page's host
            against this column, so an edit here takes the banner offline on the
            old host the moment it saves. */}
        {domainChanged && (
          <div className="notice warn">
            Changing the domain immediately stops the banner loading on <b>{site.domain}</b> —
            the CDN refuses any page whose host does not match. Only change this if the site
            genuinely moved.
          </div>
        )}

        <label className="field">
          <span className="lbl">Custom domain (optional)</span>
          <input className="input" value={customDomain} onChange={(e) => setCustomDomain(e.target.value)} />
        </label>

        <label className="field">
          <span className="lbl">Staging URL (optional)</span>
          <input className="input" value={stagingUrl} onChange={(e) => setStagingUrl(e.target.value)} />
        </label>

        <label className="field">
          <span className="lbl">Platform</span>
          <select className="select" value={platform} onChange={(e) => setPlatform(e.target.value)}>
            {platformOptions((site.rawPlatform || site.platform || "webapp").toLowerCase())
              .map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Banner type</span>
          <select className="select" value={bannerType} onChange={(e) => setBannerType(e.target.value)}>
            {BANNER_TYPES.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Region mode</span>
          <select className="select" value={regionMode} onChange={(e) => setRegionMode(e.target.value)}>
            {REGION_MODES.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
          </select>
        </label>

        <label className="field" style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <input type="checkbox" checked={verified} onChange={(e) => setVerified(e.target.checked)} />
          <span className="lbl" style={{ margin: 0 }}>Verified</span>
        </label>

        <div className="chip-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving || !name.trim() || !domain.trim()}>
            {saving ? <span className="spinner" /> : "Save site"}
          </button>
        </div>
      </div>
    </div>
  );
}
