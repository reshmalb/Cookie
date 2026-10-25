"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";
import { useRole } from "@/components/useRole";
import { DPA_STATUS_LABEL as STATUS_LABEL, DpaStatusBadge as StatusBadge, fmtDay } from "@/components/DpaStatus";

interface DpaRow {
  id: string;
  userId: string;
  accountEmail: string | null;
  companyName: string;
  country: string;
  website: string;
  signatoryName: string;
  signatoryEmail: string;
  agreementType: string | null;
  regions: string[];
  neededBy: string | null;
  status: string;
  createdAt: string;
  publishedAt: string | null;
  documents: number;
}

interface Settings {
  fields: { key: string; label: string; optional?: boolean }[];
  settings: Record<string, string>;
  missing: string[];
}

function SettingsCard() {
  const { role } = useRole();
  const { data, error, refresh } = useCachedFetch<Settings>("/api/dpa/settings");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (data?.settings) setForm(data.settings);
  }, [data]);

  const missing = data?.missing || [];
  const save = async () => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch("/api/dpa/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: form }),
      });
      const j = await res.json();
      if (!res.ok || j?.success === false) throw new Error(j?.error || "Save failed");
      setMsg({ ok: true, text: j.missing?.length ? `Saved. Still missing: ${j.missing.join(", ")}` : "Saved." });
      invalidateCache("/api/dpa");
      refresh();
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "Save failed" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="row-between">
        <div>
          <strong>ConsentBit details in the DPA</strong>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            {missing.length
              ? `Missing — a DPA can't be published until these are set: ${missing.join(", ")}`
              : "All set. These go into every signed copy (parties, Annex I, sections 6 and 13)."}
          </div>
        </div>
        <button className="btn" onClick={() => setOpen((v) => !v)}>{open ? "Close" : role === "admin" ? "Edit" : "View"}</button>
      </div>
      {error && <div className="notice err" style={{ marginTop: 10 }}>{error}</div>}
      {open && data && (
        <div style={{ marginTop: 16 }}>
          {data.fields.map((f) => (
            <label className="field" key={f.key}>
              <span className="lbl">{f.label}{f.optional ? " (optional)" : " *"}</span>
              <input
                className="input"
                value={form[f.key] || ""}
                disabled={role !== "admin"}
                onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
              />
            </label>
          ))}
          {msg && <div className={`notice ${msg.ok ? "ok" : "err"}`}>{msg.text}</div>}
          {role === "admin" && (
            <button className="btn primary" onClick={save} disabled={saving}>
              {saving ? <span className="spinner" /> : "Save details"}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface DpaNotice {
  id: string; kind: "subprocessor" | "dpa_change"; subject: string; effectiveDate: string; status: string;
  recipientCount: number; sentCount: number; failedCount: number; createdAt: string; createdBy: string | null;
}

const NOTICE_KIND: Record<DpaNotice["kind"], string> = {
  subprocessor: "Sub-processor change (DPA 6.2)",
  dpa_change: "DPA change that reduces protection (DPA 13.2)",
};

function isoInDays(days: number) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

// The DPA promises customers 30 days' email notice before a sub-processor change or a
// change that reduces their protection. This card writes that email and sends it to
// every customer account; each recipient is logged on the server as proof.
function NoticeCard() {
  const { role } = useRole();
  const { data, error, refresh } = useCachedFetch<{ notices: DpaNotice[]; recipientCount: number; minNoticeDays: number }>("/api/dpa/notice");
  const minDays = data?.minNoticeDays || 30;
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ kind: "subprocessor" as DpaNotice["kind"], subject: "", message: "", effectiveDate: isoInDays(31), testEmail: "" });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const post = async (payload: Record<string, unknown>) => {
    const res = await fetch("/api/dpa/notice", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j?.success === false) throw new Error(j?.error || "Request failed");
    return j;
  };

  const sendAll = async (id: string, retryFailed = false) => {
    setBusy("send");
    setMsg(null);
    try {
      let j = await post({ action: "send", id, retryFailed });
      while (j.remaining > 0) {
        setMsg({ ok: true, text: `Sending… ${j.sent} sent, ${j.remaining} to go` });
        j = await post({ action: "send", id });
      }
      setMsg({ ok: !j.failed, text: j.failed ? `Done: ${j.sent} sent, ${j.failed} failed. Use "Retry failed".` : `Done: sent to ${j.sent} customers.` });
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "Send failed" });
    } finally {
      setBusy("");
      refresh();
    }
  };

  const run = async (action: "test" | "create") => {
    setBusy(action);
    setMsg(null);
    try {
      const j = await post({ action, ...form, testEmail: form.testEmail || undefined });
      if (action === "test") {
        setMsg({ ok: true, text: `Test copy sent to ${j.sentTo}.` });
      } else {
        if (!window.confirm(`Send this notice to ${j.recipientCount} customer account emails now?`)) {
          setMsg({ ok: true, text: "Saved as a draft. Send it from the list below when ready." });
          refresh();
          return;
        }
        await sendAll(j.id);
        setForm((s) => ({ ...s, subject: "", message: "" }));
      }
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "Failed" });
    } finally {
      setBusy((b) => (b === action ? "" : b));
    }
  };

  const notices = data?.notices || [];
  return (
    <div className="card" style={{ marginBottom: 18 }}>
      <div className="row-between">
        <div>
          <strong>Change notices to customers</strong>
          <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>
            Required by the DPA at least {minDays} days before a sub-processor is added or replaced (6.2), or before a
            change that reduces customers&apos; protection (13.2). Goes to {data ? data.recipientCount : "…"} customer account emails.
          </div>
        </div>
        {role === "admin" && <button className="btn" onClick={() => setOpen((v) => !v)}>{open ? "Close" : "New notice"}</button>}
      </div>
      {error && <div className="notice err" style={{ marginTop: 10 }}>{error}</div>}
      {open && role === "admin" && (
        <div style={{ marginTop: 16, maxWidth: 760 }}>
          <label className="field">
            <span className="lbl">Type *</span>
            <select className="select" value={form.kind} onChange={(e) => setForm((s) => ({ ...s, kind: e.target.value as DpaNotice["kind"] }))}>
              {Object.entries(NOTICE_KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="lbl">Subject *</span>
            <input className="input" value={form.subject} placeholder="e.g. ConsentBit is adding a new sub-processor" onChange={(e) => setForm((s) => ({ ...s, subject: e.target.value }))} />
          </label>
          <label className="field">
            <span className="lbl">What is changing *</span>
            <textarea className="input" rows={6} value={form.message}
              placeholder="Name the provider, what it does, where it processes data and which Visitor data it receives; or describe the DPA change."
              onChange={(e) => setForm((s) => ({ ...s, message: e.target.value }))} />
          </label>
          <label className="field">
            <span className="lbl">Takes effect on * (at least {minDays} days from today)</span>
            <input className="input" type="date" min={isoInDays(minDays)} value={form.effectiveDate} onChange={(e) => setForm((s) => ({ ...s, effectiveDate: e.target.value }))} />
          </label>
          <label className="field">
            <span className="lbl">Test copy to (optional, defaults to your login email)</span>
            <input className="input" value={form.testEmail} onChange={(e) => setForm((s) => ({ ...s, testEmail: e.target.value }))} />
          </label>
          <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
            The email adds the effective date, a link to consentbit.com/dpa (Annex III) and how to object (6.3). Update the DPA text first, then send.
          </div>
          <div className="chip-row" style={{ gap: 8 }}>
            <button className="btn" onClick={() => run("test")} disabled={!!busy}>{busy === "test" ? <span className="spinner" /> : "Send test copy"}</button>
            <button className="btn primary" onClick={() => run("create")} disabled={!!busy}>{busy === "create" || busy === "send" ? <span className="spinner" /> : "Send to all customers"}</button>
          </div>
        </div>
      )}
      {msg && <div className={`notice ${msg.ok ? "ok" : "err"}`} style={{ marginTop: 10 }}>{msg.text}</div>}
      {notices.length > 0 && (
        <div className="table-wrap" style={{ marginTop: 14 }}>
          <table>
            <thead><tr><th>Created</th><th>Type</th><th>Subject</th><th>Takes effect</th><th>Sent</th><th>Status</th><th /></tr></thead>
            <tbody>
              {notices.map((n) => (
                <tr key={n.id}>
                  <td>{fmtDay(n.createdAt)}{n.createdBy ? ` · ${n.createdBy}` : ""}</td>
                  <td>{n.kind === "subprocessor" ? "Sub-processor" : "DPA change"}</td>
                  <td>{n.subject}</td>
                  <td>{n.effectiveDate}</td>
                  <td>{n.sentCount}/{n.recipientCount}{n.failedCount ? ` (${n.failedCount} failed)` : ""}</td>
                  <td>{n.status}</td>
                  <td>
                    {role === "admin" && n.status !== "sent" && (
                      <button className="btn" disabled={!!busy} onClick={() => sendAll(n.id, n.failedCount > 0)}>
                        {n.failedCount ? "Retry failed" : n.status === "draft" ? "Send" : "Resume"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DpaList() {
  const router = useRouter();
  const sp = useSearchParams();
  const status = sp.get("status") || "";
  const search = sp.get("search") || "";
  const [q, setQ] = useState(search);
  const qs = new URLSearchParams();
  if (status) qs.set("status", status);
  if (search) qs.set("search", search);
  const { data, error, loading, refreshing, refresh } = useCachedFetch<{ requests: DpaRow[]; counts: Record<string, number> }>(
    `/api/dpa${qs.toString() ? "?" + qs.toString() : ""}`
  );
  const rows = data?.requests || [];

  const setParam = (k: string, v: string) => {
    const p = new URLSearchParams(sp.toString());
    if (v) p.set(k, v); else p.delete(k);
    router.push(`/dpa${p.toString() ? "?" + p.toString() : ""}`);
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>DPA requests</h1>
          <p>
            Signed-copy requests from customers (web app → Profile → DPA). Check the account&apos;s plans, correct
            the company details, sign for ConsentBit and publish the PDF to the customer&apos;s DPA tab.
          </p>
        </div>
      </div>

      <SettingsCard />
      <NoticeCard />

      <div className="filter-bar">
        <select className="select" value={status} onChange={(e) => setParam("status", e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, l]) => (
            <option key={k} value={k}>{l}{data?.counts?.[k] && !status ? ` (${data.counts[k]})` : ""}</option>
          ))}
        </select>
        <form onSubmit={(e) => { e.preventDefault(); setParam("search", q.trim()); }} style={{ display: "contents" }}>
          <input className="filter-search" placeholder="Company, email, website or request id" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn" type="submit">Search</button>
        </form>
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading DPA requests…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">No DPA requests{status || search ? " match these filters" : " yet"}.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Submitted</th>
                <th>Company</th>
                <th>Signatory</th>
                <th>Account</th>
                <th>Agreement</th>
                <th>Needed by</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} onClick={() => router.push(`/dpa/${r.id}`)} style={{ cursor: "pointer" }}>
                  <td className="muted" style={{ whiteSpace: "nowrap" }}>{fmtDay(r.createdAt)}</td>
                  <td>
                    <Link href={`/dpa/${r.id}`} onClick={(e) => e.stopPropagation()}><strong>{r.companyName}</strong></Link>
                    <div className="muted" style={{ fontSize: 11 }}>{r.country} · {r.website}</div>
                  </td>
                  <td>
                    {r.signatoryName}
                    <div className="muted mono" style={{ fontSize: 11 }}>{r.signatoryEmail}</div>
                  </td>
                  <td className="mono">{r.accountEmail || "—"}</td>
                  <td>
                    {r.agreementType === "customer_template"
                      ? <span className="badge internal" title="They want us to sign their own DPA">their template</span>
                      : <span className="badge muted">standard</span>}
                  </td>
                  <td className="muted">{r.neededBy ? fmtDay(r.neededBy) : "—"}</td>
                  <td>
                    <StatusBadge status={r.status} />
                    {r.publishedAt && <div className="muted" style={{ fontSize: 11 }}>published {fmtDay(r.publishedAt)}</div>}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <Link
                      className={`btn ${r.documents > 0 ? "" : "primary"}`}
                      href={`/dpa/${r.id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {r.documents > 0 ? "View / re-sign" : "Review & sign"}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

export default function DpaPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <DpaList />
      </Suspense>
    </Shell>
  );
}
