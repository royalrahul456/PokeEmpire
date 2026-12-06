import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { guild_id?: number | string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const guildId = Number(body.guild_id);
  if (!Number.isInteger(guildId) || guildId <= 0) {
    return NextResponse.json({ error: "Invalid guild_id" }, { status: 400 });
  }

  try {
    const result = await withTransaction(async (client) => {
      const guildRow = await client.query<{ id: number }>(
        `SELECT id FROM guilds WHERE id = $1 FOR UPDATE`,
        [guildId]
      );
      if (guildRow.rows.length === 0) {
        return { ok: false as const, status: 404, error: "Guild not found" };
      }

      const memberCheck = await client.query(
        `SELECT guild_id FROM guild_members WHERE user_id = $1 LIMIT 1`,
        [auth.userId]
      );
      if (memberCheck.rows.length > 0) {
        return { ok: false as const, status: 400, error: "You are already in a Guild!" };
      }

      const countRes = await client.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM guild_members WHERE guild_id = $1`,
        [guildId]
      );
      if (Number(countRes.rows[0]?.cnt || 0) >= 30) {
        return {
          ok: false as const,
          status: 400,
          error: "This Guild is currently full (30/30)!",
        };
      }

      await client.query(
        `INSERT INTO guild_members (guild_id, user_id, role, joined_at)
         VALUES ($1, $2, 'member', NOW())`,
        [guildId, auth.userId]
      );

      return { ok: true as const };
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({ status: "success", message: "Joined Guild successfully!" });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/guild/join error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
