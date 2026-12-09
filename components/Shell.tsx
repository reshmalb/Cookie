"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRole, clearRoleCache } from "./useRole";
import { invalidateCache, useCachedFetch } from "./useCachedFetch";
import ThemeToggle from "./ThemeToggle";

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role, username } = useRole();

  // Unread alert count for the sidebar badge. limit=1 because only the stats
  // block is used — the rows come back on the notifications page itself. Cached
  // like every other list, so navigating between pages doesn't refetch it.
  const { data: notif } = useCachedFetch<{ stats?: { unread: number } }>(
    role ? "/api/notifications?status=unread&limit=1" : ""
  );
  const unread = notif?.stats?.unread ?? 0;

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
    // Everything cached in this tab belongs to the operator who just signed out.
    clearRoleCache();
    invalidateCache("/api/");
    router.replace("/login");
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="dot" />
          <div>
            <b>ConsentBit</b>
            <span>Admin · consent-webapp</span>
          </div>
        </div>

        {/* Overview hidden from the nav. The route itself still exists and still
            resolves, so any bookmark or "/" redirect keeps working — only the link
            is gone. Restore by uncommenting.
        <Link className={`nav-link ${isActive("/") ? "active" : ""}`} href="/">
          ▦ Overview
        </Link>
        */}
        <Link className={`nav-link ${isActive("/users") ? "active" : ""}`} href="/users">
          ◉ Users
        </Link>
        <Link className={`nav-link ${isActive("/agencies") ? "active" : ""}`} href="/agencies">
          ◈ Agencies
        </Link>
        <Link className={`nav-link ${isActive("/sites") ? "active" : ""}`} href="/sites">
          ⬡ Domain Activated Sites
        </Link>
        <Link className={`nav-link ${isActive("/usage") ? "active" : ""}`} href="/usage">
          ◔ Usage &amp; limits
        </Link>
        <Link className={`nav-link ${isActive("/scans") ? "active" : ""}`} href="/scans">
          ⌕ Cookie Checker List
        </Link>
        <Link className={`nav-link ${isActive("/notifications") ? "active" : ""}`} href="/notifications">
          ⚑ Notifications
          {unread > 0 && <span className="nav-count">{unread > 99 ? "99+" : unread}</span>}
        </Link>

        {/* Moved to the end of the content sections — both are occasional lookups
            rather than daily ones. They stay above the role-gated admin links below,
            which belong with the account controls in the footer. */}
        <Link className={`nav-link ${isActive("/archived-sites") ? "active" : ""}`} href="/archived-sites">
          ⌸ Archived sites
        </Link>
        <Link className={`nav-link ${isActive("/conversions") ? "active" : ""}`} href="/conversions">
          ⇄ Plan conversions
        </Link>
        <Link className={`nav-link ${isActive("/transactions") ? "active" : ""}`} href="/transactions">
          ⟲ Transactions
        </Link>
        {/* End-of-Year sale: who asked for a discount code (monthly / yearly), with export. */}
        <Link className={`nav-link ${isActive("/eoy-leads") ? "active" : ""}`} href="/eoy-leads">
          ❄ EOY Leads
        </Link>
        <Link className={`nav-link ${isActive("/dpa") ? "active" : ""}`} href="/dpa">
          ✎ DPA requests
        </Link>
        {/* Our own team / temp-mail / dummy accounts — hidden from the lists above. */}
        <Link className={`nav-link ${isActive("/test-accounts") ? "active" : ""}`} href="/test-accounts">
          ⚗ Test accounts
        </Link>
        {/* Offer bar shown in the Webflow app and the Framer plugin. */}
        <Link className={`nav-link ${isActive("/offers") ? "active" : ""}`} href="/offers">
          ✦ Plugin offers
        </Link>
        {role === "admin" && (
          <Link className={`nav-link ${isActive("/activity") ? "active" : ""}`} href="/activity">
            ☰ Activity log
          </Link>
        )}
        {role && (
          <Link className={`nav-link ${isActive("/access") ? "active" : ""}`} href="/access">
            {role === "admin" ? "⚿ Access & accounts" : "⚿ My password"}
          </Link>
        )}

        <div className="sidebar-foot">
          {role && (
            <div style={{ padding: "8px 12px" }}>
              {username && (
                <div className="mono" style={{ fontSize: 12, marginBottom: 6 }}>{username}</div>
              )}
              <span className={`badge ${role === "admin" ? "ok" : "muted"}`}>
                {role === "admin" ? "admin" : "viewer (read-only)"}
              </span>
            </div>
          )}
          <ThemeToggle />
          <button
            className="nav-link"
            onClick={logout}
            style={{ width: "100%", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
          >
            ⏻ Log out
          </button>
        </div>
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
