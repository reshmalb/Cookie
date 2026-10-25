import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/dpa/notice → DPA / sub-processor change notices + how many customers would receive one.
export async function GET() {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-notice");
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/dpa/notice { action: test | create | send, ... }
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-notice", { method: "POST", body });
  return NextResponse.json(r.data, { status: r.status });
}
