import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// DELETE /api/sites?ids=id1,id2  → deletes the named sites + their child rows.
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const ids = req.nextUrl.searchParams.get("ids") || undefined;
  if (!ids) {
    return NextResponse.json({ error: "Missing ids" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/site", {
    method: "DELETE",
    query: { ids },
  });
  return NextResponse.json(r.data, { status: r.status });
}
