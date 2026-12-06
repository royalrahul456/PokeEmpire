export interface VipCatalogItem {
  id: string;
  tier: string;
  durationDays: number;
  gemCost: number;
}

export interface ArtCatalogItem {
  id: string;
  numericId: number;
  pokemonId: number;
  name: string;
  formName: string;
  formIndex: number;
  gemCost: number;
  rarity: "Epic" | "Legendary" | "Mythical";
}

export const VIP_CATALOG: Record<string, VipCatalogItem> = {
  weekly: {
    id: "weekly",
    tier: "Weekly VIP",
    durationDays: 7,
    gemCost: 250,
  },
  monthly: {
    id: "monthly",
    tier: "Monthly VIP",
    durationDays: 30,
    gemCost: 750,
  },
  bi_monthly: {
    id: "bi_monthly",
    tier: "2 Months VIP",
    durationDays: 60,
    gemCost: 1350,
  },
  quarterly: {
    id: "quarterly",
    tier: "3 Months Elite",
    durationDays: 90,
    gemCost: 1900,
  },
};

export const ART_CATALOG: Record<string, ArtCatalogItem> = {
  "1": {
    id: "1",
    numericId: 1,
    pokemonId: 6,
    name: "Charizard",
    formName: "AMV Special Art",
    formIndex: 1,
    gemCost: 150,
    rarity: "Epic",
  },
  "2": {
    id: "2",
    numericId: 2,
    pokemonId: 94,
    name: "Gengar",
    formName: "Dynamax Shadow",
    formIndex: 2,
    gemCost: 200,
    rarity: "Epic",
  },
  "3": {
    id: "3",
    numericId: 3,
    pokemonId: 9,
    name: "Blastoise",
    formName: "Gigantamax Artillery",
    formIndex: 3,
    gemCost: 250,
    rarity: "Legendary",
  },
  "4": {
    id: "4",
    numericId: 4,
    pokemonId: 448,
    name: "Lucario",
    formName: "Z-Move Aura Strike",
    formIndex: 4,
    gemCost: 300,
    rarity: "Legendary",
  },
  "5": {
    id: "5",
    numericId: 5,
    pokemonId: 150,
    name: "Mewtwo",
    formName: "Terastal Psystrike",
    formIndex: 5,
    gemCost: 450,
    rarity: "Mythical",
  },
  "6": {
    id: "6",
    numericId: 6,
    pokemonId: 384,
    name: "Shiny Rayquaza",
    formName: "Ascended Primal Art",
    formIndex: 6,
    gemCost: 500,
    rarity: "Mythical",
  },
};

export function getVipCatalogItem(itemId: unknown): VipCatalogItem | null {
  if (typeof itemId !== "string") return null;
  const key = itemId.trim().toLowerCase();
  return VIP_CATALOG[key] ?? null;
}

export function getArtCatalogItem(itemId: unknown): ArtCatalogItem | null {
  if (typeof itemId !== "string" && typeof itemId !== "number") return null;
  const key = String(itemId).trim();
  return ART_CATALOG[key] ?? null;
}
