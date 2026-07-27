"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [secret, setSecret] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secret }),
      });
      if (res.ok) {
        const next = params.get("next") || "/";
        router.replace(next.startsWith("/login") ? "/" : next);
        router.refresh();
      } else {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setError(j.error || "Login failed");
      }
    } catch {
      setError("Network error");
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
            <span>consent-webapp database</span>
          </div>
        </div>

        {error && <div className="notice err">{error}</div>}

        <form onSubmit={submit}>
          <label className="field">
            <span className="lbl">Admin key</span>
            <input
              className="input"
              type="password"
              autoFocus
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Enter your access key"
            />
          </label>
          <button className="btn primary" type="submit" disabled={loading || !secret} style={{ width: "100%" }}>
            {loading ? <span className="spinner" /> : "Sign in"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="login-wrap"><span className="spinner" /></div>}>
      <LoginInner />
    </Suspense>
  );
}
