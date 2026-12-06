import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { queryDb } from "@/lib/db";
import { buildPokemonItemFromRow, DbPokemonRow } from "@/lib/stats";
import { PokemonItem } from "@/types";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const rows = await queryDb<DbPokemonRow>(
      `SELECT up.id as up_id, up.pokemon_id, up.nickname, up.level, up.xp,
              up.iv_hp, up.iv_atk, up.iv_def, up.iv_spd, up.is_shiny, up.is_amv, up.form_index,
              p.name, p.rarity, p.generation, p.image_url
       FROM user_pokemon up
       JOIN pokemon p ON p.id = up.pokemon_id
       WHERE up.user_id = $1
       ORDER BY up.level DESC, up.id DESC`,
      [auth.userId]
    );

    const roster: PokemonItem[] = rows.map((r) => buildPokemonItemFromRow(r));
    return NextResponse.json({ roster });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Database unavailable";
    console.error("GET /api/pokemon error:", msg);
    return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
  }
}
