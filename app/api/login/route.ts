import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth";
import { createSessionToken } from "@/lib/session";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

export async function POST(req: NextRequest) {
  let secret = "";
  try {
    const body = (await req.json()) as { secret?: unknown };
    secret = String(body?.secret ?? "");
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  if (!secret) {
    return NextResponse.json({ error: "Enter a key" }, { status: 400 });
  }

  // Login is validated by the BACKEND (worker → AdminDashboardCredential table).
  // The typed secret doubles as the credential for the call itself.
  const r = await workerFetch("/api/admin/dashboard/auth", {
    method: "POST",
    body: { secret },
    adminKey: secret,
  });

  const role = r.data?.role as "admin" | "viewer" | undefined;
  if (!r.ok || !role) {
    const status = r.status === 500 || r.status === 502 || r.status === 503 ? r.status : 401;
    return NextResponse.json(
      { error: status === 401 ? "Incorrect key" : r.data?.error || "Login unavailable" },
      { status }
    );
  }

  // The secret rides along in the (httpOnly, signed) session so every later call
  // can authenticate to the worker as this operator.
  const token = await createSessionToken(role, secret);
  const res = NextResponse.json({ ok: true, role });
  res.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 12, // 12 hours
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
