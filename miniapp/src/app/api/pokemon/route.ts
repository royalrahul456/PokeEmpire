import { NextRequest, NextResponse } from "next/server";
import { queryDb } from "@/lib/db";
import { getPokemonMovesByTypes } from "@/lib/battleEngine";
import { buildPokemonItemFromRow, DbPokemonRow } from "@/lib/stats";
import { PokemonItem } from "@/types";

const STARTER_ROSTER: PokemonItem[] = [
  {
    id: 101,
    pokemon_id: 6,
    name: "Charizard",
    nickname: "Ignis",
    rarity: "Epic",
    generation: 1,
    level: 36,
    xp: 220,
    types: ["Fire", "Flying"],
    hp: 135,
    max_hp: 135,
    atk: 104,
    def: 78,
    spd: 100,
    iv_hp: 28,
    iv_atk: 31,
    iv_def: 25,
    iv_spd: 30,
    moves: getPokemonMovesByTypes(["Fire", "Flying"]),
    image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/6.png",
    is_shiny: true,
  },
  {
    id: 102,
    pokemon_id: 9,
    name: "Blastoise",
    nickname: "Torrent",
    rarity: "Rare",
    generation: 1,
    level: 34,
    xp: 180,
    types: ["Water"],
    hp: 142,
    max_hp: 142,
    atk: 85,
    def: 110,
    spd: 78,
    iv_hp: 29,
    iv_atk: 22,
    iv_def: 30,
    iv_spd: 20,
    moves: getPokemonMovesByTypes(["Water"]),
    image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/9.png",
    is_shiny: false,
  },
  {
    id: 103,
    pokemon_id: 25,
    name: "Pikachu",
    nickname: "Sparky",
    rarity: "Rare",
    generation: 1,
    level: 30,
    xp: 140,
    types: ["Electric"],
    hp: 95,
    max_hp: 95,
    atk: 80,
    def: 60,
    spd: 115,
    iv_hp: 24,
    iv_atk: 27,
    iv_def: 19,
    iv_spd: 31,
    moves: getPokemonMovesByTypes(["Electric"]),
    image_url: "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/25.png",
    is_shiny: false,
  },
];

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const userId = searchParams.get("user_id") || "6593485710";

  try {
    const rows = await queryDb<DbPokemonRow>(
      `SELECT up.id as up_id, up.pokemon_id, up.nickname, up.level, up.xp,
              up.iv_hp, up.iv_atk, up.iv_def, up.iv_spd, up.is_shiny, up.is_amv,
              p.name, p.rarity, p.generation, p.image_url
       FROM user_pokemon up
       JOIN pokemon p ON p.id = up.pokemon_id
       WHERE up.user_id = $1
       ORDER BY up.level DESC, up.id DESC`,
      [userId]
    );

    if (rows && rows.length > 0) {
      const pokemonList: PokemonItem[] = rows.map((r) => buildPokemonItemFromRow(r));
      return NextResponse.json({ roster: pokemonList });
    }

    return NextResponse.json({ roster: STARTER_ROSTER });
  } catch {
    return NextResponse.json({ roster: STARTER_ROSTER });
  }
}
