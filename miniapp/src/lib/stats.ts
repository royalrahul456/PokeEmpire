import { PokemonItem } from "@/types";
import { getPokemonMovesByTypes } from "./battleEngine";
import baseStatsRaw from "./pokemonBaseStats.json";

interface SpeciesBaseData {
  name: string;
  types: string[];
  hp: number;
  atk: number;
  def: number;
  spd: number;
  sp_atk: number;
  sp_def: number;
}

const BASE_STATS_BY_ID = baseStatsRaw as Record<string, SpeciesBaseData>;
const BASE_STATS_BY_NAME: Record<string, SpeciesBaseData> = {};
for (const entry of Object.values(BASE_STATS_BY_ID)) {
  BASE_STATS_BY_NAME[entry.name.toLowerCase()] = entry;
}

const DEFAULT_BASE_STATS: SpeciesBaseData = {
  name: "pokemon",
  types: ["Normal"],
  hp: 60,
  atk: 60,
  def: 60,
  spd: 60,
  sp_atk: 60,
  sp_def: 60,
};

/**
 * Matches bot's `utils/trainer_level.py`: `max(100, level * 200)`.
 */
export function getNextLevelXp(level: number): number {
  const safeLevel = Math.max(1, Number(level) || 1);
  return Math.max(100, safeLevel * 200);
}

export function getSpeciesBaseData(
  pokemonId?: number | string | null,
  name?: string | null
): SpeciesBaseData {
  if (pokemonId !== undefined && pokemonId !== null) {
    const byId = BASE_STATS_BY_ID[String(Number(pokemonId))];
    if (byId) return byId;
  }
  if (name) {
    const normalized = name.trim().toLowerCase().replace(/\s+/g, "-");
    const byName = BASE_STATS_BY_NAME[normalized];
    if (byName) return byName;
    const basePart = normalized.split("-")[0];
    if (BASE_STATS_BY_NAME[basePart]) return BASE_STATS_BY_NAME[basePart];
  }
  return DEFAULT_BASE_STATS;
}

export function resolvePokemonTypes(
  name: string,
  fallbackTypes?: string[],
  pokemonId?: number | string | null
): string[] {
  if (fallbackTypes && fallbackTypes.length > 0) {
    return fallbackTypes;
  }
  const species = getSpeciesBaseData(pokemonId, name);
  return species.types.length > 0 ? species.types : ["Normal"];
}

/**
 * Uses the exact standard Pokémon stat formulas from the bot's SpawnSystem.calculate_stats:
 *   HP  = floor(((2 * BaseHP + IV_HP) * Level) / 100) + Level + 10
 *   Stat = floor(((2 * BaseStat + IV_Stat) * Level) / 100) + 5
 */
export function calculatePokemonStats(
  level: number,
  ivHp = 15,
  ivAtk = 15,
  ivDef = 15,
  ivSpd = 15,
  pokemonId?: number | string | null,
  name?: string | null
): { hp: number; max_hp: number; atk: number; def: number; spd: number } {
  const safeLevel = Math.max(1, Number(level) || 15);
  const base = getSpeciesBaseData(pokemonId, name);
  const hp = Math.floor(((2 * base.hp + (Number(ivHp) || 0)) * safeLevel) / 100) + safeLevel + 10;
  const atk = Math.floor(((2 * base.atk + (Number(ivAtk) || 0)) * safeLevel) / 100) + 5;
  const def = Math.floor(((2 * base.def + (Number(ivDef) || 0)) * safeLevel) / 100) + 5;
  const spd = Math.floor(((2 * base.spd + (Number(ivSpd) || 0)) * safeLevel) / 100) + 5;
  return { hp, max_hp: hp, atk, def, spd };
}

export interface DbPokemonRow {
  up_id: number | string;
  pokemon_id: number | string;
  nickname?: string | null;
  level?: number | string | null;
  xp?: number | string | null;
  iv_hp?: number | string | null;
  iv_atk?: number | string | null;
  iv_def?: number | string | null;
  iv_spd?: number | string | null;
  is_shiny?: boolean | null;
  is_amv?: boolean | null;
  form_index?: number | string | null;
  name?: string | null;
  rarity?: string | null;
  generation?: number | string | null;
  image_url?: string | null;
}

const VALID_RARITIES = new Set<PokemonItem["rarity"]>([
  "Common",
  "Uncommon",
  "Medium",
  "Rare",
  "Epic",
  "Legendary",
  "Mythical",
]);

export function buildPokemonItemFromRow(
  r: DbPokemonRow,
  overrideLevel?: number
): PokemonItem {
  const rawName = r.name || "Pokemon";
  const formattedName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  const level = overrideLevel ?? Number(r.level || 15);
  const iv_hp = Number(r.iv_hp ?? 20);
  const iv_atk = Number(r.iv_atk ?? 20);
  const iv_def = Number(r.iv_def ?? 20);
  const iv_spd = Number(r.iv_spd ?? 20);
  const pid = Number(r.pokemon_id);
  const stats = calculatePokemonStats(level, iv_hp, iv_atk, iv_def, iv_spd, pid, rawName);
  const types = resolvePokemonTypes(rawName, undefined, pid);
  const rawRarity = r.rarity || "Common";
  const rarity: PokemonItem["rarity"] = VALID_RARITIES.has(rawRarity as PokemonItem["rarity"])
    ? (rawRarity as PokemonItem["rarity"])
    : "Common";

  return {
    id: Number(r.up_id),
    raw_id: String(r.up_id),
    pokemon_id: pid,
    name: formattedName,
    nickname: r.nickname || formattedName,
    rarity,
    generation: Number(r.generation || 1),
    level,
    xp: Number(r.xp || 50),
    types,
    ...stats,
    iv_hp,
    iv_atk,
    iv_def,
    iv_spd,
    moves: getPokemonMovesByTypes(types),
    image_url:
      r.image_url && r.image_url.startsWith("http")
        ? r.image_url
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${pid}.png`,
    is_shiny: Boolean(r.is_shiny),
    is_amv: Boolean(r.is_amv),
    form_index: Number(r.form_index ?? 0),
    fainted: false,
  };
}
