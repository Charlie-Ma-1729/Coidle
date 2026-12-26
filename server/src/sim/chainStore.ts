import { applyResize, planResize, legacyFor, legacyTicksRate } from "@coidle/shared";
// 自有品牌進駐店的模擬端（規則見 shared/src/game/brandEntry.ts）。
// 商場端：開店、每日把營業結果放進 outbox（伺服器寄給品牌方）、退櫃。品牌端：收結算信入帳。
// 錢：客人付的營業額 − 食材、店員、鮮度與營運費 − 租金 − 抽成＝品牌方淨額（可以是負的）；租金與抽成就是商場照常收到的那一份。
import {
  CATEGORY_BY_ID,
  CONSUMPTION_STANDARD,
  FACILITY_BY_KIND,
  FITOUT_TICKS,
  TERMINATE_PENALTY,
  TICKS_PER_DAY,
  entryDayCost,
  entryFacilityCost,
  entryStores,
  facilityOf,
  isFacilityEntry,
  leaseEnabled,
  leaseLockDays,
  leaseRemainingRent,
  taxPortion,
  type ChainNote,
  type ChainRef,
  type Facility,
  type GState,
  type MallState,
  type Shop,
  type Tenant,
} from "@coidle/shared";
import { fitSlots, vacate, dropLegacy } from "./leasing";
import { addLog, nextId } from "./state";
import { credit } from "./wallet";

export interface ChainOpen {
  /** 指定空格（自己的商場直接招自己的品牌時） */
  slot?: number;
  chain: ChainRef;
  name: string;
  cat: string;
  rent: number;
  commission: number;
  termDays: number;
  quality: number;
  fame: number;
}

export const chainShop = (s: MallState, entry: number): Shop | undefined => s.shops.find((x) => x.tenant?.chain?.entry === entry);
export const chainBuild = (s: MallState, entry: number) => s.builds.find((b) => b.tenant?.chain?.entry === entry);

/** 這份進駐在營運的設施（營運商型） */
export const chainFacility = (s: MallState, entry: number): Facility | undefined => s.facilities?.find((f) => f.ops?.operator?.chain?.entry === entry);
/** 店面的租戶或設施的營運商 */
export const chainTenant = (s: MallState, entry: number): Tenant | undefined => chainShop(s, entry)?.tenant ?? chainFacility(s, entry)?.ops?.operator ?? undefined;

/** 那座商場的這座設施能不能交給品牌營運；不能就回原因 */
export function facilityChainBlocker(s: MallState, kind: string): string | null {
  const def = FACILITY_BY_KIND[kind];
  if (!def) return "沒有這種設施";
  if (!leaseEnabled(s)) return "那座商場還沒開放招商";
  const f = facilityOf(s, kind);
  if (!f || f.units <= 0) return `那座商場還沒有蓋好「${def.name}」`;
  if (f.ops?.operator) return `那座商場的「${def.name}」已經有營運商，要等合約結束`;
  return null;
}

/** 簽約接手一座設施（不用裝修，立即生效） */
function openFacilityChain(s: MallState, o: ChainOpen): string | null {
  const blocked = facilityChainBlocker(s, o.cat);
  if (blocked) return blocked;
  const def = FACILITY_BY_KIND[o.cat]!;
  const ops = (facilityOf(s, o.cat)!.ops ??= {});
  ops.operator = {
    brand: o.name,
    quality: o.quality,
    fame: o.fame,
    rent: o.rent,
    commission: o.commission,
    startTick: s.tick,
    endTick: s.tick + o.termDays * TICKS_PER_DAY,
    lockEndTick: s.tick + leaseLockDays(o.termDays) * TICKS_PER_DAY,
    satisfaction: 60,
    lowDays: 0,
    chain: o.chain,
  };
  ops.offers = [];
  delete ops.renewal;
  addLog(s, "info", `🏪 品牌「${o.name}」接手經營「${def.name}」。`);
  return null;
}

/** 設施營運商的日結算紀錄（要在收租金的同一天、統計重置之前呼叫） */
export function noteChainFacilityDay(s: MallState, f: Facility, t: Tenant): void {
  if (!t.chain) return;
  const revenue = Math.round(f.today?.revenue ?? 0);
  const note: ChainNote = { ...t.chain, revenue, units: Math.round(f.today?.viewers ?? 0), cost: entryFacilityCost(f.kind, f.units, revenue), rent: t.rent, commission: Math.round(revenue * t.commission) };
  (s.leasing.chainOutbox ??= []).push(note);
}

/** 收掉進駐：店退櫃、裝修取消，或設施收回自營 */
export function closeChain(s: MallState, entry: number): void {
  const shop = chainShop(s, entry);
  if (shop) vacate(s, shop);
  s.builds = s.builds.filter((b) => b.tenant?.chain?.entry !== entry);
  const f = chainFacility(s, entry);
  if (f) delete f.ops!.operator;
}

/** 簽約開店：裝修完成後開成品牌店；設施業態則直接接手營運。回傳錯誤訊息或 null */
export function openChainStore(s: MallState, o: ChainOpen): string | null {
  if (isFacilityEntry(o.cat)) return openFacilityChain(s, o);
  if (!leaseEnabled(s)) return "那座商場還沒開放招商";
  const cat = CATEGORY_BY_ID[o.cat];
  if (!cat) return "業態不存在";
  const free = fitSlots(s, cat.zone, 1);
  if (o.slot !== undefined && !free.includes(o.slot)) return "這個空格不能開這種店";
  const slot = o.slot ?? free.find((x) => legacyFor(s.slots[x], cat.id, 1)) ?? free[0];
  if (slot === undefined) return "那座商場的這個區域沒有空店面了";
  // 品牌進駐也一樣：同業態的舊裝潢直接沿用
  const legacy = legacyFor(s.slots[slot], cat.id, 1);
  if (legacy) delete s.slots[slot]!.legacy;
  else dropLegacy(s, slot);
  applyResize(s, slot, 1, planResize(s, slot, 1));
  const start = s.tick + (legacy ? Math.round(FITOUT_TICKS * legacyTicksRate(legacy)) : FITOUT_TICKS);
  const tenant: Tenant = {
    brand: o.name,
    quality: o.quality,
    fame: o.fame,
    rent: o.rent,
    commission: o.commission,
    startTick: start,
    endTick: start + o.termDays * TICKS_PER_DAY,
    lockEndTick: start + leaseLockDays(o.termDays) * TICKS_PER_DAY,
    satisfaction: 60,
    lowDays: 0,
    chain: o.chain,
    paidLevel: legacy ? (legacy.paid ?? legacy.level) : 1,
    ...(legacy && !legacy.tenantBuilt ? { playerBuilt: true } : {}),
  };
  s.builds.push({ id: nextId(s, "bld"), kind: "open", slot, category: cat.id, completeTick: start, startTick: s.tick, cost: 0, tenant, ...(legacy ? { level: legacy.level, legacy } : {}) });
  addLog(s, "build", `品牌「${o.name}」簽約進駐，開始裝修。`);
  return null;
}

/** 日結算：記下今天的營業結果（要在租金條件變動與當日統計重置之前呼叫；租金與 rollover 收的是同一個數字） */
export function noteChainDay(s: MallState, shop: Shop, t: Tenant): void {
  if (!t.chain) return;
  const cat = CATEGORY_BY_ID[shop.category];
  if (!cat) return;
  const revenue = Math.round(shop.day.revenue);
  const units = shop.day.units;
  const note: ChainNote = { ...t.chain, revenue, units, cost: entryDayCost(shop.category, units, revenue), rent: shop.rent, commission: Math.round(shop.day.revenue * shop.commission) };
  (s.leasing.chainOutbox ??= []).push(note);
}

export function drainChainNotes(s: MallState): ChainNote[] {
  const out = s.leasing.chainOutbox ?? [];
  delete s.leasing.chainOutbox;
  return out;
}

/** 品牌方收到結算 */
export function applyChainSettle(s: MallState, n: ChainNote): void {
  const v = ((s.ventures ?? {}) as Record<string, GState | undefined>)[n.vkey];
  if (!v) return;
  const net = n.revenue - n.cost - n.rent - n.commission;
  credit(s, v, net);
  v.profit += net;
  s.today.revenue += n.revenue;
  s.totalRevenue += n.revenue;
  s.today.fixed += n.cost + n.rent + n.commission;
  s.today.outTax += taxPortion(n.revenue, CONSUMPTION_STANDARD);
  const st = entryStores(n.vkey, v).find((x) => x.entry === n.entry);
  if (!st) return;
  st.units = n.units;
  st.revenue = n.revenue;
  st.net = net;
  st.lossDays = net < 0 && (v.cash ?? s.funds) < 0 ? (st.lossDays ?? 0) + 1 : 0;
}

/** 品牌方主動撤櫃的違約金（鎖定期內不能撤） */
export function chainWithdrawPenalty(s: MallState, entry: number): { penalty: number } | { error: string } {
  const t = chainTenant(s, entry);
  if (!t) return chainBuild(s, entry) ? { error: "還在裝修中，開幕後才能撤櫃" } : { penalty: 0 };
  if (t.lockEndTick !== undefined && s.tick < t.lockEndTick) return { error: `簽約鎖定期內不能撤櫃，還要 ${Math.ceil((t.lockEndTick - s.tick) / TICKS_PER_DAY)} 天` };
  return { penalty: Math.round(leaseRemainingRent(t.rent, t.endTick, s.tick) * TERMINATE_PENALTY) };
}
