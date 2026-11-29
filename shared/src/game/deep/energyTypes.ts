// 電力深度事業（第一期：逐小時模擬核心）的型別與暫定數值。設計見 docs/venture-energy.md。
// 全部是純資料與型別；所有「暫定」的旋鈕集中在 BALANCE，由 server/src/bots/energysweep.ts 掃描調整。

export type GenType = "solar" | "wind" | "hydro" | "geo" | "bio";
export type UnitType = GenType | "battery";
export const GEN_TYPES: GenType[] = ["solar", "wind", "hydro", "geo", "bio"];
export const UNIT_NAME: Record<UnitType, string> = { solar: "太陽能", wind: "風力", hydro: "小水力", geo: "地熱", bio: "生質", battery: "蓄電" };

export type GridTier = 0 | 1 | 2 | 3;
export type Route = "market" | "fit";
export type BatteryMode = "idle" | "arb" | "shift";

/** 一組同廠牌的機組（發電） */
export interface UnitGroup {
  type: GenType;
  brand: string;
  n: number;
  /** 開始運轉日（劣化與折舊用） */
  since: number;
  /** 已付的資本支出（折舊基礎） */
  capex: number;
}

export interface Battery {
  n: number;
  brand: string;
  /** 健康度 0–1（隨循環下降） */
  soh: number;
  cycles: number;
  since: number;
  capex: number;
  mode: BatteryMode;
  reserve: number;
  /** 套利時，價格低於此值才充（shift 模式也只吃低於此價的電） */
  curtailBelow: number;
}

/** 工程：30%／40%／30% 里程碑付款，錢不夠就停工（工期順延，不取消） */
export interface BuildOrder {
  type: UnitType;
  brand: string;
  n: number;
  total: number;
  paid: number;
  stage: 0 | 1 | 2;
  start: number;
  done: number;
  stalled: number;
}

export interface EnergySite {
  id: string;
  /** 場址池 id（SITES） */
  pool: string;
  opened: number;
  permit: { doneDay: number };
  /** 地熱探勘成敗（申請時就決定，不能重刷） */
  geoOk?: boolean;
  units: UnitGroup[];
  battery?: Battery;
  builds: BuildOrder[];
  grid: { tier: GridTier; firm: boolean; pending?: { tier: GridTier; firm: boolean; ready: number } };
  route: Route;
  fit?: { prices: Partial<Record<GenType, number>>; until: number };
  /** 生質：價差（小時價 − 燃料）至少多少才開機 */
  bioMinMargin: number;
}

export interface EnergyHour {
  spot: number;
  /** 當小時總發電（含蓄電放電前） */
  gen: number;
  /** 實際送上電網 */
  out: number;
}

/** 一日的明細（供日報與畫面重播） */
export interface EnergyDay {
  day: number;
  gen: Partial<Record<GenType, number>>;
  genTotal: number;
  sold: { market: number; fit: number };
  curtailed: number;
  spotAvg: number;
  captureAvg: number;
  revenue: number;
  cashCost: number;
  fuel: number;
  depr: number;
  capexPaid: number;
  /** 容量因數：發電 ÷（額定 × 24）；沒有額定容量為 0 */
  cf: number;
  lcoe: number;
  batteryNet: number;
  hours: EnergyHour[];
}

export interface EnergyDeep {
  v: 1;
  rank: number;
  rep: number;
  sites: EnergySite[];
  /** 損益基礎累計（折舊制） */
  accProfit: number;
  stats: { genKWh: number; revenue: number };
  last?: EnergyDay;
}

/** 價格曲線（供畫面與競標；日前價是「公開部分」，client 只拿得到昨日與今日） */
export interface PriceCurves {
  day: number;
  /** 日內世界誤差 ε（±6%） */
  eps: number;
  spot: number[];
  da: number[];
}

// ───────── 暫定數值（掃描調整的旋鈕） ─────────
export interface UnitSpec {
  /** 每組資本支出（機組本體） */
  capex: number;
  /** 每組每日基準發電量（度） */
  kwhDay: number;
  /** 每組每日運維費 */
  opex: number;
  /** 折舊天數（直線法） */
  deprDays: number;
  /** 工期（天） */
  build: number;
}

export const BALANCE = {
  unit: {
    solar: { capex: 4_000_000, kwhDay: 1500, opex: 6_000, deprDays: 480, build: 4 },
    wind: { capex: 11_000_000, kwhDay: 2000, opex: 10_000, deprDays: 480, build: 8 },
    hydro: { capex: 11_000_000, kwhDay: 2400, opex: 7_000, deprDays: 600, build: 10 },
    geo: { capex: 14_000_000, kwhDay: 3600, opex: 14_000, deprDays: 420, build: 14 },
    bio: { capex: 8_000_000, kwhDay: 2880, opex: 9_000, deprDays: 360, build: 6 },
    battery: { capex: 4_000_000, kwhDay: 0, opex: 1_500, deprDays: 240, build: 3 },
  } as Record<UnitType, UnitSpec>,
  /** 生質每組每小時最大發電、開機啟動費 */
  bioMaxH: 120,
  bioStart: 400,
  /** 蓄電：每組容量、最大功率（度／小時）、磨損（¥／度吞吐）、每循環劣化 */
  batCap: 1000,
  batPower: 250,
  batWear: 1.2,
  batSohPerCycle: 0.0003,
  /** 併網上限（度／小時／場址）、工事費、排隊天數；非 firm 便宜 40% */
  gridCap: [500, 1200, 3000, 8000] as number[],
  gridCost: [0, 1_500_000, 6_000_000, 20_000_000] as number[],
  gridDays: [0, 8, 20, 45] as number[],
  gridNonFirmDiscount: 0.4,
  /** 每場址每日人事、資產年保險率、開辦場址的開辦保證 */
  laborDay: 3_000,
  insuranceYear: 0.008,
  /** 規模上限：rank 對應的場址數、rank 0 單場址機組上限 */
  sitesByRank: [1, 2, 4, 6, 6, 8, 8] as number[],
  rank0MaxUnits: 4,
  /** 蓄電單場址上限（組） */
  batMax: 4,
  /** FIT：每種電源的起始價（¥／度）、每季遞減、期限（天）、地板 */
  fit: { solar: 18, wind: 17.5, hydro: 20, geo: 22, bio: 16 } as Record<GenType, number>,
  fitDecay: 0.97,
  fitQuarter: 90,
  fitDays: 360,
  fitFloor: 0.6,
  /** 賣出（unitSell）退回比例 */
  refund: 0.3,
  /** 世界誤差 ε 的幅度（±） */
  epsAmp: 0.06,
  /** 風力基準倍率（用來讓全年平均每組約 kwhDay；掃描校準） */
  windCal: 1,
  /** 出力抑制：glut×節點偏壓 ≥ 此值才會被下令 */
  curtailThreshold: 1.2,
} as const;

/** 風力發電倍率的月基準（冬強夏弱，與太陽能互補） */
export const WIND_MONTH = [1.25, 1.2, 1.15, 1.0, 0.85, 0.75, 0.7, 0.8, 1.0, 1.0, 1.15, 1.25];
/** 太陽能的季節倍率（月） */
export const SOLAR_MONTH = [0.75, 0.78, 0.92, 1.02, 1.12, 1.12, 1.15, 1.15, 1.0, 0.92, 0.78, 0.75];
