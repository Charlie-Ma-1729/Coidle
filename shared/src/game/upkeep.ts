// 清潔與設備維護（2026-12-04 重做）：看「人手夠不夠」。
// 需要的人數依近三天銷量（下雨多、機器人科技少）；分數朝「人手充足度」決定的目標慢慢移動。
// cleaningLevel／maintenanceLevel：0 不做、1 標準、2 加強＝自動補足到不同的充足度；s.crew 有數字就用玩家指定的人數。
import { ECON } from "./economy";
import { techFx } from "./tech";
import type { MallState, WeatherKind } from "./types";

export type UpkeepKind = "cleaning" | "maintenance";

export const UPKEEP = {
  cleaning: { unitsPerStaff: 1000, wage: ECON.cleanerWage },
  maintenance: { unitsPerStaff: 1300, wage: ECON.techWage },
  /** 自動模式依等級補到需求的幾成 */
  coverage: [0, 0.85, 1.05] as const,
  /** 沒有日報時，每間店估幾份 */
  unitsPerShopGuess: 300,
  /** 下雨、暴風雨時清潔需求倍率 */
  wet: { rain: 1.3, storm: 1.6 },
  /** 分數每遊戲日最多回升／下滑幾分 */
  risePerDay: 15,
  fallPerDay: 10,
  maxStaff: 99,
} as const;

type In = Pick<MallState, "shops" | "tech" | "cleaningLevel" | "maintenanceLevel"> & Partial<Pick<MallState, "reports" | "crew">>;

/** 目前需要幾個人（可以有小數） */
export function upkeepNeed(s: In, kind: UpkeepKind, weather?: WeatherKind): number {
  const recent = (s.reports ?? []).slice(-3);
  const units = recent.length ? recent.reduce((a, r) => a + r.units, 0) / recent.length : s.shops.length * UPKEEP.unitsPerShopGuess;
  const fx = techFx(s.tech.done);
  const wet = kind === "cleaning" && (weather === "rain" || weather === "storm") ? UPKEEP.wet[weather] : 1;
  return Math.max(s.shops.length ? 1 : 0, (units * wet) / UPKEEP[kind].unitsPerStaff / (kind === "cleaning" ? fx.cleaningRestoreMult : fx.equipmentRestoreMult));
}

export const upkeepLevel = (s: In, kind: UpkeepKind) => (kind === "cleaning" ? s.cleaningLevel : s.maintenanceLevel);
/** 玩家指定的人數；沒指定＝自動 */
export const upkeepManual = (s: In, kind: UpkeepKind): number | undefined => (kind === "cleaning" ? s.crew?.cleaners : s.crew?.techs);

/** 實際在班的人數 */
export function upkeepStaff(s: In, kind: UpkeepKind, weather?: WeatherKind): number {
  return upkeepManual(s, kind) ?? Math.ceil(upkeepNeed(s, kind, weather) * UPKEEP.coverage[upkeepLevel(s, kind)]);
}

/** 分數會慢慢移向這個值：剛好夠＝95，多一點到 100，少兩成剩 65 */
export function upkeepTarget(s: In, kind: UpkeepKind, weather?: WeatherKind): number {
  const need = upkeepNeed(s, kind, weather);
  if (need <= 0) return 100;
  const c = upkeepStaff(s, kind, weather) / need;
  return Math.max(0, Math.min(100, 95 - Math.max(0, 1 - c) * 150 + Math.max(0, c - 1) * 100));
}

/** 一天的人事費 */
export const upkeepCostPerDay = (s: In, kind: UpkeepKind, weather?: WeatherKind): number => upkeepStaff(s, kind, weather) * UPKEEP[kind].wage;
