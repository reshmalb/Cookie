import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/dpa?status=&search= → DPA requests customers submitted from the web app.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/dpa-requests", {
    query: {
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
