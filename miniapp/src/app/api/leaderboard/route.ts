import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { LeaderboardEntry } from "@/types";
import { trainerPhotos } from "@/lib/trainerPhotos";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  const { searchParams } = new URL(req.url);
  const type = searchParams.get("type") || "coins";

  try {
    let entries: LeaderboardEntry[] = [];

    if (type === "guilds") {
      const rows = await queryDb<{
        id: number | string;
        name: string;
        flag: string | null;
        tag: string;
        level: number;
        score: number;
        members: number | string;
      }>(
        `SELECT g.id, g.name, g.tag, g.flag, g.level, g.treasury as score,
                (SELECT COUNT(*) FROM guild_members WHERE guild_id = g.id) as members
         FROM guilds g
         ORDER BY g.treasury DESC, g.level DESC LIMIT 25`
      );

      entries = rows.map((r, idx) => ({
        rank: idx + 1,
        id: Number(r.id),
        username: `[${r.tag}] ${r.name}`,
        nickname: r.name,
        flag: r.flag,
        level: Number(r.level || 1),
        score: Number(r.score || 0),
        sub_label: `${r.members || 1} Members`,
        badge_emoji: idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "🏰",
      }));
    } else if (type === "catches") {
      const rows = await queryDb<{
        id: number | string;
        username: string | null;
        nickname: string | null;
        level: number;
        score: number | string;
      }>(
        `SELECT u.id, u.username, u.nickname, u.trainer_level as level,
                COUNT(up.id) as score
         FROM users u
         JOIN user_pokemon up ON up.user_id = u.id
         GROUP BY u.id
         ORDER BY score DESC LIMIT 25`
      );

      entries = rows.map((r, idx) => ({
        rank: idx + 1,
        id: Number(r.id),
        username: r.username || "",
        nickname: r.nickname || "",
        level: Number(r.level || 1),
        score: Number(r.score || 0),
        sub_label: "Catches",
        badge_emoji: idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "🎒",
      }));
    } else if (type === "streak") {
      const rows = await queryDb<{
        id: number | string;
        username: string | null;
        nickname: string | null;
        level: number;
        score: number;
      }>(
        `SELECT id, username, nickname, trainer_level as level, current_streak as score
         FROM users
         ORDER BY current_streak DESC LIMIT 25`
      );

      entries = rows.map((r, idx) => ({
        rank: idx + 1,
        id: Number(r.id),
        username: r.username || "",
        nickname: r.nickname || "",
        level: Number(r.level || 1),
        score: Number(r.score || 0),
        sub_label: "Day Streak",
        badge_emoji: idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "🔥",
      }));
    } else {
      const rows = await queryDb<{
        id: number | string;
        username: string | null;
        nickname: string | null;
        level: number;
        score: number;
      }>(
        `SELECT id, username, nickname, trainer_level as level, coins as score
         FROM users
         ORDER BY coins DESC LIMIT 25`
      );

      entries = rows.map((r, idx) => ({
        rank: idx + 1,
        id: Number(r.id),
        username: r.username || "",
        nickname: r.nickname || "",
        level: Number(r.level || 1),
        score: Number(r.score || 0),
        sub_label: "Coins",
        badge_emoji: idx === 0 ? "🥇" : idx === 1 ? "🥈" : idx === 2 ? "🥉" : "🪙",
      }));
    }

    if (type !== "guilds") {
      const photos = await trainerPhotos(entries.map(entry => entry.id));
      for (const entry of entries) entry.avatar_url = photos.get(entry.id);
    }
    return NextResponse.json({ entries });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("GET /api/leaderboard error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
