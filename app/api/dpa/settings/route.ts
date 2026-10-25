import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET /api/dpa/settings → ConsentBit's details for the DPA + the saved signer.
export async function GET() {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-settings");
  return NextResponse.json(r.data, { status: r.status });
}

// PUT /api/dpa/settings { settings?: {...}, signer?: { name, title, signature } }
export async function PUT(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-settings", { method: "PUT", body });
  return NextResponse.json(r.data, { status: r.status });
}
