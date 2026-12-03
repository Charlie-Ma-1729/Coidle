// 物流深度狀態（v.deep.logistics）。全部是可選欄位／預設值，舊事業沒有也能跑（熱更新，不遷移）。
export interface LogiTodayRoute {
  /** 需求 */
  d: number;
  /** 成交 */
  p: number;
  /** 營收 */
  r: number;
}
export interface LogiToday {
  day: number;
  demand: number;
  placed: number;
  share: number;
  util: number;
  onTime: number;
  fuel: number;
  freightRev: number;
  storageRev: number;
  best?: { id: string; v: number };
  worst?: { id: string; v: number };
  routes: Record<string, LogiTodayRoute>;
  baselineSlots: number;
}
export interface LogiSales {
  until: number;
  /** 全部貨運營收的市占倍率 */
  share?: number;
  /** 宅配貨主需求倍率 */
  shipperMult?: number;
}
export type LogiGrade = "A" | "B" | "C" | "D";
export interface LogiQual {
  grade: LogiGrade;
  /** 經營審查分 0–100（最近一次審查） */
  pts: number;
  since: number;
  /** 在該地方履約的累計趟數 */
  trips?: number;
}
export interface LogisticsExt {
  v: 1;
  /** 營運重心與營業所（第 5 期才會有第二個區域；沒寫＝近畿） */
  region: string;
  bases: string[];
  /** 總部（起步）地方：商場所在站的地方；沒寫＝近畿。這裡的路線不用另外設營業所，近畿以外的起步線也由它決定 */
  hq?: string;
  /** 各地方的營運優先度（派車時的權重 0.5–1.5；沒寫＝1） */
  zonePri?: Record<string, number>;
  /** 各地方的入札資格（第 5 期的政府標案用；開營業所時從 D 起算） */
  qual?: Record<string, LogiQual>;
  /** 各營業所常駐的車（沒寫＝全國共用；一旦調派過就啟用：營運重心拿剩下的，遠方路線要在地車才有效率） */
  home?: Record<string, Record<string, number>>;
  /** 轉運中的車（到站日才進該營業所；途中不能出車） */
  moving?: { id: string; n: number; to: string; at: number }[];
  /** 最近一次違規／重大事故的日期（入札審查用） */
  lastViol?: number;
  lastMajor?: number;
  /** 申請中的許可：目標階與完成日 */
  permitUntil?: { to: number; at: number };
  /** 許可階（第 1 期固定 3：一般貨物＋冷凍冷藏；第 4 期做申請流程） */
  permit: number;
  /** 路線設定：open 才有單；price＝這條線的報價倍率；floor＝每 slot 最低淨收入（低於不接） */
  routes: Record<string, { open: boolean; price?: number; floor?: number }>;
  /** 第 1 期以外的車型數量（4t 貨車用 v.assets.trucks） */
  fleet: Record<string, number>;
  /** 倉庫數量（冷藏倉庫用 v.assets.cold） */
  wh: Record<string, number>;
  /** 各倉庫的租金倍率；沒寫＝共用的 v.prices.rent */
  rent: Record<string, number>;
  crew: { wage: number; overtime: number; morale: number; fatigue: number };
  policy: { maint: "prevent" | "repair"; insure: 0 | 1 | 2 };
  hedge?: { until: number; index: number };
  tech?: string[];
  /** 研發中的技術（一次一項） */
  techUntil?: { id: string; at: number };
  /** 長約（A5） */
  contracts?: import("./logisticsTech").Contract[];
  /** 轉包比例 0–1：做不完的單轉給同業（A14，P6 起） */
  outsource?: number;
  /** 商場內部運量保留 0 不保留／1／2：每級保留 5% 運力給自家商場（沒有金流） */
  internal?: 0 | 1 | 2;
  /** 長約的應收帳款（認列當天、到 due 日才收現） */
  ar?: { due: number; amount: number; entity: string }[];
  /** 累計倒帳 */
  badDebt?: number;
  /** 取得目前許可階的日期（P8 要滿 60 天） */
  permitAt?: number;
  /** 信用 0–100（第 4 期會拆成各貨主） */
  rep: number;
  /** 近期準點率 EMA（0–1） */
  score: number;
  trips: number;
  /** 貨損累積（理賠事件用） */
  claims?: number;
  /** 車輛送修：until 之前運力 ×(1−frac) */
  down?: { until: number; frac: number };
  fx?: LogiSales;
  /** 待處理的專屬事件（和框架的 v.event 分開，兩邊可以同時有） */
  ev?: { id: string; deadline: number };
  today?: LogiToday;
}
/** 內部運量保留：每級保留的運力、自家商場的進貨與損耗減少 */
export const INTERNAL = { reserve: 0.05, purchase: 0.005, spoil: 0.05 } as const;
export const DEFAULT_CREW = { wage: 1, overtime: 0, morale: 60, fatigue: 0 } as const;
