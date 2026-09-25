"use client";

export const runtime = "edge";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import Shell from "@/components/Shell";
import { useRole } from "@/components/useRole";
import SiteLink from "@/components/SiteLink";
import RegulationBadge from "@/components/RegulationBadge";
import SiteEditModal from "@/components/SiteEditModal";
import SiteAltDomains from "@/components/SiteAltDomains";
import { SiteJumps } from "@/components/CrossLink";
import SubscriptionEditModal from "@/components/SubscriptionEditModal";
import { formatPeriod, renewsIn } from "@/lib/period";
import TagAgencyModal from "@/components/TagAgencyModal";

interface SiteRow {
  id: string; name: string; domain: string; customDomain: string | null; stagingUrl: string | null;
  // How customDomain was established, and when. Optional: an older Worker deploy
  // does not send them.
  customDomainSource?: string | null; customDomainDetectedAt?: string | null;
  platform: string; rawPlatform: string | null;
  verified: number; isLegacy: number; legacySource: string | null; createdAt: string | null;
  bannerType: string | null; regionMode: string | null; regulation: string;
  /**
   * Tier of the subscription governing this site — the org may have several, and
   * one pinned to a site wins. Optional: an older Worker deploy does not send it.
   */
  plan?: string | null; planStatus?: string | null;
  /** That subscription's billing window, passed through to the site editor. */
  planPeriodStart?: string | null; planPeriodEnd?: string | null;
}
interface Sub {
  id: string; stripeSubscriptionId: string | null; planId: string | null; planType: string;
  /** Optional: an older Worker deploy doesn't send it. */
  stripeCustomerId?: string | null;
  interval: string; status: string; currentPeriodEnd: string | null;
  /** Start of the billing window. Optional: an older Worker deploy sends only the end. */
  currentPeriodStart?: string | null;
  cancelAtPeriodEnd: number | null; amountCents: number | null; licenseKey: string | null;
  /**
   * What Stripe last actually said, as opposed to `status`, which is our entitlement
   * decision. `status` deliberately flattens past_due to 'active' so a customer inside
   * Stripe's retry window keeps their banner — so these two are the only way to see that
   * a payment is failing. Optional: an older Worker deploy does not send them.
   */
  stripeStatus?: string | null;
  stripeStatusAt?: string | null;
}
interface Org { id: string; name: string; createdAt: string | null; sites: SiteRow[]; subscriptions: Sub[]; }
/** A cookie-checker scan this user claimed by verifying their email. */
interface Scan {
  id: string; scanId: string; siteUrl: string | null; scannedUrl: string | null;
  purpose: string | null; claimedAt: string | null; scanDate: string | null;
  emailedAt: string | null; grade: string | null; totalCookies: number | null;
}
/**
 * The agency tag, when this account has one. Null for almost every user —
 * an agency is a tag ON a user account, not a separate kind of record.
 */
interface AgencyTag {
  id: string; name: string | null; taggedAt: string; status: string;
  sitesAfter: number; sitesBefore: number; payingSitesAfter: number;
}
interface Detail {
  id: string; email: string; billingEmail: string | null; name: string | null; isLegacy: number;
  agency?: AgencyTag | null;
  scans: Scan[];
  createdAt: string | null; updatedAt: string | null;
  orgCount: number; siteCount: number; platforms: string[];
  organizations: Org[];
  memberOf: { organizationId: string; role: string; joinedAt: string | null }[];
  sessionCount: number;
  feedback: { id: string; message: string; createdAt: string | null }[];
}

function fmt(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleString();
}

export default function UserDetailPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id || "");
  const router = useRouter();
  const { role } = useRole();
  const canManage = role === "admin";
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // edit state
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [billingEmail, setBillingEmail] = useState("");
  const [saving, setSaving] = useState(false);

  // per-row edit state for the organizations and sites below the profile
  const [editingOrg, setEditingOrg] = useState<string | null>(null);
  const [orgName, setOrgName] = useState("");
  const [savingOrg, setSavingOrg] = useState(false);
  const [editingSite, setEditingSite] = useState<SiteRow | null>(null);
  const [tagging, setTagging] = useState(false);
  const [editingSub, setEditingSub] = useState<Sub | null>(null);

  // delete-user state
  const [showDelete, setShowDelete] = useState(false);
  const [confirmEmail, setConfirmEmail] = useState("");
  const [deleting, setDeleting] = useState(false);

  // delete-sites state
  const [selectedSites, setSelectedSites] = useState<Set<string>>(new Set());
  const [showDeleteSites, setShowDeleteSites] = useState(false);
  const [deletingSites, setDeletingSites] = useState(false);

  async function load() {
    setError("");
    try {
      const res = await fetch(`/api/users/${id}`);
      const j = (await res.json()) as Detail & { error?: string };
      if (!res.ok) throw new Error(j.error || "Failed to load");
      setDetail(j);
      setName(j.name || "");
      setEmail(j.email);
      setBillingEmail(j.billingEmail || "");
    } catch (e: any) {
      setError(e.message);
    }
  }

  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  async function save() {
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/users/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, billingEmail }),
      });
      const j = (await res.json()) as {
        user?: Detail; error?: string; cascade?: Record<string, number>;
      };
      if (!res.ok) throw new Error(j.error || "Save failed");
      setDetail(j.user!);
      setBillingEmail(j.user?.billingEmail || "");
      setEditing(false);
      // Spell out the follow-on rows a rename touched rather than just "saved".
      const cascade = Object.entries(j.cascade || {});
      setNotice(
        cascade.length
          ? `User updated. Also updated: ${cascade.map(([k, n]) => `${k} (${n})`).join(", ")}.`
          : "User updated."
      );
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }

  async function saveOrg(orgId: string) {
    setSavingOrg(true);
    setError("");
    setNotice("");
    try {
      const res = await fetch(`/api/orgs/${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: orgName }),
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Save failed");
      setEditingOrg(null);
      setNotice("Organization renamed.");
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSavingOrg(false);
    }
  }

  async function doDelete() {
    if (!detail) return;
    setDeleting(true);
    setError("");
    try {
      const res = await fetch(`/api/users/${id}?confirm=${encodeURIComponent(confirmEmail)}`, {
        method: "DELETE",
      });
      const j = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(j.error || "Delete failed");
      router.replace("/users");
    } catch (e: any) {
      setError(e.message);
      setDeleting(false);
    }
  }

  function toggleSite(siteId: string) {
    setSelectedSites((prev) => {
      const next = new Set(prev);
      if (next.has(siteId)) next.delete(siteId);
      else next.add(siteId);
      return next;
    });
  }

  function toggleAllSites(siteIds: string[], checked: boolean) {
    setSelectedSites((prev) => {
      const next = new Set(prev);
      for (const sid of siteIds) {
        if (checked) next.add(sid);
        else next.delete(sid);
      }
      return next;
    });
  }

  async function doDeleteSites() {
    if (!selectedSites.size) return;
    setDeletingSites(true);
    setError("");
    setNotice("");
    try {
      const ids = [...selectedSites].join(",");
      const res = await fetch(`/api/sites?ids=${encodeURIComponent(ids)}`, { method: "DELETE" });
      const j = (await res.json()) as { error?: string; sites?: { domain: string }[] };
      if (!res.ok) throw new Error(j.error || "Delete failed");
      const count = j.sites?.length ?? selectedSites.size;
      setNotice(`Deleted ${count} site${count === 1 ? "" : "s"} and all their data.`);
      setSelectedSites(new Set());
      setShowDeleteSites(false);
      await load();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDeletingSites(false);
    }
  }

  if (error && !detail) {
    return (
      <Shell>
        <Link className="back-link" href="/users">← Back to users</Link>
        <div className="notice err">{error}</div>
      </Shell>
    );
  }

  if (!detail) {
    return (
      <Shell>
        <div className="loading-block"><span className="spinner" /> Loading user…</div>
      </Shell>
    );
  }

  return (
    <Shell>
      <Link className="back-link" href="/users">← Back to users</Link>

      <div className="page-head">
        <div>
          <h1>
            {detail.name || detail.email}
            {detail.isLegacy ? (
              <span
                className="badge internal"
                style={{ marginLeft: 10, verticalAlign: "middle" }}
                title="Migrated off the old Webflow/Framer system — plan edits here are permanent"
              >
                legacy
              </span>
            ) : null}
            {/* Only shown while the relationship is running; an ended one is
                still on the Agencies page under "Ended", where its dates are. */}
            {detail.agency && detail.agency.status === "active" ? (
              <span
                className="badge ok"
                style={{ marginLeft: 10, verticalAlign: "middle" }}
                title={`Agency since ${fmt(detail.agency.taggedAt)} — ${detail.agency.sitesAfter} site(s) counting, ${detail.agency.sitesBefore} predating the tag`}
              >
                agency
              </span>
            ) : null}
          </h1>
          <p className="mono">{detail.id}</p>
        </div>
        {canManage && (
          <div className="chip-row">
            {!editing && <button className="btn" onClick={() => setEditing(true)}>Edit</button>}
            {/* Tagging from here is the common path — you are usually looking at
                the account when you decide. An already-tagged one links to its
                page instead, where the date and the site split live. */}
            {detail.agency && detail.agency.status === "active" ? (
              <button className="btn" onClick={() => router.push(`/agencies/${detail.agency!.id}`)}>
                Agency ({detail.agency.sitesAfter} site{detail.agency.sitesAfter === 1 ? "" : "s"})
              </button>
            ) : (
              <button className="btn" onClick={() => setTagging(true)}>Tag as agency</button>
            )}
            <button className="btn danger" onClick={() => setShowDelete(true)}>Delete everywhere</button>
          </div>
        )}
      </div>

      {notice && <div className="notice ok">{notice}</div>}
      {error && <div className="notice err">{error}</div>}

      {/* Profile / edit */}
      <div className="card">
        {editing ? (
          <>
            <label className="field">
              <span className="lbl">Name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Email</span>
              <input className="input" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label className="field">
              <span className="lbl">Billing email — leave empty to bill the account email</span>
              <input
                className="input"
                value={billingEmail}
                placeholder={email}
                onChange={(e) => setBillingEmail(e.target.value)}
              />
            </label>
            {email.trim().toLowerCase() !== detail.email.toLowerCase() && (
              <div className="notice warn">
                Changing the account email revokes any pending login code and cancels an
                in-flight ownership transfer, and moves the billing email on this account and
                its sites wherever it mirrored the old address. It does <b>not</b> touch
                Stripe — update the customer there separately.
              </div>
            )}
            <div className="chip-row">
              <button className="btn primary" onClick={save} disabled={saving}>
                {saving ? <span className="spinner" /> : "Save changes"}
              </button>
              <button
                className="btn"
                onClick={() => {
                  setEditing(false);
                  setName(detail.name || "");
                  setEmail(detail.email);
                  setBillingEmail(detail.billingEmail || "");
                }}
              >
                Cancel
              </button>
            </div>
          </>
        ) : (
          <div className="kv">
            <div className="k">Email</div><div>{detail.email}</div>
            <div className="k">Billing email</div>
            <div>
              {detail.billingEmail
                ? detail.billingEmail
                : <span className="muted">not set — invoices go to the account email</span>}
            </div>
            <div className="k">Name</div><div>{detail.name || "—"}</div>
            <div className="k">Platforms</div>
            <div className="chip-row">
              {detail.platforms.length
                ? detail.platforms.map((p) => <span key={p} className={`badge ${p}`}>{p}</span>)
                : <span className="badge muted">no sites</span>}
            </div>
            <div className="k">Organizations</div><div>{detail.orgCount}</div>
            <div className="k">Sites</div><div>{detail.siteCount}</div>
            <div className="k">Active sessions</div><div>{detail.sessionCount}</div>
            <div className="k">Created</div><div>{fmt(detail.createdAt)}</div>
            <div className="k">Updated</div><div>{fmt(detail.updatedAt)}</div>
          </div>
        )}
      </div>

      {/* Organizations + sites + subscriptions */}
      <div className="row-between" style={{ alignItems: "flex-end" }}>
        <div className="section-title" style={{ marginBottom: 0 }}>Organizations & sites</div>
        {canManage && selectedSites.size > 0 && (
          <button className="btn danger" onClick={() => setShowDeleteSites(true)}>
            Delete {selectedSites.size} selected site{selectedSites.size === 1 ? "" : "s"}
          </button>
        )}
      </div>
      <div style={{ height: 12 }} />
      {detail.organizations.length === 0 ? (
        <div className="card empty">No owned organizations.</div>
      ) : (
        detail.organizations.map((org) => (
          <div className="card" key={org.id} style={{ marginBottom: 14 }}>
            <div className="row-between">
              {editingOrg === org.id ? (
                <div style={{ display: "flex", gap: 8, flex: 1, minWidth: 240 }}>
                  <input
                    className="input"
                    value={orgName}
                    onChange={(e) => setOrgName(e.target.value)}
                    aria-label="Organization name"
                  />
                  <button
                    className="btn primary"
                    onClick={() => saveOrg(org.id)}
                    disabled={savingOrg || !orgName.trim()}
                  >
                    {savingOrg ? <span className="spinner" /> : "Save"}
                  </button>
                  <button className="btn" onClick={() => setEditingOrg(null)} disabled={savingOrg}>
                    Cancel
                  </button>
                </div>
              ) : (
                <div>
                  <b>{org.name}</b>
                  {canManage && (
                    <button
                      className="btn"
                      style={{ marginLeft: 10, padding: "3px 9px", fontSize: 12 }}
                      onClick={() => { setEditingOrg(org.id); setOrgName(org.name || ""); }}
                    >
                      Rename
                    </button>
                  )}
                  <div className="mono muted">{org.id}</div>
                </div>
              )}
              <span className="muted">{fmt(org.createdAt)}</span>
            </div>

            {org.sites.length > 0 && (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table>
                  <thead>
                    <tr>
                      {canManage && (
                        <th style={{ width: 34 }}>
                          <input
                            type="checkbox"
                            aria-label="Select all sites in this org"
                            checked={org.sites.every((s) => selectedSites.has(s.id))}
                            onChange={(e) => toggleAllSites(org.sites.map((s) => s.id), e.target.checked)}
                          />
                        </th>
                      )}
                      <th>Domain</th><th>Name</th><th>Platform</th><th>Regulation</th><th>Verified</th><th>Legacy</th>
                      {canManage && <th style={{ width: 60 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {org.sites.map((s) => (
                      <tr
                        key={s.id}
                        style={{ cursor: canManage ? "pointer" : "default" }}
                        className={selectedSites.has(s.id) ? "row-selected" : ""}
                        onClick={canManage ? () => toggleSite(s.id) : undefined}
                      >
                        {canManage && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Select ${s.domain}`}
                              checked={selectedSites.has(s.id)}
                              onChange={() => toggleSite(s.id)}
                            />
                          </td>
                        )}
                        <td className="mono">
                          <SiteLink domain={s.domain} />
                          <SiteAltDomains
                            domain={s.domain}
                            customDomain={s.customDomain}
                            stagingUrl={s.stagingUrl}
                            customDomainSource={s.customDomainSource}
                            customDomainDetectedAt={s.customDomainDetectedAt}
                          />
                          <SiteJumps domain={s.domain} siteId={s.id} exclude={["users"]} />
                        </td>
                        <td>{s.name}</td>
                        <td><span className={`badge ${s.platform}`}>{s.rawPlatform || s.platform}</span></td>
                        <td><RegulationBadge regulation={s.regulation} /></td>
                        <td>{s.verified ? <span className="badge ok">yes</span> : <span className="badge muted">no</span>}</td>
                        <td>{s.isLegacy ? <span className="badge muted">{s.legacySource || "legacy"}</span> : "—"}</td>
                        {canManage && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <button
                              className="btn"
                              style={{ padding: "3px 9px", fontSize: 12 }}
                              onClick={() => setEditingSite(s)}
                            >
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {org.subscriptions.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Subscriptions</div>
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Plan name</th><th>Billing type</th><th>Interval</th><th>Status</th>
                        <th>Amount</th><th style={{ minWidth: 150 }}>Plan period</th><th>License</th><th>Stripe IDs</th>
                        {canManage && <th style={{ width: 60 }} />}
                      </tr>
                    </thead>
                    <tbody>
                      {org.subscriptions.map((s) => (
                        <tr key={s.id} style={{ cursor: "default" }}>
                          {/* planId is the tier the customer bought; planType next to
                              it is the billing shape, which is a different axis. */}
                          <td>
                            {s.planId
                              ? <span className={`badge plan-${s.planId}`}>{s.planId}</span>
                              : <span className="badge muted">—</span>}
                          </td>
                          <td>{s.planType}</td>
                          <td>{s.interval}</td>
                          <td>
                            <span className={`badge st-${s.status}`}>
                              {s.status === "canceled" ? "cancelled" : s.status}
                            </span>
                            {s.cancelAtPeriodEnd ? (
                              <span className="badge internal" style={{ marginLeft: 6 }}>ends at period</span>
                            ) : null}
                            {/* Only shown when Stripe disagrees with us. Agreement is the
                                normal case and a second identical badge on every row would
                                just be noise — the point is to make disagreement obvious. */}
                            {s.stripeStatus &&
                             s.stripeStatus.toLowerCase() !== s.status.toLowerCase() ? (
                              <span
                                className={`badge st-${s.stripeStatus}`}
                                style={{ marginLeft: 6 }}
                                title={
                                  `Stripe says "${s.stripeStatus}"` +
                                  (s.stripeStatusAt ? ` as of ${s.stripeStatusAt.slice(0, 10)}` : "") +
                                  `. Our status stays "${s.status}" on purpose: it decides whether the ` +
                                  `banner serves, and cutting someone off mid-retry is what dunning exists to avoid.`
                                }
                              >
                                ⚠ Stripe: {s.stripeStatus}
                              </span>
                            ) : null}
                          </td>
                          <td>{s.amountCents != null ? `$${(s.amountCents / 100).toFixed(2)}` : "—"}</td>
                          {/* The whole window, not just its end: "renews on the
                              6th" says nothing about which day the cycle began,
                              which is what makes a mid-month usage figure
                              readable. Falls back to the end alone when Stripe
                              gave us no start — common on migrated rows. */}
                          <td className="muted">
                            {formatPeriod(s.currentPeriodStart, s.currentPeriodEnd) || "—"}
                            {s.currentPeriodEnd && (() => {
                              // Stripe advances the period when it ISSUES the invoice, not
                              // when the invoice is paid. So a failed renewal leaves a
                              // future-looking period on a period nobody has paid for, and
                              // "renews in 22 days" reads as healthy when the customer is
                              // days from being cut off. Say what is actually true.
                              const unpaid = ["past_due", "unpaid", "incomplete"]
                                .includes(String(s.stripeStatus || "").toLowerCase());
                              const ending = s.cancelAtPeriodEnd || s.status === "canceled";
                              return (
                                <div style={{ fontSize: 12 }}>
                                  {unpaid ? (
                                    <span title="Stripe raised an invoice for this period and the payment failed. The period looks current because Stripe advances it on invoicing, not on payment.">
                                      unpaid period · ends
                                    </span>
                                  ) : ending ? "ends" : "renews"}{" "}
                                  {renewsIn(s.currentPeriodEnd)}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="mono">{s.licenseKey || "—"}</td>
                          {/* Subscription + customer, so a row can be matched to Stripe
                              without guessing — one customer can hold several of these. */}
                          <td className="mono" style={{ fontSize: 11, whiteSpace: "nowrap" }}>
                            {s.stripeSubscriptionId || <span className="muted">—</span>}
                            {s.stripeCustomerId && <div className="muted">{s.stripeCustomerId}</div>}
                          </td>
                          {canManage && (
                            <td>
                              <button
                                className="btn"
                                style={{ padding: "3px 9px", fontSize: 12 }}
                                onClick={() => setEditingSub(s)}
                              >
                                Edit
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ))
      )}

      {detail.memberOf.length > 0 && (
        <>
          <div className="section-title">Member of (other orgs)</div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Organization ID</th><th>Role</th><th>Joined</th></tr></thead>
              <tbody>
                {detail.memberOf.map((m) => (
                  <tr key={m.organizationId} style={{ cursor: "default" }}>
                    <td className="mono">{m.organizationId}</td>
                    <td>{m.role}</td>
                    <td className="muted">{fmt(m.joinedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Cookie-checker scans this user claimed. Empty is normal — see the note. */}
      <div className="section-title">Cookie checker</div>
      {!detail.scans?.length ? (
        <div className="card empty">
          No cookie-checker scans linked to this user.
          <div className="muted" style={{ fontSize: 13, marginTop: 6 }}>
            A scan is linked only when someone signs up or logs in directly from a scan result.
            Scans run anonymously, or before this link was recorded, never appear here.
          </div>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Domain</th><th>URL scanned</th><th>Grade</th><th>Cookies</th>
                <th>Claimed</th><th>Via</th><th>Report emailed</th>
              </tr>
            </thead>
            <tbody>
              {detail.scans.map((s) => (
                <tr key={s.id} style={{ cursor: "default" }}>
                  <td>{s.siteUrl || "—"}</td>
                  <td className="mono" style={{ maxWidth: 280, overflow: "hidden", textOverflow: "ellipsis" }}>
                    {s.scannedUrl || "—"}
                  </td>
                  <td>{s.grade ? <span className="badge ok">{s.grade}</span> : <span className="badge muted">—</span>}</td>
                  <td>{s.totalCookies ?? "—"}</td>
                  <td className="muted">{fmt(s.claimedAt)}</td>
                  <td><span className="badge muted">{s.purpose || "—"}</span></td>
                  <td className="muted">{s.emailedAt ? fmt(s.emailedAt) : "no"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingSite && (
        <SiteEditModal
          site={editingSite}
          onClose={() => setEditingSite(null)}
          onSaved={async (msg) => {
            setEditingSite(null);
            setError("");
            setNotice(msg);
            await load();
          }}
        />
      )}

      {tagging && (
        <TagAgencyModal
          presetUser={{ id: detail.id, email: detail.email, name: detail.name }}
          onClose={() => setTagging(false)}
          onSaved={async (msg) => {
            setTagging(false);
            setError("");
            setNotice(msg);
            await load();
          }}
        />
      )}

      {editingSub && (
        <SubscriptionEditModal
          sub={editingSub}
          isLegacy={Boolean(detail.isLegacy)}
          onClose={() => setEditingSub(null)}
          onSaved={async (msg) => {
            setEditingSub(null);
            setError("");
            setNotice(msg);
            await load();
          }}
        />
      )}

      {/* Delete modal */}
      {showDelete && (
        <div className="overlay" onClick={() => !deleting && setShowDelete(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete this user everywhere</h3>
            <p className="muted">
              This permanently deletes the user and <b>all related rows</b> — organizations,
              sites, consents, cookies, scripts, scans, subscriptions, sessions and more —
              from every table in the consent-webapp database. This cannot be undone.
            </p>
            <div className="notice warn">
              Type the user&apos;s email <b>{detail.email}</b> to confirm.
            </div>
            <input
              className="input"
              placeholder={detail.email}
              value={confirmEmail}
              onChange={(e) => setConfirmEmail(e.target.value)}
              style={{ marginBottom: 16 }}
            />
            <div className="chip-row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setShowDelete(false)} disabled={deleting}>Cancel</button>
              <button
                className="btn danger"
                onClick={doDelete}
                disabled={deleting || confirmEmail !== detail.email}
              >
                {deleting ? <span className="spinner" /> : "Delete permanently"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete selected sites modal */}
      {showDeleteSites && (
        <div className="overlay" onClick={() => !deletingSites && setShowDeleteSites(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete {selectedSites.size} site{selectedSites.size === 1 ? "" : "s"}</h3>
            <p className="muted">
              This permanently deletes the selected site{selectedSites.size === 1 ? "" : "s"} and all
              their data — consents, cookies, scripts, scans, banner config and custom rules.
              The user, organization and any subscriptions are kept. This cannot be undone.
            </p>
            <div className="notice warn" style={{ maxHeight: 160, overflowY: "auto" }}>
              {detail.organizations
                .flatMap((o) => o.sites)
                .filter((s) => selectedSites.has(s.id))
                .map((s) => (
                  <div key={s.id}>{s.domain}</div>
                ))}
            </div>
            <div className="chip-row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setShowDeleteSites(false)} disabled={deletingSites}>Cancel</button>
              <button className="btn danger" onClick={doDeleteSites} disabled={deletingSites}>
                {deletingSites ? <span className="spinner" /> : `Delete ${selectedSites.size} site${selectedSites.size === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </Shell>
  );
}
