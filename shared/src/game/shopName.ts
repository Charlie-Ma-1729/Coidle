// 自訂店名的小獎勵：好店名讓這間店在客人選店時多一點點吸引力（最多 +4%，只是小小的心意，不影響平衡）。
// 評分分兩段：規則先給一個保守分數（立刻生效）；伺服器離線批次請 AI 評分後再覆蓋（見 server/src/ai）。
// 都存在 shop.nameScore（可選欄位）；店名和評分記錄的名字不同＝評分作廢、改用規則分。
import { brandByName } from "./brands";
import type { Shop } from "./types";

/** 滿分店名最多多吸引多少客人（加在選店權重上） */
export const NAME_DRAW_MAX = 0.04;
/** AI 評分規則版本：改了評分標準就加一，已評過的店名會重新排隊評分（2＝真實地名可用、山寨諧音不扣分；3＝用梗的出處判斷業態、拼法不同不算真實品牌；4＝伺服器不再用內容過濾器把正常店名打成 0 分） */
export const NAME_SCORE_VERSION = 4;
/** 規則評分的上限；超過這個只有 AI 能給 */
export const RULE_NAME_CAP = 0.5;

export interface NameScore {
  /** 評分當時的店名 */
  name: string;
  /** 0–1 */
  score: number;
  by: "rule" | "ai";
  /** AI 的一句評語（給玩家看） */
  note?: string;
  /** AI 評分規則的版本；比 NAME_SCORE_VERSION 舊的會重評（舊存檔沒有＝1） */
  v?: number;
}

/** 系統預設名：業態名，或「業態名・N號店」 */
export function isDefaultShopName(name: string, categoryName: string): boolean {
  if (name === categoryName) return true;
  const suffix = name.startsWith(`${categoryName}・`) ? name.slice(categoryName.length + 1) : null;
  return suffix !== null && /^\d+號店$/.test(suffix);
}

/** 規則評分：預設名、連鎖品牌名 0 分；自訂名 0.25 起，長度適中、含業態線索、有一點變化再加分，最高 RULE_NAME_CAP */
export function ruleNameScore(name: string, categoryName: string): number {
  const n = name.trim();
  if (!n || isDefaultShopName(n, categoryName) || brandByName(n)) return 0;
  const len = [...n].length;
  let v = 0.25;
  if (len >= 3 && len <= 8) v += 0.1;
  if (categoryName.length >= 2 && n.includes(categoryName.slice(0, 2))) v += 0.05; // 看得出賣什麼
  if (new Set([...n]).size >= Math.min(len, 3)) v += 0.05; // 不是「啊啊啊啊」
  if (/^[\d\s\p{P}\p{S}]+$/u.test(n)) v = 0.05; // 全是數字符號
  return Math.min(RULE_NAME_CAP, v);
}

/** 這間店目前有效的店名評分（0–1） */
export function shopNameScore(shop: Pick<Shop, "name" | "nameScore" | "tenant" | "mode">, categoryName: string): number {
  if (shop.tenant || shop.mode === "lease") return 0; // 招商品牌的名字不算
  if (shop.nameScore && shop.nameScore.name === shop.name) return shop.nameScore.score;
  return ruleNameScore(shop.name, categoryName);
}

/** 選店權重的乘數 */
export function nameDraw(score: number): number {
  return 1 + NAME_DRAW_MAX * Math.max(0, Math.min(1, score));
}
