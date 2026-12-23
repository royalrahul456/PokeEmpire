import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { GuildData, GuildMember } from "@/types";
import { trainerPhotos } from "@/lib/trainerPhotos";

export const dynamic = "force-dynamic";

function toIsoString(val: unknown): string {
  if (!val) return "";
  const d = val instanceof Date ? val : new Date(String(val));
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const memberRows = await queryDb<{
      guild_id: number;
      role: string;
      name: string;
      tag: string;
      owner_id: number;
      treasury: number;
      level: number;
      created_at: string | Date;
      flag: string | null;
      flag_locked: boolean | null;
      owner_name: string | null;
    }>(
      `SELECT gm.guild_id, gm.role, g.name, g.tag, g.owner_id, g.treasury, g.level, g.created_at, g.flag, g.flag_locked,
              u.nickname as owner_name
       FROM guild_members gm
       JOIN guilds g ON g.id = gm.guild_id
       LEFT JOIN users u ON u.id = g.owner_id
       WHERE gm.user_id = $1 LIMIT 1`,
      [auth.userId]
    );

    if (!memberRows || memberRows.length === 0) {
      return NextResponse.json({ in_guild: false, guild: null });
    }

    const g = memberRows[0];
    const membersListRows = await queryDb<{
      user_id: number | string;
      role: string | null;
      joined_at: string | Date;
      username: string | null;
      nickname: string | null;
      xp: number | null;
      level: number | null;
    }>(
      `SELECT gm.user_id, gm.role, gm.joined_at, u.username, u.nickname, u.trainer_level as level, u.trainer_xp as xp
       FROM guild_members gm
       JOIN users u ON u.id = gm.user_id
       WHERE gm.guild_id = $1
       ORDER BY CASE WHEN gm.role = 'leader' THEN 1 WHEN gm.role = 'co_leader' THEN 2 ELSE 3 END, gm.joined_at ASC`,
      [g.guild_id]
    );

    const photos = await trainerPhotos(membersListRows.map(m => Number(m.user_id)));
    const members: GuildMember[] = membersListRows.map((m) => ({
      avatar_url: photos.get(Number(m.user_id)),
      user_id: Number(m.user_id),
      xp: Number(m.xp??0),
      username: m.username || "",
      nickname: m.nickname || "",
      role: (m.role as GuildMember["role"]) || "member",
      level: Number(m.level || 1),
      joined_at: toIsoString(m.joined_at),
    }));

    const guild: GuildData = {
      id: Number(g.guild_id),
      name: g.name,
      tag: g.tag,
      owner_id: Number(g.owner_id),
      owner_name: g.owner_name || "Guildmaster",
      treasury: Number(g.treasury || 0),
      level: Number(g.level || 1),
      members_count: members.length,
      max_members: 30,
      created_at: toIsoString(g.created_at),
      flag: g.flag || "shield",
      flag_locked: Boolean(g.flag_locked),
      members,
    };

    return NextResponse.json({ in_guild: true, guild });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("GET /api/guild/my error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
