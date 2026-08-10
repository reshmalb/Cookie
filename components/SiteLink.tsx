"use client";

/**
 * Absolute URL for a stored domain. Site.domain is normally a bare hostname, but
 * legacy and migrated rows sometimes already carry a scheme — so only prepend one
 * when it is missing. Returns null for anything unusable.
 */
export function siteHref(domain: string | null | undefined) {
  const d = (domain || "").trim();
  if (!d) return null;
  return /^https?:\/\//i.test(d) ? d : `https://${d}`;
}

/**
 * A site's domain, linked to the live site in a new tab.
 *
 * stopPropagation matters: several of these tables put the row itself on a click
 * handler (select-for-delete, expand), and opening the site must not also trigger
 * that. noreferrer is deliberate — these are customer sites, so the dashboard URL
 * should never leak to them as a Referer.
 */
export default function SiteLink({ domain }: { domain: string | null | undefined }) {
  const href = siteHref(domain);
  if (!href) return <span className="muted">—</span>;
  return (
    <a
      className="site-link"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      title={`Open ${domain} in a new tab`}
      onClick={(e) => e.stopPropagation()}
    >
      {domain} <span aria-hidden="true">↗</span>
    </a>
  );
}
