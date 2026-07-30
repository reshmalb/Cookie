import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/audit?actor=&action=&search=&limit= — the activity log, admin only.
export async function GET(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/audit", {
    query: {
      actor: searchParams.get("actor") || undefined,
      action: searchParams.get("action") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      limit: searchParams.get("limit") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
