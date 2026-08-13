"use client";

import SiteLink from "@/components/SiteLink";

/**
 * The hosts a site runs on besides the one it was registered under.
 *
 * Site.domain is fixed at signup and never changes — it is UNIQUE NOT NULL and
 * the rest of the app keys off it. A customer who signed up with their builder's
 * staging URL (foo.webflow.io) and later attached a real domain therefore has a
 * `domain` that is not where their visitors actually are. The consent-manager
 * worker records the real one in customDomain once the platform has confirmed it
 * belongs to that site (services/domainResolver.js), and this shows it.
 *
 * Rendered under the domain cell rather than as its own column: it is empty for
 * most sites, and when it is not, it belongs next to the domain it qualifies.
 */

/** How customDomain came to be known. Anything platform-confirmed is trustworthy. */
const SOURCE_LABEL: Record<string, string> = {
  webflow_api: "confirmed via Webflow",
  framer_fid: "confirmed via Framer project id",
  migration: "imported from the old dashboard",
  manual: "entered by an operator",
};

export interface AltDomainProps {
  domain: string;
  customDomain?: string | null;
  stagingUrl?: string | null;
  customDomainSource?: string | null;
  customDomainDetectedAt?: string | null;
}

/** Same normalisation the worker uses, so "www.x.com" is not shown as a second host. */
function norm(v: string | null | undefined) {
  return (v || "")
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .split("/")[0];
}

export default function SiteAltDomains({
  domain,
  customDomain,
  stagingUrl,
  customDomainSource,
  customDomainDetectedAt,
}: AltDomainProps) {
  const registered = norm(domain);
  const custom = norm(customDomain);
  const staging = norm(stagingUrl);

  const rows: { label: string; host: string; title?: string }[] = [];
  if (custom && custom !== registered) {
    const src = customDomainSource ? SOURCE_LABEL[customDomainSource] || customDomainSource : null;
    rows.push({
      label: "live",
      host: custom,
      title: [src, customDomainDetectedAt ? `found ${customDomainDetectedAt}` : null]
        .filter(Boolean)
        .join(" · "),
    });
  }
  if (staging && staging !== registered && staging !== custom) {
    rows.push({ label: "staging", host: staging });
  }

  if (!rows.length) return null;

  return (
    <div style={{ marginTop: 2 }}>
      {rows.map((r) => (
        <div
          key={r.host}
          style={{ fontSize: 11, display: "flex", gap: 5, alignItems: "center" }}
          title={r.title}
        >
          <span className="muted" aria-hidden="true">
            ↳
          </span>
          <span className="badge muted" style={{ fontSize: 10 }}>
            {r.label}
          </span>
          <SiteLink domain={r.host} />
        </div>
      ))}
    </div>
  );
}
