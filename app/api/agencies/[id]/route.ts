import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

// GET /api/agencies/<id> → one agency, with every site it owns marked as
// counting towards the agency or predating it.
export async function GET(_req: NextRequest, ctx: Ctx) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const r = await workerFetch("/api/admin/dashboard/agencies", { query: { id } });
  return NextResponse.json(r.data, { status: r.status });
}

// PATCH /api/agencies/<id>  { name?, taggedAt?, notes?, status? }
// Moving taggedAt re-splits the sites, which is why it is admin-only.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/agencies", {
    method: "PATCH",
    query: { id },
    body,
  });
  return NextResponse.json(r.data, { status: r.status });
}

// DELETE /api/agencies/<id> → closes the relationship. A soft close: the row
// stays, so a discount given while it ran still has its explanation.
export async function DELETE(_req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const r = await workerFetch("/api/admin/dashboard/agencies", {
    method: "DELETE",
    query: { id },
  });
  return NextResponse.json(r.data, { status: r.status });
}
