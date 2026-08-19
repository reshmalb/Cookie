/**
 * Shared shapes for the Agencies section.
 *
 * In their own module rather than exported from the page: a Next.js page file may
 * only export the default component and the framework's own config keys, so a
 * helper exported from one would fail the build.
 */

/** A user account tagged as an agency, with its site rollup. */
export interface AgencyRow {
  id: string;
  userId: string;
  name: string | null;
  email: string | null;
  /** Sites created on or after this instant count towards the agency. */
  taggedAt: string;
  taggedBy: string | null;
  /** Sites the account held at tagging, frozen then — see the worker. */
  baselineSiteCount: number;
  notes: string | null;
  status: string;
  removedAt: string | null;
  /** Derived live from Site.createdAt against taggedAt. */
  sitesAfter: number;
  sitesBefore: number;
  sitesTotal: number;
  payingSitesAfter: number;
}

/** One of the agency's sites, placed on one side of the effective date. */
export interface AgencySite {
  id: string;
  name: string | null;
  domain: string;
  platform: string;
  orgName: string | null;
  createdAt: string | null;
  verified: number;
  plan: string;
  planStatus: string | null;
  countsToward: boolean;
}

export interface AgencyDetail extends AgencyRow {
  sites: AgencySite[];
}

/**
 * "18 Aug 2026". Formatted in UTC because that is the timezone the effective date
 * is compared in — a tag stamped at midnight UTC must not read as the day before
 * for anyone west of Greenwich.
 */
export function fmtDay(s: string | null | undefined) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime())
    ? String(s)
    : d.toLocaleDateString("en-US", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
}
