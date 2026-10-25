// Shared status labels for Admin → DPA requests.

export const DPA_STATUS_LABEL: Record<string, string> = {
  received: "Received",
  in_progress: "In progress",
  sent: "Sent to customer",
  signed: "Signed by both",
  cancelled: "Cancelled",
};

const STATUS_BADGE: Record<string, string> = {
  received: "st-pending",
  in_progress: "st-trialing",
  sent: "st-active",
  signed: "ok",
  cancelled: "st-canceled",
};

export function DpaStatusBadge({ status }: { status: string }) {
  return <span className={`badge ${STATUS_BADGE[status] || "muted"}`}>{DPA_STATUS_LABEL[status] || status}</span>;
}

export function fmtDay(s: string | null | undefined) {
  if (!s) return "—";
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
