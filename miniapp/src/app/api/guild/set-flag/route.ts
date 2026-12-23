import { findCrest } from "@/lib/crests";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { flag?: unknown } | null;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const flagVal = typeof body?.flag === "string" ? findCrest(body.flag)?.id : undefined;
  if (!flagVal) {
    return NextResponse.json(
      { error: "Invalid guild flag value." },
      { status: 400 }
    );
  }

  try {
    // Match /guild/my using the authenticated membership. Keep bigint IDs in SQL
    // and check ownership in the same statement, including for older clients.
    const [saved] = await queryDb<{ flag: string }>(
      `UPDATE guilds AS g SET flag = $1
       WHERE g.owner_id = $2
         AND g.id = (SELECT gm.guild_id FROM guild_members AS gm WHERE gm.user_id = $2)
       RETURNING g.flag`,
      [flagVal, auth.userId]
    );
    if (!saved) {
      return NextResponse.json({ error: "Only the current guild owner can change the logo. Reopen Guild to refresh your membership." }, { status: 403 });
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
