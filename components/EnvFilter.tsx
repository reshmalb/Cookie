"use client";

/**
 * Live vs staging filter, shared by every section that lists domains.
 *
 * The values map 1:1 onto STAGING_FILTERS in the worker's staging.js, which is
 * the same pattern list the Cookie Checker section uses — so "staging" means the
 * same thing everywhere and a domain can't be staging on one page and live on
 * another.
 *
 * "Live domains" means "in no staging group at all", never merely "not in the one
 * being asked about", and a site with no hostname is excluded from both sides
 * rather than quietly counted as live.
 */
export const ENV_OPTIONS = [
  { v: "all", label: "Live + staging" },
  { v: "live", label: "Live domains" },
  { v: "staging", label: "Staging — any" },
  { v: "staging-webflow", label: "Staging — Webflow (.webflow.io)" },
  { v: "staging-framer", label: "Staging — Framer (.framer.website)" },
  { v: "staging-other", label: "Staging — other / local" },
];

export default function EnvFilter({
  value,
  onChange,
  /** Overrides the "all" label where the page needs different wording. */
  allLabel,
}: {
  value: string;
  onChange: (v: string) => void;
  allLabel?: string;
}) {
  return (
    <select className="select" value={value} onChange={(e) => onChange(e.target.value)}>
      {ENV_OPTIONS.map((o) => (
        <option key={o.v} value={o.v}>
          {o.v === "all" && allLabel ? allLabel : o.label}
        </option>
      ))}
    </select>
  );
}
