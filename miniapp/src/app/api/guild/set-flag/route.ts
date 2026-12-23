import { findCrest } from "@/lib/crests";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { guildId?: number | string; guild_id?: number | string; flag?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const gId = Number(body?.guildId ?? body?.guild_id);
  if (!Number.isSafeInteger(gId) || gId <= 0) {
    return NextResponse.json({ error: "Invalid guildId" }, { status: 400 });
  }

  const flagVal = findCrest(String(body.flag || ""))?.id;
  if (!flagVal) {
    return NextResponse.json(
      { error: "Invalid guild flag value." },
      { status: 400 }
    );
  }

  try {
    // Check the current owner in the write itself, even if ownership has just changed.
    const [saved] = await queryDb<{ flag: string }>(
      "UPDATE guilds SET flag = $1 WHERE id = $2 AND owner_id = $3 RETURNING flag",
      [flagVal, gId, auth.userId]
    );
    if (!saved) {
      return NextResponse.json({ error: "Only the current guild owner can change the logo." }, { status: 403 });
    }
    return NextResponse.json({
      success: true,
      message: "Guild logo updated",
      flag: saved.flag,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/guild/set-flag error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
