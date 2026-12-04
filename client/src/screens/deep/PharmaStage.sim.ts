// 藥妝・醫療動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、排店面位置、算病人排隊與貨架。
// 場景本體（Pixi）在 PharmaStage.ts；這裡不碰 Pixi。
import { CATS, CAT_IDS, capOf, clinicsOf, depotsOf, labsOf, licenseOk, pharmaOf, storesOf, type CatId, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const GROUND_Y = 122;
/** 場景最多畫幾間：店 5、診所 2、配送倉 1（超過的用圓點表示） */
export const MAX_STORES = 4;
export const MAX_CLINICS = 2;
export const STORE_W = 34;
export const CLINIC_W = 40;
export const DEPOT_W = 40;
export const LAB_W = 40;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  /** 進駐商場的店（true＝沒虧損） */
  entry?: boolean[];
  day: number;
  minute: number;
  weather: WeatherKind;
  stores: number;
  clinics: number;
  depots: number;
  /** 研究所數、進行中的研發（階段 1–4、是否在等決策）、上市產品數、有產品正在召回停售 */
  labs: number;
  pipes: { phase: number; gate: boolean }[];
  products: number;
  recalling: boolean;
  /** 各品類的貨架滿度 0–1（庫存／容量） */
  shelves: Record<CatId, number>;
  /** 最近一天「已發生」的流感與花粉指數 */
  flu: number;
  pollen: number;
  /** 最近 14 天已發生的指數（最舊在前） */
  trend: { flu: number; pollen: number }[];
  /** 候診區人數（看診人數與被擋掉的病人換算，0–10） */
  queue: number;
  /** 有病人被擋掉（診所爆滿） */
  overflow: boolean;
  /** 口碑 0–100 */
  rep: number;
  /** 診所許可：none／pending／ok */
  license: "none" | "pending" | "ok";
  /** 有待處理的事件 */
  event: boolean;
  /** 集團協同：冷藏配送車、診所的保險看板 */
  cold: boolean;
  ins: boolean;
}

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const d = pharmaOf(v);
  const sig = d.sig?.[d.sig.length - 1];
  const shelves = {} as Record<CatId, number>;
  for (const id of CAT_IDS) {
    const cap = capOf(v, id);
    shelves[id] = cap > 0 ? Math.max(0, Math.min(1, (d.stock?.[id] ?? Math.round(CATS[id].shelf * 0.5 * storesOf(v))) / cap)) : 0;
  }
  const pat = (d.patients ?? 0) + (d.turnedAway ?? 0);
  return {
    entry: (v.entry?.stores ?? []).map((x) => (x.net ?? 0) >= 0),
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    stores: storesOf(v),
    clinics: clinicsOf(v),
    depots: depotsOf(v),
    labs: labsOf(v),
    pipes: (d.rnd?.projects ?? []).map((p) => ({ phase: p.phase, gate: p.state === "gate" })),
    products: d.rnd?.products.length ?? 0,
    recalling: (d.rnd?.products ?? []).some((p) => (p.halt ?? 0) > ctx.day),
    shelves,
    flu: sig?.flu ?? 1,
    pollen: sig?.pollen ?? 0,
    trend: (d.sig ?? []).map((x) => ({ flu: x.flu, pollen: x.pollen })),
    queue: clinicsOf(v) > 0 ? Math.min(10, Math.round(pat / Math.max(1, clinicsOf(v)) / 5)) : 0,
    overflow: (d.turnedAway ?? 0) > 0,
    rep: d.rep ?? 50,
    license: licenseOk(d) ? "ok" : d.lic?.state === "pending" ? "pending" : "none",
    event: eventPending,
    cold: !!d.syn?.cold,
    ins: !!d.syn?.ins,
  };
}

export interface Slot {
  kind: "store" | "clinic" | "depot" | "lab";
  x: number;
  w: number;
  /** 第幾間（同種類內） */
  i: number;
}

/** 依序排：藥妝店、診所、配送倉；回傳每間的左緣 x 與總寬（置中用） */
export function layoutOf(inp: Pick<StageInput, "stores" | "clinics" | "depots"> & { labs?: number }): { slots: Slot[]; width: number; extra: { stores: number; clinics: number } } {
  const slots: Slot[] = [];
  let x = 8;
  const ns = Math.min(MAX_STORES, inp.stores);
  const nc = Math.min(MAX_CLINICS, inp.clinics);
  for (let i = 0; i < ns; i++, x += STORE_W + 3) slots.push({ kind: "store", x, w: STORE_W, i });
  if (ns > 0) x += 6;
  for (let i = 0; i < nc; i++, x += CLINIC_W + 3) slots.push({ kind: "clinic", x, w: CLINIC_W, i });
  if (nc > 0) x += 6;
  if (inp.depots > 0) {
    slots.push({ kind: "depot", x, w: DEPOT_W, i: 0 });
    x += DEPOT_W + 4;
  }
  if ((inp.labs ?? 0) > 0) {
    slots.push({ kind: "lab", x, w: LAB_W, i: 0 });
    x += LAB_W;
  }
  return { slots, width: x + 8, extra: { stores: Math.max(0, inp.stores - ns), clinics: Math.max(0, inp.clinics - nc) } };
}

/** 白天亮度 0–1 */
export function daylight(minute: number): number {
  const h = minute / 60;
  if (h < 5 || h >= 19) return 0;
  if (h < 7) return (h - 5) / 2;
  if (h >= 17) return (19 - h) / 2;
  return 1;
}

/** 行人與車的數量（依店數與口碑，最多 14／4） */
export function trafficOf(inp: Pick<StageInput, "stores" | "clinics" | "rep">): { people: number; cars: number } {
  const n = inp.stores + inp.clinics;
  return { people: Math.min(14, n === 0 ? 2 : Math.round(3 + n * 1.2 + inp.rep / 25)), cars: Math.min(4, 1 + Math.floor(n / 3)) };
}

/** 流感與花粉的視覺強度 0–1：流感超過 1.2（平均）才算流行；花粉超過 0.15 才看得到 */
export const fluLevel = (flu: number): number => Math.max(0, Math.min(1, (flu - 1.0) / 1.6));
export const pollenLevel = (pollen: number): number => Math.max(0, Math.min(1, (pollen - 0.1) / 1.0));
