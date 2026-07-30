"use client";

/**
 * Which regulation a site's banner runs under, as derived by the worker's
 * deriveRegulation() — NOT a raw column. "GDPR only" and "GDPR + CCPA" both
 * store banner_type='gdpr' and differ only in region_mode, so rendering
 * banner_type directly would mislabel every dual-compliance site.
 */
export type Regulation = "gdpr" | "ccpa" | "both" | "iab";

const LABELS: Record<Regulation, string> = {
  gdpr: "GDPR",
  ccpa: "CCPA",
  both: "GDPR + CCPA",
  iab: "IAB TCF",
};

const TITLES: Record<Regulation, string> = {
  gdpr: "GDPR banner, shown everywhere",
  ccpa: "CCPA banner, shown to US visitors only",
  both: "Both — the CDN serves GDPR to EU visitors and CCPA to US visitors",
  iab: "IAB TCF framework — replaces the standard banner and ignores region routing",
};

export default function RegulationBadge({
  regulation,
}: {
  regulation: string | null | undefined;
}) {
  const r = (regulation || "gdpr") as Regulation;
  if (!LABELS[r]) return <span className="badge muted">{regulation || "—"}</span>;
  return (
    <span className={`badge reg-${r}`} title={TITLES[r]}>
      {LABELS[r]}
    </span>
  );
}
