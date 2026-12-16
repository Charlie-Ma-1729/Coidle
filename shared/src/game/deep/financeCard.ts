// finance 8.1a：集團點數／信用卡。純函式，client 與 server 共用。規格見 docs/venture-finance.md。
// 重點（都是使用者 2026-12-01 定案）：
//  - 發點數會形成負債（未兌換點數），負債要有鎖定準備金撐腰：準備金不足就停止發新點數、也不收新卡友。
//  - 還元率越高越能吸引卡友與帶客流，但邊際遞減，最高檔直接虧本，不是最優解。
//  - 失效率與兌換速度是現實的負債節奏；點數只是帳上負債，不憑空增加任何人的現金（成本在發行當日記帳，與 7.3a 同口徑）。
//  - 與商場既有「會員制點數卡」串接（集團版）：商場有會員時卡友招募更順。
import { vScale } from "../economy";
import { memberShare } from "../members";
import { CARD_TRANSIT } from "../railCard";
import type { MallFx } from "../ventureKit";
import { FIN, financeOf, finSeason, reserveOf } from "./financeRules";

export const CARD_TIERS = [0, 0.005, 0.012, 0.024] as const;
export type CardTier = 0 | 1 | 2 | 3;
export const CARD_TIER_NAMES = ["不發點數", "輕量回饋 0.5%", "標準回饋 1.2%", "高額回饋 2.4%"] as const;

export const CARD = {
  /** 商家手續費（向店家收，占刷卡額） */
  interchange: 0.018,
  /** 每位卡友每天的刷卡額（外食、購物、交通……整個城市，不只商場） */
  spendPerHolder: vScale(700),
  /** 每個發卡中心撐得住的卡友數 */
  holdersPerCenter: 8_000,
  centerUpkeep: vScale(15_000),
  /** 每位卡友每天的客服／帳務成本 */
  opsPerHolder: vScale(1.2),
  /** 新卡友／天 = base + perGroup × 商場今日來客組數（再乘還元方案與會員串接） */
  signupBase: 15,
  signupPerGroup: 0.02,
  /** 各還元方案的招募倍率 */
  signupMult: [0.55, 1, 1.25, 1.4] as const,
  churn: 0.005,
  /** 每日兌換比例／失效比例（未兌換點數的負債節奏，與商場點數卡同量級） */
  redeemPerDay: 0.04,
  expirePerDay: 0.004,
  /** 預期失效比例：發行當日認列成本 = 發行額 ×（1 − 此值） */
  expectedExpire: 0.2,
  /** 負債上限 = 準備金 × 此值（準備金 ¥1 撐得住 ¥0.3 的未兌換點數；高還元要追加準備金） */
  liabMult: 0.3,
  /** 客流加成上限（最多 +1.2%，與其他事業疊加後再被 stationTraffic 的 +4% 夾住） */
  trafficCap: 0.012,
};

export interface CardState {
  tier: CardTier;
  holders: number;
  /** 未兌換點數餘額（負債） */
  liab: number;
  issued: number;
  redeemed: number;
  expired: number;
  /** 今天是否因準備金不足而停發 */
  capped?: boolean;
  /** 商場今日來客組數、商場會員數（伺服器每日結算前寫入；熱更新沒有就當 0） */
  mallGroups?: number;
  mallMembers?: number;
  lastSpend?: number;
  /** 點數互通（金融端的開關；私鐵交通卡也要開才成立） */
  interop?: 0 | 1;
  /** 互通的私鐵持卡比例（伺服器每日寫入；沒開或沒夥伴＝0） */
  railShare?: number;
  /** 今天結算給私鐵的點數款（成本；每日結算時算好）與累計 */
  railPaid?: number;
  railPaidTotal?: number;
}

export const newCard = (): CardState => ({ tier: 0, holders: 0, liab: 0, issued: 0, redeemed: 0, expired: 0 });
export const cardOf = (v: { deep?: Record<string, unknown> }): CardState => (financeOf(v).card ??= newCard());
export const cardView = (v: { deep?: Record<string, unknown> }): CardState => (v.deep?.finance as { card?: CardState } | undefined)?.card ?? newCard();

export const cardCapacity = (centers: number): number => centers * CARD.holdersPerCenter;
export const liabLimit = (reserve: number): number => reserve * CARD.liabMult;
/** 負債占上限的比例（畫面水位） */
export const liabRatio = (liab: number, reserve: number): number => (reserve > 0 ? liab / liabLimit(reserve) : liab > 0 ? 9 : 0);

/**
 * 每日結算（會改 card 狀態）：先招募／流失，再算刷卡額、手續費收入、點數發行與負債。
 * 準備金低於開辦水準 → 不收新卡友；負債超過準備金上限 → 當天停發點數（卡友仍可刷、仍付手續費）。
 */
export function cardDay(
  v: { deep?: Record<string, unknown>; assets: Record<string, number> },
  day: number,
): { revenue: number; cost: number; m: { holders: number; spend: number; liab: number; issued: number } } {
  const c = cardOf(v);
  const centers = v.assets.center ?? 0;
  const cap = cardCapacity(centers);
  const reserve = reserveOf(v);
  const tier = c.tier;
  const canSignUp = centers > 0 && reserve >= FIN.reserveBase;
  const ix = c.interop === 1 ? Math.max(0, Math.min(1, c.railShare ?? 0)) : 0; // 互通：私鐵持卡比例
  const signup = canSignUp ? (CARD.signupBase + CARD.signupPerGroup * (c.mallGroups ?? 0)) * CARD.signupMult[tier]! * (1 + memberShare(c.mallMembers ?? 0)) * (1 + CARD_TRANSIT.interop.recruit * ix) : 0;
  c.holders = Math.max(0, Math.min(cap, c.holders * (1 - CARD.churn) + signup));
  c.holders = Math.round(c.holders * 10) / 10;
  const spend = c.holders * CARD.spendPerHolder * finSeason(day) * (1 + CARD_TRANSIT.interop.spend * ix);
  c.capped = c.liab > liabLimit(reserve);
  const rate = c.capped ? 0 : CARD_TIERS[tier]!;
  const issued = spend * rate;
  const redeemed = c.liab * CARD.redeemPerDay;
  const expired = c.liab * CARD.expirePerDay;
  c.liab = Math.max(0, c.liab + issued - redeemed - expired);
  c.issued += issued;
  c.redeemed += redeemed;
  c.expired += expired;
  c.lastSpend = spend;
  c.railPaid = ix > 0 ? redeemed * CARD_TRANSIT.interop.redeemShare : 0; // 互通：當天兌換點數的一部分在私鐵折抵運賃，結算給私鐵
  const revenue = spend * CARD.interchange;
  const cost = issued * (1 - CARD.expectedExpire) + c.holders * CARD.opsPerHolder + centers * CARD.centerUpkeep + (c.railPaid ?? 0);
  return { revenue, cost, m: { holders: c.holders, spend, liab: c.liab, issued } };
}

/** 卡友帶來的商場客流加成（只在有發點數、沒被停發、卡友夠多時）；用目前狀態唯讀計算 */
export function cardFx(v: { deep?: Record<string, unknown> }): MallFx {
  const c = cardView(v);
  if (c.tier < 1 || c.capped || c.holders < 300) return {};
  const t = Math.min(1, c.holders / 20_000) * CARD.trafficCap * (c.tier === 1 ? 0.6 : c.tier === 2 ? 1 : 1.1);
  return t > 0 ? { stationTraffic: 1 + t } : {};
}
