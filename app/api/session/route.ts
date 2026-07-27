import { NextResponse } from "next/server";
import { getRole } from "@/lib/auth";

export const runtime = "edge";

// Returns the current session role so the UI can show/hide admin-only controls.
export async function GET() {
  const role = await getRole();
  if (!role) return NextResponse.json({ role: null }, { status: 401 });
  return NextResponse.json({ role });
}
