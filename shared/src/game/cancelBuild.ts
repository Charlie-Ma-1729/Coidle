// 取消施工的退費：進度 10% 以內全額退、80% 起不退，中間線性遞減。任何進度都可以取消。
// 只有自己付錢的工程能取消（租戶進場裝潢、租戶自費翻新不行）。
import { CATEGORY_BY_ID, UPGRADE_TICKS } from "./data";
import { FACILITY_BY_KIND } from "./facilities";
import { moveQuote, spanTicksFactor, type Span } from "./floor";
import { licenseOf } from "./tax";
import type { BuildTask, MallState } from "./types";

export const CANCEL_FULL_REFUND_UNTIL = 0.1;
export const CANCEL_NO_REFUND_FROM = 0.8;

/** 可退比例 0–1 */
export function cancelRefundRate(progress: number): number {
  if (progress <= CANCEL_FULL_REFUND_UNTIL) return 1;
  if (progress >= CANCEL_NO_REFUND_FROM) return 0;
  return (CANCEL_NO_REFUND_FROM - progress) / (CANCEL_NO_REFUND_FROM - CANCEL_FULL_REFUND_UNTIL);
}

const progressOf = (now: number, completeTick: number, total: number): number => Math.max(0, Math.min(1, 1 - (completeTick - now) / Math.max(1, total)));

export interface CancelQuote {
  progress: number;
  refund: number;
  cost: number;
}
const quote = (progress: number, cost: number): CancelQuote => ({ progress, cost, refund: Math.round(cost * cancelRefundRate(progress)) });

export const canCancelBuild = (b: BuildTask): boolean => !b.tenant && b.cost > 0;

/** 店面工程（新店、翻新、搬遷） */
export function buildCancelQuote(s: Pick<MallState, "tick" | "slots" | "shops">, b: BuildTask): CancelQuote {
  let total = b.startTick !== undefined ? b.completeTick - b.startTick : 0;
  if (b.startTick === undefined) {
    // 舊存檔沒有開工時間：依工程種類推算工期
    const cat = CATEGORY_BY_ID[b.category ?? s.shops.find((x) => x.id === b.shopId)?.category ?? ""];
    if (b.kind === "upgrade") total = UPGRADE_TICKS;
    else if (b.kind === "convert" || b.kind === "enlarge") total = b.completeTick - s.tick;
    else if (b.kind === "move") total = moveQuote(cat?.buildCost ?? 0, cat?.buildTicks ?? 144, 1).ticks;
    else total = Math.round((cat?.buildTicks ?? 144) * spanTicksFactor((s.slots[b.slot]?.span || 1) as Span)) + (b.category ? (licenseOf(b.category)?.extraTicks ?? 0) : 0);
  }
  return quote(progressOf(s.tick, b.completeTick, total), b.cost);
}

/** 大型設施工程；沒有在施工回 null */
export function facilityCancelQuote(s: Pick<MallState, "tick" | "facilities">, kind: string): CancelQuote | null {
  const f = s.facilities?.find((x) => x.kind === kind);
  if (!f?.building) return null;
  const total = FACILITY_BY_KIND[kind]?.units[f.units]?.ticks ?? f.building.completeTick - s.tick;
  return quote(progressOf(s.tick, f.building.completeTick, total), f.building.cost);
}
