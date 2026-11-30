"use client";

import { useState } from "react";

/**
 * Tags an existing ConsentBit account as an agency.
 *
 * Search-by-email first, because an email is what an operator has and an id is
 * not. The account must already exist — an agency is a tag ON a user, not a new
 * kind of record, so there is nothing to tag until they have signed up.
 *
 * The effective date is the consequential field, and it defaults to today: sites
 * the account already has stay out of the count, and only what they bring in from
 * here earns a discount. Back-date it when the relationship started earlier than
 * the paperwork.
 */
interface Candidate {
  id: string;
  email: string;
  name: string | null;
  siteCount: number;
  plans: string[];
  createdAt: string | null;
}

/** Today in UTC, which is the timezone the effective date is compared in. */
function todayUtc() {
  return new Date().toISOString().slice(0, 10);
}

export default function TagAgencyModal({
  onClose,
  onSaved,
  /** Pre-selected account, when tagging straight from a user's detail page. */
  presetUser,
}: {
  onClose: () => void;
  onSaved: (message: string) => void;
  presetUser?: { id: string; email: string; name: string | null };
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Candidate[] | null>(null);
  const [picked, setPicked] = useState<Candidate | null>(
    presetUser ? { ...presetUser, siteCount: 0, plans: [], createdAt: null } : null
  );
  const [name, setName] = useState(presetUser?.name || "");
  const [taggedAt, setTaggedAt] = useState(todayUtc());
  const [notes, setNotes] = useState("");
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function search() {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setError("");
    try {
      const res = await fetch(`/api/users?search=${encodeURIComponent(q)}&audience=everyone`);
      const j = (await res.json()) as { users?: Candidate[]; error?: string };
      if (!res.ok || j.error) throw new Error(j.error || "Search failed");
      setResults(j.users ?? []);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSearching(false);
    }
  }

  async function save() {
    if (!picked) return;
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/agencies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: picked.id,
          name: name.trim() || picked.name || picked.email,
          taggedAt,
          notes,
        }),
      });
      const j = (await res.json()) as { error?: string; agency?: { sitesBefore: number; sitesAfter: number } };
      if (!res.ok || j.error) throw new Error(j.error || "Tagging failed");
      const before = j.agency?.sitesBefore ?? 0;
      onSaved(
        `${name.trim() || picked.email} tagged as an agency from ${taggedAt}. ` +
          `${before} existing site${before === 1 ? "" : "s"} excluded; ` +
          `${j.agency?.sitesAfter ?? 0} counting so far.`
      );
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
        <h3>Tag a user as an agency</h3>

        {error && <div className="notice err">{error}</div>}

        {!picked ? (
          <>
            <label className="field">
              <span className="lbl">Find the account by email</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="input"
                  value={query}
                  autoFocus
                  placeholder="hello@agency.com"
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); search(); } }}
                />
                <button className="btn" onClick={search} disabled={searching || !query.trim()}>
                  {searching ? <span className="spinner" /> : "Search"}
                </button>
              </div>
            </label>

            {results && results.length === 0 && (
              <div className="notice warn">
                No account matches “{query.trim()}”. An agency has to have a ConsentBit account
                before it can be tagged — the tag hangs off the user record.
              </div>
            )}

            {results && results.length > 0 && (
              <div className="table-wrap" style={{ maxHeight: 260, overflowY: "auto" }}>
                <table>
                  <thead>
                    <tr><th>Email</th><th>Name</th><th>Sites</th><th style={{ width: 60 }} /></tr>
                  </thead>
                  <tbody>
                    {results.map((u) => (
                      <tr key={u.id} style={{ cursor: "default" }}>
                        <td>{u.email}</td>
                        <td className="muted">{u.name || "—"}</td>
                        {/* Their current site count, which is exactly what the
                            tag is about to exclude. */}
                        <td>{u.siteCount}</td>
                        <td>
                          <button
                            className="btn"
                            style={{ padding: "3px 9px", fontSize: 12 }}
                            onClick={() => { setPicked(u); setName(u.name || ""); }}
                          >
                            Select
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="kv" style={{ marginBottom: 14 }}>
              <div className="k">Account</div>
              <div>
                {picked.email}
                {!presetUser && (
                  <button
                    className="btn"
                    style={{ padding: "1px 8px", fontSize: 12, marginLeft: 10 }}
                    onClick={() => { setPicked(null); setResults(null); }}
                  >
                    Change
                  </button>
                )}
              </div>
            </div>

            <label className="field">
              <span className="lbl">Agency name</span>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </label>

            <label className="field">
              <span className="lbl">Agency from</span>
              <input
                className="input"
                type="date"
                value={taggedAt}
                onChange={(e) => setTaggedAt(e.target.value)}
              />
            </label>

            {/* The one rule worth stating before saving, since it is the whole
                behaviour of the feature and cannot be seen from the form. */}
            <div className="notice warn">
              Sites this account created <b>before {taggedAt || "this date"}</b> stay out of the
              agency count — they are recorded as its own history. Only sites created on or after
              it count towards a volume discount. The date can be changed later, which re-splits
              the sites.
            </div>

            <label className="field">
              <span className="lbl">Notes (optional)</span>
              <input
                className="input"
                value={notes}
                placeholder="Deal terms, contact, anything worth remembering"
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
          </>
        )}

        <div className="chip-row" style={{ justifyContent: "flex-end" }}>
          <button className="btn" onClick={onClose} disabled={saving}>Cancel</button>
          <button
            className="btn primary"
            onClick={save}
            disabled={!picked || saving || !taggedAt}
          >
            {saving ? <span className="spinner" /> : "Tag as agency"}
          </button>
        </div>
      </div>
    </div>
  );
}
