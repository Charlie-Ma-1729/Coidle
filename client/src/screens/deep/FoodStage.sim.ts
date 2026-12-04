// 外食・食品動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、排建築位置、算貨車與行人數量。
// 場景本體（Pixi）在 FoodStage.ts；這裡不碰 Pixi。
import { FOOD, foodOf, outletsOf, plantsOf, rarityTierIndex, shelvesOf, stationById, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const GROUND_Y = 122;
/** 場景最多畫幾座：工廠 3、通路櫃位 3、外食分店 6（超過的用圓點表示） */
export const MAX_PLANT = 3;
export const MAX_SHELF = 3;
export const MAX_OUTLET = 6;
export const PLANT_W = 50;
export const SHELF_W = 30;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  day: number;
  minute: number;
  weather: WeatherKind;
  plants: number;
  shelves: number;
  /** 外食分店的站分級（xl／l／m／s），最多 12 */
  outlets: string[];
  /** 品牌的稀有度（0–100），最多 3 個 */
  brands: number[];
  /** 工廠負荷 0–1.25（產量／基準產能）；停產＝0 */
  load: number;
  /** 外食供貨滿足率 0–1 */
  fill: number;
  /** 知名度、口碑 0–100 */
  aw: number;
  rep: number;
  /** 有品牌嗎（沒有品牌＝工廠不開線、分店掛休息中） */
  hasBrand: boolean;
  /** 最近 14 天的產量與營收（正規化到 0–1，最舊在前） */
  trend: { units: number; rev: number }[];
  event: boolean;
  /** 研發中心級數、研發中的案子數 */
  lab?: number;
  rnd?: number;
  /** 進駐商場的店：昨天是否賺錢 */
  stores?: boolean[];
}

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const d = foodOf(v);
  const plants = plantsOf(v);
  const hist = d.hist ?? [];
  const maxU = Math.max(1, ...hist.map((x) => x.units));
  const maxR = Math.max(1, ...hist.map((x) => x.rev));
  return {
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    plants,
    shelves: shelvesOf(v),
    outlets: outletsOf(v).map((o) => stationById(o.st)?.tier ?? "m"),
    brands: (d.brands ?? []).map((b) => b.rarity),
    load: plants > 0 ? Math.min(1.25, (d.produced ?? 0) / (plants * FOOD.plantCap)) : 0,
    fill: d.fill ?? 1,
    aw: d.aw ?? 15,
    rep: d.rep ?? 50,
    hasBrand: (d.brands?.length ?? 0) > 0,
    trend: hist.map((x) => ({ units: x.units / maxU, rev: x.rev / maxR })),
    event: eventPending,
    lab: v.assets.lab ?? 0,
    rnd: d.rnd?.length ?? 0,
    stores: (d.stores ?? []).map((x) => (x.net ?? 0) >= 0),
  };
}

export interface Slot {
  kind: "plant" | "shelf";
  x: number;
  w: number;
  i: number;
}

/** 左邊排工廠、右邊排通路櫃位；回傳每座的左緣 x 與超出的數量 */
export function layoutOf(inp: Pick<StageInput, "plants" | "shelves">): { slots: Slot[]; extra: { plants: number; shelves: number } } {
  const slots: Slot[] = [];
  const np = Math.min(MAX_PLANT, inp.plants);
  const ns = Math.min(MAX_SHELF, inp.shelves);
  for (let i = 0; i < np; i++) slots.push({ kind: "plant", x: 6 + i * (PLANT_W + 3), w: PLANT_W, i });
  for (let i = 0; i < ns; i++) slots.push({ kind: "shelf", x: W - 6 - (i + 1) * (SHELF_W + 3) + 3, w: SHELF_W, i });
  return { slots, extra: { plants: Math.max(0, inp.plants - np), shelves: Math.max(0, inp.shelves - ns) } };
}

/** 稀有度的顏色（普通灰、優良綠、稀有藍、傳說金） */
export const RARITY_COLORS = [0x9aa3b2, 0x5fbf7f, 0x5aa9f0, 0xf2c94c] as const;
export const rarityColor = (r: number): number => RARITY_COLORS[rarityTierIndex(r)]!;

/** 貨車與行人數量（依負荷、分店數；最多 3／10） */
export function trafficOf(inp: Pick<StageInput, "plants" | "outlets" | "rep" | "load">): { people: number; trucks: number } {
  return { people: Math.min(10, inp.outlets.length === 0 ? 2 : Math.round(3 + inp.outlets.length * 0.7 + inp.rep / 40)), trucks: inp.plants === 0 ? 0 : Math.min(3, Math.max(0, Math.round(inp.load * inp.plants))) };
}
