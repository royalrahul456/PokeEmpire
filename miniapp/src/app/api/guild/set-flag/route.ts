import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";

export const dynamic = "force-dynamic";

const ALLOWED_FLAGS = new Set([
  "shield",
  "strawhat",
  "phoenix",
  "jedi_blue",
  "jedi_grey",
  "samurai",
  "dragon",
  "crown",
  "wolf",
  "lightning",
  "skull",
  "star",
  "🛡️",
  "🏴‍☠️",
  "🔥",
  "💠",
  "⚔️",
  "👹",
  "🐉",
  "👑",
  "🐺",
  "⚡",
  "💀",
  "⭐",
]);

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { guildId?: number | string; guild_id?: number | string; flag?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const gId = Number(body.guildId ?? body.guild_id);
  if (!Number.isInteger(gId) || gId <= 0) {
    return NextResponse.json({ error: "Invalid guildId" }, { status: 400 });
  }

  const flagVal = String(body.flag || "").trim();
  if (!ALLOWED_FLAGS.has(flagVal)) {
    return NextResponse.json(
      { error: "Invalid guild flag value." },
      { status: 400 }
    );
  }

  try {
    const checkRole = await queryDb<{ role: string }>(
      `SELECT role FROM guild_members WHERE user_id = $1 AND guild_id = $2 LIMIT 1`,
      [auth.userId, gId]
    );

    if (!checkRole || checkRole.length === 0 || checkRole[0].role !== "leader") {
      return NextResponse.json(
        { error: "Only the Guild Leader can set or change the official animated flag." },
        { status: 403 }
      );
    }

    await queryDb(`UPDATE guilds SET flag = $1 WHERE id = $2`, [flagVal, gId]);

    return NextResponse.json({
      success: true,
      message: "Guild animated flag updated successfully!",
      flag: flagVal,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/guild/set-flag error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
