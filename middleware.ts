import { NextRequest, NextResponse } from "next/server";

const SESSION_COOKIE = "cb_admin_session";

/**
 * Gate every page and API route behind the admin session cookie, except the
 * login page and the login API. We only check for the cookie's PRESENCE here
 * (Edge middleware has no env access to compare the secret); routes/pages
 * re-validate the value against ADMIN_SECRET server-side.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  const isPublic =
    pathname === "/login" ||
    pathname === "/api/login" ||
    pathname.startsWith("/_next") ||
    pathname === "/favicon.ico";

  if (isPublic) return NextResponse.next();

  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  if (hasSession) return NextResponse.next();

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
