import { NextRequest, NextResponse } from "next/server";
import { getSession, SESSION_COOKIE } from "@/lib/auth";
import { createSessionToken } from "@/lib/session";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

/**
 * Dashboard login accounts. Role rules are enforced by the worker (which is the
 * only thing that can see the credential table); this layer just proxies and
 * keeps the session cookie in step when you rotate your own key.
 *
 *   GET    → admin: all accounts; viewer: just itself. Never includes keys.
 *   POST   { action: 'create', username, secret }           admin only
 *          { action: 'rename', username, newUsername }      admin only
 *          { action: 'change-key', currentSecret, secret }  own account only
 *   DELETE ?username=                                       admin only, viewers only
 */

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const r = await workerFetch("/api/admin/dashboard/accounts");
  return NextResponse.json(r.data, { status: r.status });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }

  const action = String(body?.action || "change-key");
  const secret = String(body?.secret ?? "").trim();

  const r = await workerFetch("/api/admin/dashboard/accounts", {
    method: "POST",
    body: {
      action,
      username: body?.username,
      newUsername: body?.newUsername,
      currentSecret: body?.currentSecret,
      secret,
    },
  });

  const res = NextResponse.json(r.data, { status: r.status });

  // Either action can invalidate the credentials this session carries — rotating
  // your own key, or renaming your own account. Re-issue the cookie so you aren't
  // logged out mid-action.
  if (r.ok) {
    let nextUsername = session.username;
    let nextKey: string | null = null;

    if (action === "change-key" && secret) {
      nextKey = secret;
    } else if (action === "rename" && r.data?.previousUsername === session.username) {
      nextUsername = String(r.data.username);
    }

    if (nextKey || nextUsername !== session.username) {
      const token = await createSessionToken(
        session.role,
        nextUsername,
        nextKey || session.key
      );
      res.cookies.set(SESSION_COOKIE, token, {
        httpOnly: true,
        sameSite: "lax",
        secure: req.nextUrl.protocol === "https:",
        path: "/",
        maxAge: 60 * 60 * 12,
      });
    }
  }

  return res;
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const username = req.nextUrl.searchParams.get("username") || undefined;
  if (!username) return NextResponse.json({ error: "Missing username" }, { status: 400 });

  const r = await workerFetch("/api/admin/dashboard/accounts", {
    method: "DELETE",
    query: { username },
  });
  return NextResponse.json(r.data, { status: r.status });
}
