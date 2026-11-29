// 電力深度事業：小時電價與各電源的逐小時發電（純函式、決定性）。設計見 docs/venture-energy.md D.1／D.2。
// 注意：這個檔案 import ventureSpecs（取 powerPrice），所以**不能**被 deep/index.ts 或 ventureKit.ts 的靜態 import 鏈碰到（會循環）；
// server 與 client 用相對路徑直接 import（仿 poolNews）。
import { calendarDay } from "../calendar";
import { dayWeather, weatherAt } from "../weather";
import { powerPrice } from "../ventureSpecs";
import { BALANCE, SOLAR_MONTH, WIND_MONTH, type PriceCurves } from "./energyTypes";
import type { SiteDef } from "./energyPool";

/** 與 sim/rng 的 hash32 同一個雜湊（shared 不能 import server） */
export function h32(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
/** 雜湊 → [0,1) */
export const u01 = (a: number, b: number, c = 0): number => h32(h32(a, b), c) / 4294967296;

const bump = (h: number, c: number, w: number): number => Math.exp(-0.5 * ((h + 0.5 - c) / w) ** 2);
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

const cloudOf = (kind: string): number => (kind === "clear" ? 1 : kind === "cloudy" ? 0.5 : kind === "rain" ? 0.25 : 0.1);

/** 氣溫極端程度 0–1（酷暑與寒流） */
export function extremeOf(day: number): number {
  const t = dayWeather(day).temp;
  return clamp(Math.max((t - 30) / 6, (4 - t) / 6), 0, 1);
}
/** 午間「鴨子曲線」深度：晴天多、春天最深 */
export function glutOf(day: number): number {
  const c = cloudOf(dayWeather(day).kind);
  const m = calendarDay(day).m;
  return c * (m >= 4 && m <= 6 ? 1.15 : 1) * (calendarDay(day).offDay ? 1.1 : 1);
}
const loadOf = (day: number): number => (1 + 0.4 * extremeOf(day)) * (calendarDay(day).offDay ? 0.92 : 1);

/** 世界誤差 ε（±epsAmp、期望 0）：只有伺服器知道鹽，client 算不出來 */
export const worldEps = (day: number, salt: number): number => (u01(salt, day, 0xe9) - 0.5) * 2 * BALANCE.epsAmp;

function rawShape(day: number, h: number): number {
  const w = weatherAt(day, 13);
  const heat = w.temp >= 33 || w.temp <= 2 ? 0.35 * bump(h, 19, 1.5) : 0;
  const night = h + 0.5 < 5 ? 1 : 0;
  const raw = 1 + 0.55 * bump(h, 8, 1.5) + 0.9 * bump(h, 18.5, 2) * loadOf(day) - 0.35 * night - 0.5 * bump(h, 12.5, 3) * glutOf(day) + heat;
  return Math.max(0.25, raw);
}

/**
 * 一天 24 小時的電價。`spot` 是即時價（含小噪音與世界誤差 ε），`da` 是日前價（公開部分＋較小的噪音）。
 * 取下限前，24 小時平均 ≡ powerPrice(day) × (1+ε)；下限 ¥1.0。
 */
export function priceCurves(day: number, salt: number): PriceCurves {
  const base = powerPrice(day);
  const eps = worldEps(day, salt);
  const shape: number[] = [];
  for (let h = 0; h < 24; h++) shape.push(rawShape(day, h));
  const spotShape = shape.map((x, h) => x * (1 + (u01(salt, day * 24 + h, 0x51) - 0.5) * 0.12));
  const mean = (a: number[]): number => a.reduce((p, c) => p + c, 0) / a.length;
  const ms = mean(spotShape);
  const md = mean(shape);
  const spot = spotShape.map((x) => Math.max(1, (base * (1 + eps) * x) / ms));
  const da = shape.map((x, h) => Math.max(1, (base * (1 + eps) * x * (1 + (u01(salt, day * 24 + h, 0xda) - 0.5) * 0.08)) / md));
  return { day, eps, spot, da };
}

// ───────── 發電 ─────────

/** 日出日落（小時）：夏天長、冬天短 */
function sunSpan(m: number): [number, number] {
  const k = SOLAR_MONTH[m - 1]! - 0.75; // 0–0.4
  return [6.8 - 2.0 * (k / 0.4), 17.2 + 2.0 * (k / 0.4)];
}
const bellOf = (h: number, m: number): number => {
  const [a, b] = sunSpan(m);
  const x = h + 0.5;
  return x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a));
};
/** 太陽能每小時的日照權重（和為 1 的 bell 乘雲量；未除以劣化／廠牌） */
export function solarProfile(day: number): number[] {
  const m = calendarDay(day).m;
  const bell: number[] = [];
  for (let h = 0; h < 24; h++) bell.push(bellOf(h, m));
  const sum = bell.reduce((p, c) => p + c, 0) || 1;
  return bell.map((b, h) => {
    const w = weatherAt(day, h);
    return ((b / sum) * 24 * cloudOf(w.kind)) / 24; // 平均到每小時 ×（雲量），總和 ≤ 1
  });
}
/** 當天的太陽能「有效日照」（0–1，晴天夏日最高）：每小時權重和 × 季節 */
export const sunIndex = (day: number): number => solarProfile(day).reduce((p, c) => p + c, 0) * SOLAR_MONTH[calendarDay(day).m - 1]!;

/** 風力日指數：月基準 × 連續性擲骰（同天氣 45% 沿用前一天） */
export function windIdx(day: number, depth = 0): number {
  const m = calendarDay(day).m;
  if (depth < 5 && u01(day, 0x77, 1) < 0.45) return windIdx(day - 1, depth + 1) * 0.98 + 0.02 * WIND_MONTH[m - 1]!;
  return WIND_MONTH[m - 1]! * (0.55 + 0.9 * u01(day, 0x77, 2));
}

/** 近 7 天的雨量（雨 1、颱風 1.5） */
function rain7(day: number): number {
  let s = 0;
  for (let k = 1; k <= 7; k++) {
    const w = dayWeather(day - k);
    s += w.kind === "rain" ? 1 : w.kind === "storm" ? 1.5 : 0;
  }
  return s;
}
export const flowOf = (day: number): number => 0.55 + 0.45 * Math.min(1, rain7(day) / 3);

const typhoonDay = (day: number): boolean => dayWeather(day).typhoon !== undefined;

export interface GenCtx {
  seed: number;
  site: SiteDef;
  /** 運轉天數與劣化／廠牌 */
  age: number;
  degrade: number;
  out: number;
  /** 出力倍率（健康度、研發；預設 1） */
  health?: number;
}

/**
 * 某一組同廠牌機組（n 組）一天 24 小時的發電（度／小時）。
 * 太陽能、風力、小水力、地熱是「不調度」電源；生質由 server 端依價格決定開機，這裡不處理。
 */
export function genHourly(type: "solar" | "wind" | "hydro" | "geo", n: number, day: number, g: GenCtx): number[] {
  const cal = calendarDay(day);
  const unit = BALANCE.unit[type].kwhDay;
  const deg = Math.max(0.5, 1 - g.degrade * (g.age / 360));
  const base = n * unit * deg * g.out * (g.health ?? 1) * (g.site.mult[type] ?? 1);
  const out: number[] = [];
  if (type === "solar") {
    const prof = solarProfile(day);
    for (let h = 0; h < 24; h++) {
      const w = weatherAt(day, h);
      const temp = 1 - 0.004 * Math.max(0, w.temp - 25);
      const noise = 1 + (u01(g.seed, day * 24 + h, 0x5017) - 0.5) * 0.16;
      out.push(base * SOLAR_MONTH[cal.m - 1]! * prof[h]! * temp * noise);
    }
  } else if (type === "wind") {
    const idx = windIdx(day);
    for (let h = 0; h < 24; h++) {
      const w = weatherAt(day, h);
      if (w.kind === "storm" || typhoonDay(day)) {
        out.push(0); // 颱風停機
        continue;
      }
      const night = 1 + 0.25 * Math.cos(((h - 2) / 24) * 2 * Math.PI); // 深夜風強
      const v = idx * night * (0.75 + 0.5 * u01(g.seed, day * 24 + h, 0x71d));
      const curve = clamp((v - 0.35) / 0.55, 0, 1);
      out.push((base * BALANCE.windCal * curve) / 24);
    }
  } else if (type === "hydro") {
    let k = flowOf(day);
    if (g.site.hydroSeason) k *= cal.m >= 3 && cal.m <= 5 ? 1.35 : cal.m === 12 || cal.m <= 2 ? 0.55 : 1;
    else if (cal.m >= 4 && cal.m <= 5) k *= 1.2;
    for (let h = 0; h < 24; h++) out.push((base * k) / 24);
  } else {
    const decline = Math.max(0.7, 1 - 0.004 * Math.floor(g.age / 30));
    for (let h = 0; h < 24; h++) out.push((base * 0.9 * decline) / 24);
  }
  return out;
}

/** 生質燃料現貨（¥／度電）：冬天略貴，連續性雜訊 */
export function fuelPrice(day: number, salt: number): number {
  const m = calendarDay(day).m;
  const seasonal = m === 12 || m <= 2 ? 1 : 0;
  return 12.5 + seasonal + (u01(salt, day, 0xf0e1) - 0.5) * 3 + (u01(salt, Math.floor(day / 7), 0xf0e2) - 0.5) * 2;
}

/** 出力抑制：non-firm 場址在春秋、假日、晴天的午間被削減（回傳每小時保留比例，1＝不削減） */
export function curtailKeep(day: number, node: number, salt: number, firm: boolean): number[] {
  const keep = new Array<number>(24).fill(1);
  if (firm) return keep;
  const glut = glutOf(day);
  if (glut * node < BALANCE.curtailThreshold) return keep;
  if (u01(salt, day, 0xc0) > 0.7) return keep;
  const frac = 0.3 + 0.3 * u01(salt, day, 0xc1);
  for (let h = 10; h < 16; h++) keep[h] = 1 - frac;
  return keep;
}

/** 近 30 天的公開均價（powerPrice 的平均；PPA 與 FIP 的參考，client 也算得出來） */
export function avgPublic30(day: number): number {
  let s = 0;
  for (let k = 1; k <= 30; k++) s += powerPrice(day - k);
  return s / 30;
}

/** 非化石証書的每度價格（決定性序列，緩慢起伏） */
export function certPrice(day: number, salt: number): number {
  const w = 0.5 + 0.5 * Math.sin(day / 35 + u01(salt, 0xce, 1) * 6.28);
  return BALANCE.certLow + (BALANCE.certHigh - BALANCE.certLow) * (0.8 * w + 0.2 * u01(salt, Math.floor(day / 3), 0xce2));
}
