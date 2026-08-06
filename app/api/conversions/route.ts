import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/conversions → plan changes over a date range. Read-only for viewers;
// ?backfill=1 writes the derivable historical rows, so it needs admin.
export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const backfill = searchParams.get("backfill") === "1";

  if (backfill ? !(await isAdmin()) : !(await isAuthed())) {
    return NextResponse.json(
      { error: backfill ? "Forbidden — admin role required" : "Unauthorized" },
      { status: backfill ? 403 : 401 }
    );
  }

  const r = await workerFetch("/api/admin/dashboard/conversions", {
    query: {
      kind: searchParams.get("kind") || undefined,
      plan: searchParams.get("plan") || undefined,
      source: searchParams.get("source") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      backfill: backfill ? "1" : undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
