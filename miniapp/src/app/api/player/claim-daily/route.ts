import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = requireUser(req);
  if (!auth.ok) return auth.response;

  // Match UI & bot range (250-550 coins)
  const rewardCoins = 250 + Math.floor(Math.random() * 301);
  const rewardGems = 5;

  try {
    const updated = await queryDb<{
      coins: number;
      poke_gems: number;
      current_streak: number;
      best_streak: number;
    }>(
      `UPDATE users
       SET coins = coins + $2,
           poke_gems = COALESCE(poke_gems, 0) + $3,
           current_streak = CASE
             WHEN last_daily_at >= NOW() - interval '48 hours' THEN current_streak + 1
             ELSE 1
           END,
           best_streak = GREATEST(
             best_streak,
             CASE
               WHEN last_daily_at >= NOW() - interval '48 hours' THEN current_streak + 1
               ELSE 1
             END
           ),
           last_daily_at = NOW()
       WHERE id = $1
         AND (last_daily_at IS NULL OR last_daily_at <= NOW() - interval '24 hours')
       RETURNING coins, poke_gems, current_streak, best_streak`,
      [auth.userId, rewardCoins, rewardGems]
    );

    if (updated.length === 0) {
      const check = await queryDb<{ last_daily_at: string | null }>(
        `SELECT last_daily_at FROM users WHERE id = $1 LIMIT 1`,
        [auth.userId]
      );
      if (check.length === 0) {
        return NextResponse.json({ error: "User not found" }, { status: 404 });
      }
      const lastDaily = check[0].last_daily_at ? new Date(check[0].last_daily_at) : null;
      const twentyFourHoursMs = 24 * 60 * 60 * 1000;
      const secondsRemaining = lastDaily
        ? Math.max(1, Math.ceil((lastDaily.getTime() + twentyFourHoursMs - Date.now()) / 1000))
        : 86400;

      return NextResponse.json(
        {
          error: "Daily reward already claimed. Try again later.",
          seconds_remaining: secondsRemaining,
        },
        { status: 429 }
      );
    }

    const row = updated[0];
    return NextResponse.json({
      status: "success",
      message: `Daily reward claimed! +${rewardCoins} Coins & +${rewardGems} Gems!`,
      reward_coins: rewardCoins,
      reward_gems: rewardGems,
      coins: Number(row.coins),
      gems: Number(row.poke_gems),
      current_streak: Number(row.current_streak),
      best_streak: Number(row.best_streak),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/player/claim-daily error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
