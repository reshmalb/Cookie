"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

/**
 * The emailed-link surface, shared by "accept invitation" and "reset password".
 * The token in the URL is the credential: it is validated on mount so an expired
 * or already-used link says so immediately rather than after typing a password.
 */
export default function SetPassword({ mode }: { mode: "invite" | "reset" }) {
  const router = useRouter();
  const token = useSearchParams().get("token") || "";

  const [username, setUsername] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [linkError, setLinkError] = useState("");

  const [secret, setSecret] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) {
      setLinkError("This link is missing its token.");
      setChecking(false);
      return;
    }
    let alive = true;
    fetch(`/api/account-setup?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        const j = (await res.json()) as { username?: string; error?: string };
        if (!res.ok) throw new Error(j.error || "That link is invalid or has expired.");
        return j;
      })
      .then((j) => { if (alive) setUsername(j.username || null); })
      .catch((e) => { if (alive) setLinkError(e.message); })
      .finally(() => { if (alive) setChecking(false); });
    return () => { alive = false; };
  }, [token]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (secret !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    if (secret.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/account-setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, secret }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Could not set your password");
      setDone(true);
      setTimeout(() => router.replace("/login"), 2500);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  const heading = mode === "invite" ? "Set your password" : "Choose a new password";
  const blurb =
    mode === "invite"
      ? "Pick a password to activate your ConsentBit Admin account."
      : "Pick a new password for your ConsentBit Admin account.";

  return (
    <div className="login-wrap">
      <div className="login-card card">
        <div className="brand">
          <div className="dot" />
          <div>
            <b>ConsentBit Admin</b>
            <span>{mode === "invite" ? "activate your account" : "reset your password"}</span>
          </div>
        </div>

        {checking ? (
          <div className="loading-block"><span className="spinner" /> Checking your link…</div>
        ) : linkError ? (
          <>
            <div className="notice err">{linkError}</div>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
              {mode === "invite"
                ? "Ask an admin to send you a new invitation."
                : "Request a new reset link and try again."}
            </p>
            <Link className="btn" href={mode === "invite" ? "/login" : "/forgot"} style={{ width: "100%" }}>
              {mode === "invite" ? "Back to sign in" : "Request a new link"}
            </Link>
          </>
        ) : done ? (
          <div className="notice ok">
            Password set. Taking you to the sign-in page…
          </div>
        ) : (
          <>
            <h2 style={{ fontSize: 17, margin: "0 0 6px" }}>{heading}</h2>
            <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>{blurb}</p>
            {username && (
              <div className="kv" style={{ marginBottom: 14 }}>
                <div className="k">Account</div>
                <div className="mono">{username}</div>
              </div>
            )}

            {error && <div className="notice err">{error}</div>}

            <form onSubmit={submit}>
              <label className="field" style={{ marginBottom: 12 }}>
                <span className="lbl">New password</span>
                <input
                  className="input"
                  type="password"
                  autoFocus
                  autoComplete="new-password"
                  value={secret}
                  onChange={(e) => setSecret(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </label>
              <label className="field">
                <span className="lbl">Confirm password</span>
                <input
                  className="input"
                  type="password"
                  autoComplete="new-password"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  placeholder="Repeat the password"
                />
              </label>
              <button
                className="btn primary"
                type="submit"
                disabled={saving || secret.length < 8 || !confirm}
                style={{ width: "100%" }}
              >
                {saving ? <span className="spinner" /> : "Save password"}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
