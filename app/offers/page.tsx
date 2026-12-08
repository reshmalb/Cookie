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
 * is plain content — text, two colours, a link, one image — never HTML: the plugins
 * draw it with their own fixed layout.
 */

type Platform = "webflow" | "framer";
type Theme = "plain" | "winter" | "gold";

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
  startsAt: string;
  endsAt: string;
  enabled: number;
  state: "live" | "scheduled" | "ended" | "off";
  theme?: Theme;
  countdownTo?: string;
  liveText?: string;
  preLead?: string;
  preText?: string;
  preCtaLabel?: string;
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
  startsAt: string; // datetime-local value, in this browser's time zone
  endsAt: string;
  enabled: boolean;
  theme: Theme;
  countdownTo: string; // datetime-local value, or "" for no countdown
  liveText: string;
  preLead: string;
  preText: string;
  preCtaLabel: string;
}

const MAX_IMAGE_BYTES = 300 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const DEFAULT_BG = "#E6FF7A";
const DEFAULT_TEXT = "#0B0B1A";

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

/** Zones the date fields can be typed in. "local" = this browser's own time zone. */
const ZONES: { id: string; label: string }[] = [
  { id: "local", label: "My time (this browser)" },
  { id: "America/Los_Angeles", label: "US Pacific (Seattle, Los Angeles)" },
  { id: "America/New_York", label: "US Eastern (New York)" },
  { id: "Asia/Dubai", label: "Dubai (UTC+4)" },
  { id: "Asia/Kolkata", label: "India (IST)" },
  { id: "UTC", label: "UTC" },
];

/** Offset of `tz` from UTC at the given instant, in ms. */
function zoneOffsetMs(tz: string, at: number) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(at));
  const g = (t: string) => Number(parts.find((x) => x.type === t)?.value);
  return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute"), g("second")) - at;
}

/** A datetime-local value typed in `tz` → the real instant (ISO). "" when it isn't a date. */
function zonedToIso(v: string, tz: string) {
  if (!v) return "";
  if (tz === "local") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? "" : d.toISOString();
  }
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(v);
  if (!m) return "";
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let t = wall - zoneOffsetMs(tz, wall);
  t = wall - zoneOffsetMs(tz, t); // second pass settles daylight-saving edges
  return new Date(t).toISOString();
}

/** An instant (ISO) → the datetime-local value as it reads in `tz`. */
function isoToZoned(iso: string, tz: string) {
  if (!iso) return "";
  if (tz === "local") return toLocalInput(iso);
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  return new Date(t + zoneOffsetMs(tz, t)).toISOString().slice(0, 16);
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
    bgColor: DEFAULT_BG,
    textColor: DEFAULT_TEXT,
    imageData: "",
    imageAlt: "",
    startsAt: toLocalInput(start.toISOString()),
    endsAt: toLocalInput(end.toISOString()),
    enabled: true,
    theme: "plain",
    countdownTo: "",
    liveText: "",
    preLead: "",
    preText: "",
    preCtaLabel: "View offer",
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
    startsAt: toLocalInput(o.startsAt),
    endsAt: toLocalInput(o.endsAt),
    enabled: !!o.enabled,
    theme: o.theme === "winter" || o.theme === "gold" ? o.theme : "plain",
    countdownTo: o.countdownTo ? toLocalInput(o.countdownTo) : "",
    liveText: o.liveText || "",
    preLead: o.preLead || "",
    preText: o.preText || "",
    preCtaLabel: o.preCtaLabel || "",
  };
}

/** The bar as the plugins draw it (same structure as WOfferBar in both plugins). */
function WinterPreview({ d, upcoming }: { d: Partial<Omit<Draft, "enabled" | "platforms" | "startsAt" | "endsAt">>; upcoming: boolean }) {
  const lead = upcoming ? d.preLead : d.headline;
  const text = upcoming ? d.preText : d.liveText;
  const cta = upcoming ? d.preCtaLabel || "View offer" : d.ctaLabel || "Upgrade and save";
  return (
    <div style={{ width: "100%", minHeight: 48, borderRadius: 8, color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", flexWrap: "wrap", gap: "6px 12px", padding: "6px 16px", boxSizing: "border-box", background: "linear-gradient(90deg,#0656C7 0%,#0777E6 55%,#2A8FF0 100%)" }}>
      <span style={{ fontSize: 14 }}><b>{lead || "Lead"}</b> {text}</span>
      {upcoming && (
        <span style={{ display: "inline-flex", gap: 4 }}>
          {["02d", "11h", "36m", "08s"].map((t) => (
            <span key={t} style={{ background: "rgba(2,20,60,.28)", borderRadius: 6, padding: "2px 6px", fontSize: 13, fontWeight: 700 }}>{t}</span>
          ))}
        </span>
      )}
      <span style={{ background: "#fff", color: "#0656C7", borderRadius: 999, padding: "6px 14px", fontSize: 13, fontWeight: 700 }}>{cta} →</span>
    </div>
  );
}

function GoldPreview({ d }: { d: Partial<Omit<Draft, "enabled" | "platforms" | "startsAt" | "endsAt">> }) {
  return (
    <div style={{ width: "100%", maxWidth: 640, height: 40, borderRadius: 8, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", gap: 12, padding: "0 10px", boxSizing: "border-box", whiteSpace: "nowrap", color: "#1A1206", background: "linear-gradient(90deg,#F2B233 0%,#FFD978 50%,#F2B233 100%)" }}>
      <b style={{ fontSize: 15, fontWeight: 800, textTransform: "uppercase", letterSpacing: ".03em", overflow: "hidden", textOverflow: "ellipsis" }}>{d.headline || "Headline"}</b>
      {d.liveText && <span style={{ fontSize: 12, padding: "6px 10px", borderRadius: 6, boxShadow: "inset 0 0 0 1.5px rgba(26,18,6,.55)" }}>{d.liveText}</span>}
      <span style={{ fontSize: 12.5, fontWeight: 600, background: "#0A081B", color: "#fff", padding: "8px 14px", borderRadius: 50 }}>{(d.ctaLabel || "Claim offer").replace(/\s*(→|->|>)+\s*$/, "")} →</span>
    </div>
  );
}

function Preview({ d }: { d: Pick<Draft, "headline" | "code" | "ctaLabel" | "bgColor" | "textColor" | "imageData" | "imageAlt"> & Partial<Omit<Draft, "enabled" | "platforms" | "startsAt" | "endsAt">> }) {
  if (d.theme === "gold") return <GoldPreview d={d} />;
  if (d.theme === "winter") {
    const hasCountdown = !!(d.countdownTo && (d.preLead || d.preText));
    return (
      <div style={{ display: "grid", gap: 6 }}>
        {hasCountdown && <WinterPreview d={d} upcoming />}
        <WinterPreview d={d} upcoming={false} />
      </div>
    );
  }
  const bg = d.bgColor || DEFAULT_BG;
  const fg = d.textColor || DEFAULT_TEXT;
  const box: React.CSSProperties = {
    width: "100%", maxWidth: 560, height: 40, borderRadius: 8, overflow: "hidden",
    display: "flex", alignItems: "center", justifyContent: "center", gap: 12,
    background: bg, color: fg, padding: d.imageData ? 0 : "0 6px 0 12px", whiteSpace: "nowrap",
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
      <b style={{ fontSize: 14, textTransform: "uppercase", letterSpacing: ".02em", overflow: "hidden", textOverflow: "ellipsis" }}>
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
  const [tz, setTz] = useState("local");

  // Changing the zone keeps the same moments and shows them as they read in the new zone.
  function changeZone(next: string) {
    setDraft((d) => d ? {
      ...d,
      startsAt: isoToZoned(zonedToIso(d.startsAt, tz), next),
      endsAt: isoToZoned(zonedToIso(d.endsAt, tz), next),
      countdownTo: isoToZoned(zonedToIso(d.countdownTo, tz), next),
    } : d);
    setTz(next);
  }
  // Under a date field: what the typed value means in the viewer's own time, and in UTC.
  const asMine = (v: string) => {
    const iso = zonedToIso(v, tz);
    if (!iso || tz === "local") return null;
    return (
      <span className="muted" style={{ display: "block", fontSize: 12, marginTop: 4 }}>
        = {new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })} your time · {iso.slice(0, 16).replace("T", " ")} UTC
      </span>
    );
  };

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
    const start = new Date(zonedToIso(draft.startsAt, tz));
    const end = new Date(zonedToIso(draft.endsAt, tz));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
      setFormError("Set both a start and an end date.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/offers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...draft, startsAt: start.toISOString(), endsAt: end.toISOString(), countdownTo: zonedToIso(draft.countdownTo, tz) }),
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

  // Switch an offer off (removed from the apps within about five minutes) or back on, without opening the form.
  async function toggle(o: Offer) {
    const d = draftFrom(o);
    const res = await fetch("/api/offers", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...d, enabled: !o.enabled, startsAt: o.startsAt, endsAt: o.endsAt, countdownTo: o.countdownTo || "" }),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      window.alert(body?.error || `Could not update (${res.status}).`);
      return;
    }
    invalidateCache("/api/offers");
    refresh();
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
          <button className="btn primary" onClick={() => { setFormError(""); setTz("local"); setDraft(emptyDraft()); }}>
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
              <span className="lbl">Type the dates below in</span>
              <select className="input" style={{ width: "100%" }} value={tz} onChange={(e) => changeZone(e.target.value)}>
                {ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="lbl">Starts</span>
              <input className="input" style={{ width: "100%" }} type="datetime-local" value={draft.startsAt}
                onChange={(e) => set("startsAt", e.target.value)} />
              {asMine(draft.startsAt)}
            </label>
            <label className="field">
              <span className="lbl">Ends (removed from the plugins at this time)</span>
              <input className="input" style={{ width: "100%" }} type="datetime-local" value={draft.endsAt}
                onChange={(e) => set("endsAt", e.target.value)} />
              {asMine(draft.endsAt)}
            </label>
            <label className="field">
              <span className="lbl">Look</span>
              <select className="input" style={{ width: "100%" }} value={draft.theme} onChange={(e) => set("theme", e.target.value as Theme)}>
                <option value="plain">Plain bar (colours + optional image)</option>
                <option value="winter">Winter countdown banner (snow + timer)</option>
                <option value="gold">Gold sale bar (rising letters + chip)</option>
              </select>
            </label>
            {draft.theme === "winter" && (
              <>
                <label className="field">
                  <span className="lbl">Countdown to — sale start (optional, between start and end)</span>
                  <input className="input" style={{ width: "100%" }} type="datetime-local" value={draft.countdownTo}
                    onChange={(e) => set("countdownTo", e.target.value)} />
                  {asMine(draft.countdownTo)}
                </label>
                <label className="field">
                  <span className="lbl">Before the sale — bold lead</span>
                  <input className="input" style={{ width: "100%" }} value={draft.preLead} maxLength={40}
                    onChange={(e) => set("preLead", e.target.value)} placeholder="Year-End Sale:" />
                </label>
                <label className="field">
                  <span className="lbl">Before the sale — text (shown wide panels only)</span>
                  <input className="input" style={{ width: "100%" }} value={draft.preText} maxLength={80}
                    onChange={(e) => set("preText", e.target.value)} placeholder="up to 25% off your plan. Starts in" />
                </label>
                <label className="field">
                  <span className="lbl">Before the sale — button</span>
                  <input className="input" style={{ width: "100%" }} value={draft.preCtaLabel} maxLength={24}
                    onChange={(e) => set("preCtaLabel", e.target.value)} />
                </label>
                <label className="field">
                  <span className="lbl">Once live — text after the headline</span>
                  <input className="input" style={{ width: "100%" }} value={draft.liveText} maxLength={80}
                    onChange={(e) => set("liveText", e.target.value)} placeholder="15% off monthly, 25% off yearly plans" />
                </label>
              </>
            )}
            {draft.theme === "gold" && (
              <label className="field">
                <span className="lbl">Chip text (outlined, next to the headline; optional)</span>
                <input className="input" style={{ width: "100%" }} value={draft.liveText} maxLength={80}
                  onChange={(e) => set("liveText", e.target.value)} placeholder="15% monthly · 25% yearly" />
              </label>
            )}
            <label className="field">
              <span className="lbl">{draft.theme === "winter" ? "Once live — bold headline" : "Headline"}</span>
              <input className="input" style={{ width: "100%" }} value={draft.headline} maxLength={60}
                onChange={(e) => set("headline", e.target.value)} placeholder={draft.theme === "gold" ? "Year-End Sale · Up to 25% off" : "New Year sale — 25% off"} />
            </label>
            {draft.theme === "plain" && <label className="field">
              <span className="lbl">Coupon code shown (optional)</span>
              <input className="input" style={{ width: "100%" }} value={draft.code} maxLength={24}
                onChange={(e) => set("code", e.target.value.toUpperCase())} placeholder="NY25OFF" />
            </label>}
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
            {draft.theme === "plain" && <>
            <label className="field">
              <span className="lbl">Background colour</span>
              <input type="color" value={draft.bgColor || DEFAULT_BG} onChange={(e) => set("bgColor", e.target.value)} />
              <span className="mono" style={{ marginLeft: 8 }}>{draft.bgColor}</span>
            </label>
            <label className="field">
              <span className="lbl">Text colour</span>
              <input type="color" value={draft.textColor || DEFAULT_TEXT} onChange={(e) => set("textColor", e.target.value)} />
              <span className="mono" style={{ marginLeft: 8 }}>{draft.textColor}</span>
            </label></>}
          </div>

          {draft.theme === "plain" && <div className="field" style={{ marginBottom: 14 }}>
            <span className="lbl" style={{ display: "block", fontSize: 12, color: "var(--muted)", marginBottom: 6 }}>
              Image (optional) — replaces the text layout and fills the whole bar. Design it at
              1120 × 80 px, PNG / JPG / WebP / GIF, under 300 KB.
            </span>
            <input type="file" accept={IMAGE_TYPES.join(",")} onChange={(e) => pickImage(e.target.files?.[0])} />
            {draft.imageData && (
              <button className="btn" style={{ marginLeft: 8 }} onClick={() => set("imageData", "")}>Remove image</button>
            )}
          </div>}
          {draft.theme === "plain" && draft.imageData && (
            <label className="field">
              <span className="lbl">Image description for screen readers</span>
              <input className="input" style={{ width: "100%" }} value={draft.imageAlt} maxLength={140}
                onChange={(e) => set("imageAlt", e.target.value)} placeholder="New Year sale, 25% off with code NY25OFF" />
            </label>
          )}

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
                      <button className="btn" onClick={() => { setFormError(""); setTz("local"); setDraft(draftFrom(o)); window.scrollTo({ top: 0 }); }}>Edit</button>
                      <button className="btn" style={{ marginLeft: 6 }} onClick={() => toggle(o)}
                        title={o.enabled ? "Remove the banner from the apps now (you can switch it back on)" : "Show the banner again"}>
                        {o.enabled ? "Switch off" : "Switch on"}
                      </button>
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
