import { NextRequest, NextResponse } from "next/server";
import { recordTransaction } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { withTransaction } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  // Match UI & bot range (250-550 coins)
  const rewardCoins = 250 + Math.floor(Math.random() * 301);
  const rewardGems = 5;

  try {
    const result = await withTransaction(async (client) => {
      const updated = await client.query<{
        coins: number;
        poke_gems: number;
        current_streak: number;
        best_streak: number;
      }>(
        `UPDATE users
         SET coins = coins + $2,
             poke_gems = COALESCE(poke_gems, 0) + $3,
             current_streak = CASE
               WHEN last_daily_at >= (NOW() AT TIME ZONE 'UTC') - interval '48 hours' THEN current_streak + 1
               ELSE 1
             END,
             best_streak = GREATEST(
               best_streak,
               CASE
                 WHEN last_daily_at >= (NOW() AT TIME ZONE 'UTC') - interval '48 hours' THEN current_streak + 1
                 ELSE 1
               END
             ),
             last_daily_at = (NOW() AT TIME ZONE 'UTC')
         WHERE id = $1
           AND (last_daily_at IS NULL OR last_daily_at <= (NOW() AT TIME ZONE 'UTC') - interval '24 hours')
         RETURNING coins, poke_gems, current_streak, best_streak`,
        [auth.userId, rewardCoins, rewardGems]
      );

      if (updated.rows.length === 0) {
        const check = await client.query<{ seconds_remaining: number | null }>(
          `SELECT GREATEST(
             1,
             CEIL(86400 - EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - last_daily_at)))
           )::int AS seconds_remaining
           FROM users
           WHERE id = $1
           LIMIT 1`,
          [auth.userId]
        );
        if (check.rows.length === 0) {
          return { ok: false as const, status: 404, error: "User not found" };
        }
        return {
          ok: false as const,
          status: 429,
          error: "Daily reward already claimed. Try again later.",
          seconds_remaining: Number(check.rows[0].seconds_remaining ?? 86400),
        };
      }

      await recordTransaction(
        client,
        auth.userId,
        rewardCoins,
        "DAILY_REWARD",
        "Claimed daily coins"
      );

      const row = updated.rows[0];
      return {
        ok: true as const,
        coins: Number(row.coins),
        gems: Number(row.poke_gems),
        current_streak: Number(row.current_streak),
        best_streak: Number(row.best_streak),
      };
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          ...(result.seconds_remaining !== undefined
            ? { seconds_remaining: result.seconds_remaining }
            : {}),
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      status: "success",
      message: `Daily reward claimed! +${rewardCoins} Coins & +${rewardGems} Gems!`,
      reward_coins: rewardCoins,
      reward_gems: rewardGems,
      coins: result.coins,
      gems: result.gems,
      current_streak: result.current_streak,
      best_streak: result.best_streak,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/player/claim-daily error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
