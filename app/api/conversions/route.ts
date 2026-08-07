import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/conversions → plan changes over a date range. Read-only: this section
// reports only what the billing webhook observed, and has no backfill.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/conversions", {
    query: {
      kind: searchParams.get("kind") || undefined,
      plan: searchParams.get("plan") || undefined,
      env: searchParams.get("env") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
