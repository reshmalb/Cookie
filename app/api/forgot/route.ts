import { NextRequest, NextResponse } from "next/server";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

/**
 * Public (no session): forgot-password. The worker answers identically whether or
 * not the address has an account, so this endpoint can't be used to discover who
 * has access.
 */
export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const r = await workerFetch("/api/admin/dashboard/account-recover", {
    method: "POST",
    body: { email: body?.email },
    adminKey: "public",
  });
  return NextResponse.json(r.data, { status: r.status });
}
