import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";
import { Column, toCsv, csvHeaders, dollars, day } from "@/lib/csv";
import { formatPeriod } from "@/lib/period";

export const runtime = "edge";

/**
 * CSV of the sites table, honouring the same filters, plus the billing detail of
 * the subscription governing each site — the columns the page has room to show as
 * one badge.
 *
 * Raised above the table's own cap so a download is not silently a subset of what
 * the filter matched; the worker bounds listSites at 2,000, and a truncated export
 * says so in its own trailing row rather than looking complete.
 */
const EXPORT_LIMIT = 2000;

interface SiteRow {
  id: string;
  name: string | null;
  domain: string;
  customDomain?: string | null;
  stagingUrl?: string | null;
  customDomainSource?: string | null;
  plan: string;
  planStatus: string | null;
  /** Subscription behind that tier — absent on an older Worker deploy. */
  subscriptionId?: string | null;
  subscriptionSiteId?: string | null;
  stripeSubscriptionId?: string | null;
  planInterval?: string | null;
  planAmountCents?: number | null;
  planPeriodStart?: string | null;
  planPeriodEnd?: string | null;
  planCancelAtPeriodEnd?: number | null;
  cancelledAt?: string | null;
  cancelledAtApprox?: string | null;
  platform: string;
  verified: number;
  verifiedAt: string | null;
  bannerLive?: boolean;
  bannerReason?: string | null;
  bannerStatusOverride?: string | null;
  bannerReasonOverride?: string | null;
  bannerOverrideBy?: string | null;
  scriptStatus?: string | null;
  scriptCheckedAt?: string | null;
  bannerSweepAt?: string | null;
  bannerSweepFoundIn?: string | null;
  regulation: string;
  isLegacy: number;
  legacySource: string | null;
  orgName: string | null;
  organizationId: string | null;
  ownerEmail: string | null;
  hasCustomization: boolean;
  internal: boolean;
  createdAt: string | null;
}

/**
 * The same derivation the table uses. Kept here rather than trusting bannerLive
 * alone because an older Worker deploy does not send it, and treating "absent" as
 * false would mark every row not live.
 */
function bannerLive(s: SiteRow): boolean {
  if (typeof s.bannerLive === "boolean") return s.bannerLive;
  if (s.bannerStatusOverride) return s.bannerStatusOverride === "live";
  return s.scriptStatus === "present" || (s.verified === 1 && s.scriptStatus !== "removed");
}

const COLUMNS: Column<SiteRow>[] = [
  ["Domain", (s) => s.domain],
  ["Custom domain", (s) => s.customDomain ?? ""],
  ["Staging URL", (s) => s.stagingUrl ?? ""],
  ["Site name", (s) => s.name ?? ""],
  ["Owner email", (s) => s.ownerEmail ?? ""],
  ["Organisation", (s) => s.orgName ?? ""],
  ["Platform", (s) => s.platform],

  // Plan detail — the point of the export. Scope says which row the tier came
  // from: a subscription pinned to this site, or the organisation's, which its
  // other sites share.
  ["Plan", (s) => s.plan],
  ["Plan status", (s) => (s.planStatus === "canceled" ? "cancelled" : s.planStatus ?? "")],
  ["Plan scope", (s) => (!s.subscriptionId ? "" : s.subscriptionSiteId ? "site" : "organisation")],
  ["Billing interval", (s) => s.planInterval ?? ""],
  ["Amount", (s) => dollars(s.planAmountCents)],
  // The billing window, both ends, plus it spelled out the way the dashboard
  // shows it — a spreadsheet can sort on the dates and read the label.
  ["Period starts", (s) => day(s.planPeriodStart)],
  ["Period ends", (s) => day(s.planPeriodEnd)],
  ["Plan period", (s) => formatPeriod(s.planPeriodStart, s.planPeriodEnd)],
  ["Cancels at period end", (s) => (s.planCancelAtPeriodEnd ? "yes" : "")],
  // Two separate facts: the recorded cancellation, and — for rows cancelled
  // before Stripe tracked it — the day service actually stopped.
  ["Cancelled on", (s) => day(s.cancelledAt)],
  ["Cancelled on (approx)", (s) => day(s.cancelledAtApprox)],
  ["Stripe subscription", (s) => s.stripeSubscriptionId ?? ""],
  ["Subscription id", (s) => s.subscriptionId ?? ""],

  ["Banner", (s) => (bannerLive(s) ? "live" : "not live")],
  ["Banner reason", (s) => s.bannerReason ?? ""],
  ["Status overridden by", (s) => s.bannerOverrideBy ?? ""],
  ["Verified", (s) => (s.verified === 1 ? "yes" : "no")],
  ["Verified on", (s) => day(s.verifiedAt)],
  ["Last script check", (s) => s.scriptStatus ?? ""],
  ["Last script check on", (s) => day(s.scriptCheckedAt)],
  ["Last sweep on", (s) => day(s.bannerSweepAt)],
  ["Embed found in", (s) => s.bannerSweepFoundIn ?? ""],
  ["Regulation", (s) => s.regulation],
  ["Banner configured", (s) => (s.hasCustomization ? "yes" : "no")],
  ["Legacy", (s) => (s.isLegacy === 1 ? s.legacySource || "yes" : "")],
  ["Internal / test", (s) => (s.internal ? "yes" : "")],
  ["Registered on", (s) => day(s.createdAt)],
  ["Site id", (s) => s.id],
  ["Organisation id", (s) => s.organizationId ?? ""],
];

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/sites", {
    query: {
      search: searchParams.get("search")?.trim() || undefined,
      platform: searchParams.get("platform") || undefined,
      banner: searchParams.get("banner") || undefined,
      regulation: searchParams.get("regulation") || undefined,
      plan: searchParams.get("plan") || undefined,
      legacy: searchParams.get("legacy") || undefined,
      env: searchParams.get("env") || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      audience: searchParams.get("audience") || undefined,
      limit: String(EXPORT_LIMIT),
    },
  });
  if (!r.ok) {
    return NextResponse.json(r.data ?? { error: "Export failed" }, { status: r.status });
  }

  const rows: SiteRow[] = r.data?.sites ?? [];
  const csv = toCsv(
    COLUMNS,
    rows,
    rows.length >= EXPORT_LIMIT
      ? `Truncated at ${EXPORT_LIMIT} rows — narrow the filters to export the rest.`
      : undefined
  );

  return new NextResponse(csv, { status: 200, headers: csvHeaders("consentbit-sites") });
}
