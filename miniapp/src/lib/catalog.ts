export interface VipCatalogItem {
  id: string;
  tier: string;
  durationDays: number;
  gemCost: number;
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

export function getVipCatalogItem(itemId: unknown): VipCatalogItem | null {
  if (typeof itemId !== "string") return null;
  const key = itemId.trim().toLowerCase();
  return VIP_CATALOG[key] ?? null;
}
