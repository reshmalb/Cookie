import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken } from "./lib/session";

const SESSION_COOKIE = "cb_admin_session";

/**
 * Gate every page and API route behind a valid signed session, except the login
 * page and login API. The token is HMAC-verified here so tampered/expired cookies
 * are rejected before any page renders; individual routes still re-check role.
 */
export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Public surfaces: signing in, and the emailed-link flows (invitation and
  // password reset), which by definition are reached without a session. Their
  // credential is the single-use token in the URL, checked by the worker.
  const isPublic =
    pathname === "/login" ||
    pathname === "/api/login" ||
    pathname === "/forgot" ||
    pathname === "/api/forgot" ||
    pathname === "/accept-invite" ||
    pathname === "/reset-password" ||
    pathname === "/api/account-setup" ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico";

  if (isPublic) return NextResponse.next();

  const session = await verifySessionToken(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.searchParams.set("next", pathname);
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
