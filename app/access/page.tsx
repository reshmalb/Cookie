"use client";

import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";

interface Account {
  username: string;
  role: "admin" | "viewer";
  status: "invited" | "active";
  invitedBy: string | null;
  invitePending: number;
  createdAt: string | null;
  updatedAt: string | null;
  lastLoginAt: string | null;
}

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

/** Change your OWN key. Requires the current key — keys are never displayed. */
function ChangeKeyCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const ready = current.length > 0 && next.length >= 8 && confirm.length > 0;

  async function save() {
    setErr("");
    setMsg("");
    if (next !== confirm) {
      setErr("The two new passwords do not match.");
      return;
    }
    if (next.length < 8) {
      setErr("Password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/access/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change-key", currentSecret: current, secret: next }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to change password");
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg("Password changed. Use the new one from now on — this session stays signed in.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <b>Change my password</b>
      </div>

      {msg && <div className="notice ok">{msg}</div>}
      {err && <div className="notice err">{err}</div>}

      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Current password</span>
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          placeholder="Enter your current password"
        />
      </label>
      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">New password</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => setNext(e.target.value)}
          placeholder="At least 8 characters"
        />
      </label>
      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Confirm new password</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat the new password"
        />
      </label>
      <button className="btn primary" onClick={save} disabled={saving || !ready}>
        {saving ? <span className="spinner" /> : "Change password"}
      </button>
    </div>
  );
}

/** Admin-only: invite a viewer by email. They choose their own password. */
function InviteViewerCard({ onAdded }: { onAdded: () => void }) {
  const [email, setEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const looksLikeEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim().toLowerCase());

  async function save() {
    setErr("");
    setMsg("");
    setSaving(true);
    try {
      const res = await fetch("/api/access/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "invite", username: email.trim().toLowerCase() }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to send the invitation");
      setMsg(
        `Invitation sent to ${email.trim().toLowerCase()}. They set their own password from the emailed link, which expires in 7 days.`
      );
      setEmail("");
      onAdded();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <b>Invite a viewer</b>
        <span className="badge muted">read-only</span>
      </div>

      {msg && <div className="notice ok">{msg}</div>}
      {err && <div className="notice err">{err}</div>}

      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        They get an email with a link to choose their own password. You never see or set it.
      </p>

      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Email address</span>
        <input
          className="input"
          type="email"
          value={email}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="person@company.com"
        />
      </label>
      <button className="btn primary" onClick={save} disabled={saving || !looksLikeEmail}>
        {saving ? <span className="spinner" /> : "Send invitation"}
      </button>
    </div>
  );
}

export default function AccessPage() {
  const { role, username: me, loading } = useRole();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  // username being edited inline, and the value typed for it
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/access/accounts");
      const j = (await res.json()) as { accounts?: Account[]; error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to load");
      setAccounts(j.accounts || []);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (role) load();
  }, [role, load]);

  function startEdit(name: string) {
    setError("");
    setNotice("");
    setEditing(name);
    setDraft(name);
  }

  async function saveRename(from: string) {
    const to = draft.trim().toLowerCase();
    setError("");
    setNotice("");
    if (to === from) {
      setEditing(null);
      return;
    }
    setBusy(from);
    try {
      const res = await fetch("/api/access/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "rename", username: from, newUsername: to }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to rename");
      setEditing(null);
      setNotice(
        `"${from}" is now "${to}". They sign in with the new email and their existing password.`
      );
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function resendInvite(name: string) {
    setError("");
    setNotice("");
    setBusy(name);
    try {
      const res = await fetch("/api/access/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "resend-invite", username: name }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to resend");
      setNotice(`New invitation sent to ${name}. Any earlier link for them stops working.`);
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  async function remove(name: string) {
    if (!confirm(`Remove the viewer account "${name}"? They will no longer be able to sign in.`)) {
      return;
    }
    setError("");
    setNotice("");
    setBusy(name);
    try {
      const res = await fetch(`/api/access/accounts?username=${encodeURIComponent(name)}`, {
        method: "DELETE",
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to remove");
      load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  if (loading) {
    return (
      <Shell>
        <div className="loading-block"><span className="spinner" /> Loading…</div>
      </Shell>
    );
  }

  const isAdmin = role === "admin";

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>{isAdmin ? "Access & accounts" : "My password"}</h1>
          <p>
            {isAdmin
              ? "Dashboard logins live in the backend database. Add viewers, remove them, and change your own password."
              : "Change the password you use to sign in. Only you can change it."}
          </p>
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}
      {notice && <div className="notice ok">{notice}</div>}

      <div className="grid cols-2">
        <ChangeKeyCard />
        {isAdmin && <InviteViewerCard onAdded={load} />}
      </div>

      {isAdmin && (
        <>
          <div className="section-title">Accounts</div>
          {!accounts ? (
            <div className="loading-block"><span className="spinner" /> Loading accounts…</div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Email</th>
                    <th>Role</th>
                    <th>Status</th>
                    <th>Added</th>
                    <th>Last sign-in</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {accounts.map((a) => (
                    <tr key={a.username}>
                      <td className="mono">
                        {editing === a.username ? (
                          <input
                            className="input"
                            style={{ maxWidth: 220 }}
                            value={draft}
                            autoFocus
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") saveRename(a.username);
                              if (e.key === "Escape") setEditing(null);
                            }}
                          />
                        ) : (
                          <>
                            {a.username}
                            {a.username === me && (
                              <span className="badge muted" style={{ marginLeft: 8 }}>you</span>
                            )}
                          </>
                        )}
                      </td>
                      <td>
                        <span className={`badge ${a.role === "admin" ? "ok" : "muted"}`}>
                          {a.role === "admin" ? "admin" : "viewer"}
                        </span>
                      </td>
                      <td>
                        {a.status === "invited" ? (
                          <span className="badge st-pending" title={a.invitedBy ? `Invited by ${a.invitedBy}` : undefined}>
                            invite pending
                          </span>
                        ) : (
                          <span className="badge ok">active</span>
                        )}
                      </td>
                      <td className="muted">{fmt(a.createdAt)}</td>
                      <td className="muted">{a.lastLoginAt ? fmt(a.lastLoginAt) : "never"}</td>
                      <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                        {editing === a.username ? (
                          <>
                            <button
                              className="btn primary"
                              style={{ padding: "2px 10px" }}
                              onClick={() => saveRename(a.username)}
                              disabled={busy === a.username || draft.trim().length < 3}
                            >
                              {busy === a.username ? <span className="spinner" /> : "Save"}
                            </button>
                            <button
                              className="btn"
                              style={{ padding: "2px 10px", marginLeft: 6 }}
                              onClick={() => setEditing(null)}
                              disabled={busy === a.username}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            {a.status === "invited" && (
                              <button
                                className="btn"
                                style={{ padding: "2px 10px", marginRight: 6 }}
                                onClick={() => resendInvite(a.username)}
                                disabled={busy === a.username}
                              >
                                {busy === a.username ? <span className="spinner" /> : "Resend invite"}
                              </button>
                            )}
                            <button
                              className="btn"
                              style={{ padding: "2px 10px" }}
                              onClick={() => startEdit(a.username)}
                              disabled={busy === a.username}
                            >
                              Edit email
                            </button>
                            {a.role === "viewer" && a.username !== me && (
                              <button
                                className="btn danger"
                                style={{ padding: "2px 10px", marginLeft: 6 }}
                                onClick={() => remove(a.username)}
                                disabled={busy === a.username}
                              >
                                {busy === a.username ? <span className="spinner" /> : "Remove"}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* Explainer hidden — kept here so the wording is not lost if it is wanted back. */}
      {/*
      <div className="section-title">How it works</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li><b>Viewer</b> can browse, search and view details. <b>Admin</b> can also edit and delete.</li>
          <li>Only an admin can invite, rename or remove viewer accounts. Roles cannot be changed after creation.</li>
          <li>New people are <b>invited by email</b> and choose their own password from a single-use link (valid 7 days). Nobody — not even the admin who invited them — ever sees it.</li>
          <li>Renaming an account keeps its password and role; the person signs in with the new email address.</li>
          <li><b>Passwords are never displayed and never stored in readable form</b> — the database holds only a salted PBKDF2 hash. To change yours you must enter the current one.</li>
          <li>Forgot a password? Use <b>Forgot password</b> on the sign-in page — a one-hour reset link is emailed to the account address.</li>
          <li>Accounts live in the <span className="mono">AdminDashboardAccount</span> table in the consent-webapp database — not in any config file, and not as a Cloudflare environment variable.</li>
          <li>Every action taken in this dashboard is recorded in the <b>Activity log</b>.</li>
          <li>The credentials you sign in with are also what the dashboard uses to authenticate to the backend, so the backend enforces your role on every request — a viewer key cannot edit or delete even if the browser is tampered with.</li>
          <li>Changing your key keeps you signed in here; other sessions using the old key stop working immediately.</li>
        </ul>
      </div>
      */}
    </Shell>
  );
}
