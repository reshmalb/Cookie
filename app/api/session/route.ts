import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth";

export const runtime = "edge";

// Returns the current session role + username so the UI can show/hide admin-only
// controls. Never returns the login key.
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ role: null }, { status: 401 });
  return NextResponse.json({ role: session.role, username: session.username });
}
