import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb, withTransaction } from "@/lib/db";
import { getNextLevelXp } from "@/lib/stats";
import { getTelegramBotToken, TelegramUserData, verifyTelegramInitData } from "@/lib/telegram";
import { PlayerProfile } from "@/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  let userId: number;
  let tgUser: TelegramUserData | undefined;

  const auth = await requireUser(req);
  if (auth.ok) {
    userId = auth.userId;
    tgUser = auth.user;
  } else {
    // Also allow init_data in POST body if header wasn't set, still strictly verified
    let body: { init_data?: string } = {};
    try {
      body = await req.json();
    } catch {
      return auth.response;
    }
    if (!body.init_data) {
      return auth.response;
    }
    try {
      const botToken = getTelegramBotToken();
      const res = verifyTelegramInitData(body.init_data, botToken);
      if (!res.isValid || !res.user?.id) {
        return NextResponse.json({ error: "Invalid Telegram initData" }, { status: 401 });
      }
      userId = Number(res.user.id);
      tgUser = res.user;
    } catch {
      return NextResponse.json({ error: "Server authentication is not configured" }, { status: 500 });
    }
  }

  const username = tgUser?.username || null;
  const nickname = tgUser?.first_name || "Trainer";

  try {
    const { dbUser, guildInfo, pokemonCount } = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT u.*, g.id as guild_id, g.name as guild_name, g.tag as guild_tag, gm.role as guild_role,
                (SELECT COUNT(*) FROM user_pokemon WHERE user_id = u.id) as pokemon_count
         FROM users u
         LEFT JOIN guild_members gm ON gm.user_id = u.id
         LEFT JOIN guilds g ON g.id = gm.guild_id
         WHERE u.id = $1 LIMIT 1`,
        [userId]
      );

      if (existing.rows.length > 0) {
        const u = existing.rows[0];
        return {
          dbUser: u,
          pokemonCount: Number(u.pokemon_count || 0),
          guildInfo: u.guild_id
            ? {
                id: Number(u.guild_id),
                name: u.guild_name,
                tag: u.guild_tag,
                role: u.guild_role,
              }
            : null,
        };
      }

      const insertRes = await client.query(
        `INSERT INTO users (
           id, username, nickname, coins, poke_gems, has_shiny_charm,
           current_streak, best_streak, catches_today, trainer_level, trainer_xp, created_at
         )
         VALUES ($1, $2, $3, 1000, 25, FALSE, 0, 0, 0, 1, 0, NOW())
         ON CONFLICT (id) DO UPDATE SET username = COALESCE(EXCLUDED.username, users.username)
         RETURNING *`,
        [userId, username, nickname]
      );

      const starterIds = [4, 7, 1];
      for (const pid of starterIds) {
        await client.query(
          `INSERT INTO user_pokemon (
             user_id, pokemon_id, nickname, is_shiny, is_amv, form_index,
             level, xp, iv_hp, iv_atk, iv_def, iv_spd, caught_at
           )
           SELECT $1, $2, COALESCE((SELECT name FROM pokemon WHERE id = $2 LIMIT 1), 'Starter'),
                  FALSE, FALSE, 0, 15, 50, 24, 26, 22, 28, NOW()
           WHERE NOT EXISTS (SELECT 1 FROM user_pokemon WHERE user_id = $1 AND pokemon_id = $2)`,
          [userId, pid]
        );
      }

      const countRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM user_pokemon WHERE user_id = $1`,
        [userId]
      );

      return {
        dbUser: insertRes.rows[0],
        pokemonCount: Number(countRes.rows[0]?.cnt || 0),
        guildInfo: null,
      };
    });

    const lastDaily = dbUser.last_daily_at
      ? new Date(
          typeof dbUser.last_daily_at === "string" && !dbUser.last_daily_at.endsWith("Z")
            ? `${dbUser.last_daily_at}Z`
            : dbUser.last_daily_at
        )
      : null;
    let canClaim = true;
    let nextDailySeconds = 0;
    if (lastDaily && !Number.isNaN(lastDaily.getTime())) {
      const diffMs = Date.now() - lastDaily.getTime();
      const twentyFourHours = 24 * 60 * 60 * 1000;
      if (diffMs < twentyFourHours) {
        canClaim = false;
        nextDailySeconds = Math.ceil((twentyFourHours - diffMs) / 1000);
      }
    }

    const lastSpin = dbUser.last_spin_at
      ? new Date(
          typeof dbUser.last_spin_at === "string" && !dbUser.last_spin_at.endsWith("Z")
            ? `${dbUser.last_spin_at}Z`
            : dbUser.last_spin_at
        )
      : null;
    let canClaimPokemon = true;
    let nextClaimSeconds = 0;
    if (lastSpin && !Number.isNaN(lastSpin.getTime())) {
      const diffMs = Date.now() - lastSpin.getTime();
      const twentyFourHours = 24 * 60 * 60 * 1000;
      if (diffMs < twentyFourHours) {
        canClaimPokemon = false;
        nextClaimSeconds = Math.ceil((twentyFourHours - diffMs) / 1000);
      }
    }

    const level = Number(dbUser.trainer_level || 1);
    const player: PlayerProfile = {
      id: Number(dbUser.id),
      username: dbUser.username || "",
      nickname: dbUser.nickname || "",
      avatar_url: tgUser?.photo_url || undefined,
      coins: Number(dbUser.coins || 0),
      gems: Number(dbUser.poke_gems || 0),
      level,
      xp: Number(dbUser.trainer_xp || 0),
      next_level_xp: getNextLevelXp(level),
      current_streak: Number(dbUser.current_streak || 0),
      best_streak: Number(dbUser.best_streak || 0),
      can_claim_daily: canClaim,
      next_daily_seconds: nextDailySeconds,
      can_claim_pokemon: canClaimPokemon,
      next_claim_seconds: nextClaimSeconds,
      pokemon_count: pokemonCount,
      guild_id: guildInfo?.id || null,
      guild_name: guildInfo?.name || null,
      guild_tag: guildInfo?.tag || null,
      guild_role: guildInfo?.role || null,
      is_vip: Boolean(dbUser.is_vip),
      vip_tier: dbUser.vip_tier || null,
      pvp_wins: Number(dbUser.battle_wins ?? 0),
      pvp_losses: Number(dbUser.battle_losses ?? 0),
    };

    // Ensure non-null queryDb import is used if needed; keep clean
    void queryDb;
    return NextResponse.json({ authenticated: true, player });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("Auth verify DB error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
