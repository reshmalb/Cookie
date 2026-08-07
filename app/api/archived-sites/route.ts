import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/archived-sites → sites removed from the live tables. Read-only; with
// the live rows gone this listing is the only remaining record of them.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/archived-sites", {
    query: { search: searchParams.get("search")?.trim() || undefined },
  });
  return NextResponse.json(r.data, { status: r.status });
}
