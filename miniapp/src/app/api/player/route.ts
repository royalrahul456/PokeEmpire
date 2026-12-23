import { telegramPhoto } from "@/lib/trainerPhotos";
import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { getNextLevelXp } from "@/lib/stats";
import { BotQuest, PlayerProfile } from "@/types";

export const dynamic = "force-dynamic";

const QUEST_META: Record<
  string,
  { name: string; description: string; reward_coins: number; reward_xp: number }
> = {
  daily_catch: {
    name: "Catch 3 Wild Pokémon",
    description: "Catch 3 wild Pokémon in group chats today.",
    reward_coins: 500,
    reward_xp: 200,
  },
  daily_chat: {
    name: "Send 20 Group Messages",
    description: "Be active in official group chats today.",
    reward_coins: 300,
    reward_xp: 100,
  },
  daily_game: {
    name: "Play/Win 1 Game or PvP Duel",
    description: "Complete a mini-game or PvP duel today.",
    reward_coins: 750,
    reward_xp: 300,
  },
  weekly_catch: {
    name: "Catch 20 Wild Pokémon",
    description: "Catch 20 wild Pokémon this week.",
    reward_coins: 3000,
    reward_xp: 1000,
  },
  weekly_auction: {
    name: "Place 2 Auction Bids",
    description: "Bid on 2 Pokémon auctions this week.",
    reward_coins: 2000,
    reward_xp: 500,
  },
};

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const rows = await queryDb<{
      id: number | string;
      username: string | null;
      nickname: string | null;
      coins: number;
      poke_gems: number | null;
      trainer_level: number;
      trainer_xp: number;
      current_streak: number;
      best_streak: number;
      daily_elapsed_sec: number | null;
      spin_elapsed_sec: number | null;
      pokemon_count: number | string;
      guild_id: number | null;
      guild_name: string | null;
      guild_tag: string | null;
      guild_flag: string | null;
      guild_role: string | null;
      is_vip: boolean | null;
      vip_tier: string | null;
      battle_wins: number | null;
      battle_losses: number | null;
    }>(
      `SELECT u.id, u.username, u.nickname, u.coins, u.poke_gems,
              u.trainer_level, u.trainer_xp, u.current_streak, u.best_streak,
              EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - u.last_daily_at)) as daily_elapsed_sec,
              EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - u.last_spin_at)) as spin_elapsed_sec,
              u.is_vip, u.vip_tier,
              u.battle_wins, u.battle_losses,
              g.id as guild_id, g.name as guild_name, g.tag as guild_tag, g.flag as guild_flag, gm.role as guild_role,
              (SELECT COUNT(*) FROM user_pokemon WHERE user_id = u.id) as pokemon_count
       FROM users u
       LEFT JOIN guild_members gm ON gm.user_id = u.id
       LEFT JOIN guilds g ON g.id = gm.guild_id
       WHERE u.id = $1 LIMIT 1`,
      [auth.userId]
    );

    if (!rows || rows.length === 0) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const u = rows[0];
    const twentyFourHoursSec = 24 * 60 * 60;

    let canClaimDaily = true;
    let nextDailySeconds = 0;
    if (u.daily_elapsed_sec !== null && Number.isFinite(Number(u.daily_elapsed_sec))) {
      const elapsed = Number(u.daily_elapsed_sec);
      if (elapsed < twentyFourHoursSec) {
        canClaimDaily = false;
        nextDailySeconds = Math.max(1, Math.ceil(twentyFourHoursSec - elapsed));
      }
    }

    let canClaimPokemon = true;
    let nextClaimSeconds = 0;
    if (u.spin_elapsed_sec !== null && Number.isFinite(Number(u.spin_elapsed_sec))) {
      const elapsed = Number(u.spin_elapsed_sec);
      if (elapsed < twentyFourHoursSec) {
        canClaimPokemon = false;
        nextClaimSeconds = Math.max(1, Math.ceil(twentyFourHoursSec - elapsed));
      }
    }

    const questRows = await queryDb<{
      quest_key: string;
      progress: number;
      target: number;
      is_claimed: boolean;
      period: string;
    }>(
      `SELECT quest_key, progress, target, is_claimed, period
       FROM trainer_quests
       WHERE user_id = $1
       ORDER BY period ASC, id ASC`,
      [auth.userId]
    );

    const quests: BotQuest[] = questRows.map((q) => {
      const meta = QUEST_META[q.quest_key];
      const progress = Number(q.progress || 0);
      const target = Math.max(1, Number(q.target || 1));
      return {
        id: q.quest_key,
        name: meta?.name || q.quest_key,
        description: meta?.description || `Complete ${q.quest_key}`,
        type: q.period === "weekly" ? "weekly" : "daily",
        target_amount: target,
        current_amount: progress,
        completed: Boolean(q.is_claimed) || progress >= target,
        reward_coins: meta?.reward_coins ?? 0,
        reward_xp: meta?.reward_xp ?? 0,
      };
    });

    const level = Number(u.trainer_level || 1);
    const player: PlayerProfile = {
      id: Number(u.id),
      username: u.username || "",
      nickname: u.nickname || "",
      avatar_url: telegramPhoto(auth.user?.photo_url),
      coins: Number(u.coins || 0),
      gems: Number(u.poke_gems || 0),
      level,
      xp: Number(u.trainer_xp || 0),
      next_level_xp: getNextLevelXp(level),
      current_streak: Number(u.current_streak || 0),
      best_streak: Number(u.best_streak || 0),
      can_claim_daily: canClaimDaily,
      next_daily_seconds: nextDailySeconds,
      can_claim_pokemon: canClaimPokemon,
      next_claim_seconds: nextClaimSeconds,
      pokemon_count: Number(u.pokemon_count || 0),
      guild_id: u.guild_id ? Number(u.guild_id) : null,
      guild_name: u.guild_name || null,
      guild_tag: u.guild_tag || null,
      guild_flag: u.guild_flag || null,
      guild_role: u.guild_role || null,
      is_vip: Boolean(u.is_vip),
      vip_tier: u.vip_tier || null,
      pvp_wins: Number(u.battle_wins ?? 0),
      pvp_losses: Number(u.battle_losses ?? 0),
    };

    return NextResponse.json({ player, quests });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("GET /api/player error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
