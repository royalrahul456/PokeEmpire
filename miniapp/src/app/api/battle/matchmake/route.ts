import { NextRequest, NextResponse } from "next/server";
import { PoolClient } from "pg";
import { requireUser } from "@/lib/auth";
import { isDatabaseConfigured, queryDb } from "@/lib/db";
import { BattleStoreError, createBattleWithEscrow } from "@/lib/battleStore";
import { ALLOWED_BETS, getPokemonMovesByTypes } from "@/lib/battleEngine";
import {
  buildPokemonItemFromRow,
  calculatePokemonStats,
  DbPokemonRow,
} from "@/lib/stats";
import { displayName } from "@/lib/text";
import { PokemonItem, PvpDuelSession } from "@/types";

export const dynamic = "force-dynamic";

interface MatchmakeBody {
  bet?: number;
  team_ids?: unknown;
}

interface GhostOwnerRow {
  user_id: number | string;
  username: string | null;
  nickname: string | null;
}

function buildFallbackGhostTeam(avgLevel: number): PokemonItem[] {
  const templates: Array<{
    id: number;
    pokemon_id: number;
    name: string;
    rarity: PokemonItem["rarity"];
    types: string[];
    is_shiny: boolean;
  }> = [
    { id: 901, pokemon_id: 130, name: "Gyarados", rarity: "Rare", types: ["Water", "Flying"], is_shiny: false },
    { id: 902, pokemon_id: 59, name: "Arcanine", rarity: "Rare", types: ["Fire"], is_shiny: false },
    { id: 903, pokemon_id: 94, name: "Gengar", rarity: "Epic", types: ["Ghost", "Poison"], is_shiny: true },
  ];

  return templates.map((tpl, idx) => {
    const level = Math.max(5, Math.round(avgLevel * (0.95 + idx * 0.04)));
    const stats = calculatePokemonStats(level, 22, 24, 21, 25, tpl.pokemon_id, tpl.name);
    return {
      id: tpl.id,
      pokemon_id: tpl.pokemon_id,
      name: tpl.name,
      rarity: tpl.rarity,
      generation: 1,
      level,
      xp: 120,
      types: tpl.types,
      ...stats,
      iv_hp: 22,
      iv_atk: 24,
      iv_def: 21,
      iv_spd: 25,
      moves: getPokemonMovesByTypes(tpl.types),
      image_url: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${tpl.pokemon_id}.png`,
      is_shiny: tpl.is_shiny,
      fainted: false,
    };
  });
}

async function loadGhostOpponent(
  client: PoolClient | null,
  excludeUserId: number,
  playerAvgLevel: number
): Promise<{ name: string; team: PokemonItem[] }> {
  if (!isDatabaseConfigured()) {
    return {
      name: "Cynthia (Ghost)",
      team: buildFallbackGhostTeam(playerAvgLevel),
    };
  }

  try {
    const ownersSql = `SELECT u.id as user_id, u.username, u.nickname
       FROM users u
       WHERE u.id <> $1
         AND (SELECT COUNT(*) FROM user_pokemon up WHERE up.user_id = u.id) >= 3
       ORDER BY RANDOM()
       LIMIT 1`;
    const owners = client
      ? (await client.query<GhostOwnerRow>(ownersSql, [excludeUserId])).rows
      : await queryDb<GhostOwnerRow>(ownersSql, [excludeUserId]);

    if (owners.length > 0) {
      const owner = owners[0];
      const rowsSql = `SELECT up.id as up_id, up.pokemon_id, up.nickname, up.level, up.xp,
                up.iv_hp, up.iv_atk, up.iv_def, up.iv_spd, up.is_shiny, up.is_amv,
                p.name, p.rarity, p.generation, p.image_url
         FROM user_pokemon up
         JOIN pokemon p ON p.id = up.pokemon_id
         WHERE up.user_id = $1
         ORDER BY up.level DESC, up.id DESC
         LIMIT 3`;
      const rows = client
        ? (await client.query<DbPokemonRow>(rowsSql, [owner.user_id])).rows
        : await queryDb<DbPokemonRow>(rowsSql, [owner.user_id]);

      if (rows.length >= 3) {
        const minLevel = Math.max(1, Math.floor(playerAvgLevel * 0.9));
        const maxLevel = Math.max(minLevel, Math.ceil(playerAvgLevel * 1.1));
        const team = rows.map((r) => {
          const rawLevel = Number(r.level || 15);
          const cappedLevel = Math.min(maxLevel, Math.max(minLevel, rawLevel));
          return buildPokemonItemFromRow(r, cappedLevel);
        });
        const oppName = displayName(owner.nickname, owner.username);
        return { name: oppName, team };
      }
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("Ghost opponent lookup fallback:", message);
  }

  return {
    name: "Rival Gary (Ghost)",
    team: buildFallbackGhostTeam(playerAvgLevel),
  };
}

function parseTeamIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 3) {
    return null;
  }
  const parsed: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    let idStr: string;
    if (typeof item === "number") {
      if (!Number.isInteger(item) || item <= 0) return null;
      idStr = String(item);
    } else if (typeof item === "string") {
      const trimmed = item.trim();
      if (!/^[1-9]\d{0,19}$/.test(trimmed)) return null;
      idStr = trimmed;
    } else {
      return null;
    }
    if (seen.has(idStr)) {
      return null;
    }
    seen.add(idStr);
    parsed.push(idStr);
  }
  return parsed;
}

export async function POST(req: NextRequest) {
  const auth = await requireUser(req);
  if (!auth.ok) return auth.response;

  try {
    const body = (await req.json()) as MatchmakeBody;
    const bet = Number(body.bet ?? 0);

    if (!ALLOWED_BETS.includes(bet as (typeof ALLOWED_BETS)[number])) {
      return NextResponse.json(
        { error: "Invalid wager amount. Allowed bets: 0, 500, 1000, 5000." },
        { status: 400 }
      );
    }

    const teamIds = parseTeamIds(body.team_ids);
    if (!teamIds) {
      return NextResponse.json(
        { error: "team_ids must be an array of 1 to 3 unique Pokemon IDs." },
        { status: 400 }
      );
    }

    const result = await createBattleWithEscrow(auth.userId, bet, async (client) => {
      const teamSql = `SELECT up.id as up_id, up.pokemon_id, up.nickname, up.level, up.xp,
                up.iv_hp, up.iv_atk, up.iv_def, up.iv_spd, up.is_shiny, up.is_amv,
                p.name, p.rarity, p.generation, p.image_url
         FROM user_pokemon up
         JOIN pokemon p ON p.id = up.pokemon_id
         WHERE up.id = ANY($1::bigint[]) AND up.user_id = $2`;
      const rows = client
        ? (await client.query<DbPokemonRow>(teamSql, [teamIds, auth.userId])).rows
        : await queryDb<DbPokemonRow>(teamSql, [teamIds, auth.userId]);

      if (rows.length < teamIds.length) {
        throw new BattleStoreError(403, "You don't own one of those Pokemon");
      }

      const rowMap = new Map<string, DbPokemonRow>();
      for (const r of rows) {
        rowMap.set(String(r.up_id), r);
      }

      const playerTeam: PokemonItem[] = [];
      for (const id of teamIds) {
        const row = rowMap.get(id);
        if (!row) {
          throw new BattleStoreError(403, "You don't own one of those Pokemon");
        }
        playerTeam.push(buildPokemonItemFromRow(row));
      }

      const avgLevel =
        playerTeam.reduce((sum, m) => sum + (m.level || 15), 0) / playerTeam.length;

      const ghost = await loadGhostOpponent(client, auth.userId, avgLevel);
      const battleId = `battle_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      const session: PvpDuelSession = {
        battle_id: battleId,
        user_id: auth.userId,
        opponent_name: ghost.name,
        opponent_avatar: "/profile-avatar.png",
        mode: "ghost",
        bet,
        format_type: 3,
        player_team: playerTeam,
        opponent_team: ghost.team,
        player_active_idx: 0,
        opponent_active_idx: 0,
        turn: 1,
        status: "IN_PROGRESS",
        combat_log: [
          `👻 Ghost Duel started against ${ghost.name}!`,
          bet > 0
            ? `💰 Pot: ${(bet * 2).toLocaleString()} Coins (${bet.toLocaleString()} escrowed)`
            : `🤝 Friendly Ghost Duel (no wager)`,
          `▶️ You sent out ${playerTeam[0].name}!`,
          `▶️ ${ghost.name} sent out ${ghost.team[0].name}!`,
        ],
        last_events: [],
      };
      return session;
    });

    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: result.status });
    }

    return NextResponse.json({
      battle: result.battle,
      resumed: result.resumed,
      player: result.player,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to start duel";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
