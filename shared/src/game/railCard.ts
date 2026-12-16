// 私鐵交通卡（規格 docs/venture-transit-card.md）。純函式，client 與 server 共用。
// 重點：
//  - 沒有發卡櫃台（assets.counter）就沒有交通卡；卡名自取（cleanGroupName 同一套檢查）。
//  - 持卡乘客的比例 share 逐日往目標靠攏；持卡乘客搭乘多一些（需求提升），但運賃打折。
//  - 折扣最高檔不是最優解：折扣成長比需求提升快，而且需求提升被運能夾住（運能滿了折扣純虧）。
//  - 折扣只是私鐵少收錢，不是任何人多得；不新增現金來源（守恆）。
import { findBrandWord } from "./brandWords";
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
  /**
   * 點數互通（交通卡 × 金融集團點數卡／科技支付）。雙方各自開啟才成立：
   *  - 私鐵：每個夥伴讓持卡乘客的需求提升多 liftBonus（乘持卡比例）；
   *  - 金融：卡友招募 ×(1+recruit×持卡比例)、每位卡友刷卡額 ×(1+spend×持卡比例)；
   *    金融把「當天兌換點數」的 redeemShare 結算給私鐵（金融記成本、私鐵下次結算記營收；集團總現金不變）；
   *  - 科技：支付額 ×(1+pay×持卡比例)。
   */
  interop: { liftFinance: 0.01, liftTech: 0.005, recruit: 0.15, spend: 0.1, pay: 0.08, redeemShare: 0.05 },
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
  /** 點數互通（私鐵端的開關；對方也要開才成立） */
  interop?: 0 | 1;
}

/** 這座私鐵目前接得上的互通夥伴（伺服器每日算好放進 GCtx.railCardPartners） */
export interface CardPartners {
  finance?: boolean;
  tech?: boolean;
}

export const cardOfRail = (v: { deep?: Record<string, unknown> }): RailCard | undefined => (v.deep?.rail as { card?: RailCard } | undefined)?.card;

/** 卡名檢查：1–12 字（沿用集團名稱的字元規則） */
export function cleanCardName(raw: unknown): string | null {
  const t = cleanGroupName(raw);
  if (t === null || [...t].length > CARD_TRANSIT.nameMax) return null;
  return findBrandWord(t) ? null : t;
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

export function cardEffect(card: RailCard | undefined, counters: number, partners?: CardPartners): CardEffect {
  if (!card || counters <= 0) return { share: 0, demandMult: 1, fareMult: 1, upkeep: Math.max(0, counters) * CARD_TRANSIT.counterUpkeep };
  const tier = card.tier ?? 0;
  const share = Math.max(0, Math.min(1, card.share ?? 0));
  const bonus = card.interop === 1 ? (partners?.finance ? CARD_TRANSIT.interop.liftFinance : 0) + (partners?.tech ? CARD_TRANSIT.interop.liftTech : 0) : 0;
  return {
    share,
    demandMult: 1 + (CARD_TRANSIT.lift[tier]! + bonus) * share,
    fareMult: 1 - CARD_TRANSIT.discount[tier]! * share,
    upkeep: counters * CARD_TRANSIT.counterUpkeep,
  };
}

/** 同集團目前接得上的互通夥伴：金融（有開互通、卡友 >0）、科技（有開互通、有支付營運中心）。client 與 server 共用 */
export function railCardPartnersFrom(ventures: Record<string, { assets: Record<string, number>; deep?: Record<string, unknown> } | undefined> | undefined): CardPartners {
  const out: CardPartners = {};
  for (const [k, v] of Object.entries(ventures ?? {})) {
    if (!v) continue;
    const kind = k.split("#")[0];
    const fc = (v.deep?.finance as { card?: { interop?: number; holders?: number } } | undefined)?.card;
    if (kind === "finance" && fc?.interop === 1 && (fc.holders ?? 0) > 0) out.finance = true;
    if (kind === "tech" && (v.deep?.tech as { interop?: number } | undefined)?.interop === 1 && (v.assets.hub ?? 0) > 0) out.tech = true;
  }
  return out;
}
