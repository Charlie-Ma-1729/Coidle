// 私鐵交通卡（規格 docs/venture-transit-card.md）。純函式，client 與 server 共用。
// 重點：
//  - 沒有發卡櫃台（assets.counter）就沒有交通卡；卡名自取（cleanGroupName 同一套檢查）。
//  - 持卡乘客的比例 share 逐日往目標靠攏；持卡乘客搭乘多一些（需求提升），但運賃打折。
//  - 折扣最高檔不是最優解：折扣成長比需求提升快，而且需求提升被運能夾住（運能滿了折扣純虧）。
//  - 折扣只是私鐵少收錢，不是任何人多得；不新增現金來源（守恆）。
import { vScale } from "./economy";
import { cleanGroupName } from "./ventures";

export const CARD_TRANSIT = {
  /** 每座發卡櫃台能撐到的持卡比例（上限 CARD_TRANSIT.shareCap） */
  sharePerCounter: 0.25,
  shareCap: 0.75,
  /** 持卡比例每天往目標靠攏的比例 */
  ramp: 0.05,
  /** 每座櫃台的每日維持費 */
  counterUpkeep: vScale(2_500),
  /** 各檔位：運賃折扣、需求提升（都是乘在「持卡乘客比例」上）。索引＝檔位 0/1/2 */
  discount: [0, 0.06, 0.14],
  lift: [0.1, 0.2, 0.25],
  tierNames: ["無折扣（只當儲值卡）", "標準折扣 6%", "高額折扣 14%"],
  nameMax: 12,
  /** 商場等級門檻 */
  minLevel: 7,
} as const;

export type CardTransitTier = 0 | 1 | 2;

export interface RailCard {
  /** 卡名（自取；沒取＝畫面用「交通卡」） */
  name?: string;
  tier?: CardTransitTier;
  /** 持卡乘客占比 0–1（連續值） */
  share?: number;
  /** 昨天的刷卡次數（畫面閘門閃光用；伺服器每日寫入） */
  swipes?: number;
}

export const cardOfRail = (v: { deep?: Record<string, unknown> }): RailCard | undefined => (v.deep?.rail as { card?: RailCard } | undefined)?.card;

/** 卡名檢查：1–12 字（沿用集團名稱的字元規則） */
export function cleanCardName(raw: unknown): string | null {
  const t = cleanGroupName(raw);
  return t !== null && [...t].length <= CARD_TRANSIT.nameMax ? t : null;
}

/** 發卡櫃台數對應的目標持卡比例 */
export const cardTargetShare = (counters: number): number => Math.min(CARD_TRANSIT.shareCap, Math.max(0, counters) * CARD_TRANSIT.sharePerCounter);

/** 一天的持卡比例更新（連續）：往目標靠攏；沒有櫃台就往 0 掉 */
export function cardStepShare(share: number, counters: number): number {
  const target = cardTargetShare(counters);
  const next = share + (target - share) * CARD_TRANSIT.ramp;
  return Math.round(Math.max(0, Math.min(1, next)) * 10_000) / 10_000;
}

export interface CardEffect {
  share: number;
  /** 需求倍率（>=1） */
  demandMult: number;
  /** 運賃收入倍率（<=1；折扣只算持卡乘客） */
  fareMult: number;
  upkeep: number;
}

export function cardEffect(card: RailCard | undefined, counters: number): CardEffect {
  if (!card || counters <= 0) return { share: 0, demandMult: 1, fareMult: 1, upkeep: Math.max(0, counters) * CARD_TRANSIT.counterUpkeep };
  const tier = card.tier ?? 0;
  const share = Math.max(0, Math.min(1, card.share ?? 0));
  return {
    share,
    demandMult: 1 + CARD_TRANSIT.lift[tier]! * share,
    fareMult: 1 - CARD_TRANSIT.discount[tier]! * share,
    upkeep: counters * CARD_TRANSIT.counterUpkeep,
  };
}
