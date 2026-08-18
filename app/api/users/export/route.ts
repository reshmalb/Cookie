import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";
import { Column, toCsv, csvHeaders, dollars, day } from "@/lib/csv";
import { formatPeriod } from "@/lib/period";

export const runtime = "edge";

/**
 * CSV of the users table, honouring the same filters, with each account's
 * subscriptions spelled out rather than flattened to a set of badges.
 *
 * listUsers is bounded at 2,000 rows inside the Worker and takes no limit of its
 * own, so that number is repeated here only to notice when the export hit it.
 */
const WORKER_ROW_CAP = 2000;

/** One subscription belonging to one of the user's organisations. */
interface SubDetail {
  planId: string;
  status: string | null;
  interval: string | null;
  amountCents: number | null;
  /** Billing window. periodStart is absent on an older Worker deploy. */
  periodStart?: string | null;
  periodEnd: string | null;
}

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  orgCount: number;
  siteCount: number;
  platforms: string[];
  plans: string[];
  statuses: string[];
  regulations: string[];
  /** Per-subscription detail. Absent on an older Worker deploy. */
  subscriptions?: SubDetail[];
  isLegacy: number;
  internal: boolean;
}

/** "essential · active · yearly · 192.00 · Jan 15 – Jan 14, 2027" */
function describe(s: SubDetail): string {
  return [
    s.planId,
    s.status === "canceled" ? "cancelled" : s.status,
    s.interval,
    dollars(s.amountCents),
    // The whole billing window when both ends are known, so a mid-cycle account
    // can be read without opening it; just the end when Stripe gave us no start.
    formatPeriod(s.periodStart, s.periodEnd),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** What the account is actually paying, per month, across every subscription. */
function monthlyCents(subs: SubDetail[]): number | null {
  const live = subs.filter((s) => s.status === "active" || s.status === "trialing");
  if (!live.length) return null;
  return live.reduce(
    (sum, s) => sum + (s.amountCents ?? 0) / (s.interval === "yearly" ? 12 : 1),
    0
  );
}

const COLUMNS: Column<UserRow>[] = [
  ["Email", (u) => u.email],
  ["Name", (u) => u.name ?? ""],

  // Plan detail. Plans/statuses are the two flattened sets the table shows;
  // Subscriptions keeps each one's fields together, which is the only way to tell
  // a cancelled Growth from an active Basic on an account holding both.
  ["Plans", (u) => u.plans.join(" ")],
  ["Plan statuses", (u) => u.statuses.map((s) => (s === "canceled" ? "cancelled" : s)).join(" ")],
  ["Subscriptions", (u) => (u.subscriptions ?? []).map(describe).join("; ")],
  ["Subscription count", (u) => u.subscriptions?.length ?? ""],
  ["Monthly value", (u) => dollars(monthlyCents(u.subscriptions ?? []))],
  ["Paying", (u) => (u.plans.some((p) => p !== "free") ? "yes" : "")],

  ["Sites", (u) => u.siteCount],
  ["Organisations", (u) => u.orgCount],
  ["Platforms", (u) => u.platforms.join(" ")],
  ["Regulations", (u) => u.regulations.join(" ")],
  ["Legacy", (u) => (u.isLegacy === 1 ? "yes" : "")],
  ["Internal / test", (u) => (u.internal ? "yes" : "")],
  ["Signed up", (u) => day(u.createdAt)],
  ["Last updated", (u) => day(u.updatedAt)],
  ["User id", (u) => u.id],
];

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/users", {
    query: {
      platform: searchParams.get("platform") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      plan: searchParams.get("plan") || undefined,
      status: searchParams.get("status") || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      audience: searchParams.get("audience") || undefined,
      billing: searchParams.get("billing") || undefined,
      legacy: searchParams.get("legacy") || undefined,
      env: searchParams.get("env") || undefined,
    },
  });
  if (!r.ok) {
    return NextResponse.json(r.data ?? { error: "Export failed" }, { status: r.status });
  }

  const rows: UserRow[] = r.data?.users ?? [];
  const csv = toCsv(
    COLUMNS,
    rows,
    // The cap applies before the audience / platform / billing filters, which run
    // in JS afterwards, so a full page can also come back short. Saying it hit the
    // cap is still the honest signal that rows may be missing.
    rows.length >= WORKER_ROW_CAP
      ? `Truncated at ${WORKER_ROW_CAP} rows — narrow the filters to export the rest.`
      : undefined
  );

  return new NextResponse(csv, { status: 200, headers: csvHeaders("consentbit-users") });
}
