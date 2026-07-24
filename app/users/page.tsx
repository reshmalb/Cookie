"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";

type Platform = "all" | "webflow" | "framer" | "webapp";

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  createdAt: string | null;
  orgCount: number;
  siteCount: number;
  platforms: ("webflow" | "framer" | "webapp")[];
  plans: string[];
  statuses: string[];
  internal?: boolean;
}

const PLATFORM_OPTIONS: { v: Platform; label: string }[] = [
  { v: "all", label: "All platforms" },
  { v: "webflow", label: "Webflow" },
  { v: "framer", label: "Framer" },
  { v: "webapp", label: "Webapp" },
];

const PLAN_OPTIONS = [
  { v: "all", label: "All plans" },
  { v: "free", label: "Free" },
  { v: "basic", label: "Basic" },
  { v: "essential", label: "Essential" },
  { v: "growth", label: "Growth" },
];

const STATUS_OPTIONS = [
  { v: "all", label: "All statuses" },
  { v: "trialing", label: "Trialing" },
  { v: "active", label: "Active" },
  { v: "canceled", label: "Cancelled" },
  { v: "pending", label: "Pending" },
];

const AUDIENCE_OPTIONS = [
  { v: "all", label: "Everyone" },
  { v: "external", label: "Exclude internal / test" },
  { v: "internal", label: "Only internal / test" },
];

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}

function PlatformBadges({ platforms }: { platforms: string[] }) {
  if (!platforms.length) return <span className="badge muted">no sites</span>;
  return (
    <span className="chip-row">
      {platforms.map((p) => (
        <span key={p} className={`badge ${p}`}>{p}</span>
      ))}
    </span>
  );
}

function PlanBadges({ plans }: { plans?: string[] }) {
  if (!plans || !plans.length) return <span className="badge muted">—</span>;
  return (
    <span className="chip-row">
      {plans.map((p) => (
        <span key={p} className={`badge plan-${p}`}>{p}</span>
      ))}
    </span>
  );
}

function StatusBadges({ statuses }: { statuses?: string[] }) {
  if (!statuses || !statuses.length) return <span className="badge muted">—</span>;
  return (
    <span className="chip-row">
      {statuses.map((s) => (
        <span key={s} className={`badge st-${s}`}>{s === "canceled" ? "cancelled" : s}</span>
      ))}
    </span>
  );
}

function UsersInner() {
  const router = useRouter();
  const params = useSearchParams();

  const platform = (params.get("platform") as Platform) || "all";
  const plan = params.get("plan") || "all";
  const status = params.get("status") || "all";
  const year = params.get("year") || "";
  const month = params.get("month") || "";
  const audience = params.get("audience") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Build year options: 2023 → current year.
  const currentYear = new Date().getFullYear();
  const years: string[] = [];
  for (let y = currentYear; y >= 2023; y--) years.push(String(y));

  const load = useCallback(async (qs: URLSearchParams) => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/users?" + qs.toString());
      const j = (await res.json()) as { users?: UserRow[]; error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to load");
      setUsers(j.users || []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(new URLSearchParams(params.toString()));
  }, [params, load]);

  // Push a new URL with one filter changed (which re-triggers the effect above).
  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/users?" + qs.toString());
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setParam("search", search);
  }

  function clearAll() {
    setSearch("");
    router.push("/users");
  }

  const activeFilterCount =
    (platform !== "all" ? 1 : 0) +
    (plan !== "all" ? 1 : 0) +
    (status !== "all" ? 1 : 0) +
    (audience !== "all" ? 1 : 0) +
    (year ? 1 : 0) +
    (month ? 1 : 0) +
    (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p>Browse, edit and delete users across Webflow, Framer and Webapp.</p>
        </div>
      </div>

      {/* Filter bar */}
      <div className="filter-bar">
        <select className="select" value={platform} onChange={(e) => setParam("platform", e.target.value)}>
          {PLATFORM_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={plan} onChange={(e) => setParam("plan", e.target.value)}>
          {PLAN_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={status} onChange={(e) => setParam("status", e.target.value)}>
          {STATUS_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={year} onChange={(e) => setParam("year", e.target.value)}>
          <option value="">All years</option>
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <select className="select" value={month} onChange={(e) => setParam("month", e.target.value)}>
          <option value="">All months</option>
          {MONTHS.map((m, i) => <option key={m} value={String(i + 1)}>{m}</option>)}
        </select>
        <select className="select" value={audience} onChange={(e) => setParam("audience", e.target.value)}>
          {AUDIENCE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>

        <form onSubmit={submitSearch} style={{ display: "flex", gap: 8, flex: 1, minWidth: 220 }}>
          <input
            className="input"
            placeholder="Search email, name, domain or ID…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilterCount > 0 && (
          <button className="btn" onClick={clearAll}>Clear ({activeFilterCount})</button>
        )}
      </div>

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading users…</div>
      ) : users.length === 0 ? (
        <div className="card empty">No users match these filters.</div>
      ) : (
        <>
          <p className="muted" style={{ margin: "4px 0 10px" }}>{users.length} user{users.length === 1 ? "" : "s"}</p>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Name</th>
                  <th>Platform</th>
                  <th>Plan</th>
                  <th>Status</th>
                  <th>Sites</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} onClick={() => router.push(`/users/${u.id}`)}>
                    <td>
                      <Link href={`/users/${u.id}`}>{u.email}</Link>
                      {u.internal && <span className="badge internal" style={{ marginLeft: 6 }}>internal</span>}
                    </td>
                    <td>{u.name || <span className="muted">—</span>}</td>
                    <td><PlatformBadges platforms={u.platforms} /></td>
                    <td><PlanBadges plans={u.plans} /></td>
                    <td><StatusBadges statuses={u.statuses} /></td>
                    <td>{u.siteCount}</td>
                    <td className="muted">{fmtDate(u.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

export default function UsersPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <UsersInner />
      </Suspense>
    </Shell>
  );
}
