import { NextRequest, NextResponse } from "next/server";
import { isAuthed, isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/offers — every offer for the Webflow app and the Framer plugin.
export async function GET() {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = await workerFetch("/api/admin/dashboard/offers");
  return NextResponse.json(r.data, { status: r.status });
}

// POST /api/offers  { id?, name, platforms[], headline, code, ctaLabel, linkUrl, bgColor,
//                     textColor, imageData, imageAlt, startsAt, endsAt, enabled }
// Creates an offer, or updates the one named by `id`. Admin only.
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
  const r = await workerFetch("/api/admin/dashboard/offers", { method: "POST", body });
  return NextResponse.json(r.data, { status: r.status });
}

// DELETE /api/offers?id= — admin only.
export async function DELETE(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const r = await workerFetch("/api/admin/dashboard/offers", {
    method: "DELETE",
    query: { id: req.nextUrl.searchParams.get("id") || undefined },
  });
  return NextResponse.json(r.data, { status: r.status });
}
