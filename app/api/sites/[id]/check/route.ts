import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

// POST /api/sites/<id>/check → probe the live domain now and record whether this
// site's script is on it. Admin-only: it writes the result and makes an outbound
// request to the customer's site per call.
export async function POST(_req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const r = await workerFetch("/api/admin/dashboard/site", {
    method: "POST",
    query: { id, action: "check" },
  });
  return NextResponse.json(r.data, { status: r.status });
}
