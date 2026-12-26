import type { BidTier, LicenseKind } from "./licenses";

export interface GovView {
  enabled: boolean;
  /** 本季第幾天（1–91） */
  day: number;
  bidding: boolean;
  lastBidDay: number;
  openDay: number;
  nextQuarterIn: number;
  tier: BidTier;
  tierLabel: string;
  funds: number;
  goods: { id: string; name: string; basis: string; kind: LicenseKind; category: string; slots: number; reserve: number; estimate: number; bid: { amount: number; status: string; paid: number } | null }[];
  held: { good: string; name: string; shopId: string | null; shops: { id: string; name: string }[]; startsIn: number; daysLeft: number; earned: number }[];
}
