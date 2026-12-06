import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { GuildData } from "@/types";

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
    const rows = await queryDb<{
      id: number | string;
      name: string;
      tag: string;
      owner_id: number | string;
      treasury: number;
      level: number;
      created_at: string | Date;
      flag: string | null;
      flag_locked: boolean | null;
      owner_name: string | null;
      members_count: number | string;
    }>(
      `SELECT g.id, g.name, g.tag, g.owner_id, g.treasury, g.level, g.created_at, g.flag, g.flag_locked,
              u.nickname as owner_name,
              (SELECT COUNT(*) FROM guild_members WHERE guild_id = g.id) as members_count
       FROM guilds g
       LEFT JOIN users u ON u.id = g.owner_id
       ORDER BY g.level DESC, g.treasury DESC LIMIT 20`
    );

    const guilds: GuildData[] = rows.map((r) => ({
      id: Number(r.id),
      name: r.name,
      tag: r.tag,
      owner_id: Number(r.owner_id),
      owner_name: r.owner_name || "Guildmaster",
      treasury: Number(r.treasury || 0),
      level: Number(r.level || 1),
      members_count: Number(r.members_count || 1),
      max_members: 30,
      flag: r.flag || "shield",
      flag_locked: Boolean(r.flag_locked),
      created_at: toIsoString(r.created_at),
    }));

    return NextResponse.json({ guilds });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("GET /api/guild/list error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
