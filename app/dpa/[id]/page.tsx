"use client";

export const runtime = "edge";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";
import SignaturePad from "@/components/SignaturePad";
import { DPA_STATUS_LABEL, DpaStatusBadge, fmtDay } from "@/components/DpaStatus";

interface DpaRequest {
  id: string;
  userId: string;
  accountEmail: string | null;
  companyName: string;
  addressLine: string;
  city: string;
  postalCode: string | null;
  country: string;
  registrationNumber: string | null;
  vatNumber: string | null;
  companySize: string | null;
  website: string;
  siteIds: string[];
  signatoryName: string;
  signatoryTitle: string;
  signatoryEmail: string;
  privacyContactName: string | null;
  privacyContactEmail: string | null;
  representative: string | null;
  agreementType: string | null;
  customerRole: "controller" | "processor";
  regions: string[];
  neededBy: string | null;
  notes: string | null;
  adminNotes: string | null;
  status: string;
  createdAt: string;
  updatedAt: string | null;
  updatedBy: string | null;
  publishedAt: string | null;
  publishedBy: string | null;
}

interface AccountSite {
  id: string; name: string; domain: string; plan?: string | null; planStatus?: string | null;
  planPeriodEnd?: string | null; platform: string;
}
interface Account {
  id: string;
  email: string;
  organizations: { id: string; name: string; sites: AccountSite[]; subscriptions: { id: string; planId: string | null; interval: string; status: string; currentPeriodEnd: string | null }[] }[];
}
interface DpaDoc {
  id: string; dpaVersion: string; sizeBytes: number; fileName: string; signerName: string | null; signerTitle: string | null;
  signedDate: string | null; createdAt: string; createdBy: string | null; emailedTo: string | null; emailedAt: string | null; emailError: string | null;
}
interface Detail {
  request: DpaRequest;
  account: Account | null;
  /** Plan per site as the customer sees it (looked up by site, like the web app). */
  sites: {
    id: string; label: string; plan: string; planStatus: string | null; planPeriodEnd?: string | null;
    /** The live subscription for this site belongs to a different organization. */
    billedToOtherOrg?: boolean; subscriptionOrgId?: string | null;
  }[];
  documents: DpaDoc[];
  settingsMissing: string[];
  dpaVersion: string;
  /** Open [PLACEHOLDERS] in the master text; publishing is refused while any remain. */
  draftPlaceholders?: string[];
}

const EDIT_FIELDS: { key: keyof DpaRequest; label: string; required?: boolean; wide?: boolean }[] = [
  { key: "companyName", label: "Company legal name", required: true, wide: true },
  { key: "addressLine", label: "Registered address", required: true, wide: true },
  { key: "city", label: "City", required: true },
  { key: "postalCode", label: "Postal code" },
  { key: "country", label: "Country", required: true },
  { key: "registrationNumber", label: "Registration number" },
  { key: "vatNumber", label: "VAT / Tax ID" },
  { key: "website", label: "Website", required: true },
  { key: "signatoryName", label: "Signatory name", required: true },
  { key: "signatoryTitle", label: "Signatory job title", required: true },
  { key: "signatoryEmail", label: "Signatory email", required: true },
  { key: "privacyContactName", label: "Privacy contact name" },
  { key: "privacyContactEmail", label: "Privacy contact email" },
  { key: "representative", label: "Customer's EU / UK representative", wide: true },
];

function planBadge(plan?: string | null) {
  const p = String(plan || "free").toLowerCase();
  return <span className={`badge plan-${p}`}>{p}</span>;
}

function pdfBlobUrl(b64: string) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
}

export default function DpaDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { role } = useRole();
  const isAdmin = role === "admin";
  const { data, error, loading, refresh } = useCachedFetch<Detail>(`/api/dpa/${id}`);
  const { data: settings } = useCachedFetch<{ signer: { name: string; title: string; signature: string } }>("/api/dpa/settings");

  const r = data?.request;
  const [form, setForm] = useState<Partial<DpaRequest>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [signer, setSigner] = useState({ name: "", title: "", date: "", signature: "" });
  const [saveSigner, setSaveSigner] = useState(true);
  const [emailCustomer, setEmailCustomer] = useState(true);
  const [busy, setBusy] = useState<"" | "preview" | "publish">("");
  const [pdfMsg, setPdfMsg] = useState<{ ok: boolean; text: string } | null>(null);
  // The generated (not yet uploaded) PDF shown on the page. Cleared whenever the
  // details or the signature change, so what gets uploaded is what was viewed.
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewMissing, setPreviewMissing] = useState<string[]>([]);

  useEffect(() => {
    setPreviewUrl((old) => {
      if (old) URL.revokeObjectURL(old);
      return null;
    });
  }, [signer.name, signer.title, signer.date, signer.signature, r?.id, r?.updatedAt]);

  useEffect(() => {
    if (r) setForm(r);
  }, [r]);

  useEffect(() => {
    const s = settings?.signer;
    if (!s) return;
    setSigner((v) => v.name && v.title && v.signature && v.date ? v : ({
      name: v.name || s.name,
      title: v.title || s.title,
      signature: v.signature || s.signature,
      date: v.date || new Date().toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }),
    }));
  }, [settings]);

  const dirty = useMemo(() => {
    if (!r) return false;
    return Object.keys(form).some((k) => JSON.stringify((form as any)[k] ?? null) !== JSON.stringify((r as any)[k] ?? null));
  }, [form, r]);

  const reload = () => {
    invalidateCache("/api/dpa");
    refresh();
  };

  const patch = async (body: Record<string, unknown>) => {
    setSaving(true);
    setMsg(null);
    try {
      const res = await fetch(`/api/dpa/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!res.ok || j?.success === false) throw new Error(j?.error || "Save failed");
      setMsg({ ok: true, text: "Saved." });
      reload();
    } catch (e: any) {
      setMsg({ ok: false, text: e?.message || "Save failed" });
    } finally {
      setSaving(false);
    }
  };

  const saveDetails = () => {
    if (!r) return;
    const body: Record<string, unknown> = {};
    for (const f of EDIT_FIELDS) if ((form as any)[f.key] !== (r as any)[f.key]) body[f.key] = (form as any)[f.key] ?? "";
    if (form.customerRole !== r.customerRole) body.customerRole = form.customerRole;
    if (JSON.stringify(form.siteIds) !== JSON.stringify(r.siteIds)) body.siteIds = form.siteIds;
    if ((form.adminNotes ?? "") !== (r.adminNotes ?? "")) body.adminNotes = form.adminNotes ?? "";
    // Editing the details moves a fresh request into "in progress".
    if (r.status === "received") body.status = "in_progress";
    patch(body);
  };

  const runPdf = async (publish: boolean) => {
    if (publish && !confirm(`Upload the signed DPA to ${r?.companyName}'s dashboard (Profile → DPA)${emailCustomer ? ` and email it to ${r?.signatoryEmail}` : ""}?`)) return;
    setBusy(publish ? "publish" : "preview");
    setPdfMsg(null);
    try {
      const res = await fetch("/api/dpa/pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, publish, email: publish && emailCustomer, saveSigner, signer }),
      });
      const j = await res.json();
      if (!res.ok || j?.success === false) throw new Error(j?.error || "Failed to build the PDF");
      if (!publish) {
        const url = pdfBlobUrl(j.pdfBase64);
        setPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return url;
        });
        setPreviewMissing(j.settingsMissing || []);
        setPdfMsg(null);
      } else {
        setPreviewUrl((old) => {
          if (old) URL.revokeObjectURL(old);
          return null;
        });
        const em = j.emailed;
        setPdfMsg({
          ok: !em || em.ok,
          text: `Uploaded — the customer can now download it from Profile → DPA.${em ? (em.ok ? ` Emailed to ${r?.signatoryEmail}.` : ` Email NOT sent: ${em.error}`) : ""}`,
        });
        reload();
      }
      if (saveSigner) invalidateCache("/api/dpa/settings");
    } catch (e: any) {
      setPdfMsg({ ok: false, text: e?.message || "Failed" });
    } finally {
      setBusy("");
    }
  };

  if (loading) return <Shell><div className="loading-block"><span className="spinner" /> Loading DPA request…</div></Shell>;
  if (!r) return <Shell><div className="notice err">{error || "DPA request not found"}</div><Link className="back-link" href="/dpa">← DPA requests</Link></Shell>;

  const requested = new Set(form.siteIds || []);
  const sitesForCheck = data?.sites || [];
  const missing = data?.settingsMissing || [];
  const draftOpen = data?.draftPlaceholders || [];
  const canPublish = isAdmin && !draftOpen.length && !missing.length && signer.name.trim() && signer.title.trim() && signer.signature && !dirty;

  return (
    <Shell>
      <Link className="back-link" href="/dpa">← DPA requests</Link>
      <div className="page-head">
        <div>
          <h1>{r.companyName}</h1>
          <p>
            Submitted {fmtDay(r.createdAt)} by <span className="mono">{r.accountEmail || "—"}</span> · request <span className="mono">{r.id}</span>
            {r.updatedBy && <> · last edited by {r.updatedBy} {fmtDay(r.updatedAt)}</>}
          </p>
        </div>
        <div className="chip-row" style={{ gap: 8 }}>
          <DpaStatusBadge status={r.status} />
          {isAdmin && (
            <select className="select" value={r.status} onChange={(e) => patch({ status: e.target.value })} disabled={saving} title="Set status by hand, e.g. Signed by both once the customer returns their countersigned copy">
              {Object.entries(DPA_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
            </select>
          )}
        </div>
      </div>

      {error && <div className="notice err">{error}</div>}

      <div className="grid cols-2" style={{ alignItems: "start" }}>
        {/* ── Request from the customer + account / plans ─────────────── */}
        <div>
          <div className="card">
            <div className="section-title" style={{ marginTop: 0 }}>What the customer asked for</div>
            <div className="kv">
              <div className="k">Agreement</div>
              <div>{r.agreementType === "customer_template" ? <><span className="badge internal">their own template</span> — they will email their DPA to web@consentbit.com</> : "ConsentBit standard DPA"}</div>
              <div className="k">Website</div>
              <div>
                {r.siteIds.length ? (
                  r.siteIds.map((sid) => {
                    const s = data?.sites.find((x) => x.id === sid);
                    return (
                      <div key={sid} className="chip-row" style={{ gap: 6 }}>
                        <span className="mono">{s?.label || r.website}</span>
                        {s ? planBadge(s.plan) : <span className="badge st-canceled" title="This site is no longer in the account">site removed</span>}
                        {s?.planStatus && <span className={`badge st-${s.planStatus}`}>{s.planStatus}</span>}
                      </div>
                    );
                  })
                ) : (() => {
                  // Requests sent before the site picker existed only carry the typed website.
                  const host = (v: string) => String(v || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
                  const s = data?.sites.find((x) => host(x.label) === host(r.website));
                  return (
                    <div className="chip-row" style={{ gap: 6 }}>
                      <span className="mono">{r.website}</span>
                      {s ? planBadge(s.plan) : <span className="badge muted" title="Not a site in this account">not in account</span>}
                      {s?.planStatus && <span className={`badge st-${s.planStatus}`}>{s.planStatus}</span>}
                    </div>
                  );
                })()}
              </div>
              <div className="k">Consent collected in</div><div>{r.regions.join(", ") || "—"}</div>
              <div className="k">Needed by</div><div>{r.neededBy ? fmtDay(r.neededBy) : "—"}</div>
              <div className="k">Company size</div><div>{r.companySize || "—"}</div>
              <div className="k">Customer notes</div><div style={{ whiteSpace: "pre-wrap" }}>{r.notes || "—"}</div>
            </div>
          </div>

          <div className="card" style={{ marginTop: 14 }}>
            <div className="row-between">
              <div className="section-title" style={{ margin: 0 }}>1 · Check the plan</div>
              {data?.account && <Link className="btn" href={`/users/${data.account.id}`}>Open user</Link>}
            </div>
            {!data?.account ? (
              <div className="notice warn" style={{ marginTop: 10 }}>The requesting account no longer exists (user {r.userId}).</div>
            ) : (
              <>
                <div className="muted" style={{ fontSize: 12, margin: "8px 0 10px" }}>
                  Account <span className="mono">{data.account.email}</span>. Sites ticked below are named in the DPA; none ticked = every site in the account.
                </div>
                {data.account.organizations.map((org) => (
                  <div key={org.id} style={{ marginBottom: 12 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>{org.name}</div>
                    <div className="table-wrap">
                      <table>
                        <thead><tr><th style={{ width: 28 }} /><th>Site</th><th>Plan</th><th>Status</th><th>Period ends</th></tr></thead>
                        <tbody>
                          {org.sites.map((s) => (
                            <tr key={s.id} style={{ cursor: "default" }}>
                              <td>
                                <input
                                  type="checkbox"
                                  checked={requested.has(s.id)}
                                  disabled={!isAdmin}
                                  onChange={() => setForm((f) => {
                                    const cur = new Set(f.siteIds || []);
                                    if (cur.has(s.id)) cur.delete(s.id); else cur.add(s.id);
                                    return { ...f, siteIds: sitesForCheck.map((x) => x.id).filter((x) => cur.has(x)) };
                                  })}
                                />
                              </td>
                              <td className="mono">{s.domain || s.name}</td>
                              {(() => {
                                const e = sitesForCheck.find((x) => x.id === s.id);
                                const plan = e ? e.plan : s.plan;
                                const status = e ? e.planStatus : s.planStatus;
                                return (
                                  <>
                                    <td>
                                      {planBadge(plan)}
                                      {e?.billedToOtherOrg && (
                                        <div>
                                          <span className="badge internal" style={{ marginTop: 4 }} title={`The live subscription for this site belongs to another organization (${e.subscriptionOrgId}). The customer sees this plan; the site was probably moved without its subscription.`}>
                                            billed to another org
                                          </span>
                                        </div>
                                      )}
                                    </td>
                                    <td>{status ? <span className={`badge st-${status}`}>{status}</span> : <span className="muted">—</span>}</td>
                                    <td className="muted">{fmtDay(e ? e.planPeriodEnd : s.planPeriodEnd)}</td>
                                  </>
                                );
                              })()}
                            </tr>
                          ))}
                          {org.sites.length === 0 && <tr><td colSpan={5} className="muted">No sites</td></tr>}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
                {data.account.organizations.length === 0 && <div className="muted">No organizations.</div>}
              </>
            )}
          </div>
        </div>

        {/* ── Editable company details ─────────────────────────────────── */}
        <div className="card">
          <div className="section-title" style={{ marginTop: 0 }}>2 · Edit company details</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0 12px" }}>
            {EDIT_FIELDS.map((f) => (
              <label className="field" key={f.key} style={f.wide ? { gridColumn: "1 / -1" } : undefined}>
                <span className="lbl">{f.label}{f.required ? " *" : ""}</span>
                <input
                  className="input"
                  value={String((form as any)[f.key] ?? "")}
                  disabled={!isAdmin}
                  onChange={(e) => setForm((s) => ({ ...s, [f.key]: e.target.value }))}
                />
              </label>
            ))}
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="lbl">Customer&apos;s role (picks the SCC module)</span>
              <select className="select" value={form.customerRole || "controller"} disabled={!isAdmin} onChange={(e) => setForm((s) => ({ ...s, customerRole: e.target.value as any }))}>
                <option value="controller">Controller — Module Two</option>
                <option value="processor">Processor for another controller (agency) — Module Three</option>
              </select>
            </label>
            <label className="field" style={{ gridColumn: "1 / -1" }}>
              <span className="lbl">Internal notes (not in the PDF)</span>
              <textarea className="input" rows={3} value={form.adminNotes ?? ""} disabled={!isAdmin} onChange={(e) => setForm((s) => ({ ...s, adminNotes: e.target.value }))} />
            </label>
          </div>
          {msg && <div className={`notice ${msg.ok ? "ok" : "err"}`}>{msg.text}</div>}
          {isAdmin && (
            <button className="btn primary" onClick={saveDetails} disabled={!dirty || saving}>
              {saving ? <span className="spinner" /> : dirty ? "Save changes" : "No changes"}
            </button>
          )}
        </div>
      </div>

      {/* ── Sign & publish ──────────────────────────────────────────────── */}
      <div className="section-title">3 · Sign for ConsentBit — draw or upload a signature</div>
      <div className="card">
        {draftOpen.length > 0 && (
          <div className="notice warn">
            The DPA master is still a draft (Erik&apos;s plan v1.12), so it can&apos;t be signed or sent yet. {draftOpen.length} placeholder{draftOpen.length === 1 ? "" : "s"} still open, e.g. {draftOpen.slice(0, 3).join(" ")}. Preview still works.
          </div>
        )}
        {missing.length > 0 && (
          <div className="notice warn">
            ConsentBit details missing: {missing.join(", ")}. Fill them in on the <Link href="/dpa">DPA requests</Link> page (top card) before publishing. Preview still works.
          </div>
        )}
        {dirty && <div className="notice warn">You have unsaved company-detail changes. Save them first — the PDF is built from the saved details.</div>}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "0 12px", maxWidth: 760 }}>
          <label className="field">
            <span className="lbl">Signer name *</span>
            <input className="input" value={signer.name} disabled={!isAdmin} onChange={(e) => setSigner((s) => ({ ...s, name: e.target.value }))} />
          </label>
          <label className="field">
            <span className="lbl">Signer title *</span>
            <input className="input" value={signer.title} disabled={!isAdmin} placeholder="e.g. Managing Member" onChange={(e) => setSigner((s) => ({ ...s, title: e.target.value }))} />
          </label>
          <label className="field">
            <span className="lbl">Signature date</span>
            <input className="input" value={signer.date} disabled={!isAdmin} onChange={(e) => setSigner((s) => ({ ...s, date: e.target.value }))} />
          </label>
        </div>
        <div className="lbl muted" style={{ fontSize: 12, marginBottom: 6 }}>Signature * — draw it below, or click “Upload image” for a scanned signature (PNG/JPEG)</div>
        <SignaturePad value={signer.signature} onChange={(v) => setSigner((s) => ({ ...s, signature: v }))} disabled={!isAdmin} />

        <div style={{ display: "flex", gap: 18, flexWrap: "wrap", margin: "16px 0" }}>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={saveSigner} disabled={!isAdmin} onChange={(e) => setSaveSigner(e.target.checked)} />
            Remember this signer and signature
          </label>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
            <input type="checkbox" checked={emailCustomer} disabled={!isAdmin} onChange={(e) => setEmailCustomer(e.target.checked)} />
            Email the PDF to the signatory ({r.signatoryEmail})
          </label>
        </div>

        {pdfMsg && <div className={`notice ${pdfMsg.ok ? "ok" : "err"}`}>{pdfMsg.text}</div>}
        {isAdmin ? (
          <button className="btn primary" onClick={() => runPdf(false)} disabled={!!busy || dirty}>
            {busy === "preview" ? <span className="spinner" /> : previewUrl ? "Generate again" : "Generate & view signed DPA"}
          </button>
        ) : (
          <div className="muted">Only an admin can sign and upload.</div>
        )}
      </div>

      {/* ── Step 4: view, then confirm ──────────────────────────────────── */}
      {previewUrl && (
        <>
          <div className="section-title">4 · View the signed DPA, then confirm</div>
          <div className="card">
            {previewMissing.length > 0 && (
              <div className="notice warn">
                Missing ConsentBit details show as [NOT SET] in the PDF: {previewMissing.join(", ")}. Fill them in on the DPA requests page before uploading.
              </div>
            )}
            <iframe
              src={previewUrl}
              title="Signed DPA preview"
              style={{ width: "100%", height: 720, border: "1px solid var(--border, #e5e7eb)", borderRadius: 8, background: "#fff" }}
            />
            <div className="chip-row" style={{ gap: 8, marginTop: 14 }}>
              <button className="btn primary" onClick={() => runPdf(true)} disabled={!!busy || !canPublish} title={canPublish ? "" : draftOpen.length ? "The DPA master is still a draft" : "Needs the ConsentBit details, signer name, title and signature"}>
                {busy === "publish" ? <span className="spinner" /> : r.publishedAt ? "Confirm & upload new version to customer" : "Confirm & upload to customer's dashboard"}
              </button>
              <a className="btn" href={previewUrl} download={`ConsentBit-DPA-${r.companyName.replace(/[^\w]+/g, "-")}-preview.pdf`}>Download preview</a>
              <span className="muted" style={{ fontSize: 12 }}>
                Uploads to {r.accountEmail || "the customer"}&apos;s Profile → DPA{emailCustomer ? ` and emails ${r.signatoryEmail}` : ""}.
              </span>
            </div>
          </div>
        </>
      )}

      {/* ── Published PDFs ─────────────────────────────────────────────── */}
      <div className="section-title">Published PDFs</div>
      {data?.documents?.length ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Published</th><th>By</th><th>Signed by</th><th>Version</th><th>Size</th><th>Email</th><th /></tr></thead>
            <tbody>
              {data.documents.map((d, i) => (
                <tr key={d.id} style={{ cursor: "default" }}>
                  <td>{fmtDay(d.createdAt)} {i === 0 && <span className="badge ok">current</span>}</td>
                  <td>{d.createdBy || "—"}</td>
                  <td>{d.signerName}{d.signerTitle ? `, ${d.signerTitle}` : ""}<div className="muted" style={{ fontSize: 11 }}>{d.signedDate}</div></td>
                  <td>v{d.dpaVersion}</td>
                  <td className="muted">{Math.round(d.sizeBytes / 1024)} KB</td>
                  <td>
                    {d.emailedAt ? <span className="badge ok">sent to {d.emailedTo}</span>
                      : d.emailError ? <span className="badge st-canceled" title={d.emailError}>not sent</span>
                      : <span className="muted">—</span>}
                  </td>
                  <td><a className="btn" href={`/api/dpa/pdf?docId=${encodeURIComponent(d.id)}`} target="_blank" rel="noopener noreferrer">Open PDF</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card empty">Nothing published yet. The customer sees “Not ready yet” in their DPA tab.</div>
      )}
    </Shell>
  );
}
