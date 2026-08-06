import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// Public cookie-checker activity. Read-only — the scanner's database is never
// written from the dashboard, and viewers may read it like any other activity.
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
      limit: searchParams.get("limit") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
