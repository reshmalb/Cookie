"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Shell from "@/components/Shell";

interface Stats {
  totalUsers: number;
  totalSites: number;
  usersByPlatform: { webflow: number; framer: number; webapp: number };
  sitesByPlatform: { webflow: number; framer: number; webapp: number };
}

export default function OverviewPage() {
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/stats")
      .then(async (r) => {
        const j = (await r.json()) as Stats & { error?: string };
        if (!r.ok) throw new Error(j.error || "Failed to load");
        return j as Stats;
      })
      .then(setStats)
      .catch((e) => setError(e.message));
  }, []);

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Overview</h1>
          <p>Live snapshot of the consent-webapp D1 database.</p>
        </div>
        <Link className="btn primary" href="/users">Manage users →</Link>
      </div>

      {error && <div className="notice err">{error}</div>}

      {!stats && !error && (
        <div className="loading-block"><span className="spinner" /> Loading stats…</div>
      )}

      {stats && (
        <>
          <div className="grid cols-4">
            <div className="card stat">
              <div className="label">Total users</div>
              <div className="value">{stats.totalUsers.toLocaleString()}</div>
            </div>
            <div className="card stat">
              <div className="label">Webflow users</div>
              <div className="value" style={{ color: "#8b97ff" }}>{stats.usersByPlatform.webflow}</div>
              <div className="sub">{stats.sitesByPlatform.webflow} sites</div>
            </div>
            <div className="card stat">
              <div className="label">Framer users</div>
              <div className="value" style={{ color: "#cd9cf7" }}>{stats.usersByPlatform.framer}</div>
              <div className="sub">{stats.sitesByPlatform.framer} sites</div>
            </div>
            <div className="card stat">
              <div className="label">Webapp users</div>
              <div className="value" style={{ color: "#5fd4e6" }}>{stats.usersByPlatform.webapp}</div>
              <div className="sub">{stats.sitesByPlatform.webapp} sites</div>
            </div>
          </div>

          <div className="spacer" />

          <div className="grid cols-2">
            <div className="card">
              <div className="section-title" style={{ marginTop: 0 }}>Total sites</div>
              <div className="value" style={{ fontSize: 28, fontWeight: 700 }}>{stats.totalSites.toLocaleString()}</div>
            </div>
            <div className="card">
              <div className="section-title" style={{ marginTop: 0 }}>Quick links</div>
              <div className="chip-row">
                <Link className="btn" href="/users?platform=webflow">Webflow users</Link>
                <Link className="btn" href="/users?platform=framer">Framer users</Link>
                <Link className="btn" href="/users?platform=webapp">Webapp users</Link>
              </div>
            </div>
          </div>
        </>
      )}
    </Shell>
  );
}
