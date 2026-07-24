import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, getAdminSecret, secretMatches } from "@/lib/auth";

export const runtime = "edge";

export async function POST(req: NextRequest) {
  if (!getAdminSecret()) {
    return NextResponse.json(
      { error: "ADMIN_SECRET is not configured on the server." },
      { status: 500 }
    );
  }

  let secret = "";
  try {
    const body = (await req.json()) as { secret?: unknown };
    secret = String(body?.secret ?? "");
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  if (!secretMatches(secret)) {
    return NextResponse.json({ error: "Incorrect admin key" }, { status: 401 });
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, secret, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.nextUrl.protocol === "https:",
    path: "/",
    maxAge: 60 * 60 * 12, // 12 hours
  });
  return res;
}

export async function DELETE(req: NextRequest) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
