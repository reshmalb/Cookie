/**
 * CSV building for the export routes (scans, sites, users).
 *
 * One place, because the three exports must agree on the parts that are easy to
 * get subtly wrong — formula escaping, quoting, the BOM — and a spreadsheet only
 * tells you afterwards.
 */

export type Cell = string | number | boolean | null | undefined;

/** A column: its header, and how to read it out of a row. */
export type Column<T> = [string, (row: T) => Cell];

/**
 * One CSV field. Everything is quoted rather than only the fields that need it —
 * cheaper to read than the alternative, and immune to a value that gains a comma
 * later. The leading apostrophe on =, +, - and @ is deliberate: these are strings
 * a stranger typed into a public form, and Excel executes them as formulas.
 */
export function cell(value: Cell): string {
  const s = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Header row plus one row per record, with a trailing note when the caller hit
 * its row cap — a truncated export that looks complete is worse than a short one.
 */
export function toCsv<T>(columns: Column<T>[], rows: T[], truncatedNote?: string): string {
  const lines = [
    columns.map(([header]) => cell(header)).join(","),
    ...rows.map((row) => columns.map(([, read]) => cell(read(row))).join(",")),
  ];
  if (truncatedNote) lines.push(cell(truncatedNote));
  // \r\n and the BOM are for Excel: without the BOM it mis-decodes non-ASCII
  // domains, which is exactly the kind of row you'd be exporting to look at.
  return "﻿" + lines.join("\r\n") + "\r\n";
}

/** Response headers that make a browser save the body instead of showing it. */
export function csvHeaders(basename: string): Record<string, string> {
  const stamp = new Date().toISOString().slice(0, 10);
  return {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${basename}-${stamp}.csv"`,
    "Cache-Control": "no-store",
  };
}

/** "19200" → "192.00". Stored in cents; read by humans in dollars. */
export function dollars(amountCents: number | null | undefined): string {
  return amountCents === null || amountCents === undefined || Number.isNaN(Number(amountCents))
    ? ""
    : (Number(amountCents) / 100).toFixed(2);
}

/** Timestamps land in the CSV as plain dates — the time of day is never the question. */
export function day(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(String(value).replace(" ", "T") + (String(value).includes("Z") ? "" : "Z"));
  return isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10);
}
