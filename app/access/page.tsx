"use client";

import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";

interface Account {
  username: string;
  role: "admin" | "viewer";
  createdAt: string | null;
  updatedAt: string | null;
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
      setErr("The two new keys do not match.");
      return;
    }
    if (next.length < 8) {
      setErr("Key must be at least 8 characters.");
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
      if (!res.ok) throw new Error(j.error || "Failed to change key");
      setCurrent("");
      setNext("");
      setConfirm("");
      setMsg("Key changed. Use the new one from now on — this session stays signed in.");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <b>Change my access key</b>
      </div>

      {msg && <div className="notice ok">{msg}</div>}
      {err && <div className="notice err">{err}</div>}

      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Current key</span>
        <input
          className="input"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          placeholder="Enter your current key"
        />
      </label>
      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">New key</span>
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
        <span className="lbl">Confirm new key</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          placeholder="Repeat the new key"
        />
      </label>
      <button className="btn primary" onClick={save} disabled={saving || !ready}>
        {saving ? <span className="spinner" /> : "Change key"}
      </button>
    </div>
  );
}

/** Admin-only: create a viewer login. */
function AddViewerCard({ onAdded }: { onAdded: () => void }) {
  const [username, setUsername] = useState("");
  const [secret, setSecret] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function save() {
    setErr("");
    setMsg("");
    setSaving(true);
    try {
      const res = await fetch("/api/access/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "create", username: username.trim(), secret }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to add viewer");
      setMsg(
        `Viewer "${username.trim().toLowerCase()}" added. Share the key with them now — it is not stored anywhere you can read it back.`
      );
      setUsername("");
      setSecret("");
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
        <b>Add a viewer</b>
        <span className="badge muted">read-only</span>
      </div>

      {msg && <div className="notice ok">{msg}</div>}
      {err && <div className="notice err">{err}</div>}

      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Username</span>
        <input
          className="input"
          value={username}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="lowercase letters, digits, . - _"
        />
      </label>
      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">Initial key</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={secret}
          onChange={(e) => setSecret(e.target.value)}
          placeholder="At least 8 characters"
        />
      </label>
      <button
        className="btn primary"
        onClick={save}
        disabled={saving || username.trim().length < 3 || secret.length < 8}
      >
        {saving ? <span className="spinner" /> : "Add viewer"}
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
        `"${from}" is now "${to}". They sign in with the new username and their existing key.`
      );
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
          <h1>{isAdmin ? "Access & accounts" : "My access key"}</h1>
          <p>
            {isAdmin
              ? "Dashboard logins live in the backend database. Add viewers, remove them, and change your own key."
              : "Change the key you use to sign in. Only you can change it."}
          </p>
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}
      {notice && <div className="notice ok">{notice}</div>}

      <div className="grid cols-2">
        <ChangeKeyCard />
        {isAdmin && <AddViewerCard onAdded={load} />}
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
                    <th>Username</th>
                    <th>Role</th>
                    <th>Added</th>
                    <th>Key last changed</th>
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
                      <td className="muted">{fmt(a.createdAt)}</td>
                      <td className="muted">{fmt(a.updatedAt)}</td>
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
                            <button
                              className="btn"
                              style={{ padding: "2px 10px" }}
                              onClick={() => startEdit(a.username)}
                              disabled={busy === a.username}
                            >
                              Edit username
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

      <div className="section-title">How it works</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li><b>Viewer</b> can browse, search and view details. <b>Admin</b> can also edit and delete.</li>
          <li>Only an admin can add, rename or remove viewer accounts. Roles cannot be changed after creation.</li>
          <li>Renaming an account keeps its key and role — the person signs in with the new username and the key they already have.</li>
          <li><b>Keys are never displayed</b> — not here, not anywhere. To change one you must enter the current key first, and only the account holder can change their own.</li>
          <li>If someone forgets their key there is no recovery: an admin removes the account and adds it again with a new key.</li>
          <li>Accounts live in the <span className="mono">AdminDashboardAccount</span> table in the consent-webapp database — not in any config file, and not as a Cloudflare environment variable.</li>
          <li>The credentials you sign in with are also what the dashboard uses to authenticate to the backend, so the backend enforces your role on every request — a viewer key cannot edit or delete even if the browser is tampered with.</li>
          <li>Changing your key keeps you signed in here; other sessions using the old key stop working immediately.</li>
        </ul>
      </div>
    </Shell>
  );
}
