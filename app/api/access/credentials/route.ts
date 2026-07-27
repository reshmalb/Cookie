import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET → current login secrets per role (admin only).
export async function GET() {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const r = await workerFetch("/api/admin/dashboard/credentials");
  return NextResponse.json(r.data, { status: r.status });
}

// POST { role, secret } → set / rotate that role's login secret (admin only).
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/credentials", {
    method: "POST",
    body: { role: body?.role, secret: body?.secret },
  });
  return NextResponse.json(r.data, { status: r.status });
}
