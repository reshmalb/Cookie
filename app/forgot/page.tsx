"use client";

import { useState } from "react";
import Link from "next/link";

/**
 * Forgot password. The response is deliberately identical whether or not the
 * address has an account, so this page can't be used to find out who has access.
 */
export default function ForgotPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error || "Could not send the reset email");
      }
      setSent(true);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card card">
        <div className="brand">
          <div className="dot" />
          <div>
            <b>ConsentBit Admin</b>
            <span>reset your password</span>
          </div>
        </div>

        {sent ? (
          <>
            <div className="notice ok">
              If that account exists, a reset link is on its way. The link works once and
              expires in an hour.
            </div>
            <Link className="btn" href="/login" style={{ width: "100%" }}>
              Back to sign in
            </Link>
          </>
        ) : (
          <>
            {error && <div className="notice err">{error}</div>}
            <form onSubmit={submit}>
              <label className="field">
                <span className="lbl">Email</span>
                <input
                  className="input"
                  autoFocus
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                />
              </label>
              <button
                className="btn primary"
                type="submit"
                disabled={loading || !email.trim()}
                style={{ width: "100%" }}
              >
                {loading ? <span className="spinner" /> : "Email me a reset link"}
              </button>
            </form>
            <div style={{ textAlign: "center", marginTop: 14 }}>
              <Link href="/login" style={{ fontSize: 13 }}>Back to sign in</Link>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
