import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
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
      year: searchParams.get("year") || undefined,
      month: searchParams.get("month") || undefined,
      audience: searchParams.get("audience") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
