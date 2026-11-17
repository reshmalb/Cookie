"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Shell from "@/components/Shell";
import { BackLink, SiteJumps } from "@/components/CrossLink";
import { useRole } from "@/components/useRole";
import Pager, { usePaged } from "@/components/Pager";
import { useCachedFetch, invalidateCache } from "@/components/useCachedFetch";
import SiteLink from "@/components/SiteLink";
import RegulationBadge from "@/components/RegulationBadge";
import MultiSelect from "@/components/MultiSelect";
import SearchSuggest, { Suggestion } from "@/components/SearchSuggest";
import DateRange from "@/components/DateRange";
import EnvFilter from "@/components/EnvFilter";

type Platform = "all" | "webflow" | "framer" | "webapp";

interface UserRow {
  id: string;
  email: string;
  name: string | null;
  createdAt: string | null;
  orgCount: number;
  siteCount: number;
  platforms: ("webflow" | "framer" | "webapp")[];
  plans: string[];
  /** Kept for the status filter, which still narrows the list server-side. */
  statuses: string[];
  /** Distinct banner regulations across this user's sites. */
  regulations: string[];
  isLegacy: number;
  internal?: boolean;
}

/* Shape of the detail payload used by the expanded (accordion) row. */
interface SiteRow {
  id: string;
  name: string;
  domain: string;
  platform: string;
  verified: number;
  isLegacy: number;
  createdAt: string | null;
  regulation: string;
}
interface Sub {
  id: string;
  /** The tier bought (basic/essential/growth) — planType below is the billing shape. */
  planId: string | null;
  planType: string;
  interval: string;
  status: string;
  currentPeriodEnd: string | null;
  amountCents: number | null;
  /**
   * What Stripe last actually said. `status` above is our entitlement decision and
   * deliberately flattens past_due to 'active', so this is the only way to see from
   * the list that someone's payment is failing. Optional: older Worker deploys omit it.
   */
  stripeStatus?: string | null;
  stripeStatusAt?: string | null;
}
interface Org {
  id: string;
  name: string;
  createdAt: string | null;
  sites: SiteRow[];
  subscriptions: Sub[];
}
interface Detail {
  id: string;
  email: string;
  billingEmail: string | null;
  name: string | null;
  createdAt: string | null;
  orgCount: number;
  siteCount: number;
  organizations: Org[];
  memberOf: { organizationId: string; role: string; joinedAt: string | null }[];
  sessionCount: number;
}

const PLATFORM_OPTIONS: { v: Platform; label: string }[] = [
  { v: "all", label: "All platforms" },
  { v: "webflow", label: "Webflow" },
  { v: "framer", label: "Framer" },
  { v: "webapp", label: "Webapp" },
];

const BILLING_OPTIONS = [
  { v: "all", label: "Free + paid" },
  { v: "free", label: "Free" },
  { v: "paid", label: "Paid" },
];

/** Shown only when billing === "paid" — narrows to one or more paid tiers. */
const PAID_TIER_OPTIONS = [
  { v: "basic", label: "Basic" },
  { v: "essential", label: "Essential" },
  { v: "growth", label: "Growth" },
];

/**
 * Multi-select: ticking several boxes matches a user with ANY of them, so
 * "Trialing + Active" is one list of everyone currently earning. No "all" entry
 * — nothing ticked already means every status.
 */
const STATUS_OPTIONS = [
  { v: "trialing", label: "Trialing" },
  { v: "active", label: "Active" },
  { v: "past_due", label: "Past due" },
  { v: "canceled", label: "Cancelled" },
  { v: "pending", label: "Pending" },
];

// "all" is the URL default (setParam drops it) and the worker reads a missing
// audience as real customers only — test / team / temp-mail accounts are hidden
// unless asked for. They have their own page under "Test accounts".
const AUDIENCE_OPTIONS = [
  { v: "all", label: "Real customers only" },
  { v: "everyone", label: "Customers + test accounts" },
  { v: "internal", label: "Test accounts only" },
];

/**
 * Migrated off the old Webflow/Framer system (User.isLegacy) versus signed up in
 * the current app. A different axis from the audience filter above, which is
 * about our own internal / test accounts.
 */
const LEGACY_OPTIONS = [
  { v: "all", label: "All customers" },
  { v: "legacy", label: "Legacy customers" },
  { v: "new", label: "New customers" },
];

function fmtDate(s: string | null) {
  if (!s) return "—";
  const d = new Date(s.replace(" ", "T") + (s.includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? s : d.toLocaleDateString();
}

function money(cents: number | null) {
  if (cents === null || cents === undefined) return "—";
  return `$${(cents / 100).toFixed(2)}`;
}

/** Chevron that points down when collapsed and up when expanded. */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="3"
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{
        transition: "transform .15s ease",
        transform: open ? "rotate(180deg)" : "none",
        display: "block",
      }}
      aria-hidden="true"
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

function PlatformBadges({ platforms }: { platforms: string[] }) {
  if (!platforms.length) return <span className="badge muted">no sites</span>;
  return (
    <span className="chip-row">
      {platforms.map((p) => (
        <span key={p} className={`badge ${p}`}>{p}</span>
      ))}
    </span>
  );
}

function PlanBadges({ plans }: { plans?: string[] }) {
  if (!plans || !plans.length) return <span className="badge muted">—</span>;
  return (
    <span className="chip-row">
      {plans.map((p) => (
        <span key={p} className={`badge plan-${p}`}>{p}</span>
      ))}
    </span>
  );
}

/**
 * One badge per distinct regulation across the user's sites — a user with a GDPR
 * site and an IAB site shows both. Subscription status is no longer a column; it
 * is still filterable above, and the per-subscription badges live in the
 * expanded row.
 */
function BannerTypeBadges({ regulations }: { regulations?: string[] }) {
  if (!regulations || !regulations.length) return <span className="badge muted">—</span>;
  return (
    <span className="chip-row">
      {regulations.map((r) => <RegulationBadge key={r} regulation={r} />)}
    </span>
  );
}

/**
 * Body of an expanded row: the user's details plus every organization and site
 * they own. Fetched lazily the first time a row is opened.
 */
function UserAccordion({ id }: { id: string }) {
  const router = useRouter();

  // The shared cache rather than a bare fetch. This component unmounts whenever the
  // row is collapsed, so re-opening a user re-ran a request that had just finished —
  // and in dev, StrictMode's double-invoked effect fired it twice on every open.
  // invalidateCache() matches by substring, so the existing invalidateCache("/api/users")
  // after a bulk delete already drops these per-user entries too.
  const { data: detail, error } = useCachedFetch<Detail>(`/api/users/${id}`);

  if (error) return <div className="notice err" style={{ margin: 0 }}>{error}</div>;
  if (!detail) {
    return (
      <div className="loading-block" style={{ padding: "18px 0" }}>
        <span className="spinner" /> Loading details…
      </div>
    );
  }

  return (
    <div className="accordion-body">
      <div className="kv">
        <div className="k">User ID</div>
        <div className="mono">{detail.id}</div>
        <div className="k">Billing email</div>
        <div>
          {detail.billingEmail
            ? detail.billingEmail
            : <span className="muted">not set — invoices go to the account email</span>}
        </div>
        <div className="k">Name</div>
        <div>{detail.name || <span className="muted">—</span>}</div>
        <div className="k">Created</div>
        <div className="muted">{fmtDate(detail.createdAt)}</div>
        <div className="k">Organizations</div>
        <div>{detail.orgCount}</div>
        <div className="k">Sites</div>
        <div>{detail.siteCount}</div>
        <div className="k">Active sessions</div>
        <div>{detail.sessionCount}</div>
        {detail.memberOf?.length > 0 && (
          <>
            <div className="k">Member of</div>
            <div>{detail.memberOf.length} other organization{detail.memberOf.length === 1 ? "" : "s"}</div>
          </>
        )}
      </div>

      {detail.organizations.length === 0 ? (
        <p className="muted" style={{ margin: "12px 0 0" }}>No organizations.</p>
      ) : (
        detail.organizations.map((org) => (
          <div key={org.id} style={{ marginTop: 16 }}>
            <div className="row-between" style={{ marginBottom: 8 }}>
              <b>{org.name || "Untitled organization"}</b>
              <span className="muted" style={{ fontSize: 12 }}>
                {org.sites.length} site{org.sites.length === 1 ? "" : "s"} · created {fmtDate(org.createdAt)}
              </span>
            </div>

            {org.subscriptions.length > 0 && (
              <div className="chip-row" style={{ marginBottom: 8 }}>
                {org.subscriptions.map((s) => (
                  <span key={s.id} style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                    <span className={`badge st-${s.status}`}>
                      {s.planId || s.planType} · {s.interval} · {money(s.amountCents)}
                      {s.currentPeriodEnd ? ` · until ${fmtDate(s.currentPeriodEnd)}` : ""}
                    </span>
                    {/* Only when Stripe disagrees with us. Agreement is the normal case and
                        a second badge on every row would be noise — the point is to make
                        disagreement impossible to miss from the list. */}
                    {s.stripeStatus &&
                     s.stripeStatus.toLowerCase() !== s.status.toLowerCase() ? (
                      <span
                        className={`badge st-${s.stripeStatus}`}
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
                  </span>
                ))}
              </div>
            )}

            {org.sites.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>No sites in this organization.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Domain</th>
                      <th>Name</th>
                      <th>Platform</th>
                      <th>Regulation</th>
                      <th>Verified</th>
                      <th>Created</th>
                    </tr>
                  </thead>
                  <tbody>
                    {org.sites.map((s) => (
                      <tr key={s.id} style={{ cursor: "default" }}>
                        {/* Same jump row every other section puts under a domain —
                            without it an expanded user was a dead end, with no way
                            through to that site's usage, scans or conversions. */}
                        <td className="mono">
                          <SiteLink domain={s.domain} />
                          <SiteJumps domain={s.domain} siteId={s.id} exclude={["users"]} />
                        </td>
                        <td>{s.name || <span className="muted">—</span>}</td>
                        <td>
                          <span className={`badge ${s.platform}`}>{s.platform}</span>
                          {s.isLegacy ? <span className="badge internal" style={{ marginLeft: 6 }}>legacy</span> : null}
                        </td>
                        <td><RegulationBadge regulation={s.regulation} /></td>
                        <td>
                          <span className={`badge ${s.verified ? "ok" : "muted"}`}>
                            {s.verified ? "verified" : "not verified"}
                          </span>
                        </td>
                        <td className="muted">{fmtDate(s.createdAt)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}

function UsersInner() {
  const router = useRouter();
  const params = useSearchParams();
  const { role } = useRole();
  const canManage = role === "admin";

  const platform = params.get("platform") || "all";
  // Both are comma-separated lists in the URL — e.g. ?status=trialing,active.
  const plans = (params.get("plan") || "").split(",").filter(Boolean);
  const statuses = (params.get("status") || "").split(",").filter(Boolean);
  // Signup-date window. Empty means all time, which is the default.
  const from = params.get("from") || "";
  const to = params.get("to") || "";
  const audience = (params.get("audience") || "all").replace(/^external$/, "all");
  const billing = params.get("billing") || "all";
  const legacy = params.get("legacy") || "all";
  const env = params.get("env") || "all";
  const [search, setSearch] = useState(params.get("search") || "");

  const { data, error: loadError, loading, refreshing, refresh } =
    useCachedFetch<{ users?: UserRow[] }>("/api/users?" + params.toString());
  const users = data?.users ?? [];

  // Type-ahead entries built from the rows already loaded — no extra request.
  // Picking one opens that user; the plain search still queries the backend.
  const suggestions: Suggestion[] = React.useMemo(
    () =>
      users.map((u) => ({
        id: u.id,
        primary: u.email,
        secondary: u.name || undefined,
        badge: u.isLegacy ? "legacy" : undefined,
        badgeClass: "badge internal",
        haystack: [u.email, u.name, u.id],
      })),
    [users]
  );

  const [deleteError, setDeleteError] = useState("");
  const [notice, setNotice] = useState("");
  const error = deleteError || loadError;

  // accordion + selection
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [showBulkDelete, setShowBulkDelete] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const paged = usePaged(users);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  /**
   * Select-all covers the CURRENT PAGE only, not the whole filtered result set.
   * This drives a permanent cascade delete, so the checkbox must never select
   * rows you cannot see. Selections still accumulate across pages, and the
   * confirm modal always lists exactly what will be deleted.
   */
  function toggleSelectAll(checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of pageIds) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  const selectedUsers = users.filter((u) => selected.has(u.id));
  const pageIds = paged.slice.map((u) => u.id);
  const pageSelected = pageIds.filter((id) => selected.has(id)).length;

  useEffect(() => {
    // A new result set invalidates any selection/expansion from the previous one.
    setSelected(new Set());
    setExpanded(new Set());
  }, [params]);

  async function doBulkDelete() {
    setDeleting(true);
    setDeleteError("");
    setNotice("");
    try {
      const ids = selectedUsers.map((u) => u.id).join(",");
      const res = await fetch(
        `/api/users?ids=${encodeURIComponent(ids)}&confirm=DELETE`,
        { method: "DELETE" }
      );
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error || "Delete failed");
      const n = j.deletedCount ?? selectedUsers.length;
      setNotice(`Deleted ${n} user${n === 1 ? "" : "s"} and all their data.`);
      setSelected(new Set());
      setExpanded(new Set());
      setShowBulkDelete(false);
      setConfirmText("");
      // Users are gone from the backend, so every cached /api/users response —
      // and every cached site list, since their sites went too — is now wrong.
      invalidateCache("/api/users");
      invalidateCache("/api/sites");
      refresh();
    } catch (e) {
      setDeleteError((e as Error).message);
    } finally {
      setDeleting(false);
    }
  }

  // Push a new URL with one filter changed (which re-triggers the effect above).
  function setParam(key: string, value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete(key);
    else qs.set(key, value);
    router.push("/users?" + qs.toString());
  }

  /** Both dates move in one navigation, so no fetch sees a half-applied range. */
  function setRange(nextFrom: string, nextTo: string) {
    const qs = new URLSearchParams(params.toString());
    if (nextFrom) qs.set("from", nextFrom);
    else qs.delete("from");
    if (nextTo) qs.set("to", nextTo);
    else qs.delete("to");
    router.push("/users?" + qs.toString());
  }

  // Billing owns the tier sub-filter, so leaving "paid" has to drop `plan` too —
  // otherwise a stale tier keeps filtering a list that no longer shows it.
  function setBilling(value: string) {
    const qs = new URLSearchParams(params.toString());
    if (!value || value === "all") qs.delete("billing");
    else qs.set("billing", value);
    if (value !== "paid") qs.delete("plan");
    router.push("/users?" + qs.toString());
  }

  function submitSearch(e: React.FormEvent) {
    e.preventDefault();
    setParam("search", search);
  }

  function clearAll() {
    setSearch("");
    router.push("/users");
  }

  const activeFilterCount =
    (platform !== "all" ? 1 : 0) + (billing !== "all" ? 1 : 0) + (plans.length ? 1 : 0) +
    (statuses.length ? 1 : 0) + (legacy !== "all" ? 1 : 0) + (audience !== "all" ? 1 : 0) +
    (from || to ? 1 : 0) + (env !== "all" ? 1 : 0) + (params.get("search") ? 1 : 0);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p>Browse, edit and delete users across Webflow, Framer and Webapp.</p>
        </div>
        {/* Re-runs the same query server-side, so it exports everything the
            filters match rather than the page currently on screen — with each
            account's subscriptions spelled out instead of badged. */}
        <a className="btn" href={"/api/users/export?" + params.toString()} download>
          Export CSV
        </a>
      </div>

      <div style={{ marginTop: 14 }}>

      {/* Filter bar */}
      <div className="filter-bar">
        <DateRange from={from} to={to} onChange={setRange} allowClear label="Signed up" />
        <select className="select" value={platform} onChange={(e) => setParam("platform", e.target.value)}>
          {PLATFORM_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={billing} onChange={(e) => setBilling(e.target.value)}>
          {BILLING_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        {billing === "paid" && (
          <MultiSelect
            options={PAID_TIER_OPTIONS}
            value={plans}
            onChange={(next) => setParam("plan", next.join(","))}
            allLabel="All paid plans"
            noun="plans"
          />
        )}
        <MultiSelect
          options={STATUS_OPTIONS}
          value={statuses}
          onChange={(next) => setParam("status", next.join(","))}
          allLabel="All statuses"
          noun="statuses"
        />
        <EnvFilter value={env} onChange={(v) => setParam("env", v)} />
        <select className="select" value={legacy} onChange={(e) => setParam("legacy", e.target.value)}>
          {LEGACY_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>
        <select className="select" value={audience} onChange={(e) => setParam("audience", e.target.value)}>
          {AUDIENCE_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
        </select>

        <form onSubmit={submitSearch} className="filter-search">
          <SearchSuggest
            value={search}
            onChange={setSearch}
            onSubmit={() => setParam("search", search)}
            onPick={(s) => router.push(`/users/${s.id}`)}
            items={suggestions}
            placeholder="Search email, name, domain or ID…"
          />
          <button className="btn" type="submit">Search</button>
        </form>

        {activeFilterCount > 0 && (
          <button className="btn" onClick={clearAll}>Clear ({activeFilterCount})</button>
        )}
        <button className="btn" onClick={refresh} disabled={refreshing || loading}>
          {refreshing ? <span className="spinner" /> : "Refresh"}
        </button>
      </div>

      {error && (
        <div className="notice err">
          {error}
          {loadError && users.length > 0 && " — showing the last data that loaded."}
        </div>
      )}
      {notice && <div className="notice ok">{notice}</div>}

      {loading ? (
        <div className="loading-block"><span className="spinner" /> Loading users…</div>
      ) : users.length === 0 ? (
        <div className="card empty">
          No users match these filters.
          <div style={{ marginTop: 10 }}><BackLink /></div>
        </div>
      ) : (
        <>
          <Pager {...paged} noun="user" onPage={paged.setPage} />

          <div className="row-between" style={{ margin: "4px 0 10px" }}>
            <p className="muted" style={{ margin: 0 }}>
              {selected.size > 0 ? `${selected.size} selected` : ""}
            </p>
            {canManage && selected.size > 0 && (
              <div style={{ display: "flex", gap: 8 }}>
                <button className="btn" onClick={() => setSelected(new Set())}>
                  Clear selection
                </button>
                <button className="btn danger" onClick={() => setShowBulkDelete(true)}>
                  Delete {selected.size} user{selected.size === 1 ? "" : "s"} everywhere
                </button>
              </div>
            )}
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th style={{ width: 34 }} />
                  {canManage && (
                    <th style={{ width: 34 }}>
                      <input
                        type="checkbox"
                        aria-label="Select all users on this page"
                        checked={pageSelected > 0 && pageSelected === pageIds.length}
                        ref={(el) => {
                          if (el) el.indeterminate = pageSelected > 0 && pageSelected < pageIds.length;
                        }}
                        onChange={(e) => toggleSelectAll(e.target.checked)}
                      />
                    </th>
                  )}
                  <th>Email</th>
                  <th>Name</th>
                  <th>Platform</th>
                  <th>Plan</th>
                  <th>Banner type</th>
                  <th>Sites</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {paged.slice.map((u) => {
                  const open = expanded.has(u.id);
                  const cols = canManage ? 9 : 8;
                  return (
                    <React.Fragment key={u.id}>
                      <tr
                        className={selected.has(u.id) ? "row-selected" : undefined}
                        onClick={() => toggleExpanded(u.id)}
                      >
                        <td onClick={(e) => e.stopPropagation()}>
                          <button
                            className="chevron-btn"
                            aria-label={open ? `Collapse ${u.email}` : `Expand ${u.email}`}
                            aria-expanded={open}
                            onClick={() => toggleExpanded(u.id)}
                          >
                            <Chevron open={open} />
                          </button>
                        </td>
                        {canManage && (
                          <td onClick={(e) => e.stopPropagation()}>
                            <input
                              type="checkbox"
                              aria-label={`Select ${u.email}`}
                              checked={selected.has(u.id)}
                              onChange={() => toggleSelected(u.id)}
                            />
                          </td>
                        )}
                        <td>
                          <a
                            href={`/users/${u.id}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                              e.preventDefault();
                              router.push(`/users/${u.id}`);
                            }}
                          >
                            {u.email}
                          </a>
                          {u.isLegacy ? (
                            <span
                              className="badge internal"
                              style={{ marginLeft: 6 }}
                              title="Migrated off the old Webflow/Framer system"
                            >
                              legacy
                            </span>
                          ) : null}
                        </td>
                        <td>{u.name || <span className="muted">—</span>}</td>
                        <td><PlatformBadges platforms={u.platforms} /></td>
                        <td><PlanBadges plans={u.plans} /></td>
                        <td><BannerTypeBadges regulations={u.regulations} /></td>
                        <td>{u.siteCount}</td>
                        <td className="muted">{fmtDate(u.createdAt)}</td>
                      </tr>
                      {open && (
                        <tr className="accordion-row">
                          <td colSpan={cols} style={{ whiteSpace: "normal" }}>
                            <UserAccordion id={u.id} />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pager {...paged} noun="user" onPage={paged.setPage} />
        </>
      )}

      {/* Bulk delete modal */}
      {showBulkDelete && (
        <div className="overlay" onClick={() => !deleting && setShowBulkDelete(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Delete {selectedUsers.length} user{selectedUsers.length === 1 ? "" : "s"} everywhere</h3>
            <p className="muted">
              This permanently deletes each user and <b>all related rows</b> — organizations,
              sites, consents, cookies, scans, subscriptions and sessions. It cannot be undone.
            </p>
            <div className="table-wrap" style={{ maxHeight: 200, overflowY: "auto", margin: "12px 0" }}>
              <table>
                <tbody>
                  {selectedUsers.map((u) => (
                    <tr key={u.id} style={{ cursor: "default" }}>
                      <td className="mono">{u.email}</td>
                      <td className="muted">{u.siteCount} site{u.siteCount === 1 ? "" : "s"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="muted">
              Type <b>DELETE</b> to confirm.
            </p>
            <input
              className="input"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              style={{ marginBottom: 16 }}
            />
            <div className="chip-row" style={{ justifyContent: "flex-end" }}>
              <button className="btn" onClick={() => setShowBulkDelete(false)} disabled={deleting}>
                Cancel
              </button>
              <button
                className="btn danger"
                onClick={doBulkDelete}
                disabled={deleting || confirmText !== "DELETE"}
              >
                {deleting ? <span className="spinner" /> : `Delete ${selectedUsers.length} permanently`}
              </button>
            </div>
          </div>
        </div>
      )}
      </div>
    </>
  );
}

export default function UsersPage() {
  return (
    <Shell>
      <Suspense fallback={<div className="loading-block"><span className="spinner" /> Loading…</div>}>
        <UsersInner />
      </Suspense>
    </Shell>
  );
}
