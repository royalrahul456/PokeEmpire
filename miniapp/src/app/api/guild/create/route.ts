import { findCrest } from "@/lib/crests";
import { NextRequest, NextResponse } from "next/server";
import { recordTransaction } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";

export const dynamic = "force-dynamic";

const CREATION_COST = 5000;

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { name?: unknown; tag?: unknown; flag?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const crest = findCrest(body.flag === undefined ? "shield" : String(body.flag));
  if (!crest) return NextResponse.json({ error: "Choose a valid crest." }, { status: 400 });
  const cleanName = typeof body.name === "string" ? body.name.trim() : "";
  const cleanTag = typeof body.tag === "string" ? body.tag.trim().toUpperCase() : "";

  if (cleanName.length < 3 || cleanName.length > 24) {
    return NextResponse.json(
      { error: "Guild name must be 3 to 24 characters." },
      { status: 400 }
    );
  }

  if (!/^[A-Z0-9]{2,5}$/.test(cleanTag)) {
    return NextResponse.json(
      { error: "Tag must be 2 to 5 alphanumeric characters." },
      { status: 400 }
    );
  }

  try {
    const result = await withTransaction(async (client) => {
      const userRes = await client.query<{ id: number; coins: number }>(
        `SELECT id, coins FROM users WHERE id = $1 FOR UPDATE`,
        [auth.userId]
      );

      if (userRes.rows.length === 0) {
        return { ok: false as const, status: 404, error: "User not found" };
      }

      const memberCheck = await client.query(
        `SELECT guild_id FROM guild_members WHERE user_id = $1 LIMIT 1`,
        [auth.userId]
      );
      if (memberCheck.rows.length > 0) {
        return {
          ok: false as const,
          status: 400,
          error: "You are already a member of a Guild!",
        };
      }

      const deduct = await client.query<{ coins: number }>(
        `UPDATE users
         SET coins = coins - $1
         WHERE id = $2 AND coins >= $1
         RETURNING coins`,
        [CREATION_COST, auth.userId]
      );

      if (deduct.rows.length === 0) {
        return {
          ok: false as const,
          status: 400,
          error: `Insufficient coins. Guild creation requires ${CREATION_COST} coins.`,
        };
      }

      const guildRes = await client.query<{ id: number; name: string; tag: string }>(
        `INSERT INTO guilds (name, tag, owner_id, treasury, level, flag, created_at)
         VALUES ($1, $2, $3, 1000, 1, $4, (NOW() AT TIME ZONE 'UTC'))
         RETURNING id, name, tag, flag`,
        [cleanName, cleanTag, auth.userId, crest.id]
      );

      const guild = guildRes.rows[0];

      await client.query(
        `INSERT INTO guild_members (guild_id, user_id, role, joined_at)
         VALUES ($1, $2, 'leader', (NOW() AT TIME ZONE 'UTC'))`,
        [guild.id, auth.userId]
      );

      await recordTransaction(
        client,
        auth.userId,
        -CREATION_COST,
        "GUILD_CREATE",
        `Created Guild ${cleanName}`
      );

      return { ok: true as const, guild, remainingCoins: Number(deduct.rows[0].coins) };
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      status: "success",
      message: `Guild [${cleanTag}] ${cleanName} created successfully!`,
      guild: result.guild,
      coins: result.remainingCoins,
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    const message = err instanceof Error ? err.message : "";
    if (code === "23505" || message.toLowerCase().includes("unique")) {
      return NextResponse.json(
        { error: "A Guild with that Name or Tag already exists!" },
        { status: 400 }
      );
    }
    console.error("POST /api/guild/create error:", message);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
