import type { BidTier, LicenseKind } from "./licenses";

export interface GovView {
  enabled: boolean;
  /** 現在的身分：本部（集團）或某座商場；group＝出價掛名的集團 */
  actor: { kind: "hq" | "mall"; name: string; group: string | null };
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
  /** 本季我這一組的案件（沒有需要的事業就不列） */
  /** lottery＝抽籤案，固定報名費 */
  cases: { id: string; cat: string; name: string; note: string; lottery: boolean; brandOnly: boolean; reserve: number; estimate: number; bid: { amount: number; status: string; paid: number } | null }[];
  /** 可以直接承接的政府委託 */
  commissions: { id: string; name: string; note: string; taken: boolean }[];
  myCases: { id: string; name: string; note: string; daysLeft: number; earned: number }[];
  /** 認定：全部列出，done＝已達成 */
  certs: { id: string; name: string; note: string; done: boolean }[];
  /** 施工中的公共建設 */
  building: string | null;
  /** 本季跟我有關的政策 */
  policies: { id: string; name: string; reason: string; mine: string; amount: number }[];
  /** 公債：本季有發行才能買 */
  bonds: { open: boolean; rate: number; min: number; wallet: number; mine: { amount: number; daysLeft: number }[] };
  held: { good: string; name: string; shopId: string | null; shops: { id: string; name: string }[]; startsIn: number; daysLeft: number; earned: number }[];
}
