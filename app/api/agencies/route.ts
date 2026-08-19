import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/agencies → tagged agencies with their site rollups. Read-only, so
// viewers may call it.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/agencies", {
    query: {
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/agencies  { email | userId, name?, taggedAt?, notes? } → tag a user.
// Admin-only: the effective date decides which sites earn an agency discount.
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/agencies", { method: "POST", body });
  return NextResponse.json(r.data, { status: r.status });
}
