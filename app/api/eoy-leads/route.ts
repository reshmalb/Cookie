import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/eoy-leads → everyone who submitted the End-of-Year discount-code form,
// one row per person. Read-only, so open to viewers like every other list.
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
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
