import { CATEGORY_BY_ID, EVENT_BY_ID, ZONE_BY_ID } from "./data";
import { supplierCostMult } from "./supply";
import type { MallState, Shop } from "./types";

/** 區域是否已開放：旗標優先（開發／營運用），否則看商場等級 */
export function isZoneUnlocked(s: Pick<MallState, "flags" | "level">, zoneId: string): boolean {
  const forced = s.flags[`zone:${zoneId}`];
  if (forced !== undefined) return forced;
  const z = ZONE_BY_ID[zoneId];
  return !!z && s.level >= z.unlockLevel;
}

/** 這個業態現在能不能開：區域要開放，業態自己也可能要更高的商場等級（區域旗標強制開放時不看等級） */
export function isCategoryAvailable(s: Pick<MallState, "flags" | "level">, category: string): boolean {
  const c = CATEGORY_BY_ID[category];
  if (!c || c.facility || !isZoneUnlocked(s, c.zone)) return false; // 大型設施不是店面，不能開店也沒有租戶
  if (s.flags[`zone:${c.zone}`] === true) return true;
  return s.level >= (c.minLevel ?? 0);
}

/** 目前進貨價倍率（事件造成的漲跌） */
export function currentSupplyMult(s: Pick<MallState, "modifiers" | "tick">): number {
  let m = 1;
  for (const mod of s.modifiers) if (mod.kind === "supply" && mod.endTick > s.tick) m *= mod.mult;
  return m;
}

/** 每份進貨成本 */
export function unitCostOf(category: string, supplyMultiplier = 1): number {
  const cat = CATEGORY_BY_ID[category];
  if (!cat) return 0;
  return Math.max(1, Math.ceil(cat.refPrice * cat.costRatio * supplyMultiplier));
}

/** 客人那邊有幾件事等你處理：收件匣（客訴、評價）＋面對客人的突發事件＋進行中的法律糾紛 */
export function guestTodoCount(s: Pick<MallState, "inbox" | "pending" | "legal" | "voices">): number {
  const guestEvents = s.pending.filter((p) => EVENT_BY_ID[p.defId]?.category === "guest").length;
  return s.inbox.length + guestEvents + (s.legal?.cases.length ?? 0) + (s.voices?.length ?? 0);
}

/** 這個業態現在每份的實際進貨成本（全域行情 × 主力供應商價格） */
export function currentUnitCost(s: Pick<MallState, "modifiers" | "tick" | "supply">, category: string): number {
  return unitCostOf(category, currentSupplyMult(s) * supplierCostMult(s, category));
}

/** 商場越大，清潔與維護團隊越大：能力與費用都隨店數放大（5 間店時為 1 倍） */
export function facilityScale(s: Pick<MallState, "shops">): number {
  return Math.max(1, 0.4 + 0.12 * s.shops.length);
}

export function shopIsClosed(s: Pick<MallState, "tick">, shop: Pick<Shop, "closedUntilTick">): boolean {
  return shop.closedUntilTick > s.tick;
}

/**
 * 讓一間店暫停營業到 `until`，並記下原因。已經有更晚才結束的停業就保留原本的原因（它才是主因）。
 */
export function closeShop(s: Pick<MallState, "tick">, shop: Pick<Shop, "closedUntilTick" | "closedReason">, until: number, reason: string): void {
  if (until > shop.closedUntilTick || shop.closedUntilTick <= s.tick) shop.closedReason = reason;
  shop.closedUntilTick = Math.max(shop.closedUntilTick, until);
}

/** 暫停營業中的原因文字；舊存檔沒記錄時回傳 undefined */
export function closedReasonOf(s: Pick<MallState, "tick">, shop: Pick<Shop, "closedUntilTick" | "closedReason">): string | undefined {
  return shop.closedUntilTick > s.tick ? shop.closedReason : undefined;
}
