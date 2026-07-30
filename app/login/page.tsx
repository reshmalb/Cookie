"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [username, setUsername] = useState("");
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
        body: JSON.stringify({ username, secret }),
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
          <label className="field" style={{ marginBottom: 12 }}>
            <span className="lbl">Email</span>
            <input
              className="input"
              autoFocus
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="you@company.com"
            />
          </label>
          <label className="field" style={{ marginBottom: 8 }}>
            <span className="lbl">Password</span>
            <input
              className="input"
              type="password"
              autoComplete="current-password"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
              placeholder="Enter your password"
            />
          </label>
          <div style={{ textAlign: "right", marginBottom: 14 }}>
            <Link href="/forgot" style={{ fontSize: 13 }}>Forgot password?</Link>
          </div>
          <button
            className="btn primary"
            type="submit"
            disabled={loading || !username.trim() || !secret}
            style={{ width: "100%" }}
          >
            {loading ? <span className="spinner" /> : "Sign in"}
          </button>
        </form>

        {/* The sign-in page renders outside Shell, so it needs its own switch —
            otherwise the theme is unreachable until after you log in. */}
        <div style={{ display: "flex", justifyContent: "center", marginTop: 18 }}>
          <div style={{ width: "auto" }}><ThemeToggle /></div>
        </div>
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
