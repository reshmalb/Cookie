"use client";

export const runtime = "edge";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Shell from "@/components/Shell";
import SiteLink from "@/components/SiteLink";
import { SiteJumps } from "@/components/CrossLink";
import { useRole } from "@/components/useRole";
import { AgencyDetail, AgencySite, fmtDay } from "@/lib/agency";

/**
 * One agency: what it has brought in since it was tagged, and what it already had.
 *
 * Every site the account owns is listed once, on one side of the effective date.
 * Showing the excluded ones rather than hiding them is deliberate — "why is the
 * count 6 when they have 11 sites" is the first question anyone asks, and the
 * answer should be on the page rather than in someone's memory of the deal.
 */

export default function AgencyDetailPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const router = useRouter();
  const { role } = useRole();
  const canManage = role === "admin";

  const [agency, setAgency] = useState<AgencyDetail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [saving, setSaving] = useState(false);
  const [editDate, setEditDate] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/agencies/${id}`);
      const j = (await res.json()) as { agency?: AgencyDetail; error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Failed to load");
      setAgency(j.agency ?? null);
      setEditDate(String(j.agency?.taggedAt || "").slice(0, 10));
    } catch (e: any) {
      setError(e.message);
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  async function patch(body: Record<string, unknown>, message: string) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch(`/api/agencies/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Save failed");
      setNotice(message);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  if (error && !agency) {
    return <Shell><div className="notice err">{error}</div></Shell>;
  }
  if (!agency) {
    return <Shell><div className="loading-block"><span className="spinner" /> Loading…</div></Shell>;
  }

  const counted = agency.sites.filter((s) => s.countsToward);
  const excluded = agency.sites.filter((s) => !s.countsToward);

  return (
    <Shell>
      <div className="page-head">
        <div>
          <h1>{agency.name || agency.email}</h1>
          <p>
            <a
              href={`/users/${agency.userId}`}
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                router.push(`/users/${agency.userId}`);
              }}
            >
              {agency.email}
            </a>
            {" · agency from "}{fmtDay(agency.taggedAt)}
            {agency.taggedBy && ` · tagged by ${agency.taggedBy}`}
          </p>
        </div>
        <button className="btn" onClick={() => router.push("/agencies")}>← All agencies</button>
      </div>

      {error && <div className="notice err">{error}</div>}
      {notice && <div className="notice ok">{notice}</div>}
      {agency.status !== "active" && (
        <div className="notice warn">
          This relationship ended {fmtDay(agency.removedAt)}. The row is kept because it explains
          any discount given while it ran.
        </div>
      )}

      <div className="stat-strip">
        <Stat label="Sites since tagging" value={counted.length} hint="what the discount is based on" />
        <Stat label="Of those, on a paid plan" value={agency.payingSitesAfter} />
        <Stat label="Sites predating the tag" value={excluded.length} hint="never counted" />
        <Stat
          label="Held at tagging"
          value={agency.baselineSiteCount}
          hint="frozen when the tag was applied"
        />
      </div>

      {/* The effective date is editable here rather than in a dialog: it is the
          field that decides the two counts above, so it belongs next to them. */}
      {canManage && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="section-title" style={{ marginTop: 0 }}>Effective date</div>
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <input
              className="input"
              type="date"
              style={{ maxWidth: 190 }}
              value={editDate}
              onChange={(e) => setEditDate(e.target.value)}
            />
            <button
              className="btn primary"
              disabled={saving || !editDate || editDate === String(agency.taggedAt).slice(0, 10)}
              onClick={() => patch({ taggedAt: editDate }, `Effective date moved to ${editDate}.`)}
            >
              {saving ? <span className="spinner" /> : "Move date"}
            </button>
            <span className="muted" style={{ fontSize: 12 }}>
              Moving it re-splits every site below and re-freezes the held-at-tagging figure.
            </span>
            <span style={{ flex: 1 }} />
            {agency.status === "active" ? (
              <button
                className="btn danger"
                disabled={saving}
                onClick={() => patch({ status: "removed" }, "Agency relationship closed.")}
              >
                End relationship
              </button>
            ) : (
              <button
                className="btn"
                disabled={saving}
                onClick={() => patch({ status: "active" }, "Agency relationship reopened.")}
              >
                Reopen
              </button>
            )}
          </div>
        </div>
      )}

      <SiteTable
        title={`Counting towards the agency — ${counted.length}`}
        sites={counted}
        empty="No sites created since the effective date yet."
      />
      <SiteTable
        title={`Before the agency — ${excluded.length}, not counted`}
        sites={excluded}
        empty="The account had no sites when it was tagged."
        muted
      />
    </Shell>
  );
}

function SiteTable({
  title, sites, empty, muted,
}: {
  title: string; sites: AgencySite[]; empty: string; muted?: boolean;
}) {
  return (
    <>
      <div className="section-title">{title}</div>
      {sites.length === 0 ? (
        <div className="card empty">{empty}</div>
      ) : (
        <div className="table-wrap" style={muted ? { opacity: 0.75 } : undefined}>
          <table>
            <thead>
              <tr>
                <th>Domain</th><th>Organisation</th><th>Plan</th><th>Platform</th>
                <th>Banner</th><th>Created</th>
              </tr>
            </thead>
            <tbody>
              {sites.map((s) => (
                <tr key={s.id} style={{ cursor: "default" }}>
                  <td className="mono">
                    <SiteLink domain={s.domain} />
                    <SiteJumps domain={s.domain} siteId={s.id} exclude={[]} />
                  </td>
                  <td className="muted">{s.orgName || "—"}</td>
                  <td>
                    <span className={`badge plan-${s.plan}`}>{s.plan}</span>
                    {s.planStatus && s.planStatus !== "active" && s.plan !== "free" && (
                      <span className={`badge st-${s.planStatus}`} style={{ marginLeft: 6 }}>
                        {s.planStatus === "canceled" ? "cancelled" : s.planStatus}
                      </span>
                    )}
                  </td>
                  <td><span className={`badge ${s.platform}`}>{s.platform}</span></td>
                  <td>
                    {s.verified
                      ? <span className="badge ok">live</span>
                      : <span className="badge muted">not live</span>}
                  </td>
                  <td className="muted">{fmtDay(s.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="card">
      <div className="stat-label">{label}</div>
      <div className="stat-value">{value.toLocaleString()}</div>
      {hint && <div className="stat-hint">{hint}</div>}
    </div>
  );
}
