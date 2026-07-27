import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_req: NextRequest, ctx: Ctx) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const r = await workerFetch("/api/admin/dashboard/user", { query: { id } });
  return NextResponse.json(r.data, { status: r.status });
}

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
  const r = await workerFetch("/api/admin/dashboard/user", {
    method: "PATCH",
    query: { id },
    body,
  });
  return NextResponse.json(r.data, { status: r.status });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const confirm = req.nextUrl.searchParams.get("confirm") || undefined;
  const r = await workerFetch("/api/admin/dashboard/user", {
    method: "DELETE",
    query: { id, confirm },
  });
  return NextResponse.json(r.data, { status: r.status });
}
