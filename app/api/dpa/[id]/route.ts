import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/dpa/<id> → the request, the requester's account (orgs, sites, plans)
// and the PDFs published so far.
export async function GET(_req: NextRequest, ctx: Ctx) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const r = await workerFetch("/api/admin/dashboard/dpa-request", { query: { id } });
  return NextResponse.json(r.data, { status: r.status });
}

// PATCH /api/dpa/<id> { companyName?, ..., customerRole?, status?, siteIds?, adminNotes? }
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-request", { method: "PATCH", query: { id }, body });
  return NextResponse.json(r.data, { status: r.status });
}
