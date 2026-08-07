import { NextRequest, NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

type Ctx = { params: Promise<{ id: string }> };

/**
 * POST /api/sites/<id>/archive?confirm=<domain>&reason=<reason>
 *
 * Copies the site and all its consent rows into the archive tables, then deletes
 * it from the live ones. The live rows do not come back, so `confirm` must echo
 * the site's domain — the Worker rejects the call otherwise.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  const { id } = await ctx.params;
  const { searchParams } = req.nextUrl;
  const confirm = searchParams.get("confirm") || undefined;
  if (!confirm) {
    return NextResponse.json({ error: "Missing confirmation" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/site", {
    method: "POST",
    query: {
      id,
      action: "archive",
      confirm,
      reason: searchParams.get("reason") || undefined,
    },
  });
  return NextResponse.json(r.data, { status: r.status });
}
