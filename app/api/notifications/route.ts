import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/notifications?type=&status=&search=&from=&to=&limit=&audience=
// Alerts raised by the backend — today, Stripe refunds and the subscriptions they
// cancelled. Read-only, so viewers may load it like any other activity surface.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { searchParams } = req.nextUrl;
  const r = await workerFetch("/api/admin/dashboard/notifications", {
    query: {
      type: searchParams.get("type") || undefined,
      status: searchParams.get("status") || undefined,
      search: searchParams.get("search")?.trim() || undefined,
      from: searchParams.get("from") || undefined,
      to: searchParams.get("to") || undefined,
      limit: searchParams.get("limit") || undefined,
      // external (default) = customers, internal = the Test tab, everyone = both.
      audience: searchParams.get("audience") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}

// PATCH /api/notifications  { ids?: string[], all?: boolean, read?: boolean }
// Marking an alert read is a shared read receipt, not a change to customer data,
// so viewers may do it too — the worker records who did it in the activity log.
export async function PATCH(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/notifications", {
    method: "PATCH",
    body,
  });
  return NextResponse.json(r.data, { status: r.status });
}
