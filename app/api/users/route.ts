import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/users", {
    query: {
      platform: searchParams.get("platform") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      plan: searchParams.get("plan") || undefined,
      status: searchParams.get("status") || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      audience: searchParams.get("audience") || undefined,
      billing: searchParams.get("billing") || undefined,
      legacy: searchParams.get("legacy") || undefined,
      env: searchParams.get("env") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}

// DELETE /api/users?ids=id1,id2&confirm=DELETE
// Bulk cascade-delete — the same full cascade as the single-user delete, run per
// id by the worker, which also enforces the admin role.
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const ids = req.nextUrl.searchParams.get("ids") || undefined;
  const confirm = req.nextUrl.searchParams.get("confirm") || undefined;
  if (!ids) return NextResponse.json({ error: "Missing ids" }, { status: 400 });

  const r = await workerFetch("/api/admin/dashboard/users", {
    method: "DELETE",
    query: { ids, confirm },
  });
  return NextResponse.json(r.data, { status: r.status });
}
