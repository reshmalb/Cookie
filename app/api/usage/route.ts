import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/usage → per-site scan + pageview usage for a month. Read-only, so
// viewers may call it.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/usage", {
    query: {
      search: searchParams.get("search")?.trim() || undefined,
      platform: searchParams.get("platform") || undefined,
      plan: searchParams.get("plan") || undefined,
      legacy: searchParams.get("legacy") || undefined,
      audience: searchParams.get("audience") || undefined,
      state: searchParams.get("state") || undefined,
      env: searchParams.get("env") || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
