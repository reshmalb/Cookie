import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

// PATCH /api/sites/<id> → edit one site's own fields. Everything Stripe owns
// (subscriptions, price/customer ids) is rejected by the Worker, not here.
export async function PATCH(req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/site", {
    method: "PATCH",
    query: { id },
    body,
  });
  return NextResponse.json(r.data, { status: r.status });
}
