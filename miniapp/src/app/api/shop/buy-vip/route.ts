import { NextRequest, NextResponse } from "next/server";
import { recordTransaction } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { getVipCatalogItem } from "@/lib/catalog";
import { withTransaction } from "@/lib/db";
import { sendTelegramMessage } from "@/lib/notify";
import { escapeHtml } from "@/lib/text";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { itemId?: string; item_id?: string; id?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const item = getVipCatalogItem(body.itemId ?? body.item_id ?? body.id);
  if (!item) {
    return NextResponse.json({ error: "Invalid VIP catalog item" }, { status: 400 });
  }

  try {
    const result = await withTransaction(async (client) => {
      const deduct = await client.query<{ poke_gems: number }>(
        `UPDATE users
         SET poke_gems = COALESCE(poke_gems, 0) - $1
         WHERE id = $2 AND COALESCE(poke_gems, 0) >= $1
         RETURNING poke_gems`,
        [item.gemCost, auth.userId]
      );

      if (deduct.rows.length === 0) {
        const exists = await client.query<{ poke_gems: number }>(
          `SELECT COALESCE(poke_gems, 0) as poke_gems FROM users WHERE id = $1 LIMIT 1`,
          [auth.userId]
        );
        if (exists.rows.length === 0) {
          return { ok: false as const, status: 404, error: "User not found" };
        }
        return {
          ok: false as const,
          status: 400,
          error: "Insufficient PokeGems",
          currentGems: Number(exists.rows[0].poke_gems),
          required: item.gemCost,
        };
      }

      const grant = await client.query<{
        poke_gems: number;
        is_vip: boolean;
        vip_tier: string;
        vip_expiry: string;
      }>(
        `UPDATE users
         SET is_vip = TRUE,
             vip_tier = $1,
             vip_expiry = GREATEST(
               COALESCE(vip_expiry, (NOW() AT TIME ZONE 'UTC')),
               (NOW() AT TIME ZONE 'UTC')
             ) + make_interval(days => $2)
         WHERE id = $3
         RETURNING poke_gems, is_vip, vip_tier, vip_expiry`,
        [item.tier, item.durationDays, auth.userId]
      );

      await recordTransaction(
        client,
        auth.userId,
        -item.gemCost,
        "miniapp_gems",
        `Activated VIP ${item.tier} (${item.durationDays} days)`
      );

      return {
        ok: true as const,
        remainingGems: Number(grant.rows[0].poke_gems),
        vipTier: grant.rows[0].vip_tier,
        vipExpiry: grant.rows[0].vip_expiry,
      };
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.error,
          currentGems: result.currentGems,
          required: result.required,
        },
        { status: result.status }
      );
    }

    void sendTelegramMessage(
      auth.userId,
      `👑 <b>VIP Activated!</b>\nPlan: <b>${escapeHtml(item.tier)}</b> (${item.durationDays} days)\nCost: 💎 ${item.gemCost} PokeGems\nRemaining: 💎 ${result.remainingGems}`
    );

    return NextResponse.json({
      success: true,
      message: `VIP ${item.tier} activated for ${item.durationDays} days!`,
      isVip: true,
      vipTier: result.vipTier,
      vipExpiry: result.vipExpiry,
      remainingGems: result.remainingGems,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/shop/buy-vip error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
