import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";
import { Column, toCsv, csvHeaders, day } from "@/lib/csv";

export const runtime = "edge";

/**
 * CSV of the Transactions section, honouring the same filters as the table.
 * The worker caps a request at 2,000 rows; a truncated export says so in its own
 * trailing row rather than looking complete.
 */
const EXPORT_LIMIT = 2000;

interface TxRow {
  kind: string;
  status: string;
  occurredAt: string | null;
  dateSource: string | null;
  endsAt: string | null;
  siteName: string | null;
  domain: string | null;
  siteInferred: boolean;
  accountDeleted: boolean;
  email: string | null;
  stripeSubscriptionId: string | null;
  stripeCustomerId: string | null;
  stripeChargeId: string | null;
  stripeRefundId: string | null;
  plan: string | null;
  interval: string | null;
  amountCents: number | null;
  currency: string | null;
  reason: string | null;
  refunded: boolean;
  stripeInvoiceId?: string | null;
  attempts?: number | null;
  blocked?: boolean;
  subscriptionStatusNow?: string | null;
  emails?: { total: number; autoReminders: number[]; manual: number; lastAt: string | null };
}

const COLUMNS: Column<TxRow>[] = [
  ["Date", (r) => day(r.occurredAt)],
  // Which timestamp the date is — only "requested"/"refunded" are exact.
  ["Date source", (r) => r.dateSource],
  ["Type", (r) => r.kind],
  ["Status", (r) => r.status],
  ["Site name", (r) => r.siteName],
  ["Domain", (r) => r.domain],
  ["Site inferred from account", (r) => (r.siteInferred ? "yes" : "")],
  ["Account deleted", (r) => (r.accountDeleted ? "yes" : "")],
  ["Email", (r) => r.email],
  ["Subscription ID", (r) => r.stripeSubscriptionId],
  ["Customer ID", (r) => r.stripeCustomerId],
  ["Plan", (r) => r.plan],
  ["Interval", (r) => r.interval],
  // Cancelling: when service stops. Failed payment: Stripe's next retry.
  ["Service ends / next retry", (r) => day(r.endsAt)],
  ["Refunded", (r) => (r.refunded ? "yes" : "")],
  ["Reason", (r) => r.reason],
  ["Invoice ID", (r) => r.stripeInvoiceId],
  ["Payment attempts", (r) => r.attempts],
  ["Blocked", (r) => (r.blocked ? "yes" : "")],
  ["Subscription status now", (r) => r.subscriptionStatusNow],
  ["Emails sent", (r) => r.emails?.total ?? ""],
  ["Auto reminders", (r) => (r.emails?.autoReminders?.length ? r.emails.autoReminders.map((n) => `#${n}`).join(" ") : "")],
  ["Manual emails", (r) => r.emails?.manual ?? ""],
  ["Last email", (r) => day(r.emails?.lastAt ?? null)],
  ["Charge ID", (r) => r.stripeChargeId],
  ["Refund ID", (r) => r.stripeRefundId],
];

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/transactions", {
    query: {
      kind: searchParams.get("kind") || undefined,
      env: searchParams.get("env") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      limit: String(EXPORT_LIMIT),
    },
  });
  if (!r.ok) {
    return NextResponse.json(r.data ?? { error: "Export failed" }, { status: r.status });
  }

  const rows: TxRow[] = r.data?.transactions ?? [];
  const csv = toCsv(
    COLUMNS,
    rows,
    rows.length >= EXPORT_LIMIT
      ? `Truncated at ${EXPORT_LIMIT} rows — narrow the filters to export the rest.`
      : undefined
  );
  return new NextResponse(csv, { status: 200, headers: csvHeaders("transactions") });
}
