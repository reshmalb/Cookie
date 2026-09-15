import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/banner-sweep → progress of the scheduled banner re-check, polled by the
// panel on the Sites page. Admin-only: the panel is hidden from viewers entirely.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const r = await workerFetch("/api/admin/dashboard/banner-sweep", {
    query: { history: req.nextUrl.searchParams.get("history") || undefined },
  });
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/banner-sweep  { action: 'start' | 'drain' | 'cancel' }
//
// Admin-only: a run writes the banner status of every site and fetches every
// customer origin on the list, which is not something a viewer should be able to
// set off. The Worker enforces the same rule; this is the earlier of the two.
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    /* no body — the Worker defaults to 'start' */
  }
  const r = await workerFetch("/api/admin/dashboard/banner-sweep", {
    method: "POST",
    body,
  });
  return NextResponse.json(r.data, { status: r.status });
}
