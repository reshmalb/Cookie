"use client";

import { useCallback, useEffect, useState } from "react";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";

interface Cred {
  value: string | null;
  updatedAt: string | null;
}
interface Creds {
  admin: Cred;
  viewer: Cred;
}

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function RoleCard({
  role,
  cred,
  onRotated,
}: {
  role: "admin" | "viewer";
  cred: Cred;
  onRotated: () => void;
}) {
  const [reveal, setReveal] = useState(false);
  const [value, setValue] = useState("");
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  async function save() {
    setErr("");
    setMsg("");
    if (value.trim().length < 4) {
      setErr("Secret must be at least 4 characters.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/access/credentials", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, secret: value.trim() }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to save");
      setValue("");
      setMsg("Secret updated. New logins use it immediately.");
      onRotated();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="card">
      <div className="row-between" style={{ marginBottom: 10 }}>
        <b style={{ textTransform: "capitalize" }}>{role}</b>
        <span className={`badge ${role === "admin" ? "ok" : "muted"}`}>
          {role === "admin" ? "edit + delete" : "read-only"}
        </span>
      </div>

      <div className="kv" style={{ marginBottom: 14 }}>
        <div className="k">Current secret</div>
        <div>
          <span className="mono">{reveal ? cred.value ?? "—" : "••••••••••••"}</span>
          <button className="btn" style={{ padding: "2px 8px", marginLeft: 8 }} onClick={() => setReveal((r) => !r)}>
            {reveal ? "Hide" : "Show"}
          </button>
          {cred.value && (
            <button
              className="btn"
              style={{ padding: "2px 8px", marginLeft: 6 }}
              onClick={() => navigator.clipboard?.writeText(cred.value || "")}
            >
              Copy
            </button>
          )}
        </div>
        <div className="k">Last changed</div>
        <div className="muted">{fmt(cred.updatedAt)}</div>
      </div>

      {msg && <div className="notice ok">{msg}</div>}
      {err && <div className="notice err">{err}</div>}

      <label className="field" style={{ marginBottom: 10 }}>
        <span className="lbl">New {role} secret</span>
        <input
          className="input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={`Enter a new ${role} secret…`}
        />
      </label>
      <button className="btn primary" onClick={save} disabled={saving || !value.trim()}>
        {saving ? <span className="spinner" /> : "Rotate secret"}
      </button>
    </div>
  );
}

export default function AccessPage() {
  const { role, loading } = useRole();
  const [creds, setCreds] = useState<Creds | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/access/credentials");
      const j = (await res.json()) as Creds & { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to load");
      setCreds(j);
    } catch (e: any) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    if (role === "admin") load();
  }, [role, load]);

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
        <div className="notice err">This page is only available to admin-role users.</div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Access & secrets</h1>
          <p>Login secrets are stored in the backend database and can be rotated here.</p>
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}

      {!creds ? (
        <div className="loading-block"><span className="spinner" /> Loading credentials…</div>
      ) : (
        <div className="grid cols-2">
          <RoleCard role="admin" cred={creds.admin} onRotated={load} />
          <RoleCard role="viewer" cred={creds.viewer} onRotated={load} />
        </div>
      )}

      <div className="section-title">How it works</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li><b>Viewer</b> can browse, search and view details. <b>Admin</b> can also edit and delete.</li>
          <li>Secrets live in the <span className="mono">AdminDashboardCredential</span> table in the consent-webapp database — not in any config file, and not as a Cloudflare environment variable.</li>
          <li>The secret you sign in with is also what the dashboard uses to authenticate to the backend, so the backend enforces your role on every request — a viewer key cannot edit or delete even if the browser is tampered with.</li>
          <li>Rotating a secret takes effect immediately for new logins. Existing sessions stay valid until they expire (12h) or the user logs out — and rotating your own role&apos;s secret refreshes your current session automatically.</li>
          <li>Login is validated entirely on the backend; the browser never receives a secret except the current values shown here (admin only).</li>
        </ul>
      </div>
    </Shell>
  );
}
