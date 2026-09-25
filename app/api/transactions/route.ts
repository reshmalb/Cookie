import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/transactions → refunds, scheduled cancellations and ended
// subscriptions. Read-only, so open to viewers like every other list.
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
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
