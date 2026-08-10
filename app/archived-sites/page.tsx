"use client";

import { Suspense, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import { SiteJumps, BackLink } from "@/components/CrossLink";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";

interface ArchivedSite {
  id: string;
  siteId: string;
  domain: string | null;
  name: string | null;
  platform: string | null;
  organizationId: string | null;
  ownerUserId: string | null;
  ownerEmail: string | null;
  reason: string | null;
  archivedBy: string | null;
  archivedAt: string | null;
  consentCount: number | null;
  /** JSON map of table → rows deleted, written after the delete succeeded. */
  deletedCounts: string | null;
}

/** Matches the reason values the edit dialog writes. */
const REASON_LABELS: Record<string, string> = {
  "script-not-added": "Script not added",
  "other-tool": "Added another consent tool",
  cancelled: "Subscription cancelled",
  other: "Other",
};

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(String(s).replace(" ", "T") + (String(s).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

function DeletedSummary({ raw }: { raw: string | null }) {
  const counts = useMemo(() => {
    if (!raw) return null;
    try {
      return JSON.parse(raw) as Record<string, number>;
    } catch {
      return null;
    }
  }, [raw]);
  if (!counts) return <span className="muted">—</span>;
  const total = Object.values(counts).reduce((a, b) => a + (Number(b) || 0), 0);
  const detail = Object.entries(counts)
    .filter(([, n]) => n)
    .map(([t, n]) => `${t}: ${n}`)
    .join("\n");
  return (
    <span className="muted" title={detail}>
      {total.toLocaleString()} rows
    </span>
  );
}

function ArchivedInner() {
  const router = useRouter();
  const params = useSearchParams();
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error, loading, refreshing, refresh } =
    useCachedFetch<{ sites?: ArchivedSite[] }>("/api/archived-sites?" + params.toString());

  const rows = data?.sites ?? [];
  const paged = usePaged(rows);

  const suggestions: Suggestion[] = useMemo(
    () =>
      rows.map((r) => ({
        id: r.id,
        primary: r.domain || r.siteId,
        secondary: r.ownerEmail || undefined,
        haystack: [r.domain, r.name, r.ownerEmail, r.siteId],
      })),
    [rows]
  );

  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value) qs.delete(key);
    else qs.set(key, value);
    router.push("/archived-sites?" + qs.toString());
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Archived sites</h1>
          <p>
            Sites removed from the live tables after being marked as not using ConsentBit. Their
            consent records were copied here first, so nothing was lost.
          </p>
        </div>
      </div>

      <div className="filter-bar">
        <form
          onSubmit={(e) => { e.preventDefault(); setParam("search", search); }}
          className="filter-search"
        >
          <SearchSuggest
            value={search}
            onChange={setSearch}
            onSubmit={() => setParam("search", search)}
            onPick={(s) => { setSearch(s.primary); setParam("search", s.primary); }}
            items={suggestions}
            placeholder="Search domain, owner email or site ID…"
          />
          <button className="btn" type="submit">Search</button>
        </form>
        {params.get("search") && (
          <button className="btn" onClick={() => { setSearch(""); router.push("/archived-sites"); }}>
            Clear
          </button>
        )}
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && <div className="notice err">{error}</div>}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading archived sites…</div>
      ) : rows.length === 0 ? (
        <div className="card empty">
          Nothing archived yet.
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            A site lands here when an admin marks it <b>Script not added</b> or
            <b> Added another consent tool</b> in Domain Activated Sites and confirms the removal.
          </div>
        <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Domain</th>
                  <th>Owner</th>
                  <th>Reason</th>
                  <th>Consents kept</th>
                  <th>Rows removed</th>
                  <th>Archived by</th>
                  <th>Archived</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((r) => (
                  <tr key={r.id} style={{ cursor: "default" }}>
                    <td className="mono">
                      {r.domain ? (
                        <>
                          <SiteLink domain={r.domain} />
                          {/* Sites and Usage read live rows, which are gone for an
                              archived site — those two would land on an empty list. */}
                          <SiteJumps domain={r.domain} exclude={["sites", "usage"]} />
                        </>
                      ) : <span className="muted">—</span>}
                    </td>
                    <td>
                      {/* The User row survives — only the site was removed — so the
                          owner is still worth linking to. */}
                      {r.ownerEmail && r.ownerUserId ? (
                        <a
                          href={`/users/${r.ownerUserId}`}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                            e.preventDefault();
                            router.push(`/users/${r.ownerUserId}`);
                          }}
                        >
                          {r.ownerEmail}
                        </a>
                      ) : (
                        <span className="muted">{r.ownerEmail || "—"}</span>
                      )}
                    </td>
                    <td>
                      <span className="badge muted">
                        {(r.reason && REASON_LABELS[r.reason]) || r.reason || "—"}
                      </span>
                    </td>
                    <td>{(r.consentCount ?? 0).toLocaleString()}</td>
                    <td><DeletedSummary raw={r.deletedCounts} /></td>
                    <td className="mono">{r.archivedBy || <span className="muted">—</span>}</td>
                    <td className="muted">{fmt(r.archivedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="site" onPage={paged.setPage} />
        </>
      )}

      <div className="section-title">What is kept</div>
      <div className="card">
        <ul className="muted" style={{ lineHeight: 1.9, paddingLeft: 20, margin: 0 }}>
          <li>
            <b>Consents kept</b> is the number of consent records copied to
            <span className="mono"> ArchivedConsent</span> before the site was removed. Each is
            stored whole, not summarised, so the compliance trail survives intact.
          </li>
          <li>
            <b>Rows removed</b> counts what was deleted from the live tables — consents, cookies,
            scripts, scans, banner config and licence activations. Hover for the per-table split.
          </li>
          <li>
            The site row itself is kept here in full. The owner, their organization and their
            subscriptions were <b>not</b> touched — only the site was removed.
          </li>
          <li>
            A site with a live subscription can never reach this list: archiving refuses while
            anything is <span className="mono">active</span>, <span className="mono">trialing</span>
            or <span className="mono">past_due</span>.
          </li>
        </ul>
      </div>
    </>
  );
}

export default function ArchivedSitesPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <ArchivedInner />
      </Suspense>
    </Shell>
  );
}
