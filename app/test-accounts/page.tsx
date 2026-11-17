"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import SiteLink from "@/components/SiteLink";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";
import { useRole } from "@/components/useRole";

/**
 * Our own accounts and sites — team mailboxes, temp-mail QA sign-ups, dummy test
 * sites. These are hidden from Users, Sites, Usage and the Notifications feed by
 * default and listed here instead. Nothing on this page changes customer data:
 * the Test list only decides which rows count as test.
 */

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  createdAt: string | null;
  siteCount: number;
  plans: string[];
  statuses: string[];
  testReason?: string | null;
}

interface SiteRow {
  id: string;
  domain: string;
  platform: string;
  plan: string;
  createdAt: string | null;
  ownerId: string | null;
  ownerEmail: string | null;
  testReason?: string | null;
}

interface Mark {
  value: string;
  kind: "email" | "domain" | "site" | "customer-email" | "customer-site";
  note: string | null;
  addedBy: string | null;
  createdAt: string;
}

interface MarksResponse {
  marks?: Mark[];
  builtin?: { internalDomains: string[]; tempDomains: string[]; emails: string[]; customerSites?: string[] };
}

const REASONS: Record<string, { label: string; title: string }> = {
  internal: { label: "team", title: "Team mailbox (built-in internal domain)" },
  "temp-mail": { label: "temp mail", title: "Disposable / temp-mail inbox (built-in list)" },
  marked: { label: "marked", title: "Added to the Test list by hand" },
  "test-name": { label: "test name", title: "Email starts with “test” or has a +test tag" },
  "site-marked": { label: "site marked", title: "This site domain was added to the Test list" },
};

function Reason({ r }: { r?: string | null }) {
  const m = r ? REASONS[r] : null;
  return <span className="badge internal" title={m?.title}>{m?.label || r || "test"}</span>;
}

function fmtDay(s: string | null) {
  if (!s) return "—";
  return String(s).slice(0, 10);
}

const KIND_HELP: Record<string, string> = {
  email: "One account, e.g. someone@gmail.com",
  domain: "Every account on an email domain, e.g. newtempmail.com",
  site: "One site, e.g. amitesting.com — for a test site under a real customer",
  "customer-email": "A real customer caught by the test rules, e.g. jane@tempdomain.com",
  "customer-site": "A real customer site under a team account, e.g. clientsite.com",
};

const KIND_LABEL: Record<Mark["kind"], string> = {
  email: "test · email",
  domain: "test · email domain",
  site: "test · site domain",
  "customer-email": "real customer · email",
  "customer-site": "real customer · site",
};

export default function TestAccountsPage() {
  const router = useRouter();
  const { role } = useRole();
  const isAdmin = role === "admin";
  const [tab, setTab] = useState<"users" | "sites" | "list">("users");
  const [q, setQ] = useState("");

  const users = useCachedFetch<{ users?: UserRow[] }>("/api/users?audience=internal");
  const sites = useCachedFetch<{ sites?: SiteRow[] }>("/api/sites?audience=internal");
  const marks = useCachedFetch<MarksResponse>("/api/test-marks");

  const needle = q.trim().toLowerCase();
  const userRows = useMemo(
    () =>
      (users.data?.users ?? []).filter(
        (u) => !needle || u.email.toLowerCase().includes(needle) || (u.name || "").toLowerCase().includes(needle)
      ),
    [users.data, needle]
  );
  const siteRows = useMemo(
    () =>
      (sites.data?.sites ?? []).filter(
        (s) =>
          !needle ||
          s.domain.toLowerCase().includes(needle) ||
          (s.ownerEmail || "").toLowerCase().includes(needle)
      ),
    [sites.data, needle]
  );
  const pagedUsers = usePaged(userRows);
  const pagedSites = usePaged(siteRows);

  // Add / remove on the Test list.
  const [kind, setKind] = useState<Mark["kind"]>("email");
  const [value, setValue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  /** Every list that classifies rows is now stale. */
  function invalidateAll() {
    invalidateCache("/api/test-marks");
    invalidateCache("/api/users");
    invalidateCache("/api/sites");
    invalidateCache("/api/usage");
    invalidateCache("/api/notifications");
    marks.refresh();
    users.refresh();
    sites.refresh();
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!value.trim()) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch("/api/test-marks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, value: value.trim(), note: note.trim() || undefined }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || "Could not add");
      setValue("");
      setNote("");
      invalidateAll();
    } catch (e: any) {
      setErr(e?.message || "Could not add");
    } finally {
      setBusy(false);
    }
  }

  async function remove(m: Mark) {
    if (!confirm(`Remove ${m.value} from the Test list? Its rows will show in the main lists again.`)) return;
    setBusy(true);
    setErr("");
    try {
      const res = await fetch(
        `/api/test-marks?kind=${encodeURIComponent(m.kind)}&value=${encodeURIComponent(m.value)}`,
        { method: "DELETE" }
      );
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || "Could not remove");
      invalidateAll();
    } catch (e: any) {
      setErr(e?.message || "Could not remove");
    } finally {
      setBusy(false);
    }
  }

  const userCount = users.data?.users?.length;
  const siteCount = sites.data?.sites?.length;
  const markCount = marks.data?.marks?.length;

  function openUser(e: React.MouseEvent, id: string | null) {
    if (!id) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    router.push(`/users/${id}`);
  }

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Test accounts</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            Team, temp-mail and dummy accounts. Hidden from Users, Sites, Usage and Notifications by
            default — those pages have a filter to show them, and Notifications has a Test tab.
          </p>
        </div>
        <Link className="btn" href="/notifications">Test notifications →</Link>
      </div>

      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "users"} className={`tab ${tab === "users" ? "active" : ""}`} onClick={() => setTab("users")}>
          Accounts{typeof userCount === "number" ? ` (${userCount})` : ""}
        </button>
        <button role="tab" aria-selected={tab === "sites"} className={`tab ${tab === "sites" ? "active" : ""}`} onClick={() => setTab("sites")}>
          Sites{typeof siteCount === "number" ? ` (${siteCount})` : ""}
        </button>
        <button role="tab" aria-selected={tab === "list"} className={`tab ${tab === "list" ? "active" : ""}`} onClick={() => setTab("list")}>
          Test list{typeof markCount === "number" ? ` (${markCount} added)` : ""}
        </button>
      </div>

      {err && <div className="notice err">{err}</div>}

      {tab !== "list" && (
        <div className="filter-bar">
          <input
            className="input"
            placeholder={tab === "users" ? "Filter by email or name" : "Filter by domain or owner"}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
      )}

      {tab === "users" &&
        (users.loading && !users.data ? (
          <div className="loading-block"><span className="spinner" /> Loading accounts…</div>
        ) : users.error ? (
          <div className="notice err">{users.error}</div>
        ) : userRows.length === 0 ? (
          <div className="card empty">No test accounts.</div>
        ) : (
          <>
            <Pager {...pagedUsers} noun="account" onPage={pagedUsers.setPage} />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Why</th>
                    <th>Signed up</th>
                    <th>Sites</th>
                    <th>Plans</th>
                    <th>Subscription status</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedUsers.slice.map((u) => (
                    <tr key={u.id}>
                      <td>
                        <a href={`/users/${u.id}`} onClick={(e) => openUser(e, u.id)}>{u.email}</a>
                        {u.name && <div className="muted" style={{ fontSize: 12 }}>{u.name}</div>}
                      </td>
                      <td><Reason r={u.testReason} /></td>
                      <td className="muted">{fmtDay(u.createdAt)}</td>
                      <td>{u.siteCount}</td>
                      <td>
                        <span className="chip-row">
                          {u.plans.length
                            ? u.plans.map((p) => <span key={p} className={`badge plan-${p}`}>{p}</span>)
                            : <span className="muted">—</span>}
                        </span>
                      </td>
                      <td>
                        <span className="chip-row">
                          {u.statuses.length
                            ? u.statuses.map((s) => <span key={s} className={`badge st-${s}`}>{s}</span>)
                            : <span className="muted">—</span>}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager {...pagedUsers} noun="account" onPage={pagedUsers.setPage} />
          </>
        ))}

      {tab === "sites" &&
        (sites.loading && !sites.data ? (
          <div className="loading-block"><span className="spinner" /> Loading sites…</div>
        ) : sites.error ? (
          <div className="notice err">{sites.error}</div>
        ) : siteRows.length === 0 ? (
          <div className="card empty">No test sites.</div>
        ) : (
          <>
            <Pager {...pagedSites} noun="site" onPage={pagedSites.setPage} />
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Why</th>
                    <th>Platform</th>
                    <th>Plan</th>
                    <th>Owner</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {pagedSites.slice.map((s) => (
                    <tr key={s.id}>
                      <td><SiteLink domain={s.domain} /></td>
                      <td><Reason r={s.testReason} /></td>
                      <td><span className={`badge ${s.platform}`}>{s.platform}</span></td>
                      <td><span className={`badge plan-${s.plan}`}>{s.plan}</span></td>
                      <td>
                        {s.ownerEmail ? (
                          <a href={`/users/${s.ownerId}`} onClick={(e) => openUser(e, s.ownerId)}>{s.ownerEmail}</a>
                        ) : (
                          <span className="badge muted">no owner</span>
                        )}
                      </td>
                      <td className="muted">{fmtDay(s.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager {...pagedSites} noun="site" onPage={pagedSites.setPage} />
          </>
        ))}

      {tab === "list" && (
        <>
          {isAdmin && (
            <form className="card" onSubmit={add} style={{ marginBottom: 16 }}>
              <div className="stat-label" style={{ marginBottom: 8 }}>Add to the Test list</div>
              <div className="filter-bar" style={{ margin: 0 }}>
                <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Mark["kind"])}>
                  <optgroup label="Mark as test (hide)">
                    <option value="email">Email</option>
                    <option value="domain">Email domain</option>
                    <option value="site">Site domain</option>
                  </optgroup>
                  <optgroup label="Mark as real customer (never hide)">
                    <option value="customer-email">Customer email</option>
                    <option value="customer-site">Customer site</option>
                  </optgroup>
                </select>
                <input
                  className="input"
                  placeholder={KIND_HELP[kind]}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  style={{ minWidth: 260 }}
                />
                <input
                  className="input"
                  placeholder="Note (optional)"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
                <button className="btn primary" type="submit" disabled={busy || !value.trim()}>
                  {busy ? <span className="spinner" /> : "Add"}
                </button>
              </div>
            </form>
          )}

          {marks.loading && !marks.data ? (
            <div className="loading-block"><span className="spinner" /> Loading…</div>
          ) : (marks.data?.marks ?? []).length === 0 ? (
            <div className="card empty">Nothing added by hand yet — the built-in lists below still apply.</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Value</th>
                    <th>Type</th>
                    <th>Note</th>
                    <th>Added by</th>
                    <th>Added</th>
                    {isAdmin && <th />}
                  </tr>
                </thead>
                <tbody>
                  {(marks.data?.marks ?? []).map((m) => (
                    <tr key={`${m.kind}:${m.value}`}>
                      <td className="mono">{m.value}</td>
                      <td>
                        <span className={m.kind.startsWith("customer") ? "badge st-active" : "badge internal"}>{KIND_LABEL[m.kind] || m.kind}</span>
                      </td>
                      <td className="muted">{m.note || "—"}</td>
                      <td className="muted">{m.addedBy || "—"}</td>
                      <td className="muted">{fmtDay(m.createdAt)}</td>
                      {isAdmin && (
                        <td>
                          <button className="btn" onClick={() => remove(m)} disabled={busy}>Remove</button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {marks.data?.builtin && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="stat-label">Built in (change in code: testAccounts.js)</div>
              {(marks.data.builtin.customerSites ?? []).length > 0 && (
                <p style={{ margin: "8px 0 4px" }}>
                  <b>Real customer sites under team accounts (never hidden):</b>{" "}
                  {(marks.data.builtin.customerSites ?? []).join(", ")}
                </p>
              )}
              <p style={{ margin: "4px 0" }}><b>Team domains:</b> {marks.data.builtin.internalDomains.join(", ")}</p>
              {marks.data.builtin.emails.length > 0 && (
                <p style={{ margin: "4px 0" }}><b>Team emails:</b> {marks.data.builtin.emails.join(", ")}</p>
              )}
              <p style={{ margin: "4px 0" }}>
                <b>Temp-mail domains ({marks.data.builtin.tempDomains.length}):</b>{" "}
                <span className="muted">{marks.data.builtin.tempDomains.join(", ")}</span>
              </p>
              <p className="muted" style={{ margin: "4px 0 0" }}>
                Also any email starting with “test” or with a +test tag.
              </p>
            </div>
          )}
        </>
      )}
    </Shell>
  );
}
