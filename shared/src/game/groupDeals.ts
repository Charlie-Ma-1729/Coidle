// 集團之間的往來（D3）：事業間委託、集團間聯合投標。零和、不新增資金路徑（錢只在兩個集團庫之間搬）。
// 規格見 docs/group-interaction.md「三、集團之間的互動」與「實作紀錄 D3」。純函式與型別；握手與結算在 server/src/world/groupDeals.ts。
import type { MallFx } from "./ventureKit";

/** 往來的種類 */
export type GroupDealType = "commission" | "joint";
export type GroupDealStatus = "pending" | "active" | "declined" | "cancelled" | "expired" | "done";

export const DEALS = {
  /** 邀請有效時間（真實時間） */
  inviteMs: 24 * 3_600_000,
  /** 雙方關係值至少多少（委託）；聯合投標沿用合資門檻 */
  minRelation: 55,
  /** 委託：天數範圍、單價相對市價的範圍、一個事業同時最多接幾份、一個集團同時最多委託幾份 */
  cmDays: [7, 60] as [number, number],
  cmPriceMin: 0.6,
  cmPriceMax: 1.4,
  cmMaxIn: 3,
  cmMaxOut: 4,
};

/** 委託的種類：發包方（商場）得到的好處，由承包事業的種類決定；全部走既有的 MallFx（疊加後有上限） */
export interface CommissionType {
  kind: string;
  name: string;
  /** 市價：發包方商場近 7 日平均日營收的幾 % */
  marketPct: number;
  fx: MallFx;
  desc: string;
}
export const COMMISSION_TYPES: CommissionType[] = [
  { kind: "logistics", name: "商場配送委託", marketPct: 0.3, fx: { purchaseMult: 0.985 }, desc: "進貨運費 −1.5%（和自己的物流事業疊加，合計最多 −3%）" },
  { kind: "energy", name: "電力供應契約", marketPct: 0.3, fx: { utilityMult: 0.97 }, desc: "水電費 −3%（和自己的電力事業疊加，合計最多 −20%）" },
  { kind: "ads", name: "商場宣傳委託", marketPct: 0.3, fx: { localTraffic: 1.01 }, desc: "在地客流 +1%" },
  { kind: "hotel", name: "住宿與招待合作", marketPct: 0.3, fx: { touristTraffic: 1.01 }, desc: "觀光客流 +1%（和自己的飯店事業疊加，合計最多 +4%）" },
];
export const COMMISSION_BY_KIND: Record<string, CommissionType> = Object.fromEntries(COMMISSION_TYPES.map((x) => [x.kind, x]));

/** 市價（每日）：發包方近 7 日平均日營收 × 該種類的比例 */
export const commissionMarket = (kind: string, avgRevenue: number): number => Math.round((avgRevenue * (COMMISSION_BY_KIND[kind]?.marketPct ?? 0)) / 100);
export const commissionRange = (kind: string, avgRevenue: number): { min: number; max: number; market: number } => {
  const market = commissionMarket(kind, avgRevenue);
  return { min: Math.max(1, Math.round(market * DEALS.cmPriceMin)), max: Math.max(1, Math.round(market * DEALS.cmPriceMax)), market };
};

/** 發包方的帳（GroupState.cmOut）：每天從集團庫付給承包事業 */
export interface CmOut {
  id: number;
  kind: string;
  provider: string;
  rate: number;
  start: number;
  end: number;
  paid: number;
}
/** 承包事業的帳（GState.cmIn）：收到的款先進 inbox，隔日結算併進當天營收；cost＝每天的履約成本 */
export interface CmInDeal {
  id: number;
  client: string;
  rate: number;
  cost: number;
  start: number;
  end: number;
  earned: number;
}
export interface CmIn {
  deals: CmInDeal[];
  inbox: number;
}
/** 發包方每天付款的通知（模擬端放進 GroupState.cmOutbox，伺服器取走後寄給承包方） */
export interface CmNote {
  id: number;
  amount: number;
  /** 已經終止（資金不足或到期）：承包方也收掉這份 */
  ended?: boolean;
}

/** 承包事業的每日成本：收款的 (1 − 日常毛利率)，毛利夾在 3%–18%（和標案一樣，不讓委託變成印鈔機；錢是對方付的，系統不發錢） */
export function commissionCost(rate: number, normalMargin: number): number {
  const m = Math.max(0.03, Math.min(0.18, normalMargin));
  return Math.round(rate * (1 - m));
}

/** 發包方有效委託的商場影響（疊進 ventureFx，一樣會被夾限） */
export function commissionFx(out: CmOut[] | undefined, day: number): MallFx[] {
  const list: MallFx[] = [];
  for (const d of out ?? []) if (d.start <= day && day <= d.end) list.push(COMMISSION_BY_KIND[d.kind]?.fx ?? {});
  return list;
}

// ───────── 畫面用的檢視 ─────────
export interface GroupDealView {
  id: number;
  type: GroupDealType;
  status: GroupDealStatus;
  /** 我是發起的一方（發包方／領銜集團）還是收到邀請的一方 */
  role: "from" | "to";
  otherName: string;
  createdAt: number;
  expiresAt: number;
  /** 委託 */
  commission?: { kind: string; kindName: string; rate: number; days: number; start?: number; end?: number; providerKey?: string; providerName?: string };
  /** 聯合投標 */
  joint?: { tenderId: string; title: string; closes: number; price: number; ownKind: string; ownPct: number; partnerKinds: string[]; partnerPct: number; ownKey?: string; partnerKey?: string };
}
