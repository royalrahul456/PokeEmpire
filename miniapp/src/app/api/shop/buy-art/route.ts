import { NextRequest, NextResponse } from "next/server";
import { recordTransaction } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import {artSql,dailyArt,type ArtRow} from "@/lib/dailyArt";
import { withTransaction } from "@/lib/db";
import { sendTelegramMessage } from "@/lib/notify";
import { escapeHtml } from "@/lib/text";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  let body: { itemId?: string | number; item_id?: string | number; id?: string | number };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const id=body?.itemId ?? body?.item_id ?? body?.id;
  if(typeof id!=="string")return NextResponse.json({error:"Select a current artwork."},{status:400});
  try {
    const result = await withTransaction(async (client) => {
      await client.query("SELECT id FROM users WHERE id=$1 FOR UPDATE",[auth.userId]);
      const catalog=await client.query<ArtRow>(artSql);
      const item=dailyArt(catalog.rows).items.find(offer=>offer.id===id);
      if(!item)return {ok:false as const,status:409,error:"The gallery changed. Please choose from today’s art."};
      const owned=await client.query("SELECT 1 FROM user_pokemon WHERE user_id=$1 AND pokemon_id=$2 AND form_index=$3 LIMIT 1",[auth.userId,item.pokemonId,item.formIndex]);
      if(owned.rows.length)return {ok:false as const,status:409,error:"You already have this form."};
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

      const isShiny = item.formIndex === 6;
      await client.query(
        `INSERT INTO user_pokemon (
           user_id, pokemon_id, nickname, is_shiny, is_amv, form_index,
           level, xp, iv_hp, iv_atk, iv_def, iv_spd, caught_at
         )
         VALUES ($1, $2, $3, $4, ($5::integer = 1), $5, 50, 0, 31, 31, 31, 31, (NOW() AT TIME ZONE 'UTC'))`,
        [auth.userId, item.pokemonId, `${item.name} (${item.formName})`, isShiny, item.formIndex]
      );

      await recordTransaction(
        client,
        auth.userId,
        -item.gemCost,
        "miniapp_gems",
        `Unlocked Custom Art: ${item.name}`
      );

      return {
        ok: true as const, item,
        remainingGems: Number(deduct.rows[0].poke_gems),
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

    const {item}=result;
    void sendTelegramMessage(
      auth.userId,
      `🎨 <b>Custom Art Unlocked!</b>\nPokémon: <b>${escapeHtml(item.name)}</b> (${escapeHtml(item.formName)})\nCost: 💎 ${item.gemCost} PokeGems\nRemaining: 💎 ${result.remainingGems}`
    );

    return NextResponse.json({
      success: true,
      message: `Successfully acquired ${item.name}!`,
      remainingGems: result.remainingGems,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("POST /api/shop/buy-art error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
