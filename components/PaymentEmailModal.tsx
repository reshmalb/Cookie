"use client";

import { useState } from "react";

export interface PaymentEmailTarget {
  invoiceId: string;
  email: string | null;
  customerName: string | null;
  domain: string | null;
  /** Emails this invoice has already had, shown so nobody double-sends by accident. */
  sentSoFar: number;
}

/** The dashboard's default wording — the webhook's first reminder, naming the site. */
function defaults(t: PaymentEmailTarget) {
  const name = (t.customerName || "").trim().split(/\s+/)[0] || "there";
  const site = t.domain ? ` for ${t.domain}` : "";
  return {
    subject: "Action required: Payment failed for your ConsentBit subscription",
    body:
      `Hi ${name},\n\n` +
      `We were unable to process your recent payment for your ConsentBit subscription${site}.\n\n` +
      `This may be due to an expired card or insufficient funds. Please update your payment details to avoid any interruption in your service.\n\n` +
      `If you've already updated your payment, you can ignore this message.\n\n` +
      `Best regards,\nSupport Team`,
  };
}

interface Preview {
  html: string;
  subject: string;
  canSend: boolean;
  from: string | null;
}

/**
 * Compose → preview → confirm. The preview is rendered by the worker from the
 * same code that sends, so what is shown is exactly what the customer receives.
 * Nothing is sent before "Confirm & send".
 */
export default function PaymentEmailModal({
  target,
  onClose,
  onSent,
}: {
  target: PaymentEmailTarget;
  onClose: () => void;
  onSent: (message: string) => void;
}) {
  const d = defaults(target);
  const [to, setTo] = useState(target.email || "");
  const [subject, setSubject] = useState(d.subject);
  const [body, setBody] = useState(d.body);
  const [includeButton, setIncludeButton] = useState(true);
  const [step, setStep] = useState<"edit" | "preview">("edit");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const invalid = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim()) || !subject.trim() || !body.trim();

  async function post(extra: Record<string, unknown>) {
    const res = await fetch("/api/transactions/email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ invoiceId: target.invoiceId, to: to.trim(), subject, body, includeButton, ...extra }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok || j.error) throw new Error(j.error || `Request failed (${res.status})`);
    return j;
  }

  async function showPreview() {
    setBusy(true);
    setError("");
    try {
      setPreview((await post({ preview: true })) as Preview);
      setStep("preview");
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    setBusy(true);
    setError("");
    try {
      await post({});
      onSent(`Email sent to ${to.trim()}.`);
    } catch (e: any) {
      setError(e.message);
      setBusy(false);
    }
  }

  return (
    <div className="overlay" onClick={() => !busy && onClose()}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxHeight: "90vh", overflowY: "auto", maxWidth: 680 }}>
        <h3>Email customer about failed payment</h3>
        <p className="muted mono" style={{ marginTop: 0 }}>
          {target.invoiceId} · {step === "edit" ? "step 1 of 2: edit" : "step 2 of 2: preview & confirm"}
        </p>

        {target.sentSoFar > 0 && (
          <div className="notice warn">
            This invoice has already had {target.sentSoFar} email{target.sentSoFar === 1 ? "" : "s"}.
          </div>
        )}
        {error && <div className="notice err">{error}</div>}

        {step === "edit" ? (
          <>
            <label className="field">
              <span className="lbl">To</span>
              <input className="input" value={to} onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Subject</span>
              <input className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} />
            </label>
            <label className="field">
              <span className="lbl">Message — a blank line starts a new paragraph</span>
              <textarea
                className="input"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                rows={12}
                maxLength={5000}
                style={{ resize: "vertical", fontFamily: "inherit", lineHeight: 1.5 }}
              />
            </label>
            <label className="field" style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <input type="checkbox" checked={includeButton} onChange={(e) => setIncludeButton(e.target.checked)} />
              <span className="lbl" style={{ margin: 0 }}>Include the “Update Payment Method” button</span>
            </label>
            <div className="chip-row" style={{ justifyContent: "space-between" }}>
              <button className="btn" onClick={() => { setSubject(d.subject); setBody(d.body); }} disabled={busy}>
                Reset to default
              </button>
              <span className="chip-row">
                <button className="btn" onClick={onClose} disabled={busy}>Cancel</button>
                <button className="btn primary" onClick={showPreview} disabled={busy || invalid}>
                  {busy ? <span className="spinner" /> : "Preview →"}
                </button>
              </span>
            </div>
          </>
        ) : preview && (
          <>
            {!preview.canSend && (
              <div className="notice err">
                Sending is not set up: the admin server has no Brevo API key. Add it with{" "}
                <span className="mono">npx wrangler secret put BREVO_API_KEY</span> in Admin-Dashboard-Server.
              </div>
            )}
            <div className="kv" style={{ marginBottom: 10, fontSize: 13 }}>
              <div><span className="muted">From: </span>{preview.from || "—"}</div>
              <div><span className="muted">To: </span><b>{to.trim()}</b></div>
              <div><span className="muted">Subject: </span><b>{preview.subject}</b></div>
            </div>
            <iframe
              title="Email preview"
              srcDoc={preview.html}
              // No scripts, no navigation — it is only a rendering of the email.
              sandbox=""
              style={{ width: "100%", height: 460, border: "1px solid var(--border)", borderRadius: 10, background: "#f0f4f8" }}
            />
            <div className="chip-row" style={{ justifyContent: "flex-end", marginTop: 12 }}>
              <button className="btn" onClick={() => setStep("edit")} disabled={busy}>← Edit</button>
              <button className="btn primary" onClick={send} disabled={busy || !preview.canSend}>
                {busy ? <span className="spinner" /> : `Confirm & send to ${to.trim()}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
