import { NextRequest, NextResponse } from "next/server";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

/**
 * Public (no session): the emailed-link surface for accepting an invitation or
 * completing a password reset. The single-use token in the URL is the only
 * credential, so these calls pass it through to the worker as-is.
 *
 *   GET  ?token=…          → { username, purpose } while the link is valid
 *   POST { token, secret } → sets the password
 */

export async function GET(req: NextRequest) {
  const token = req.nextUrl.searchParams.get("token") || "";
  if (!token) return NextResponse.json({ error: "Missing token" }, { status: 400 });

  const r = await workerFetch("/api/admin/dashboard/account-setup", {
    query: { token },
    adminKey: "public",
  });
  return NextResponse.json(r.data, { status: r.status });
}

export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const r = await workerFetch("/api/admin/dashboard/account-setup", {
    method: "POST",
    body: { token: body?.token, secret: body?.secret },
    adminKey: "public",
  });
  return NextResponse.json(r.data, { status: r.status });
}
