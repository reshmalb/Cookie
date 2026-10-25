import { NextRequest, NextResponse } from "next/server";
import { isAdmin, isAuthed } from "@/lib/auth";
import { workerFetch } from "@/lib/worker";

export const runtime = "edge";

// POST /api/dpa/pdf { id, signer, publish, email, saveSigner } → preview (base64) or publish.
export async function POST(req: NextRequest) {
  if (!(await isAdmin())) {
    return NextResponse.json({ error: "Forbidden — admin role required" }, { status: 403 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
  const r = await workerFetch("/api/admin/dashboard/dpa-pdf", { method: "POST", body });
  return NextResponse.json(r.data, { status: r.status });
}

// GET /api/dpa/pdf?docId= → a published PDF as a file.
export async function GET(req: NextRequest) {
  if (!(await isAuthed())) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const docId = req.nextUrl.searchParams.get("docId") || "";
  const r = await workerFetch("/api/admin/dashboard/dpa-pdf", { query: { docId } });
  if (!r.ok || !r.data?.pdfBase64) {
    return NextResponse.json(r.data || { error: "Not found" }, { status: r.status || 404 });
  }
  const bin = atob(r.data.pdfBase64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const name = String(r.data.fileName || "ConsentBit-DPA.pdf").replace(/[^\w.-]/g, "_");
  return new Response(bytes, {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
