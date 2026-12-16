// 私鐵動態場景的純邏輯（可測）：把事業狀態轉成場景輸入、算車站與區間的位置、列車在某一刻的位置。
// 場景本體（Pixi）在 RailStage.ts；這裡不碰 Pixi。
import { assetOf, railOf, serviceOf, contractOf, type GState } from "@coidle/shared";

export const W = 360;
export const H = 170;
export const LINE_Y = 112;
export const X0 = 24;
export const X1 = 336;
/** 場景上最多畫幾個區間（遊戲上限 8） */
export const SLOTS = 8;

export type WeatherKind = "clear" | "cloudy" | "rain" | "storm";

export interface StageInput {
  day: number;
  minute: number;
  weather: WeatherKind;
  tracks: number;
  stations: number;
  trains: number;
  /** 施工中：資產種類、進度 0–1 */
  building: { asset: "tracks" | "stations" | "trains"; progress: number }[];
  service: 1 | 2 | 3;
  contract: 0 | 1 | 2;
  riders: number;
  util: number;
  suspended: boolean;
  /** 有待處理的事件（場景上平交道閃燈） */
  event: boolean;
  /** 協同（階段 5 ③）：同集團廣告掛在電車上的車廂看板面數、有開旅客套票的同縣飯店數 */
  adCars?: number;
  pkgHotels?: number;
  /** 反向連動：沿線（同縣車站）有加成的不動產大樓棟數 */
  estBuildings?: number;
  /** 交通卡：發卡櫃台座數、持卡乘客比例 0–1（沒有櫃台＝0，場景不畫閘門刷卡燈） */
  cardCounters?: number;
  cardShare?: number;
}

export function snapshotOf(v: GState, ctx: { day: number; minute: number; weather: WeatherKind }, eventPending: boolean): StageInput {
  const st = railOf(v);
  const building = (st.queue ?? []).map((p) => ({ asset: p.asset, progress: Math.max(0, Math.min(1, (ctx.day - p.start) / Math.max(1, p.due - p.start))) }));
  return {
    day: ctx.day,
    minute: ctx.minute,
    weather: ctx.weather,
    tracks: assetOf(v, "tracks"),
    stations: assetOf(v, "stations"),
    trains: assetOf(v, "trains"),
    building,
    service: serviceOf(v),
    contract: contractOf(v),
    riders: v.last?.m.riders ?? 0,
    util: v.last?.m.util ?? 0,
    suspended: (v.last?.m.susp ?? 0) > 0 || ctx.weather === "storm",
    event: eventPending,
    cardCounters: assetOf(v, "counter"),
    cardShare: v.last?.m.cardShare ?? 0,
  };
}

/** 一座車站的閘門上有幾顆刷卡亮燈（0–3）：依持卡比例；沒有櫃台就是 0 */
export const gateLights = (counters: number, share: number): number => (counters <= 0 || share <= 0 ? 0 : Math.max(1, Math.min(3, Math.ceil(share * 4))));

/** 第 i 條邊界（0..SLOTS）的 x */
export const boundaryX = (i: number): number => X0 + ((X1 - X0) * i) / SLOTS;

/** 已通車的區間（0..tracks-1）加上施工中的區間，共幾段要畫 */
export function slotsToDraw(input: StageInput): number {
  const buildingTracks = input.building.filter((b) => b.asset === "tracks").length;
  return Math.min(SLOTS, input.tracks + buildingTracks);
}

/** 通車車站所在的邊界索引：均勻散在 0..tracks 之間（第一座在起點、最後一座在終點） */
export function stationBoundaries(tracks: number, stations: number): number[] {
  if (stations <= 0) return [];
  if (stations === 1) return [0];
  const n = Math.min(stations, tracks + 1);
  return Array.from({ length: n }, (_, i) => Math.round((i * tracks) / (n - 1)));
}

/** 施工中的車站畫在哪：還沒有車站的下一個空邊界 */
export function nextFreeBoundary(tracks: number, stations: number, taken: number[]): number {
  for (let i = 0; i <= Math.max(0, Math.min(SLOTS, tracks)); i++) if (!taken.includes(i)) return i;
  void stations;
  return 0;
}

/** 畫面上要跑幾列車（最多 6 列，避免擠成一團） */
export const trainsOnScreen = (trains: number): number => Math.min(6, trains);

/** 列車在時刻 t（秒）的位置（0–1，沿通車路線來回）與方向。phase 讓各列車錯開 */
export function trainPos(i: number, count: number, t: number, speed: number): { u: number; dir: 1 | -1 } {
  const period = 1 / Math.max(0.02, speed);
  const phase = (i / Math.max(1, count)) * 2;
  const x = (((t / period) + phase) % 2 + 2) % 2; // 0–2：去程 0→1、回程 1→0
  return x < 1 ? { u: x, dir: 1 } : { u: 2 - x, dir: -1 };
}

/** 班次密度對應的列車速度（每秒走全線的比例） */
export const trainSpeed = (service: 1 | 2 | 3): number => [0, 0.05, 0.07, 0.1][service]!;

/** 白天亮度 0–1（夜晚亮燈用） */
export function daylight(minute: number): number {
  const h = minute / 60;
  if (h < 5 || h >= 19) return 0;
  if (h < 7) return (h - 5) / 2;
  if (h >= 17) return (19 - h) / 2;
  return 1;
}

/** 通勤尖峰（早 7–9、晚 17–19）：月台上人多 */
export const isRush = (minute: number): boolean => (minute >= 7 * 60 && minute < 9 * 60) || (minute >= 17 * 60 && minute < 19 * 60);

/** 月台上畫幾個乘客（依昨日載客量與車站數，尖峰加倍；最多 10） */
export function platformCrowd(riders: number, stations: number, minute: number): number {
  if (stations <= 0 || riders <= 0) return 0;
  const per = riders / stations / 120;
  return Math.max(1, Math.min(10, Math.round(per * (isRush(minute) ? 2 : 1))));
}
