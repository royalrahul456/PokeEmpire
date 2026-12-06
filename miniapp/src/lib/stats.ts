import { PokemonItem } from "@/types";
import { getPokemonMovesByTypes } from "./battleEngine";

const POKEMON_TYPE_MAP: Record<string, string[]> = {
  bulbasaur: ["Grass", "Poison"],
  ivysaur: ["Grass", "Poison"],
  venusaur: ["Grass", "Poison"],
  charmander: ["Fire"],
  charmeleon: ["Fire"],
  charizard: ["Fire", "Flying"],
  squirtle: ["Water"],
  wartortle: ["Water"],
  blastoise: ["Water"],
  pikachu: ["Electric"],
  raichu: ["Electric"],
  jigglypuff: ["Normal", "Fairy"],
  meowth: ["Normal"],
  psyduck: ["Water"],
  arcanine: ["Fire"],
  growlithe: ["Fire"],
  alakazam: ["Psychic"],
  machamp: ["Fighting"],
  golem: ["Rock", "Ground"],
  gastly: ["Ghost", "Poison"],
  haunter: ["Ghost", "Poison"],
  gengar: ["Ghost", "Poison"],
  gyarados: ["Water", "Flying"],
  lapras: ["Water", "Ice"],
  eevee: ["Normal"],
  vaporeon: ["Water"],
  jolteon: ["Electric"],
  flareon: ["Fire"],
  snorlax: ["Normal"],
  articuno: ["Ice", "Flying"],
  zapdos: ["Electric", "Flying"],
  moltres: ["Fire", "Flying"],
  dragonite: ["Dragon", "Flying"],
  mewtwo: ["Psychic"],
  mew: ["Psychic"],
  espeon: ["Psychic"],
  umbreon: ["Dark"],
  scizor: ["Bug", "Steel"],
  tyranitar: ["Rock", "Dark"],
  lugia: ["Psychic", "Flying"],
  hooh: ["Fire", "Flying"],
  "ho-oh": ["Fire", "Flying"],
  gardevoir: ["Psychic", "Fairy"],
  salamence: ["Dragon", "Flying"],
  metagross: ["Steel", "Psychic"],
  rayquaza: ["Dragon", "Flying"],
  lucario: ["Fighting", "Steel"],
  garchomp: ["Dragon", "Ground"],
  dialga: ["Steel", "Dragon"],
  palkia: ["Water", "Dragon"],
  giratina: ["Ghost", "Dragon"],
  arceus: ["Normal"],
  greninja: ["Water", "Dark"],
  sylveon: ["Fairy"],
  mimikyu: ["Ghost", "Fairy"],
  blacephalon: ["Fire", "Ghost"],
  zacian: ["Fairy", "Steel"],
  zamazenta: ["Fighting", "Steel"],
  eternatus: ["Poison", "Dragon"],
  koraidon: ["Fighting", "Dragon"],
  miraidon: ["Electric", "Dragon"],
};

export function resolvePokemonTypes(name: string, fallbackTypes?: string[]): string[] {
  if (fallbackTypes && fallbackTypes.length > 0) {
    return fallbackTypes;
  }
  const normalized = (name || "").trim().toLowerCase();
  if (POKEMON_TYPE_MAP[normalized]) {
    return POKEMON_TYPE_MAP[normalized];
  }
  for (const [key, types] of Object.entries(POKEMON_TYPE_MAP)) {
    if (normalized.includes(key)) {
      return types;
    }
  }
  if (normalized.includes("char") || normalized.includes("fire") || normalized.includes("flare") || normalized.includes("pyro")) {
    return ["Fire"];
  }
  if (normalized.includes("squirt") || normalized.includes("aqua") || normalized.includes("hydro") || normalized.includes("water")) {
    return ["Water"];
  }
  if (normalized.includes("bulb") || normalized.includes("saur") || normalized.includes("leaf") || normalized.includes("grass")) {
    return ["Grass"];
  }
  if (normalized.includes("pika") || normalized.includes("volt") || normalized.includes("thunder") || normalized.includes("spark")) {
    return ["Electric"];
  }
  if (normalized.includes("ghost") || normalized.includes("shadow") || normalized.includes("spect")) {
    return ["Ghost"];
  }
  if (normalized.includes("drago") || normalized.includes("wyrm")) {
    return ["Dragon"];
  }
  return ["Normal"];
}

export function calculatePokemonStats(
  level: number,
  ivHp = 15,
  ivAtk = 15,
  ivDef = 15,
  ivSpd = 15
): { hp: number; max_hp: number; atk: number; def: number; spd: number } {
  const safeLevel = Math.max(1, Number(level) || 15);
  const hp = Math.floor(50 + safeLevel * 2.2 + (Number(ivHp) || 15));
  const atk = Math.floor(40 + safeLevel * 1.8 + (Number(ivAtk) || 15));
  const def = Math.floor(35 + safeLevel * 1.7 + (Number(ivDef) || 15));
  const spd = Math.floor(45 + safeLevel * 1.9 + (Number(ivSpd) || 15));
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
  const displayName = rawName.charAt(0).toUpperCase() + rawName.slice(1);
  const level = overrideLevel ?? Number(r.level || 15);
  const iv_hp = Number(r.iv_hp ?? 20);
  const iv_atk = Number(r.iv_atk ?? 20);
  const iv_def = Number(r.iv_def ?? 20);
  const iv_spd = Number(r.iv_spd ?? 20);
  const stats = calculatePokemonStats(level, iv_hp, iv_atk, iv_def, iv_spd);
  const types = resolvePokemonTypes(rawName);
  const rawRarity = r.rarity || "Common";
  const rarity: PokemonItem["rarity"] = VALID_RARITIES.has(rawRarity as PokemonItem["rarity"])
    ? (rawRarity as PokemonItem["rarity"])
    : "Common";

  return {
    id: Number(r.up_id),
    pokemon_id: Number(r.pokemon_id),
    name: displayName,
    nickname: r.nickname || displayName,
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
        : `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${Number(r.pokemon_id)}.png`,
    is_shiny: Boolean(r.is_shiny),
    is_amv: Boolean(r.is_amv),
    fainted: false,
  };
}
