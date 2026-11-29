// 電力場景的純計算（不碰 Pixi，可單元測試）：版面、每小時各機組的出力比例、蓄電狀態、天空顏色。
// 只用「公開部分」（日期決定的天氣、場址倍率）重算機組出力，所以 client 不需要世界鹽；實際帳目以伺服器的日報為準。
import { SITE_BY_ID, brandOf } from "../../../../shared/src/game/deep/energyPool";
import { genHourly } from "../../../../shared/src/game/deep/energyPrice";
import { BALANCE, type EnergyDay, type EnergySite, type GenType, type UnitGroup } from "../../../../shared/src/game/deep/energyTypes";
import { dayWeather, weatherAt } from "../../../../shared/src/game/weather";

export const MAP_W = 480;
export const MAP_H = 270;
/** 電網匯流排與用電大戶的位置 */
export const BUS_X = 338;

export interface PlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 圖示放大倍率 */
  k: number;
}

/** 場址的版面：1–3 個排一列（大圖示），4–8 個排兩列 */
export function layoutPlots(n: number): PlotRect[] {
  if (n <= 0) return [{ x: 8, y: 108, w: 318, h: 154, k: 2 }];
  const rows = n <= 3 ? 1 : 2;
  const cols = Math.ceil(n / rows);
  const gap = 5;
  const areaW = 318;
  const w = Math.floor((areaW - gap * (cols - 1)) / cols);
  const h = rows === 1 ? 154 : 74;
  const k = rows === 1 ? (cols === 1 ? 2 : cols === 2 ? 1.5 : 1.2) : 1.1;
  const out: PlotRect[] = [];
  for (let i = 0; i < n; i++) {
    const r = Math.floor(i / cols);
    const c = i % cols;
    out.push({ x: 8 + c * (w + gap), y: rows === 1 ? 108 : 106 + r * (h + 6), w, h, k });
  }
  return out;
}

export interface TypeHour {
  type: GenType;
  n: number;
  /** 這一小時的出力 0–1（相對額定尖峰） */
  frac: number;
  /** 風力停機（颱風） */
  parked: boolean;
}

/** 一個場址一天 24 小時、各電源的出力比例（用公開資料重算，noise 用固定種子） */
export function siteDayFracs(site: EnergySite, day: number): Map<GenType, { n: number; hours: number[]; parkedHours: boolean[] }> {
  const def = SITE_BY_ID[site.pool]!;
  const out = new Map<GenType, { n: number; hours: number[]; parkedHours: boolean[] }>();
  const groups: UnitGroup[] = site.units;
  for (const u of groups) {
    if (u.type === "bio") {
      const prev = out.get("bio");
      out.set("bio", { n: (prev?.n ?? 0) + u.n, hours: new Array(24).fill(0), parkedHours: new Array(24).fill(false) });
      continue;
    }
    const b = brandOf(u.brand);
    const arr = genHourly(u.type, u.n, day, { seed: 0, site: def, age: day - u.since, degrade: b?.degrade ?? 0.006, out: b?.out ?? 1 });
    const rated = (BALANCE.unit[u.type].kwhDay / 24) * u.n * (u.type === "solar" ? 2.4 : u.type === "wind" ? 1.8 : 1.15);
    const prev = out.get(u.type);
    const hours = arr.map((x, h) => Math.min(1, (x / rated) + (prev?.hours[h] ?? 0)));
    const parked = arr.map((x, h) => u.type === "wind" && x === 0 && weatherAt(day, h).kind === "storm");
    out.set(u.type, { n: (prev?.n ?? 0) + u.n, hours, parkedHours: prev ? prev.parkedHours.map((p, h) => p || parked[h]!) : parked });
  }
  return out;
}

export interface BatteryHour {
  /** 0–1 */
  soc: number;
  mode: "charge" | "discharge" | "idle";
}

/** 蓄電的一天：套利模式在最便宜的 k 小時充、最貴的 k 小時放（和伺服器同一個規則，用昨日價格近似） */
export function batteryDay(site: EnergySite, spot: number[]): BatteryHour[] {
  const bat = site.battery;
  const out: BatteryHour[] = [];
  if (!bat || bat.mode === "idle") return new Array(24).fill(0).map(() => ({ soc: bat ? 0.2 : 0, mode: "idle" as const }));
  const k = Math.max(1, Math.round((bat.n * BALANCE.batCap * bat.soh) / (bat.n * BALANCE.batPower)));
  const order = spot.map((p, h) => ({ p, h })).sort((a, b) => a.p - b.p || a.h - b.h);
  const ch = new Set(order.slice(0, k).map((x) => x.h));
  const di = new Set(order.slice(-k).map((x) => x.h));
  let soc = 0.05;
  for (let h = 0; h < 24; h++) {
    let mode: BatteryHour["mode"] = "idle";
    if (bat.mode === "arb" && ch.has(h)) {
      soc = Math.min(1, soc + 1 / k);
      mode = "charge";
    } else if (di.has(h) && soc > 0.05) {
      soc = Math.max(0.05, soc - 1 / k);
      mode = "discharge";
    }
    out.push({ soc, mode });
  }
  return out;
}

/** 價格色調：低於均價偏綠、接近黃、高於偏紅（0xRRGGBB） */
export function priceTone(p: number, avg: number): number {
  const r = avg > 0 ? p / avg : 1;
  if (r < 0.9) return 0x4ade80;
  if (r < 1.15) return 0xfacc15;
  return 0xf87171;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (Math.round(lerp(ar, br, t)) << 16) | (Math.round(lerp(ag, bg, t)) << 8) | Math.round(lerp(ab, bb, t));
}

/** 白天程度 0（深夜）–1（正午）：日出 6、日落 18，邊緣平滑 */
export function daylight(hourF: number): number {
  const x = (hourF - 6) / 12;
  if (x <= 0 || x >= 1) return Math.max(0, 1 - Math.min(Math.abs(hourF - 6), Math.abs(hourF - 18)) / 1.2) * 0.25;
  return Math.min(1, 0.25 + Math.sin(Math.PI * x) * 0.9);
}

/** 天空頂與地平線顏色（隨時間與天氣） */
export function skyColors(hourF: number, kind: string): { top: number; bottom: number } {
  const d = daylight(hourF);
  let top = lerpColor(0x070b1f, 0x3b8fe0, d);
  let bottom = lerpColor(0x15183a, 0xa8d8f5, d);
  if (hourF > 4.5 && hourF < 7.5) bottom = lerpColor(bottom, 0xf5a25d, 0.45);
  if (hourF > 16.5 && hourF < 19.5) bottom = lerpColor(bottom, 0xf0784a, 0.5);
  const grey = kind === "clear" ? 0 : kind === "cloudy" ? 0.35 : kind === "rain" ? 0.55 : 0.75;
  top = lerpColor(top, 0x2a2f3a, grey * 0.8);
  bottom = lerpColor(bottom, 0x4a505c, grey * 0.8);
  return { top, bottom };
}

export interface MapView {
  day: number;
  kind: string;
  /** 該日 24 小時價格與平均 */
  spot: number[];
  avg: number;
  out: number[];
  gen: number[];
}

/** 沒有日報時的預覽：只用天氣與機組（價格用 ¥20 平坦） */
export function viewOf(last: EnergyDay | undefined, day: number): MapView {
  if (last) {
    const spot = last.hours.map((h) => h.spot);
    return { day: last.day, kind: dayWeather(last.day).kind, spot, avg: last.spotAvg, out: last.hours.map((h) => h.out), gen: last.hours.map((h) => h.gen) };
  }
  return { day, kind: dayWeather(day).kind, spot: new Array(24).fill(20), avg: 20, out: new Array(24).fill(0), gen: new Array(24).fill(0) };
}
