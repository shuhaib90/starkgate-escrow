"use client";

export type RecentDeal = {
  dealId: string;
  receiver: string;
  amount: string;
  tokenSymbol: string;
};

const STORAGE_KEY = "starkgate:recent-deals";

export function getRecentDeals(): RecentDeal[] {
  if (typeof window === "undefined") {
    return [];
  }

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return [];
    }

    const parsed = JSON.parse(raw) as RecentDeal[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addRecentDeal(deal: RecentDeal) {
  if (typeof window === "undefined") {
    return;
  }

  const next = [
    deal,
    ...getRecentDeals().filter((item) => item.dealId !== deal.dealId),
  ].slice(0, 6);

  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
}
