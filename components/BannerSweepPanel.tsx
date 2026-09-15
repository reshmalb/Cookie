"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { invalidateCache } from "./useCachedFetch";
import { useRole } from "./useRole";

/**
 * The scheduled banner re-check, on the Domain Activated Sites page.
 *
 * Site.verified only records that the script was seen once, at install time, and
 * is never cleared — so without this the list slowly fills with sites whose
 * banner has been gone for months. A sweep fetches every site on the list, looks
 * for the ConsentBit embed in its <head>, and writes the answer back to the same
 * column the table renders.
 *
 * A run is thousands of outbound requests, so the Worker does it a batch at a
 * time off a cron (see handlers/adminDashboard/bannerSweep.js). This panel is a
 * view of that run, not the thing performing it: pressing Run now creates the run
 * and does its first batch, and the cron carries it the rest of the way whether
 * or not this tab is still open.
 */

interface Run {
  id: string;
  status: "running" | "done" | "cancelled";
  source: string | null;
  startedBy: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  total: number;
  checked: number;
  present: number;
  removed: number;
  unknown: number;
  percent: number;
  remaining: number | null;
  cancelledBy: string | null;
}

interface SweepState {
  current: Run | null;
  history: Run[];
  eligible: number;
  autoRunsThisMonth: number;
  /** How many scheduled runs should have happened by today this month. */
  autoRunsDue?: number;
  maxAutoRunsPerMonth: number;
  batchSize: number;
  error?: string;
}

/** How often to re-read progress while a run is moving. */
const POLL_MS = 5000;

function fmtWhen(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

/** "1 Sep" / "15 Sep" — whichever of the two monthly slots comes next. */
function nextScheduled() {
  const now = new Date();
  const day = now.getUTCDate();
  const next =
    day < 1
      ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      : day < 15
        ? new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 15))
        : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return next.toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

export default function BannerSweepPanel({ onFinished }: { onFinished?: () => void }) {
  const { role } = useRole();
  const canManage = role === "admin";

  const [state, setState] = useState<SweepState | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState(false);

  // The run id that was in flight last time we looked, so the table below can be
  // refreshed exactly once when it finishes rather than on every poll.
  const wasRunning = useRef<string | null>(null);

  const load = useCallback(async () => {
    // Admin-only panel: viewers never fetch the run state (the API refuses them too).
    if (!canManage) return;
    try {
      const res = await fetch("/api/banner-sweep");
      const j = (await res.json()) as SweepState;
      if (!res.ok) throw new Error(j?.error || "Could not load sweep status");
      setState(j);
      setError("");
    } catch (e: any) {
      setError(e?.message || "Could not load sweep status");
    }
  }, [canManage]);

  useEffect(() => {
    load();
  }, [load]);

  // Poll only while something is actually moving. A finished run is static, and
  // an idle dashboard should not be making a request every five seconds forever.
  const running = state?.current?.status === "running";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [running, load]);

  // A run that has just ended has rewritten the Banner column for every site, so
  // the table on this page is now stale.
  useEffect(() => {
    const id = state?.current?.id ?? null;
    if (wasRunning.current && wasRunning.current !== id) {
      invalidateCache("/api/sites");
      onFinished?.();
    }
    wasRunning.current = running ? id : null;
  }, [running, state?.current?.id, onFinished]);

  async function act(action: "start" | "drain" | "cancel", label: string) {
    setBusy(label);
    setError("");
    try {
      const res = await fetch("/api/banner-sweep", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const j = (await res.json()) as SweepState;
      // A 409 still carries the current state — the run is simply already going,
      // which is worth showing rather than treating as a failure with no detail.
      if (j?.current !== undefined) setState(j);
      if (!res.ok) throw new Error(j?.error || "Request failed");
      if (action === "cancel") {
        invalidateCache("/api/sites");
        onFinished?.();
      }
    } catch (e: any) {
      setError(e?.message || "Request failed");
    } finally {
      setBusy("");
    }
  }

  // Hidden entirely for anyone but an admin — not just disabled buttons. Also
  // covers the moment before the role has loaded, so a viewer never sees it flash.
  if (!canManage) return null;

  const cur = state?.current ?? null;
  const last = state?.history?.[0] ?? null;

  return (
    <div className="card sweep">
      <div className="sweep-head">
        <div>
          <div className="sweep-title">
            Banner check
            {cur ? (
              <span className="badge ok" style={{ marginLeft: 8 }}>running</span>
            ) : (
              <span className="badge muted" style={{ marginLeft: 8 }}>idle</span>
            )}
          </div>
          <div className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>
            {cur ? (
              <>
                Checking {cur.total.toLocaleString()} site{cur.total === 1 ? "" : "s"} — fetching each
                one and looking for the ConsentBit script in its <span className="mono">&lt;head&gt;</span>.
              </>
            ) : (
              <>
                Fetches every site on this list and re-checks whether the ConsentBit script is still in
                its <span className="mono">&lt;head&gt;</span>, then marks it live or not live. Runs
                automatically on the 1st and the 15th — next on {nextScheduled()}.
              </>
            )}
          </div>
        </div>

        <span className="chip-row">
          {cur ? (
            <>
              <button
                className="btn"
                disabled={!canManage || !!busy}
                title={canManage ? "Check the next batch now instead of waiting for the schedule" : "Admin role required"}
                onClick={() => act("drain", "drain")}
              >
                {busy === "drain" ? <span className="spinner" /> : "Check next batch"}
              </button>
              <button
                className="btn danger"
                disabled={!canManage || !!busy}
                title={
                  canManage
                    ? "Abandon this run. Results already recorded are kept, but the schedule will NOT resume it — the remaining sites go unchecked until the next run."
                    : "Admin role required"
                }
                // Cancelling is terminal: the drain cron only advances a run that
                // is still 'running'. Stopping a healthy run therefore looks like
                // a pause and behaves like an abort, so it asks first.
                onClick={() => {
                  const left = cur && cur.remaining !== null ? cur.remaining : null;
                  const msg =
                    "Abandon this run?\n\n" +
                    (left !== null ? `${left.toLocaleString()} site(s) would be left unchecked. ` : "") +
                    "The schedule will not pick it up again — it continues on its own if you simply leave it running.";
                  if (confirm(msg)) act("cancel", "cancel");
                }}
              >
                {busy === "cancel" ? <span className="spinner" /> : "Stop"}
              </button>
            </>
          ) : (
            <button
              className="btn primary"
              disabled={!canManage || !!busy}
              title={
                canManage
                  ? `Check all ${(state?.eligible ?? 0).toLocaleString()} sites now`
                  : "Admin role required"
              }
              onClick={() => act("start", "start")}
            >
              {busy === "start" ? <span className="spinner" /> : "Run now"}
            </button>
          )}
          <button className="btn" onClick={() => setOpen((v) => !v)}>
            {open ? "Hide detail" : "Detail"}
          </button>
        </span>
      </div>

      {error && <div className="notice err" style={{ margin: "12px 0 0" }}>{error}</div>}

      {cur && (
        <>
          <div className="sweep-bar" role="progressbar" aria-valuenow={cur.percent} aria-valuemin={0} aria-valuemax={100}>
            <span style={{ width: `${cur.percent}%` }} />
          </div>
          <div className="sweep-counts">
            <span>
              <b>{cur.checked.toLocaleString()}</b> of {cur.total.toLocaleString()} checked ({cur.percent}%)
            </span>
            <span className="badge ok">{cur.present.toLocaleString()} live</span>
            <span className="badge st-past_due">{cur.removed.toLocaleString()} not live</span>
            {cur.unknown > 0 && (
              <span className="badge muted" title="Could not be reached — the site's status was left unchanged">
                {cur.unknown.toLocaleString()} unreachable
              </span>
            )}
            {cur.remaining !== null && cur.remaining > 0 && (
              <span className="muted">{cur.remaining.toLocaleString()} to go</span>
            )}
          </div>
          {/* The single most important thing to know about this panel: it is not
              driving the run, the schedule is. Stated as a notice rather than
              muted small print, because reading it as something that needs
              babysitting leads to clicking Stop, which abandons the run. */}
          <div className="notice ok" style={{ margin: "10px 0 0" }}>
            Running automatically — {state?.batchSize ?? 15} sites every 5 minutes until it finishes.
            Nothing to click; you can close this page. The button below only skips ahead.
          </div>
        </>
      )}

      {!cur && last && (
        <div className="sweep-counts" style={{ marginTop: 12 }}>
          <span className="muted">
            Last {last.status === "cancelled" ? "run (stopped)" : "run"} {fmtWhen(last.finishedAt || last.startedAt)}
            {last.startedBy ? ` by ${last.startedBy}` : last.source === "cron" ? " (scheduled)" : ""}:
          </span>
          <span>
            <b>{last.checked.toLocaleString()}</b> checked
          </span>
          <span className="badge ok">{last.present.toLocaleString()} live</span>
          <span className="badge st-past_due">{last.removed.toLocaleString()} not live</span>
          {last.unknown > 0 && <span className="badge muted">{last.unknown.toLocaleString()} unreachable</span>}
        </div>
      )}

      {!cur && !last && state && (
        <div className="muted" style={{ fontSize: 12.5, marginTop: 12 }}>
          Never run. {state.eligible.toLocaleString()} site{state.eligible === 1 ? "" : "s"} would be checked.
        </div>
      )}

      {open && (
        <div className="sweep-detail">
          <ul>
            <li>
              A site counts as <b>live</b> when the embed is found on the page — the site&apos;s own
              script id in a <span className="mono">src</span>, a script from a consentbit.com host,
              one of the old jsdelivr builds, or an inline loader. Every generation of the embed is
              recognised, so a legacy Webflow or Framer install is not reported as removed.
            </li>
            <li>
              The <span className="mono">&lt;head&gt;</span> is searched first; a script found further
              down the document still counts as installed, and which one it was is recorded per site.
            </li>
            <li>
              A site that <b>cannot be reached</b> is left exactly as it was. Being down, behind auth
              or blocking our fetcher says nothing about whether the banner is installed, so it takes
              three consecutive failed checks before a site is called not live.
            </li>
            <li>
              Sites you have marked <b>Not using ConsentBit</b> are skipped, and a status you set by
              hand is never overwritten by a run.
            </li>
            <li>
              Scheduled runs this month: <b>{state?.autoRunsThisMonth ?? 0}</b> of{" "}
              {state?.maxAutoRunsPerMonth ?? 2}
              {typeof state?.autoRunsDue === "number" &&
                state.autoRunsThisMonth < state.autoRunsDue &&
                " — one is overdue and will start within 5 minutes"}
              . Both are guaranteed: if a scheduled start is ever missed, the next
              five-minute tick picks it up. Running it by hand, here or per-site, is
              never capped.
            </li>
          </ul>

          {(state?.history?.length ?? 0) > 0 && (
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table>
                <thead>
                  <tr>
                    <th>Started</th>
                    <th>By</th>
                    <th>Result</th>
                    <th>Live</th>
                    <th>Not live</th>
                    <th>Unreachable</th>
                  </tr>
                </thead>
                <tbody>
                  {state!.history.map((r) => (
                    <tr key={r.id}>
                      <td className="muted">{fmtWhen(r.startedAt)}</td>
                      <td>{r.startedBy || (r.source === "cron" ? "scheduled" : "—")}</td>
                      <td>
                        <span className={r.status === "done" ? "badge ok" : "badge muted"}>
                          {r.status === "done" ? `${r.checked.toLocaleString()} checked` : r.status}
                        </span>
                      </td>
                      <td>{r.present.toLocaleString()}</td>
                      <td>{r.removed.toLocaleString()}</td>
                      <td className="muted">{r.unknown.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
