"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useRole } from "./useRole";

export default function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { role, username } = useRole();

  const isActive = (href: string) =>
    href === "/" ? pathname === "/" : pathname.startsWith(href);

  async function logout() {
    await fetch("/api/login", { method: "DELETE" });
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

        <Link className={`nav-link ${isActive("/") ? "active" : ""}`} href="/">
          ▦ Overview
        </Link>
        <Link className={`nav-link ${isActive("/users") ? "active" : ""}`} href="/users">
          ◉ Users
        </Link>
        {role && (
          <Link className={`nav-link ${isActive("/access") ? "active" : ""}`} href="/access">
            {role === "admin" ? "⚿ Access & accounts" : "⚿ My access key"}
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
