import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";
import { Column, toCsv, csvHeaders } from "@/lib/csv";

export const runtime = "edge";

/**
 * CSV of the cookie-checker activity, honouring the same filters as the table.
 *
 * The row cap is raised well above the screen's 200 so a download isn't silently
 * a subset of what the filter matched — the worker still bounds it at 10,000, and
 * a truncated export says so in its own trailing row rather than looking complete.
 */
const EXPORT_LIMIT = 10000;

const COLUMNS: Column<ScanRow>[] = [
  ["Submitted at", (r) => r.submittedAt],
  ["URL submitted", (r) => r.submittedUrl],
  ["Domain", (r) => r.siteUrl],
  ["Environment", (r) => r.envType],
  // Which staging, not just that it is staging — so the CSV can be sorted into
  // "Webflow customers still on webflow.io" without re-deriving it in a spreadsheet.
  ["Staging type", (r) => r.stagingKind ?? ""],
  ["Country", (r) => r.country],
  ["Grade", (r) => r.grade],
  ["Cookies", (r) => r.totalCookies],
  // Every address that claimed the domain, not just the latest — the whole point
  // of the export is to be able to work the list.
  ["Claimed by", (r) => (r.claimEmails?.length ? r.claimEmails.join(" ") : "")],
  ["Claim count", (r) => r.claimCount ?? 0],
  ["Report emailed at", (r) => r.emailedAt],
  ["Referer", (r) => r.referer],
  ["Last scan date", (r) => r.scanDate],
  ["Scan event id", (r) => r.id],
];

interface ScanRow {
  id: string;
  submittedUrl: string;
  siteUrl: string | null;
  submittedAt: string | null;
  country: string | null;
  referer: string | null;
  scanDate: string | null;
  emailedAt: string | null;
  grade: string | null;
  totalCookies: number | null;
  claimCount: number;
  claimedBy: string | null;
  claimEmails?: string[];
  envType?: string;
  stagingKind?: string | null;
}

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/scans", {
    query: {
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      claimed: searchParams.get("claimed") || undefined,
      env: searchParams.get("env") || undefined,
      limit: String(EXPORT_LIMIT),
    },
  });
  if (!r.ok) {
    return NextResponse.json(r.data ?? { error: "Export failed" }, { status: r.status });
  }

  const rows: ScanRow[] = r.data?.events ?? [];
  const csv = toCsv(
    COLUMNS,
    rows,
    rows.length >= EXPORT_LIMIT
      ? `Truncated at ${EXPORT_LIMIT} rows — narrow the filters to export the rest.`
      : undefined
  );

  return new NextResponse(csv, { status: 200, headers: csvHeaders("cookie-checker-scans") });
}
