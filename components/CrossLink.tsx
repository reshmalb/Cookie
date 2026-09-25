"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Human name for a path, for the "back to …" link. */
function labelFor(path: string) {
  if (path.startsWith("/users/")) return "this user";
  if (path.startsWith("/users")) return "Users";
  if (path.startsWith("/sites")) return "Domain Activated Sites";
  if (path.startsWith("/archived-sites")) return "Archived sites";
  if (path.startsWith("/usage")) return "Usage & limits";
  if (path.startsWith("/conversions")) return "Plan conversions";
  if (path.startsWith("/transactions")) return "Transactions";
  if (path.startsWith("/scans")) return "Cookie checker";
  if (path.startsWith("/notifications")) return "Notifications";
  return "where you were";
}

/**
 * "← Back to X", shown only when arrived via a cross-section jump.
 *
 * The origin travels in `?from=`, carrying its full query string, so going back
 * restores the filters and page you left rather than a bare list. Browser back
 * would do that too, but not after you have since changed a filter here — and it
 * gives no clue where "here" came from.
 */
export function BackLink() {
  const router = useRouter();
  const params = useSearchParams();
  const from = params.get("from");
  if (!from || !from.startsWith("/")) return null; // never follow an off-site value

  return (
    <a
      className="back-link"
      href={from}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        router.push(from);
      }}
    >
      ← Back to {labelFor(from)}
    </a>
  );
}

/**
 * Links between sections of the dashboard.
 *
 * Every list page already accepts `?search=`, and each one's search covers the
 * domain and the owner's email, so one query parameter is enough to point any
 * section at the same subject. That is deliberately reused rather than adding
 * per-section id routes: it needs no backend change, and the destination shows a
 * filtered list the operator can widen, instead of a dead end when the row has
 * moved or been archived.
 *
 * An <a> is rendered so middle-click and "open in new tab" keep working, with
 * the plain left-click driven by the router.
 */
function Jump({
  href,
  children,
  title,
}: {
  href: string;
  children: React.ReactNode;
  title?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  // Carry the origin — path AND query — so the destination can offer a way back
  // that restores the filters being looked at, not just the bare section. `from`
  // is stripped first so hopping A→B→C doesn't nest ever-longer round trips.
  const here = new URLSearchParams(params.toString());
  here.delete("from");
  const origin = pathname + (here.toString() ? `?${here}` : "");
  const target = `${href}${href.includes("?") ? "&" : "?"}from=${encodeURIComponent(origin)}`;

  return (
    <a
      href={target}
      title={title}
      onClick={(e) => {
        // Row handlers elsewhere select or expand; navigating must not also do that.
        e.stopPropagation();
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        router.push(target);
      }}
    >
      {children}
    </a>
  );
}

/** Show this domain in Domain Activated Sites. */
export function InSites({ domain, label }: { domain: string; label?: string }) {
  return (
    <Jump href={`/sites?search=${encodeURIComponent(domain)}`} title={`Show ${domain} in Domain Activated Sites`}>
      {label || "sites"}
    </Jump>
  );
}

/**
 * Show this domain's scan + pageview usage.
 *
 * With a siteId this goes straight to that site's full usage page — charts, daily
 * breakdown and 12-month history — which is what an operator following a jump for
 * one specific site actually wants. Without one it keeps the section's original
 * behaviour and lands on the filtered list, so callers that only know a domain (and
 * every existing call site) are unaffected.
 */
export function InUsage({ domain, siteId, label }: { domain: string; siteId?: string; label?: string }) {
  const href = siteId
    ? `/usage/${encodeURIComponent(siteId)}`
    : `/usage?search=${encodeURIComponent(domain)}`;
  return (
    <Jump href={href} title={`Show usage for ${domain}`}>
      {label || "usage"}
    </Jump>
  );
}

/** Show plan changes for this domain or account. */
export function InConversions({ term, label }: { term: string; label?: string }) {
  return (
    <Jump href={`/conversions?search=${encodeURIComponent(term)}`} title={`Show plan changes for ${term}`}>
      {label || "conversions"}
    </Jump>
  );
}

/**
 * Show the owner in Users. The users search matches any site the person owns by
 * domain, so a domain finds its owner without needing their id — which the row
 * being linked from does not always carry.
 */
export function InUsers({ term, label }: { term: string; label?: string }) {
  return (
    <Jump href={`/users?search=${encodeURIComponent(term)}`} title={`Show the owner of ${term} in Users`}>
      {label || "users"}
    </Jump>
  );
}

/** Show cookie-checker scans for this domain. */
export function InScans({ term, label }: { term: string; label?: string }) {
  return (
    <Jump href={`/scans?search=${encodeURIComponent(term)}`} title={`Show cookie-checker scans for ${term}`}>
      {label || "scans"}
    </Jump>
  );
}

/**
 * The set shown under a domain, as one small muted row. Kept together so every
 * section offers the same jumps in the same order.
 */
export function SiteJumps({
  domain,
  siteId,
  exclude = [],
}: {
  domain: string;
  /** When known, the usage jump goes to that site's full page instead of a list. */
  siteId?: string;
  exclude?: string[];
}) {
  const all = [
    { key: "users", el: <InUsers term={domain} /> },
    { key: "sites", el: <InSites domain={domain} /> },
    { key: "usage", el: <InUsage domain={domain} siteId={siteId} /> },
    { key: "conversions", el: <InConversions term={domain} /> },
    { key: "scans", el: <InScans term={domain} /> },
  ].filter((j) => !exclude.includes(j.key));

  return (
    <span className="site-jumps">
      {all.map((j, i) => (
        <span key={j.key}>
          {i > 0 && <span className="site-jumps-sep"> · </span>}
          {j.el}
        </span>
      ))}
    </span>
  );
}
