// 改建：同一大類（餐飲／零售／娛樂／服務）的直營店直接換業態，保留店面大小與等級，完工後新鮮感全滿。
// 比「歇業再重蓋＋重新升到原等級」便宜；只能換成這個樓層本來就能開的業態。
import { CATEGORIES, CATEGORY_BY_ID, upgradeBaseOf } from "./data";
import { footprintOf, shopSpan, spanCostFactor, spanTicksFactor } from "./floor";
import { licenseOf } from "./tax";
import type { CategoryDef, Shop } from "./types";

/** 改建費＝重建（建造＋升到原等級）的幾成；許認可規費照付 */
export const CONVERT_COST_RATE = 0.8;
export const CONVERT_TICKS_RATE = 0.6;
export const CONVERT_MIN_TICKS = 48;

/** 這間店可以改建成哪些業態（不含等級解鎖判斷，呼叫端用 isCategoryAvailable 過濾） */
export function convertTargets(shop: Pick<Shop, "category" | "span">): CategoryDef[] {
  const from = CATEGORY_BY_ID[shop.category];
  if (!from) return [];
  return CATEGORIES.filter((c) => c.id !== from.id && !c.facility && c.group === from.group && c.zone === from.zone && footprintOf(c).options.includes(shopSpan(shop)));
}

export function convertQuote(shop: Pick<Shop, "level" | "span">, to: CategoryDef): { cost: number; rebuild: number; ticks: number } {
  const lic = licenseOf(to.id);
  const k = spanCostFactor(shop.span);
  let upgrades = 0;
  for (let l = 1; l < shop.level; l++) upgrades += upgradeBaseOf(to.id) * l * k;
  const work = to.buildCost * k + upgrades;
  const fee = lic?.fee ?? 0;
  return {
    cost: Math.round((work * CONVERT_COST_RATE + fee) / 1000) * 1000,
    rebuild: Math.round(work + fee),
    ticks: Math.max(CONVERT_MIN_TICKS, Math.round(to.buildTicks * spanTicksFactor(shop.span) * CONVERT_TICKS_RATE)) + (lic?.extraTicks ?? 0),
  };
}

/**
 * 小店原地擴成 2 格大店：只付「同等級大店總投資 − 現在小店總投資」（建造＋已升的等級），
 * 先前花的都算數；施工期間歇業。
 */
export function enlargeQuote(shop: Pick<Shop, "category" | "level">): { cost: number; ticks: number } {
  const cat = CATEGORY_BY_ID[shop.category]!;
  let invest = cat.buildCost;
  for (let l = 1; l < shop.level; l++) invest += upgradeBaseOf(cat.id) * l;
  return { cost: Math.round((invest * (spanCostFactor(2) - 1)) / 1000) * 1000, ticks: Math.max(CONVERT_MIN_TICKS, Math.round(cat.buildTicks * CONVERT_TICKS_RATE)) };
}

/** 直營店改招商（接手原位置）的洽談費＝一般招商的幾成 */
export const TAKEOVER_INVITE_RATE = 2 / 3;
