import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

/**
 * CSV of the cookie-checker activity, honouring the same filters as the table.
 *
 * The row cap is raised well above the screen's 200 so a download isn't silently
 * a subset of what the filter matched — the worker still bounds it at 10,000, and
 * a truncated export says so in its own trailing row rather than looking complete.
 */
const EXPORT_LIMIT = 10000;

type Cell = string | number | null | undefined;

const COLUMNS: Array<[string, (r: ScanRow) => Cell]> = [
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

/**
 * One CSV field. Everything is quoted rather than only the fields that need it —
 * cheaper to read than the alternative, and immune to a value that gains a comma
 * later. The leading apostrophe on =, +, - and @ is deliberate: these are strings
 * a stranger typed into a public form, and Excel executes them as formulas.
 */
function cell(value: Cell): string {
  const s = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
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
  const lines = [
    COLUMNS.map(([header]) => cell(header)).join(","),
    ...rows.map((row) => COLUMNS.map(([, read]) => cell(read(row))).join(",")),
  ];
  if (rows.length >= EXPORT_LIMIT) {
    lines.push(cell(`Truncated at ${EXPORT_LIMIT} rows — narrow the filters to export the rest.`));
  }

  // \r\n and the BOM are for Excel: without the BOM it mis-decodes non-ASCII
  // domains, which is exactly the kind of row you'd be exporting to look at.
  const csv = "﻿" + lines.join("\r\n") + "\r\n";
  const stamp = new Date().toISOString().slice(0, 10);

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="cookie-checker-scans-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
