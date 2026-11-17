import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/test-marks — the hand-managed test list plus the built-in domain lists.
export async function GET() {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = await workerFetch("/api/admin/dashboard/test-marks");
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/test-marks  { kind: 'email'|'domain'|'site', value, note? } — admin only.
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
  const r = await workerFetch("/api/admin/dashboard/test-marks", { method: "POST", body });
  return NextResponse.json(r.data, { status: r.status });
}

// DELETE /api/test-marks?kind=&value= — admin only.
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const r = await workerFetch("/api/admin/dashboard/test-marks", {
    method: "DELETE",
    query: {
      kind: req.nextUrl.searchParams.get("kind") || undefined,
      value: req.nextUrl.searchParams.get("value") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
