// 自有品牌進駐店的模擬端（規則見 shared/src/game/brandEntry.ts）。
// 商場端：開店、每日把營業結果放進 outbox（伺服器寄給品牌方）、退櫃。品牌端：收結算信入帳。
// 錢：客人付的營業額 − 食材 − 店員薪資 − 租金 − 抽成＝品牌方淨額（可以是負的）；租金與抽成就是商場照常收到的那一份。
import {
  CATEGORY_BY_ID,
  CONSUMPTION_STANDARD,
  FITOUT_TICKS,
  TERMINATE_PENALTY,
  TICKS_PER_DAY,
  foodOf,
  leaseEnabled,
  leaseLockDays,
  leaseRemainingRent,
  taxPortion,
  type ChainNote,
  type ChainRef,
  type GState,
  type MallState,
  type Shop,
  type Tenant,
} from "@coidle/shared";
import { fitSlots } from "./leasing";
import { addLog, nextId } from "./state";
import { credit } from "./wallet";

export interface ChainOpen {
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

/** 簽約開店：裝修完成後開成品牌店。回傳錯誤訊息或 null */
export function openChainStore(s: MallState, o: ChainOpen): string | null {
  if (!leaseEnabled(s)) return "那座商場還沒開放招商";
  const cat = CATEGORY_BY_ID[o.cat];
  if (!cat) return "業態不存在";
  const slot = fitSlots(s, cat.zone, 1)[0];
  if (slot === undefined) return "那座商場的這個區域沒有空店面了";
  const start = s.tick + FITOUT_TICKS;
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
  };
  s.builds.push({ id: nextId(s, "bld"), kind: "open", slot, category: cat.id, completeTick: start, startTick: s.tick, cost: 0, tenant });
  addLog(s, "build", `自家集團品牌「${o.name}」簽約進駐，開始裝修。`);
  return null;
}

/** 日結算：記下今天的營業結果（要在租金條件變動與當日統計重置之前呼叫；租金與 rollover 收的是同一個數字） */
export function noteChainDay(s: MallState, shop: Shop, t: Tenant): void {
  if (!t.chain) return;
  const cat = CATEGORY_BY_ID[shop.category];
  if (!cat) return;
  const revenue = Math.round(shop.day.revenue);
  const units = shop.day.units;
  const goods = Math.round(units * cat.refPrice * cat.costRatio);
  const note: ChainNote = { ...t.chain, revenue, units, cost: goods + cat.wage, rent: shop.rent, commission: Math.round(shop.day.revenue * shop.commission) };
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
  const st = foodOf(v).stores?.find((x) => x.entry === n.entry);
  if (!st) return;
  st.units = n.units;
  st.revenue = n.revenue;
  st.net = net;
  st.lossDays = net < 0 && (v.cash ?? s.funds) < 0 ? (st.lossDays ?? 0) + 1 : 0;
}

/** 品牌方主動撤櫃的違約金（鎖定期內不能撤） */
export function chainWithdrawPenalty(s: MallState, entry: number): { penalty: number } | { error: string } {
  const shop = chainShop(s, entry);
  const t = shop?.tenant;
  if (!t) return chainBuild(s, entry) ? { error: "還在裝修中，開幕後才能撤櫃" } : { penalty: 0 };
  if (t.lockEndTick !== undefined && s.tick < t.lockEndTick) return { error: `簽約鎖定期內不能撤櫃，還要 ${Math.ceil((t.lockEndTick - s.tick) / TICKS_PER_DAY)} 天` };
  return { penalty: Math.round(leaseRemainingRent(t.rent, t.endTick, s.tick) * TERMINATE_PENALTY) };
}
