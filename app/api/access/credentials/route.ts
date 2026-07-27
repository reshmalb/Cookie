import { NextRequest, NextResponse } from "next/server";
import { getSession, SESSION_COOKIE } from "@/lib/auth";
import { createSessionToken } from "@/lib/session";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// GET → current login secrets per role (admin only).
export async function GET() {
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const r = await workerFetch("/api/admin/dashboard/credentials");
  return NextResponse.json(r.data, { status: r.status });
}

// POST { role, secret } → set / rotate that role's login secret (admin only).
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (session?.role !== "admin") {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const role = String(body?.role || "");
  const secret = String(body?.secret ?? "").trim();

  const r = await workerFetch("/api/admin/dashboard/credentials", {
    method: "POST",
    body: { role, secret },
  });

  const res = NextResponse.json(r.data, { status: r.status });

  // Rotating your own role's secret invalidates the credential this session
  // carries — re-issue the cookie with the new one so you aren't logged out
  // mid-action. (The old secret stops working for new logins immediately.)
  if (r.ok && role === session.role && secret) {
    const token = await createSessionToken(session.role, secret);
    res.cookies.set(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 60 * 60 * 12,
    });
  }

  return res;
}
