import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";
import { Column, toCsv, csvHeaders, day } from "@/lib/csv";

export const runtime = "edge";

/**
 * CSV of the EOY Leads tab, honouring the same filters as the table. One row per person;
 * a person with both a monthly and a yearly code has both in the same row.
 */
const EXPORT_LIMIT = 5000;

interface CodeEntry { code: string | null; createdAt: string | null; codeMissing: boolean; redeemedAt?: string | null; subscriptionStatus?: string | null; redeemedPlan?: string | null; emailSentAt?: string | null; reminderSentAt?: string | null }
interface Lead {
  email: string;
  name: string | null;
  selectedPlan: string | null;
  billing: "monthly" | "yearly" | "both";
  monthly: CodeEntry | null;
  yearly: CodeEntry | null;
  firstAt: string | null;
  lastAt: string | null;
  testReason?: string | null;
}

const BILLING_LABEL: Record<string, string> = { monthly: "Monthly", yearly: "Yearly", both: "Monthly + Yearly" };
const REASON_LABEL: Record<string, string> = {
  internal: "team",
  "temp-mail": "temp mail",
  marked: "marked by hand",
  "test-name": "test name",
};
const cap = (s: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : "");

const COLUMNS: Column<Lead>[] = [
  ["Name", (r) => r.name],
  ["Email", (r) => r.email],
  ["Plan", (r) => cap(r.selectedPlan)],
  ["Billing", (r) => BILLING_LABEL[r.billing] ?? r.billing],
  ["Monthly code", (r) => r.monthly?.code ?? (r.monthly ? "(not created)" : "")],
  ["Monthly requested", (r) => day(r.monthly?.createdAt ?? null)],
  ["Yearly code", (r) => r.yearly?.code ?? (r.yearly ? "(not created)" : "")],
  ["Yearly requested", (r) => day(r.yearly?.createdAt ?? null)],
  ["Monthly mail sent", (r) => (r.monthly ? (r.monthly.emailSentAt ? day(r.monthly.emailSentAt) : "not recorded") : "")],
  ["Monthly redeemed", (r) => (r.monthly ? (r.monthly.redeemedAt ? "Yes " + day(r.monthly.redeemedAt) : "No") : "")],
  ["Monthly plan", (r) => r.monthly?.redeemedPlan ?? ""],
  ["Monthly subscription", (r) => r.monthly?.subscriptionStatus ?? ""],
  ["Yearly mail sent", (r) => (r.yearly ? (r.yearly.emailSentAt ? day(r.yearly.emailSentAt) : "not recorded") : "")],
  ["Yearly redeemed", (r) => (r.yearly ? (r.yearly.redeemedAt ? "Yes " + day(r.yearly.redeemedAt) : "No") : "")],
  ["Yearly plan", (r) => r.yearly?.redeemedPlan ?? ""],
  ["Yearly subscription", (r) => r.yearly?.subscriptionStatus ?? ""],
  ["Monthly reminder sent", (r) => ((v: string | null | undefined) => (!v ? "" : v.startsWith("skipped:") ? "skipped (" + v.slice(8) + ")" : day(v)))(r.monthly?.reminderSentAt)],
  ["Yearly reminder sent", (r) => ((v: string | null | undefined) => (!v ? "" : v.startsWith("skipped:") ? "skipped (" + v.slice(8) + ")" : day(v)))(r.yearly?.reminderSentAt)],
  ["First requested", (r) => day(r.firstAt)],
  ["Last requested", (r) => day(r.lastAt)],
  ["Account type", (r) => (r.testReason ? `Test / internal (${REASON_LABEL[r.testReason] ?? r.testReason})` : "Real customer")],
];

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/eoy-leads", {
    query: {
      billing: searchParams.get("billing") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      show: searchParams.get("show") || undefined,
      redeemed: searchParams.get("redeemed") || undefined,
      limit: String(EXPORT_LIMIT),
    },
  });
  if (!r.ok) {
    return NextResponse.json(r.data ?? { error: "Export failed" }, { status: r.status });
  }

  const rows: Lead[] = r.data?.leads ?? [];
  const csv = toCsv(
    COLUMNS,
    rows,
    r.data?.truncated ? `Truncated at ${EXPORT_LIMIT} rows — narrow the filters to export the rest.` : undefined
  );
  return new NextResponse(csv, { status: 200, headers: csvHeaders("eoy-leads") });
}
