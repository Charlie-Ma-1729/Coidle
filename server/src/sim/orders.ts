// 事業指令的共同關卡：指令裡「變多」的數量改記成訂單，工期到了才到貨。
// 做法：先把訂單中的數量算進去（上限檢查才不會被重複下單繞過），跑原本的指令，再把多出來的扣回去記成訂單。
import {
  ZONE_BY_ID, dayOfTick, instantBuildEnabled, orderDays, ordersOf, specOfKey, stationById,
  type GState, type MallState, type VentureOrder,
} from "@coidle/shared";
import { ROOM_TYPES } from "../../../shared/src/game/deep/hotelData";
import { BATHS, ROLES } from "../../../shared/src/game/deep/hotelSpa";
import { VEHICLE_BY_ID, WAREHOUSE_BY_ID } from "../../../shared/src/game/deep/logisticsData";
import { settleFleet } from "../../../shared/src/game/deep/logisticsQual";
import { addLog } from "./state";
import { walletOf } from "./wallet";

type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
/** 由別的欄位推算出來的資產，不單獨排訂單 */
const DERIVED = new Set(["rooms", "outlet"]);
/** 自己有工期的事業（不動產蓋樓、電力送件施工；私鐵只有窗口系統走訂單） */
const skips = (kind: string, slot: string): boolean => kind === "estate" || kind === "energy" || (kind === "rail" && slot !== "a:counter");

const stateOfKey = (s: MallState, key: string): Any | undefined => (s.ventures as Any | undefined)?.[key];

function counts(v: Any): Record<string, number> {
  const c: Record<string, number> = {};
  for (const [id, n] of Object.entries((v.assets ?? {}) as Record<string, number>)) if (!DERIVED.has(id)) c[`a:${id}`] = n;
  const d = (v.deep ?? {}) as Any;
  for (const [id, n] of Object.entries((d.hotel?.rooms ?? {}) as Record<string, number>)) c[`room:${id}`] = n;
  for (const [id, n] of Object.entries((d.hotel?.baths ?? {}) as Record<string, number>)) c[`bath:${id}`] = n;
  for (const [id, x] of Object.entries((d.hotel?.staff ?? {}) as Record<string, { n: number }>)) c[`hire:${id}`] = x.n;
  for (const o of (d.food?.outlets ?? []) as { st: string }[]) c[`outlet:${o.st}`] = 1;
  for (const [id, n] of Object.entries((d.logistics?.fleet ?? {}) as Record<string, number>)) c[`fleet:${id}`] = n;
  for (const [id, n] of Object.entries((d.logistics?.wh ?? {}) as Record<string, number>)) c[`wh:${id}`] = n;
  for (const id of (d.logistics?.bases ?? []) as string[]) c[`base:${id}`] = 1;
  if (d.pharma) c["doc:clinic"] = d.pharma.doctors ?? 0;
  if (typeof v.workers === "number") c["w:workers"] = v.workers;
  if (typeof v.classes === "number") c["w:classes"] = v.classes;
  return c;
}

function write(v: Any, slot: string, n: number): void {
  const [type, id] = slot.split(":") as [string, string];
  const d = (v.deep ?? {}) as Any;
  if (type === "a") v.assets[id] = n;
  else if (type === "room") d.hotel.rooms[id] = n;
  else if (type === "bath") d.hotel.baths[id] = n;
  else if (type === "hire") d.hotel.staff[id] = { lv: 1, ...d.hotel.staff[id], n };
  else if (type === "doc") d.pharma.doctors = n;
  else if (type === "w") v[id] = n;
  else if (type === "fleet") d.logistics.fleet[id] = n;
  else if (type === "wh") d.logistics.wh[id] = n;
  else if (type === "base") {
    const rest = (d.logistics.bases as string[]).filter((b) => b !== id);
    d.logistics.bases = n > 0 ? [...rest, id] : rest;
  } else if (type === "outlet") {
    const rest = ((d.food.outlets ?? []) as { st: string; day: number }[]).filter((o) => o.st !== id);
    const old = ((d.food.outlets ?? []) as { st: string; day: number }[]).find((o) => o.st === id);
    d.food.outlets = n > 0 ? [...rest, old ?? { st: id, day: 0 }] : rest;
  }
}

/** 數量寫完後，把推算欄位與車輛配置對齊 */
function settle(v: Any, day: number): void {
  const d = (v.deep ?? {}) as Any;
  if (d.hotel?.rooms) v.assets.rooms = Object.values(d.hotel.rooms as Record<string, number>).reduce((a, b) => a + b, 0);
  if (d.food?.outlets) v.assets.outlet = d.food.outlets.length;
  if (d.logistics?.home) settleFleet(v as unknown as GState, d.logistics, day);
}

function labelOf(kind: string, slot: string): string {
  const [type, id] = slot.split(":") as [string, string];
  const t = (x: unknown): string | undefined => (x as { name?: string } | undefined)?.name;
  const found =
    type === "a" ? specOfKey(kind)?.assets.find((x) => x.id === id)?.name
    : type === "room" ? t((ROOM_TYPES as Any)[id])
    : type === "bath" ? t((BATHS as Any)[id])
    : type === "fleet" ? t((VEHICLE_BY_ID as Any)[id])
    : type === "wh" ? t((WAREHOUSE_BY_ID as Any)[id])
    : type === "base" ? `${t((ZONE_BY_ID as Any)[id]) ?? id}營業所`
    : type === "outlet" ? `${t(stationById(id)) ?? id}站分店`
    : type === "hire" ? `旅館人手（${t((ROLES as Any)[id]) ?? id}）`
    : type === "doc" ? "診所醫師"
    : id === "workers" ? "派遣人員" : "班級";
  return found ?? id;
}

export function withOrders(s: MallState, key: string, run: () => string | null): string | null {
  const v = stateOfKey(s, key);
  if (!v || instantBuildEnabled(s)) return run();
  const kind = key.split("#")[0]!;
  const day = dayOfTick(s.tick);
  const now = counts(v);
  for (const o of ordersOf(v)) write(v, o.slot, (counts(v)[o.slot] ?? 0) + o.n);
  settle(v, day);
  const before = counts(v);
  const cash = walletOf(s, v as unknown as GState);
  const err = run();
  const paid = Math.max(0, cash - walletOf(s, v as unknown as GState));
  const after = counts(v);
  let orders = [...ordersOf(v)];
  const added = Object.keys(after).filter((k) => (after[k] ?? 0) > (before[k] ?? 0)).length;
  for (const slot of new Set([...Object.keys(before), ...Object.keys(after)])) {
    let pending = orders.reduce((n, o) => (o.slot === slot ? n + o.n : n), 0);
    const delta = (after[slot] ?? 0) - (before[slot] ?? 0);
    if (!err && delta > 0 && !skips(kind, slot)) {
      orders.push({ slot, n: delta, due: day + orderDays(slot, key.split("#")[0]), label: labelOf(key, slot), paid: paid / added });
      pending += delta;
    } else if (!err && delta < 0) {
      // 賣掉／裁掉：先取消還沒到貨的
      let cut = Math.min(pending, -delta);
      pending -= cut;
      for (let i = orders.length - 1; i >= 0 && cut > 0; i--) {
        const o = orders[i]!;
        if (o.slot !== slot) continue;
        const k = Math.min(o.n, cut);
        cut -= k;
        orders[i] = { ...o, n: o.n - k, paid: o.paid * ((o.n - k) / o.n) };
      }
    }
    if (pending > 0 || (now[slot] ?? 0) !== (after[slot] ?? 0)) write(v, slot, (after[slot] ?? 0) - pending);
  }
  orders = orders.filter((o) => o.n > 0);
  if (orders.length > 0) v.orders = orders;
  else delete v.orders;
  settle(v, day);
  return err;
}

/** 每日結算前：工期到的訂單到貨 */
export function deliverOrders(s: MallState, day: number): void {
  for (const [key, raw] of Object.entries((s.ventures ?? {}) as Any)) {
    const v = raw as Any | undefined;
    const due = ordersOf(v).filter((o) => o.due <= day);
    if (!v || due.length === 0) continue;
    for (const o of due) {
      write(v, o.slot, (counts(v)[o.slot] ?? 0) + o.n);
      addLog(s, "info", `📦 ${specOfKey(key)?.name ?? "人力派遣"}：${o.label}${o.n > 1 ? ` ×${o.n}` : ""} 到位。`);
    }
    const rest: VentureOrder[] = ordersOf(v).filter((o) => o.due > day);
    if (rest.length > 0) v.orders = rest;
    else delete v.orders;
    settle(v, day);
  }
}
