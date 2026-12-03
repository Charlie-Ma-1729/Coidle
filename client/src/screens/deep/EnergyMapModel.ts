// 電力場景的純計算（不碰 Pixi，可單元測試）：單一場址的版面（機組擺放、變電所、電塔電線、小鎮）、
// 每小時各機組的出力比例、蓄電狀態、季節。只用「公開部分」（日期決定的天氣、場址倍率）重算機組出力，
// 所以 client 不需要世界鹽；實際帳目以伺服器的日報為準。
import type { UnitType } from "../../../../shared/src/game/deep/energyTypes";
import { SITE_BY_ID, brandOf } from "../../../../shared/src/game/deep/energyPool";
import { genHourly } from "../../../../shared/src/game/deep/energyPrice";
import { BALANCE, type EnergyDay, type EnergySite, type GenType } from "../../../../shared/src/game/deep/energyTypes";
import { dayWeather, weatherAt } from "../../../../shared/src/game/weather";
import { calendarDay } from "../../../../shared/src/game/calendar";

/** 邏輯像素的畫面大小（畫面端整數倍放大） */
export const MAP_W = 320;
export const MAP_H = 180;
export const HORIZON = 66;
export const ROAD_Y = MAP_H - 20;
/** 場址院區（碎石地）與變電所區 */
export const YARD = { x: 12, y: 84, w: 208, h: 68 };
export const SUBST = { x: 184, y: 90 };

export interface Pt {
  x: number;
  y: number;
}
export interface Wire {
  a: Pt;
  b: Pt;
  sag: number;
}

export interface SiteLayout {
  panels: Pt[];
  turbines: Pt[];
  hydro: Pt[];
  geo: Pt[];
  bio: Pt[];
  containers: Pt[];
  /** 場內雜物：控制室、貨箱、油桶 */
  yardProps: { kind: "hut" | "crate"; v: number; x: number; y: number }[];
  /** 預定地（施工中的機組）擺 */
  builds: Pt[];
  pylons: Pt[];
  wires: Wire[];
  /** 沿電線流動的路徑（光點） */
  flow: Pt[];
  /** 小鎮建築：TOWN 的索引與腳底位置（後排先畫） */
  town: { i: number; x: number; y: number }[];
  /** 隨機植被（樹、灌木、石頭）：種類與位置 */
  props: { kind: "tree" | "bush" | "rock"; v: number; x: number; y: number }[];
  /** 水流範圍（小水力） */
  stream?: { x: number; y: number; w: number; h: number };
}

const hash = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 100000) / 100000;
};

/** 季節 0 冬 1 春 2 夏 3 秋 */
export function seasonOf(day: number): number {
  const m = calendarDay(day).m;
  return m === 12 || m <= 2 ? 0 : m <= 5 ? 1 : m <= 8 ? 2 : 3;
}

const countOf = (site: EnergySite, t: GenType): number => site.units.filter((u) => u.type === t).reduce((p, u) => p + u.n, 0);

/** 單一場址的版面：每種電源依序往下排，永遠不留大片空地（植被與預定地補滿） */
export function layoutSite(site: EnergySite | undefined, seed: number): SiteLayout {
  const L: SiteLayout = { panels: [], turbines: [], hydro: [], geo: [], bio: [], containers: [], builds: [], yardProps: [], pylons: [], wires: [], flow: [], town: [], props: [] };
  let cy = YARD.y + 8; // 目前可用的最上緣
  const x0 = YARD.x + 6;
  if (site) {
    const start = cy;
    const first = { panels: 0, hydro: 0, geo: 0, bio: 0 };
    // 風機：整排立在院區（兩排錯開），塔高會疊到後方山丘前面
    const wind = Math.min(6, countOf(site, "wind"));
    for (let i = 0; i < wind; i++) L.turbines.push({ x: 26 + i * 30 + (i % 2) * 6, y: cy + 26 + (i % 2) * 18 });
    if (wind > 0) cy += 46;
    // 一個「組」畫成一列 4 片；每列 3 組，最多 4 列
    const solar = Math.min(12, countOf(site, "solar"));
    first.panels = L.panels.length;
    for (let i = 0; i < solar; i++) L.panels.push({ x: x0 + (i % 3) * 68 + 32, y: cy + Math.floor(i / 3) * 15 + 10 });
    if (solar > 0) cy += Math.ceil(solar / 3) * 15 + 2;
    const hydro = Math.min(3, countOf(site, "hydro"));
    for (let i = 0; i < hydro; i++) L.hydro.push({ x: x0 + 18 + i * 56, y: cy + 22 });
    if (hydro > 0) {
      L.stream = { x: YARD.x, y: YARD.y + YARD.h - 14, w: 174, h: 8 };
      cy += 26;
    }
    const geo = Math.min(3, countOf(site, "geo"));
    for (let i = 0; i < geo; i++) L.geo.push({ x: x0 + 16 + i * 52, y: cy + 24 });
    if (geo > 0) cy += 30;
    const bio = Math.min(3, countOf(site, "bio"));
    for (let i = 0; i < bio; i++) L.bio.push({ x: x0 + 16 + i * 54, y: cy + 30 });
    if (bio > 0) cy += 36;
    // 內容少時把機組整體往下挪到院區中間，不留上緣空地
    const used = cy - start;
    const room = YARD.h - 16 - used;
    const shift = used > 0 && !(solar > 0 && room < 4) ? Math.floor(Math.max(0, room) / 2) : 0;
    if (shift > 0) {
      for (const p of [...L.turbines, ...L.panels, ...L.hydro, ...L.geo, ...L.bio]) p.y += shift;
    }
    void first;
    const bat = Math.min(BALANCE.batMax, site.battery?.n ?? 0);
    for (let i = 0; i < bat; i++) L.containers.push({ x: SUBST.x - 2 + (i % 2) * 28, y: SUBST.y + 40 + Math.floor(i / 2) * 15 });
    site.builds.forEach((b, i) => L.builds.push({ x: x0 + 14 + i * 34, y: YARD.y + YARD.h - 12 + (b.type === "battery" ? 0 : 0) }));
  }
  // 院區雜物（控制室在院區左下、貨箱與油桶散落），讓院區不空
  L.yardProps.push({ kind: "hut", v: 0, x: YARD.x + 156, y: YARD.y + YARD.h - 6 });
  for (let i = 0; i < 6; i++) L.yardProps.push({ kind: "crate", v: i, x: YARD.x + 8 + hash(seed, 700 + i) * 30 + (i % 3) * 12, y: YARD.y + YARD.h - 5 - hash(seed, 800 + i) * 4 });
  // 電塔與電線：變電所龍門架 → 三座電塔 → 小鎮
  const top = (p: Pt): Pt => ({ x: p.x, y: p.y - 40 });
  L.pylons = [
    { x: 238, y: 108 },
    { x: 270, y: 102 },
    { x: 302, y: 96 },
  ];
  const gantry: Pt = { x: SUBST.x + 17, y: SUBST.y + 8 };
  L.wires.push({ a: gantry, b: top(L.pylons[0]!), sag: 5 });
  for (let i = 0; i + 1 < L.pylons.length; i++) {
    for (const dy of [0, 7]) L.wires.push({ a: { x: L.pylons[i]!.x, y: top(L.pylons[i]!).y + dy }, b: { x: L.pylons[i + 1]!.x, y: top(L.pylons[i + 1]!).y + dy }, sag: 4 });
  }
  L.flow = [gantry, top(L.pylons[0]!), top(L.pylons[1]!), top(L.pylons[2]!)];
  // 小鎮（後排小一點、更遠；前排腳底 y=90）
  L.town = [
    { i: 4, x: 240, y: 80 },
    { i: 1, x: 262, y: 82 },
    { i: 5, x: 288, y: 82 },
    { i: 0, x: 236, y: 92 },
    { i: 2, x: 252, y: 92 },
    { i: 3, x: 270, y: 92 },
    { i: 1, x: 300, y: 92 },
  ];
  // 植被：避開院區、道路與小鎮
  const inYard = (x: number, y: number): boolean => x > YARD.x - 6 && x < YARD.x + YARD.w + 6 && y > YARD.y - 6 && y < YARD.y + YARD.h + 6;
  for (let i = 0; i < 260 && L.props.length < 56; i++) {
    const x = 4 + hash(seed, i * 2) * (MAP_W - 8);
    const y = HORIZON + 6 + hash(seed, i * 2 + 1) * (ROAD_Y - HORIZON - 12);
    if (inYard(x, y) || x > 228 && y < 120 || y > ROAD_Y - 6) continue;
    const k = hash(seed, i + 500);
    L.props.push({ kind: k < 0.5 ? "tree" : k < 0.82 ? "bush" : "rock", v: Math.floor(hash(seed, i + 900) * 3), x: Math.round(x), y: Math.round(y) });
  }
  L.props.sort((a, b) => a.y - b.y);
  return L;
}

export interface TypeHours {
  n: number;
  hours: number[];
  parkedHours: boolean[];
}

/** 一個場址一天 24 小時、各電源的出力比例（用公開資料重算，noise 用固定種子） */
export function siteDayFracs(site: EnergySite, day: number): Map<GenType, TypeHours> {
  const def = SITE_BY_ID[site.pool]!;
  const out = new Map<GenType, TypeHours>();
  for (const u of site.units) {
    if (u.type === "bio") {
      const prev = out.get("bio");
      out.set("bio", { n: (prev?.n ?? 0) + u.n, hours: new Array(24).fill(0), parkedHours: new Array(24).fill(false) });
      continue;
    }
    const b = brandOf(u.brand);
    const arr = genHourly(u.type, u.n, day, { seed: 0, site: def, age: day - u.since, degrade: b?.degrade ?? 0.006, out: b?.out ?? 1 });
    const rated = (BALANCE.unit[u.type].kwhDay / 24) * u.n * (u.type === "solar" ? 2.4 : u.type === "wind" ? 1.8 : 1.15);
    const prev = out.get(u.type);
    const hours = arr.map((x, h) => Math.min(1, x / rated + (prev?.hours[h] ?? 0)));
    const parked = arr.map((x, h) => u.type === "wind" && x === 0 && weatherAt(day, h).kind === "storm");
    out.set(u.type, { n: (prev?.n ?? 0) + u.n, hours, parkedHours: prev ? prev.parkedHours.map((p, h) => p || parked[h]!) : parked });
  }
  return out;
}

export interface BatteryHour {
  soc: number;
  mode: "charge" | "discharge" | "idle";
}

/** 蓄電的一天：套利模式在最便宜的 k 小時充、最貴的 k 小時放（和伺服器同一個規則，用昨日價格近似） */
export function batteryDay(site: EnergySite, spot: number[]): BatteryHour[] {
  const bat = site.battery;
  if (!bat || bat.mode === "idle") return new Array(24).fill(0).map(() => ({ soc: bat ? 0.2 : 0, mode: "idle" as const }));
  const k = Math.max(1, Math.round((bat.n * BALANCE.batCap * bat.soh) / (bat.n * BALANCE.batPower)));
  const order = spot.map((p, h) => ({ p, h })).sort((a, b) => a.p - b.p || a.h - b.h);
  const ch = new Set(bat.chargeHours ?? order.slice(0, k).map((x) => x.h));
  const di = new Set(bat.dischargeHours ?? order.slice(-k).map((x) => x.h));
  let soc = 0.05;
  const out: BatteryHour[] = [];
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

/** 價格色調：低於均價偏綠、接近黃、高於偏紅 */
export function priceTone(p: number, avg: number): number {
  const r = avg > 0 ? p / avg : 1;
  return r < 0.9 ? 0x4ade80 : r < 1.15 ? 0xfacc15 : 0xf87171;
}

export interface MapView {
  day: number;
  kind: string;
  spot: number[];
  avg: number;
  out: number[];
  gen: number[];
}

/** 沒有日報時的預覽：只用天氣與機組（價格用 ¥20 平坦） */
export function viewOf(last: EnergyDay | undefined, day: number): MapView {
  if (last) return { day: last.day, kind: dayWeather(last.day).kind, spot: last.hours.map((h) => h.spot), avg: last.spotAvg, out: last.hours.map((h) => h.out), gen: last.hours.map((h) => h.gen) };
  return { day, kind: dayWeather(day).kind, spot: new Array(24).fill(20), avg: 20, out: new Array(24).fill(0), gen: new Array(24).fill(0) };
}

/** 電線下垂的曲線點（拋物線，給畫電線與光點用） */
export function wirePoints(w: Wire, steps = 12): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: w.a.x + (w.b.x - w.a.x) * t, y: w.a.y + (w.b.y - w.a.y) * t + Math.sin(Math.PI * t) * w.sag });
  }
  return pts;
}


export type SceneObject = UnitType;

/** 點到場景上的哪一種設備（邏輯座標）；沒點到回 null。範圍對應各貼圖大小。 */
export function hitObject(L: SiteLayout, x: number, y: number): SceneObject | null {
  const near = (list: Pt[], l: number, r: number, up: number, down: number): boolean => list.some((p) => x >= p.x - l && x <= p.x + r && y >= p.y - up && y <= p.y + down);
  if (near(L.containers, 0, 24, 0, 14)) return "battery";
  if (near(L.turbines, 12, 12, 48, 2)) return "wind";
  if (near(L.hydro, 20, 36, 24, 2)) return "hydro";
  if (near(L.geo, 16, 26, 28, 8)) return "geo";
  if (near(L.bio, 22, 22, 30, 2)) return "bio";
  if (near(L.panels, 32, 32, 14, 2)) return "solar";
  return null;
}

