// 電力深度事業（第一期：逐小時模擬核心）的型別與暫定數值。設計見 docs/venture-energy.md。
// 全部是純資料與型別；所有「暫定」的旋鈕集中在 BALANCE，由 server/src/bots/energysweep.ts 掃描調整。

import { vScale } from "../economy";
export type GenType = "solar" | "wind" | "hydro" | "geo" | "bio";
export type UnitType = GenType | "battery";
export const GEN_TYPES: GenType[] = ["solar", "wind", "hydro", "geo", "bio"];
export const UNIT_NAME: Record<UnitType, string> = { solar: "太陽能", wind: "風力", hydro: "小水力", geo: "地熱", bio: "生質", battery: "蓄電" };

export type GridTier = 0 | 1 | 2 | 3;
export type Route = "market" | "fit" | "fip";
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
  /** 玩家自己設的充放電時段（0–23 點）；沒設＝依日前價自動挑 */
  chargeHours?: number[];
  dischargeHours?: number[];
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
  /** 補助：這張工程拿到的資本支出折扣（逾期未完工會收回） */
  sub?: number;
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
  /** FIP：基準價（鎖定 360 天）；市價低於基準時補差額，高於基準不補 */
  fip?: { ref: Partial<Record<GenType, number>>; until: number };
  /** 送電到另一個電力管內（跨區賣電，受連系線容量與周波數變換限制）；沒有＝在地賣 */
  dest?: string;
  destSince?: number;
  /** 生質：價差（小時價 − 燃料）至少多少才開機 */
  bioMinMargin: number;
  /** 設備磨耗 0–1（維護歸零；越高出力越低、故障越多） */
  wear?: number;
  /** 停機到這一天為止（維護或故障；不含這天） */
  down?: number;
  /** 地方關係 0–100（沒有＝100 − 場址的反對初值） */
  local?: number;
  /** 回饋金協議（永久日成本） */
  fund?: boolean;
  /** 上次說明會／景觀植栽的日子（30 天冷卻） */
  localAt?: number;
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
  sold: { market: number; fit: number; ppa?: number };
  /** 營收分項（第二期） */
  rev?: { market: number; fit: number; fip: number; ppa: number; da: number; imbalance: number };
  /** 跨區送電：調整額（含費用）與輸送費 */
  wheel?: { delta: number; fee: number; kwh: number };
  /** 當日新發的非化石証書（度） */
  certs?: number;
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
  /** 避險損益、容量給付、容量罰款 */
  ext?: { hedge: number; capacity: number; penalty: number };
}

/** PPA：與企業買家的長期購電契約（照發電量供電，price 固定） */
export interface PpaContract {
  id: string;
  buyer: string;
  site: string;
  /** 占該場址發電量的比例 */
  share: number;
  price: number;
  start: number;
  end: number;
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
  contracts?: PpaContract[];
  /** 日前競標（常駐，沿用昨日設定）：把市場部分發電量的 share 以日前價賣出，價低於 floor 的小時不報 */
  bid?: { share: number; floor: number };
  /** 持有的非化石証書（度）與累計賣出 */
  certs?: { held: number; sold: number };
  /** 已付過進入費的縣 */
  prefs?: string[];
  /** 起步縣（商場所在站的縣；沒有＝近畿，沿用舊分級）。伺服器每次結算與操作前更新 */
  home?: string;
  /** 每個 rank 的升級日（紀錄） */
  rankAt?: number[];
  // ───────── 第三期 ─────────
  tech?: { done: string[]; cur?: { id: string; end: number; start: number }; rp: number };
  hedges?: Hedge[];
  /** 30 天避險損益累計（上限用） */
  hcum?: { from: number; pnl: number };
  cap?: CapCommit;
  sub?: { pct: number; left: number; until: number };
  ev?: { id: string; day: number; deadline: number; site?: string };
  evLog?: { day: number; id: string; opt: string; text: string }[];
  fx?: Fx[];
  /** 近 7 日營收與發電（事件成本單位 D、避險名目上限） */
  rev7?: number[];
  gen7?: number[];
  goals?: { day: number; ids: number[]; done: boolean[] };
  weekly?: { week: number; ids: number[]; done: boolean[]; acc: WeekAcc };
  ach?: Record<string, number>;
  cnt?: Record<string, number>;
  reports?: MonthReport[];
  acc30?: MonthAcc;
  /** 測試與平衡掃描用：不抽事件 */
  noEvents?: boolean;
  /** 註銷（不賣）的非化石証書度數：ESG 評級用 */
  retired?: number;
  /** 集團內供電（rank 6） */
  supply?: boolean;
  /** 今日賣出証書（目標用） */
  soldCertDay?: number;
}

export interface Fx {
  kind: "out" | "down" | "rev" | "fuel";
  site?: string;
  until: number;
  v: number;
}
export interface Hedge {
  id: string;
  kind: "swap" | "collar" | "weather";
  start: number;
  end: number;
  /** 名目量（度／日） */
  notional: number;
  fixed?: number;
  floor?: number;
  cap?: number;
  /** weather：日照指數門檻（相對值） */
  thr?: number;
  margin: number;
  pnl: number;
}
export interface CapCommit {
  q: number;
  kw: number;
  price: number;
  won: boolean;
  clear: number;
  earned: number;
  penalty: number;
}
export interface WeekAcc {
  gen: number;
  rated: number;
  rev: number;
  cost: number;
  hedgeAbs: number;
  maint: number;
  fault: number;
  ppa: number;
}
export interface MonthAcc {
  from: number;
  rev: { market: number; fit: number; fip: number; ppa: number; da: number; imbalance: number };
  extra: { hedge: number; capacity: number; penalty: number; cert: number };
  cash: number;
  fuel: number;
  depr: number;
  capex: number;
  gen: number;
  out: number;
  spot: number;
  days: number;
  sites: Record<string, { gen: number; rev: number }>;
}
export interface MonthReport extends Omit<MonthAcc, "sites" | "spot" | "days"> {
  to: number;
  spotAvg: number;
  captureAvg: number;
  lcoe: number;
  sites: { id: string; gen: number; rev: number }[];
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
    solar: { capex: vScale(4_000_000), kwhDay: vScale(1500), opex: vScale(6_000), deprDays: 480, build: 48 },
    wind: { capex: vScale(11_000_000), kwhDay: vScale(2000), opex: vScale(10_000), deprDays: 480, build: 96 },
    hydro: { capex: vScale(12_000_000), kwhDay: vScale(2400), opex: vScale(7_000), deprDays: 600, build: 120 },
    geo: { capex: vScale(14_000_000), kwhDay: vScale(3600), opex: vScale(14_000), deprDays: 420, build: 168 },
    bio: { capex: vScale(8_000_000), kwhDay: vScale(2880), opex: vScale(9_000), deprDays: 360, build: 72 },
    battery: { capex: vScale(6_000_000), kwhDay: vScale(0), opex: vScale(1_500), deprDays: 240, build: 36 },
  } as Record<UnitType, UnitSpec>,
  /** 生質每組每小時最大發電、開機啟動費 */
  bioMaxH: vScale(120),
  bioStart: vScale(400),
  /** 蓄電：每組容量、最大功率（度／小時）、磨損（¥／度吞吐）、每循環劣化 */
  batCap: vScale(1000),
  batPower: vScale(250),
  batWear: 2,
  batSohPerCycle: 0.0003,
  /** 併網上限（度／小時／場址）、工事費、排隊天數；非 firm 便宜 40% */
  gridCap: [500, 1200, 3000, 8000].map((n) => vScale(n)) as number[],
  gridCost: [0, 1_500_000, 6_000_000, 20_000_000].map((n) => vScale(n)) as number[],
  gridDays: [0, 60, 150, 360] as number[],
  gridNonFirmDiscount: 0.4,
  /** 每場址每日人事、資產年保險率、開辦場址的開辦保證 */
  laborDay: vScale(3_000),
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
  /** FIP：每度平衡費、可簽 PPA 的場址占比上限、日前不平衡倍率、預報誤差幅度 */
  fipBalanceFee: 0.6,
  ppaMaxShare: 0.8,
  imbalanceMult: 1.3,
  daForecastErr: 0.1,
  /** PPA 價格＝近 30 日均價 ×（電源捕獲係數）× 0.97 ×（1＋買家溢價） */
  ppaDiscount: 0.99,
  /** 日前競標手續費（每度） */
  daFee: 0.15,
  /** FIP 基準價 ＝ 當時 FIT 現行價 × 此倍率 */
  fipRefMult: 1.1,
  /** 非化石証書：每度價格區間（¥） */
  certLow: 0.2,
  certHigh: 0.5,
} as const;

/** 風力發電倍率的月基準（冬強夏弱，與太陽能互補） */
export const WIND_MONTH = [1.25, 1.2, 1.15, 1.0, 0.85, 0.75, 0.7, 0.8, 1.0, 1.0, 1.15, 1.25];
/** 太陽能的季節倍率（月） */
export const SOLAR_MONTH = [0.75, 0.78, 0.92, 1.02, 1.12, 1.12, 1.15, 1.15, 1.0, 0.92, 0.78, 0.75];
