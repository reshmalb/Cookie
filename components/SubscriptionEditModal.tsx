"use client";

import { useState } from "react";

export interface EditableSub {
  id: string;
  stripeSubscriptionId: string | null;
  planId: string | null;
  planType: string;
  interval: string;
  status: string;
  amountCents: number | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd?: number | null;
  licenseKey: string | null;
}

const PLAN_IDS = ["free", "basic", "essential", "growth"];
const PLAN_TYPES = ["single", "tier", "bulk", "quantity", "free", "subscription"];
const INTERVALS = ["monthly", "yearly"];
const STATUSES = [
  "active", "trialing", "past_due", "canceled", "unpaid",
  "incomplete", "incomplete_expired", "paused", "pending",
];

/** "2027-01-14T00:00:00Z" → "2027-01-14", which is what <input type="date"> wants. */
function toDateInput(s: string | null) {
  if (!s) return "";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? "" : d.toISOString().slice(0, 10);
}

/** Keeps an unrecognised stored value selectable so saving can't silently rewrite it. */
function withCurrent(options: string[], current: string) {
  return current && !options.includes(current) ? [current, ...options] : options;
}

/**
 * Edits a subscription row.
 *
 * For a LEGACY account — migrated off the old Webflow/Framer system — this is the
 * real record: no live Stripe webhook writes to it, so what is saved here is what
 * the plan is, permanently.
 *
 * For a Stripe-backed account the same columns are a mirror, and the next webhook
 * for the subscription rewrites them. The dialog says which case it is rather than
 * presenting both the same way.
 */
export default function SubscriptionEditModal({
  sub,
  isLegacy,
  onClose,
  onSaved,
}: {
  sub: EditableSub;
  isLegacy: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [planId, setPlanId] = useState((sub.planId || "free").toLowerCase());
  const [planType, setPlanType] = useState((sub.planType || "single").toLowerCase());
  const [interval, setInterval] = useState((sub.interval || "monthly").toLowerCase());
  const [status, setStatus] = useState((sub.status || "active").toLowerCase());
  const [amount, setAmount] = useState(
    sub.amountCents == null ? "" : (sub.amountCents / 100).toFixed(2)
  );
  const [periodEnd, setPeriodEnd] = useState(toDateInput(sub.currentPeriodEnd));
  const [cancelAtEnd, setCancelAtEnd] = useState(Boolean(sub.cancelAtPeriodEnd));
  const [licenseKey, setLicenseKey] = useState(sub.licenseKey || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const amountInvalid = amount !== "" && !/^\d+(\.\d{1,2})?$/.test(amount.trim());

  async function save() {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/subscriptions/${sub.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId,
          planType,
          interval,
          status,
          // Entered in dollars, stored in cents. Math.round avoids 19.99*100 = 1998.9999.
          amountCents: amount.trim() === "" ? null : Math.round(parseFloat(amount) * 100),
          currentPeriodEnd: periodEnd || null,
          cancelAtPeriodEnd: cancelAtEnd ? 1 : 0,
          licenseKey,
        }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Save failed");
      onSaved(`Subscription updated — ${planId} · ${interval} · ${status}.`);
    } catch (e: any) {
      setError(e.message);
      setSaving(false);
    }
  }

  return (
    <div className="overlay" onClick={() => !saving && onClose()}>
      <div
        className="modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxHeight: "85vh", overflowY: "auto" }}
      >
        <h3>
          Edit subscription
          {isLegacy && <span className="badge internal" style={{ marginLeft: 8 }}>legacy</span>}
        </h3>
        <p className="muted mono" style={{ marginTop: 0 }}>{sub.id}</p>

        {isLegacy ? (
          <div className="notice ok">
            Legacy account — migrated off the old Webflow/Framer system. No Stripe
            webhook writes to this row, so what you save here is the plan, permanently.
          </div>
        ) : (
          <div className="notice warn">
            These fields mirror Stripe. Saving here changes only our copy — the next
            webhook for this subscription overwrites it with Stripe&apos;s. Use this to
            correct a row that drifted out of sync, not to change what a customer pays.
          </div>
        )}

        {error && <div className="notice err">{error}</div>}

        <label className="field">
          <span className="lbl">Plan name</span>
          <select className="select" value={planId} onChange={(e) => setPlanId(e.target.value)}>
            {withCurrent(PLAN_IDS, planId).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Billing type</span>
          <select className="select" value={planType} onChange={(e) => setPlanType(e.target.value)}>
            {withCurrent(PLAN_TYPES, planType).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Interval</span>
          <select className="select" value={interval} onChange={(e) => setInterval(e.target.value)}>
            {withCurrent(INTERVALS, interval).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Status</span>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            {withCurrent(STATUSES, status).map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>

        <label className="field">
          <span className="lbl">Amount in dollars — leave empty for none</span>
          <input
            className="input"
            value={amount}
            placeholder="192.00"
            onChange={(e) => setAmount(e.target.value)}
          />
        </label>
        {amountInvalid && <div className="notice err">Amount must look like 192 or 192.00.</div>}

        <label className="field">
          <span className="lbl">Renews on</span>
          <input
            className="input"
            type="date"
            value={periodEnd}
            onChange={(e) => setPeriodEnd(e.target.value)}
          />
        </label>

        <label className="field" style={{ display: "flex", alignItems: "center", gap: 9 }}>
          <input
            type="checkbox"
            checked={cancelAtEnd}
            onChange={(e) => setCancelAtEnd(e.target.checked)}
          />
          <span className="lbl" style={{ margin: 0 }}>Cancels at period end</span>
        </label>

        <label className="field">
          <span className="lbl">Licence key</span>
          <input className="input" value={licenseKey} onChange={(e) => setLicenseKey(e.target.value)} />
        </label>

        <div className="kv" style={{ marginBottom: 16 }}>
          <div className="k">Stripe subscription</div>
          <div className="mono muted">
            {sub.stripeSubscriptionId || "—"}
            <div style={{ fontSize: 12 }}>
              Read-only — it is the key the webhook uses to find this row.
            </div>
          </div>
        </div>

        <div className="chip-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="btn primary" onClick={save} disabled={saving || amountInvalid}>
            {saving ? <span className="spinner" /> : "Save subscription"}
          </button>
        </div>
      </div>
    </div>
  );
}
