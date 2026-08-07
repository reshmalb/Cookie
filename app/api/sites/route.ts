import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/sites → site-level list with the owning user. Read-only, so viewers
// may call it; the DELETE below stays admin-only.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/sites", {
    query: {
      search: searchParams.get("search")?.trim() || undefined,
      platform: searchParams.get("platform") || undefined,
      banner: searchParams.get("banner") || undefined,
      regulation: searchParams.get("regulation") || undefined,
      plan: searchParams.get("plan") || undefined,
      legacy: searchParams.get("legacy") || undefined,
      env: searchParams.get("env") || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      audience: searchParams.get("audience") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}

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
