"use client";

import { useState } from "react";
import Shell from "@/components/Shell";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";
import { useRole } from "@/components/useRole";

/**
 * Offers shown in the top bar of the Webflow app and the Framer plugin.
 *
 * The plugins ask the backend for the current offer each time they open, so an
 * offer made here appears, changes and ends without a new plugin release. An offer
 * is plain content — text, two colours, a link, one image and the choice of a built-in
 * animation — never HTML: the plugins draw it with their own fixed layout.
 */

type Platform = "webflow" | "framer";

interface Offer {
  id: string;
  name: string;
  platforms: Platform[];
  headline: string;
  code: string;
  ctaLabel: string;
  linkUrl: string;
  bgColor: string;
  textColor: string;
  imageData: string;
  imageAlt: string;
  effect?: string | null;
  startsAt: string;
  endsAt: string;
  enabled: number;
  state: "live" | "scheduled" | "ended" | "off";
}

interface Draft {
  id: string;
  name: string;
  platforms: Platform[];
  headline: string;
  code: string;
  ctaLabel: string;
  linkUrl: string;
  bgColor: string;
  textColor: string;
  imageData: string;
  imageAlt: string;
  effect: string; // "" or "frost"
  startsAt: string; // datetime-local value, in this browser's time zone
  endsAt: string;
  enabled: boolean;
}

const MAX_IMAGE_BYTES = 300 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const DEFAULT_BG = "#E6FF7A";
const DEFAULT_TEXT = "#0B0B1A";
/** Colours of the web app dashboard's blue sale bar. */
const FROST_BG = "#0656C7";
const FROST_TEXT = "#FFFFFF";

const STATE: Record<Offer["state"], { label: string; cls: string; title: string }> = {
  live: { label: "live", cls: "ok", title: "Showing in the plugins now" },
  scheduled: { label: "scheduled", cls: "muted", title: "Starts on its start date" },
  ended: { label: "ended", cls: "muted", title: "Past its end date — no longer shown" },
  off: { label: "off", cls: "muted", title: "Switched off — not shown" },
};

/** ISO → value for <input type="datetime-local"> in local time. */
function toLocalInput(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function fmt(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

function emptyDraft(): Draft {
  const start = new Date();
  start.setSeconds(0, 0);
  const end = new Date(start.getTime() + 7 * 24 * 60 * 60 * 1000);
  end.setHours(23, 59, 0, 0);
  return {
    id: "",
    name: "",
    platforms: ["webflow", "framer"],
    headline: "",
    code: "",
    ctaLabel: "Claim Offer →",
    linkUrl: "https://www.consentbit.com/pricing",
    bgColor: FROST_BG,
    textColor: FROST_TEXT,
    imageData: "",
    imageAlt: "",
    effect: "frost",
    startsAt: toLocalInput(start.toISOString()),
    endsAt: toLocalInput(end.toISOString()),
    enabled: true,
  };
}

function draftFrom(o: Offer): Draft {
  return {
    id: o.id,
    name: o.name || "",
    platforms: o.platforms,
    headline: o.headline || "",
    code: o.code || "",
    ctaLabel: o.ctaLabel || "",
    linkUrl: o.linkUrl || "",
    bgColor: o.bgColor || DEFAULT_BG,
    textColor: o.textColor || DEFAULT_TEXT,
    imageData: o.imageData || "",
    imageAlt: o.imageAlt || "",
    effect: o.effect === "frost" ? "frost" : "",
    startsAt: toLocalInput(o.startsAt),
    endsAt: toLocalInput(o.endsAt),
    enabled: !!o.enabled,
  };
}

/** The bar as the plugins draw it (same structure as WOfferBar in both plugins). */
function Preview({ d }: { d: Pick<Draft, "headline" | "code" | "ctaLabel" | "bgColor" | "textColor" | "imageData" | "imageAlt"> & { effect?: string | null } }) {
  const bg = d.bgColor || DEFAULT_BG;
  const fg = d.textColor || DEFAULT_TEXT;
  const box: React.CSSProperties = {
    width: "100%", maxWidth: 560, height: 40, borderRadius: 8, overflow: "hidden",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 12,
    background: d.effect === "frost"
      ? `linear-gradient(90deg, ${bg} 0%, color-mix(in srgb, ${bg} 78%, #4DB2FF) 55%, color-mix(in srgb, ${bg} 55%, #4DB2FF) 100%)`
      : bg,
    color: fg, padding: d.imageData ? 0 : "0 6px 0 12px", whiteSpace: "nowrap",
  };
  if (d.imageData) {
    return (
      <div style={box}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={d.imageData} alt={d.imageAlt || ""} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
      </div>
    );
  }
  return (
    <div style={box}>
      <b style={{ fontSize: 14, textTransform: d.effect === "frost" ? "none" : "uppercase", letterSpacing: ".02em", overflow: "hidden", textOverflow: "ellipsis" }}>
        {d.headline || "Headline"}
      </b>
      {d.code && (
        <span style={{ fontSize: 11, padding: "4px 7px", borderRadius: 5, boxShadow: `inset 0 0 0 1.5px ${fg}` }}>
          Use code <b>{d.code}</b>
        </span>
      )}
      {d.ctaLabel && (
        <span style={{ fontSize: 12, fontWeight: 600, background: fg, color: bg, padding: "7px 12px", borderRadius: 50 }}>
          {d.ctaLabel}
        </span>
      )}
    </div>
  );
}

export default function OffersPage() {
  const { role } = useRole();
  const isAdmin = role === "admin";
  const { data, error, loading, refresh } = useCachedFetch<{ offers?: Offer[] }>("/api/offers");
  const offers = data?.offers || [];

  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  function pickImage(file: File | undefined) {
    setFormError("");
    if (!file) return;
    if (!IMAGE_TYPES.includes(file.type)) {
      setFormError("The image must be a PNG, JPG, WebP or GIF.");
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setFormError(`The image is ${Math.round(file.size / 1024)} KB. Keep it under 300 KB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set("imageData", String(reader.result || ""));
    reader.onerror = () => setFormError("Could not read that file.");
    reader.readAsDataURL(file);
  }

  async function save() {
    if (!draft) return;
    setFormError("");
    const start = new Date(draft.startsAt);
    const end = new Date(draft.endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setFormError("Set both a start and an end date.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, startsAt: start.toISOString(), endsAt: end.toISOString() }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFormError(body?.error || `Could not save (${res.status}).`);
        return;
      }
      setDraft(null);
      invalidateCache("/api/offers");
      refresh();
    } catch (e: any) {
      setFormError(e?.message || "Could not save.");
    } finally {
      setSaving(false);
    }
  }

  async function remove(o: Offer) {
    if (!window.confirm(`Delete the offer "${o.name}"? It disappears from the plugins.`)) return;
    const res = await fetch(`/api/offers?id=${encodeURIComponent(o.id)}`, { method: "DELETE" });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      window.alert(body?.error || `Could not delete (${res.status}).`);
      return;
    }
    invalidateCache("/api/offers");
    refresh();
  }

  const togglePlatform = (p: Platform) =>
    setDraft((d) => (d ? { ...d, platforms: d.platforms.includes(p) ? d.platforms.filter((x) => x !== p) : [...d.platforms, p] } : d));

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>Plugin offers</h1>
          <p className="muted" style={{ margin: "4px 0 0" }}>
            The offer bar at the top of the Webflow app and the Framer plugin. It shows from the start
            date and is removed automatically at the end date. Changes reach the plugins within about
            five minutes — no plugin release needed.
          </p>
        </div>
        {isAdmin && !draft && (
          <button className="btn primary" onClick={() => { setFormError(""); setDraft(emptyDraft()); }}>
            New offer
          </button>
        )}
      </div>

      {error && <div className="notice err">{error}</div>}

      {draft && (
        <div className="card" style={{ marginBottom: 18 }}>
          <h3 style={{ margin: "0 0 14px" }}>{draft.id ? "Edit offer" : "New offer"}</h3>

          <div style={{ marginBottom: 16 }}>
            <span className="muted" style={{ fontSize: 12, display: "block", marginBottom: 6 }}>Preview</span>
            <Preview d={draft} />
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "0 16px" }}>
            <label className="field">
              <span className="lbl">Name (only shown here)</span>
              <input className="input" style={{ width: "100%" }} value={draft.name} maxLength={80}
                onChange={(e) => set("name", e.target.value)} placeholder="New Year offer" />
            </label>
            <div className="field" style={{ marginBottom: 14 }}>
              <span className="lbl" style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>Show in</span>
              <label style={{ marginRight: 16 }}>
                <input type="checkbox" checked={draft.platforms.includes("webflow")} onChange={() => togglePlatform("webflow")} /> Webflow app
              </label>
              <label>
                <input type="checkbox" checked={draft.platforms.includes("framer")} onChange={() => togglePlatform("framer")} /> Framer plugin
              </label>
            </div>
            <label className="field">
              <span className="lbl">Starts</span>
              <input className="input" style={{ width: "100%" }} type="datetime-local" value={draft.startsAt}
                onChange={(e) => set("startsAt", e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Ends (removed from the plugins at this time, your local time)</span>
              <input className="input" style={{ width: "100%" }} type="datetime-local" value={draft.endsAt}
                onChange={(e) => set("endsAt", e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Headline</span>
              <input className="input" style={{ width: "100%" }} value={draft.headline} maxLength={60}
                onChange={(e) => set("headline", e.target.value)} placeholder="New Year sale — 25% off" />
            </label>
            <label className="field">
              <span className="lbl">Coupon code shown (optional)</span>
              <input className="input" style={{ width: "100%" }} value={draft.code} maxLength={24}
                onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="NY25OFF" />
            </label>
            <label className="field">
              <span className="lbl">Button label</span>
              <input className="input" style={{ width: "100%" }} value={draft.ctaLabel} maxLength={24}
                onChange={(e) => set("ctaLabel", e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Link (https, consentbit.com only)</span>
              <input className="input" style={{ width: "100%" }} value={draft.linkUrl} maxLength={500}
                onChange={(e) => set("linkUrl", e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Background colour</span>
              <input type="color" value={draft.bgColor || DEFAULT_BG} onChange={(e) => set("bgColor", e.target.value)} />
              <span className="mono" style={{ marginLeft: 8 }}>{draft.bgColor}</span>
            </label>
            <label className="field">
              <span className="lbl">Text colour</span>
              <input type="color" value={draft.textColor || DEFAULT_TEXT} onChange={(e) => set("textColor", e.target.value)} />
              <span className="mono" style={{ marginLeft: 8 }}>{draft.textColor}</span>
            </label>
          </div>

          <div className="field" style={{ marginBottom: 14 }}>
            <span className="lbl" style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
              Image (optional) — replaces the text layout and fills the whole bar. Design it at
              1120 × 80 px, PNG / JPG / WebP / GIF, under 300 KB.
            </span>
            <input type="file" accept={IMAGE_TYPES.join(",")} onChange={(e) => pickImage(e.target.files?.[0])} />
            {draft.imageData && (
              <button className="btn" style={{ marginLeft: 8 }} onClick={() => set("imageData", "")}>Remove image</button>
            )}
          </div>
          {draft.imageData && (
            <label className="field">
              <span className="lbl">Image description for screen readers</span>
              <input className="input" style={{ width: "100%" }} value={draft.imageAlt} maxLength={140}
                onChange={(e) => set("imageAlt", e.target.value)} placeholder="New Year sale, 25% off with code NY25OFF" />
            </label>
          )}

          <label style={{ display: "block", marginBottom: 14 }}>
            <input
              type="checkbox"
              checked={draft.effect === "frost"}
              onChange={(e) => {
                const on = e.target.checked;
                setDraft((d) => (d ? {
                  ...d,
                  effect: on ? "frost" : "",
                  bgColor: on ? FROST_BG : DEFAULT_BG,
                  textColor: on ? FROST_TEXT : DEFAULT_TEXT,
                } : d));
              }}
            />{" "}
            Frozen burst animation (as on the dashboard): the bar starts frozen, shatters once when the
            plugin opens, then stays blue with falling snow. The preview above does not animate.
          </label>

          <label style={{ display: "block", marginBottom: 14 }}>
            <input type="checkbox" checked={draft.enabled} onChange={(e) => set("enabled", e.target.checked)} /> Switched on
          </label>

          {formError && <div className="notice err" style={{ marginBottom: 12 }}>{formError}</div>}

          <button className="btn primary" disabled={saving} onClick={save}>
            {saving ? <span className="spinner" /> : draft.id ? "Save changes" : "Create offer"}
          </button>
          <button className="btn" style={{ marginLeft: 8 }} disabled={saving} onClick={() => setDraft(null)}>Cancel</button>
        </div>
      )}

      {loading ? (
        <div className="card empty"><span className="spinner" /></div>
      ) : offers.length === 0 ? (
        <div className="card empty">No offers yet. The plugins show no offer bar.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Offer</th>
                <th>Shown in</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Status</th>
                <th>Preview</th>
                {isAdmin && <th />}
              </tr>
            </thead>
            <tbody>
              {offers.map((o) => (
                <tr key={o.id}>
                  <td>{o.name}</td>
                  <td>{o.platforms.map((p) => (p === "webflow" ? "Webflow" : "Framer")).join(", ")}</td>
                  <td>{fmt(o.startsAt)}</td>
                  <td>{fmt(o.endsAt)}</td>
                  <td><span className={`badge ${STATE[o.state].cls}`} title={STATE[o.state].title}>{STATE[o.state].label}</span></td>
                  <td style={{ minWidth: 280 }}><Preview d={o} /></td>
                  {isAdmin && (
                    <td style={{ whiteSpace: "nowrap" }}>
                      <button className="btn" onClick={() => { setFormError(""); setDraft(draftFrom(o)); window.scrollTo({ top: 0 }); }}>Edit</button>
                      <button className="btn danger" style={{ marginLeft: 6 }} onClick={() => remove(o)}>Delete</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Shell>
  );
}
