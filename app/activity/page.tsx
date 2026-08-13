"use client";

import { useState } from "react";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";

interface Entry {
  id: string;
  actor: string;
  actorRole: string | null;
  action: string;
  target: string | null;
  detail: any;
  outcome: string;
  ip: string | null;
  userAgent: string | null;
  createdAt: string | null;
}

const ACTION_GROUPS = [
  { v: "all", label: "All activity" },
  { v: "login", label: "Sign-ins" },
  { v: "account.", label: "Account management" },
  { v: "user.", label: "User changes" },
  { v: "site.", label: "Site deletions" },
  { v: "banner_sweep.", label: "Banner checks" },
];

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

/** Human phrasing for the action slugs the worker writes. */
const LABELS: Record<string, string> = {
  login: "Signed in",
  "account.invite": "Invited an account",
  "account.invite_resent": "Resent an invitation",
  "account.invite_accepted": "Accepted an invitation",
  "account.rename": "Renamed an account",
  "account.delete": "Removed an account",
  "account.change_password": "Changed their password",
  "account.reset_requested": "Requested a password reset",
  "account.password_reset": "Reset their password",
  "user.edit": "Edited a user",
  "user.delete": "Deleted a user everywhere",
  "user.bulk_delete": "Bulk-deleted users",
  "site.delete": "Deleted sites",
  "banner_sweep.start": "Started a banner check of every site",
  "banner_sweep.cancel": "Stopped a banner check",
};

function outcomeBadge(outcome: string) {
  if (outcome === "denied") return <span className="badge st-canceled">denied</span>;
  if (outcome === "failed") return <span className="badge st-past_due">failed</span>;
  return <span className="badge ok">ok</span>;
}

export default function ActivityPage() {
  const { role, loading } = useRole();
  const [actor, setActor] = useState("all");
  const [action, setAction] = useState("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);

  const qs = new URLSearchParams();
  if (actor !== "all") qs.set("actor", actor);
  if (action !== "all") qs.set("action", action);
  if (query) qs.set("search", query);

  // Only admins may read the log; passing an empty URL for anyone else keeps the
  // request from being made at all rather than relying on the 403.
  const { data, error, loading: firstLoad, refreshing, refresh } =
    useCachedFetch<{ entries?: Entry[]; actors?: string[] }>(
      role === "admin" ? "/api/audit?" + qs.toString() : ""
    );

  const entries = data?.entries ?? null;
  const actors = data?.actors ?? [];
  const paged = usePaged(entries ?? []);

  if (loading) {
    return (
      <Shell>
        <div className="loading-block"><span className="spinner" /> Loading…</div>
      </Shell>
    );
  }

  if (role !== "admin") {
    return (
      <Shell>
        <div className="notice err">The activity log is only available to admin-role users.</div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Activity log</h1>
          <p>Every action taken in this dashboard — who did it, what they touched, and when.</p>
        </div>
      </div>

      <div className="filter-bar">
        <select className="select" value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="all">Everyone</option>
          {actors.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <select className="select" value={action} onChange={(e) => setAction(e.target.value)}>
          {ACTION_GROUPS.map((g) => <option key={g.v} value={g.v}>{g.label}</option>)}
        </select>
        <form
          onSubmit={(e) => { e.preventDefault(); setQuery(search.trim()); }}
          className="filter-search"
        >
          <input
            className="input"
            placeholder="Search target or details…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <button className="btn" type="submit">Search</button>
        </form>
        <button className="btn" onClick={refresh} disabled={refreshing || firstLoad}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="notice err">
          {error}
          {entries && entries.length > 0 && " — showing the last data that loaded."}
        </div>
      )}

      {!entries ? (
        firstLoad ? (
          <div className="loading-block"><span className="spinner" /> Loading activity…</div>
        ) : (
          <div className="card empty">No activity to show.</div>
        )
      ) : entries.length === 0 ? (
        <div className="card empty">No activity matches these filters.</div>
      ) : (
        <>
          {/* Changing page also closes any open detail — it belongs to a row
              that is no longer on screen. */}
          <Pager
            {...paged}
            noun="entry"
            nounPlural="entries"
            onPage={(p) => { setOpen(null); paged.setPage(p); }}
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>When</th>
                  <th>Who</th>
                  <th>Action</th>
                  <th>Target</th>
                  <th>Result</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((e) => (
                  <tr key={e.id} onClick={() => setOpen(open === e.id ? null : e.id)}>
                    <td className="muted" style={{ whiteSpace: "nowrap" }}>{fmt(e.createdAt)}</td>
                    <td className="mono">{e.actor}</td>
                    {/* Human phrasing only. The raw slug is still shown as
                        `Action` in the expandable details panel below, and an
                        unmapped action falls back to its slug here. */}
                    <td title={e.action}>{LABELS[e.action] || e.action}</td>
                    <td className="mono" style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis" }}>
                      {e.target || "—"}
                    </td>
                    <td>{outcomeBadge(e.outcome)}</td>
                    <td className="muted" style={{ fontSize: 11 }}>
                      {open === e.id ? "hide" : e.detail || e.ip ? "details" : ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager
            {...paged}
            noun="entry"
            nounPlural="entries"
            onPage={(p) => { setOpen(null); paged.setPage(p); }}
          />

          {open && (() => {
            const e = entries.find((x) => x.id === open);
            if (!e) return null;
            return (
              <>
                <div className="section-title">Entry details</div>
                <div className="card">
                  <div className="kv" style={{ marginBottom: 12 }}>
                    <div className="k">When</div><div>{fmt(e.createdAt)}</div>
                    <div className="k">Who</div><div className="mono">{e.actor} {e.actorRole ? `(${e.actorRole})` : ""}</div>
                    <div className="k">Action</div><div className="mono">{e.action}</div>
                    <div className="k">Target</div><div className="mono">{e.target || "—"}</div>
                    <div className="k">IP</div><div className="mono">{e.ip || "—"}</div>
                    <div className="k">User agent</div><div className="muted" style={{ fontSize: 12 }}>{e.userAgent || "—"}</div>
                  </div>
                  {e.detail && (
                    <pre
                      className="mono"
                      style={{
                        background: "var(--surface-2)", padding: 14, borderRadius: 8,
                        overflowX: "auto", margin: 0, fontSize: 12,
                      }}
                    >
                      {JSON.stringify(e.detail, null, 2)}
                    </pre>
                  )}
                </div>
              </>
            );
          })()}
        </>
      )}
    </Shell>
  );
}
