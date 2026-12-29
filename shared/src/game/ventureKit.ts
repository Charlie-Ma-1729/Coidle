import { specMult, DISTRACTION_MULT, MULTI_LINE_FEE } from "./ventures";
import type { MallState } from "./types";
import { VENTURE, vCap, vScale, ventureCapexMult } from "./economy";
import { deepOf } from "./deep";
import type { WeatherSummary } from "./types";
import type { TenderBook } from "./tender";
import type { ReviewState } from "./groupReview";
import type { JvInfo } from "./jv";
import { commissionFx, type CmIn } from "./groupDeals";
import { dayOfTick } from "./time";

// ───────── 通用事業框架（階段 4：物流、廣告、飯店溫泉、電力） ─────────
// 每個事業是一份「規格」（VentureSpec）：資產（車、看板、客房、發電設備…）、報價、專攻線、事件、每日結算公式與對商場的影響。
// 同一套狀態（GState）、同一套指令（ventureOps／resolveVentureEvent）、同一個畫面（VenturePanel）；新增事業只要新增一份規格。
// 全部是純函式與資料；結算在 server/src/sim/ventureKit.ts。人力派遣・教育（階段 3）保留自己的實作。

export interface GAsset {
  id: string;
  name: string;
  icon: string;
  unit: string;
  /** 新增一單位的費用 */
  cost: number;
  /** 賣掉／裁撤一單位拿回的比例（0–0.5；不能全額，避免來回套利） */
  refund: number;
  /** 第 from 個單位起改收這個價（遊戲幣、不再放大）；賣出仍照原價退 */
  premium?: { from: number; cost: number };
  /** 目前商場等級最多能有幾單位 */
  max: (level: number) => number;
  hint: string;
}

/** 已經有 have 個時，再買一個要多少 */
export const assetCost = (a: GAsset, have: number): number => (a.premium && have + 1 >= a.premium.from ? a.premium.cost : a.cost);
/** 從 cur 個買到 target 個的總價 */
export const assetBuyCost = (a: GAsset, cur: number, target: number): number => {
  let sum = 0;
  for (let n = cur; n < target; n++) sum += assetCost(a, n);
  return sum;
};

export interface GPrice {
  id: string;
  label: string;
  hint: string;
}

export interface GLine {
  id: string;
  name: string;
}

export interface GEventOption {
  id: string;
  label: string;
  hint: string;
  /** 費用＝這個事業一天的成本的倍數（至少以 5 萬計） */
  costDays: number;
  risk?: { p: number; effect: "fine" | "slump" | "boost"; value: number; days?: number };
}

export interface GEvent {
  id: string;
  icon: string;
  title: string;
  text: string;
  options: GEventOption[];
  defaultOption: string;
  /** 沒寫＝任何時候都可能；寫了就只在條件成立的日子出現（例如颱風要真的有風暴） */
  when?: (c: GCtx, v?: GState) => boolean;
}

export interface GCtx {
  /** 遊戲日序（JST 自 1970-01-01 起算） */
  day: number;
  shops: number;
  level: number;
  /** 商場今天的客組數（廣告、飯店的需求用） */
  groups: number;
  weather?: WeatherSummary;
  /** 這個集團的私鐵各縣營運中車站數（不動產的站前連動用；沒有私鐵＝沒給） */
  railStations?: Partial<Record<string, number>>;
  /** 這個集團的私鐵昨日載客合計（廣告的車廂看板用；沒有私鐵＝沒給） */
  railRiders?: number;
  /** 有開旅客套票、同縣有車站的飯店數（私鐵的休閒載客加成用） */
  railPkgHotels?: number;
  /** 同集團不動產（駅前／住宅街完工大樓）帶給私鐵的通勤加成（0–0.1；私鐵用） */
  railEstateLift?: number;
  /** 私鐵交通卡接得上的互通夥伴（同集團金融點數卡／科技支付；私鐵用） */
  railCardPartners?: { finance?: boolean; tech?: boolean };
  /** 同集團不動產各縣完工大樓帶給飯店的商務客加成（飯店用；見 estateHotelByPref） */
  hotelEstate?: Partial<Record<string, { buildings: number; lift: number }>>;
  /** 同集團物流有冷藏倉庫（藥妝用） */
  coldChain?: boolean;
  /** 同集團金融業有開保險公司（藥妝診所用） */
  medIns?: boolean;
  /** 旅館的集團連動（飯店用） */
  hotelSyn?: import("./deep/hotelLinks").HotelSyn;
  /** 商場裡賣周邊／夾娃娃機的店數（藝人經紀的周邊授權加成用；其他事業不給） */
  merchShops?: number;
}

export interface GMetric {
  id: string;
  label: string;
  fmt: "int" | "yen" | "pct" | "x2" | "dec1";
}

export interface GDay {
  day: number;
  revenue: number;
  cost: number;
  /** 當天的指標（畫面依規格的 metrics 顯示） */
  m: Record<string, number>;
  /** cost 裡面不動現金的部分（折舊）：進日報與稅（算費用），但不從事業現金扣 */
  noncash?: number;
}

export interface GState {
  /** 營運看板：據點狀態與待裁決的事（見 ops.ts） */
  ops?: import("./ops").OpsState;
  /** 科技事業的海外品牌代理（見 agency.ts） */
  agency?: import("./agency").AgencyState;
  /** 逐間據點開在哪一站（asset → 站 id，順序＝第幾間；""＝沒選站的舊據點） */
  places?: Record<string, string[]>;
  /** 現場狀況（見 ventureIssues.ts）：還沒處理的、已處理但結算時還要扣一部分的 */
  issues?: { id: string; day: number }[];
  handled?: { day: number; rate: number };
  /** 下單中的設施／人員（工期到了才到貨，見 orders.ts） */
  orders?: import("./orders").VentureOrder[];
  /** 實例名稱（沒寫就用規格名；第 2 間起加序號） */
  name?: string;
  /** 自己的現金（分配制才有；沒有＝舊事業，收支直接進商場現金）。可以是負的＝欠集團 */
  cash?: number;
  since: number;
  assets: Record<string, number>;
  /** 報價倍率（約 ×1.2 內客人接受；各事業的 priceFactor 相同） */
  prices: Record<string, number>;
  focus?: string;
  xp: Record<string, number>;
  /** 事件造成的營收倍率（<1 打折、>1 加成；until 是遊戲日序） */
  slump?: { until: number; mult: number };
  /** 町聲宣傳帶來的營收加成（until 是遊戲日序） */
  promo?: { until: number; mult: number };
  event?: { id: string; deadline: number };
  /** 深度模組的專屬狀態（鍵是事業種類，內容由各模組自己定；沒有就用預設，舊存檔不用遷移） */
  deep?: Record<string, unknown>;
  /** 自有品牌進駐商場（外食以外的事業；外食放在 deep.food）。見 entryProviders.ts */
  entry?: import("./entryProviders").VentureEntry;
  /** 政府標案的帳（投標、合約、實績；沒有就是空的，舊存檔不用遷移）。見 tender/index.ts */
  tn?: TenderBook;
  /** 承包別的集團的委託（收款與履約成本；沒有就是空的）。見 groupDeals.ts */
  cmIn?: CmIn;
  /** 欠錢的起算日（docs/reality-overhaul-plan.md §4.1）；told＝已經通知到第幾階段 */
  distress?: { since: number; told?: number };
  /** 合資資料（這個事業是和別的集團合資的；沒有＝一般事業）。見 jv.ts */
  jv?: JvInfo;
  /** 業績考核狀態（沒有就從現在開始算第一期）。見 groupReview.ts */
  rv?: ReviewState;
  last?: GDay;
  hist: GDay[];
  profit: number;
}

/** 對商場的影響（全部有上限；多個事業疊加後再夾限） */
export interface MallFx {
  /** 進貨單價倍率（物流） */
  purchaseMult?: number;
  /** 囤貨損耗倍率（物流冷鏈） */
  spoilMult?: number;
  /** 水電費倍率（電力） */
  utilityMult?: number;
  /** 觀光客客流倍率（飯店） */
  touristTraffic?: number;
  /** 在地客客流倍率（廣告看板太多會讓人嫌煩） */
  localTraffic?: number;
  /** 站前導流（私鐵）：全客群的客流倍率，最多 +4% */
  stationTraffic?: number;
}

export interface VentureSpec {
  /** 每個集團只能開一個（職業運動） */
  unique?: boolean;
  kind: string;
  name: string;
  icon: string;
  blurb: string;
  cost: number;
  minLevel: number;
  assets: GAsset[];
  prices: GPrice[];
  lines: GLine[];
  metrics: GMetric[];
  events: GEvent[];
  /** 每天出事件的機率（%） */
  eventPct: number;
  /** 每日結算（純函式）。slump 已經在外面乘上，這裡不用管 */
  day: (v: GState, c: GCtx) => GDay;
  /** 目前的資產在做事嗎（沒有資產就不出事件、不累積經驗） */
  activeLines: (v: GState) => string[];
  fx?: (v: GState, level: number) => MallFx;
  /** 現在這個季節的提醒（畫面顯示） */
  season: (day: number) => string;
  tips: string[];
}

export const EVENT_DAYS = 2;
export const MIN_EVENT_COST = vScale(50_000);
export const GKIND_MAX_HIST = 30;

export const priceOf = (v: GState, id: string): number => Math.min(1.5, Math.max(0.7, v.prices[id] ?? 1));
export const assetOf = (v: GState, id: string): number => v.assets[id] ?? 0;

/**
 * 專攻線的單價倍率：專精度加成（專攻的線拿滿、另一條一半）；兩條以上的線都在做卻沒專攻，各自打 94 折。
 * 通用層，所有事業共用（階段 3 的 specMult／DISTRACTION_MULT）。
 */
export function lineMult(v: GState, line: string, active: string[]): number {
  const focused = v.focus === line;
  const spread = active.length > 1 && !focused ? DISTRACTION_MULT : 1;
  return specMult(v.xp[line] ?? 0, focused) * spread;
}
/** 兩條線都開的管理費（占收入） */
export const multiLineFee = (active: string[], gross: number): number => (active.length > 1 ? gross * MULTI_LINE_FEE : 0);

/** 把幾個事業對商場的影響疊在一起並夾限（疊再多也不會失控） */
export function mergeFx(list: MallFx[]): Required<MallFx> {
  const out = { purchaseMult: 1, spoilMult: 1, utilityMult: 1, touristTraffic: 1, localTraffic: 1, stationTraffic: 1 };
  for (const f of list) {
    out.purchaseMult *= f.purchaseMult ?? 1;
    out.spoilMult *= f.spoilMult ?? 1;
    out.utilityMult *= f.utilityMult ?? 1;
    out.touristTraffic *= f.touristTraffic ?? 1;
    out.localTraffic *= f.localTraffic ?? 1;
    out.stationTraffic *= f.stationTraffic ?? 1;
  }
  out.purchaseMult = Math.max(0.97, out.purchaseMult);
  out.spoilMult = Math.max(0.6, out.spoilMult);
  out.utilityMult = Math.max(0.8, out.utilityMult);
  out.touristTraffic = Math.min(1.04, out.touristTraffic);
  out.localTraffic = Math.max(0.96, out.localTraffic);
  out.stationTraffic = Math.min(1.04, out.stationTraffic);
  return out;
}

export const NO_FX: Required<MallFx> = { purchaseMult: 1, spoilMult: 1, utilityMult: 1, touristTraffic: 1, localTraffic: 1, stationTraffic: 1 };

/** 規格登錄（由 ventureSpecs.ts 填入；放在這裡讓 fx 查詢不用 import 具體規格，避免循環） */
export const SPECS: Record<string, VentureSpec> = {};
const scaledSpecs = new WeakSet<VentureSpec>();
const LEGACY_DAY_SCALED = new Set(["logistics", "ads", "hotel", "energy"]);
export function registerSpec(spec: VentureSpec): void {
  // 事業放大（見 economy.ts 的 VENTURE）：開辦費、資產單價 × scale（開辦費再 × openMult），資產上限 × capMult
  if (!scaledSpecs.has(spec)) {
    scaledSpecs.add(spec);
    const capex = ventureCapexMult(spec.kind);
    spec.cost = Math.round(spec.cost * VENTURE.scale * VENTURE.openMult * capex);
    for (const a of spec.assets) {
      const k = ventureCapexMult(`${spec.kind}.${a.id}`) * capex;
      a.cost = vScale(a.cost * k);
      a.refund /= k;
      const base = a.max;
      a.max = (level: number) => vCap(base(level));
    }
    // 舊算法（沒有深度狀態時才用）的收支寫死在 spec.day 裡：在這裡統一 × scale。rail／estate 的資料表本身已放大，不必再乘
    if (LEGACY_DAY_SCALED.has(spec.kind)) {
      const day = spec.day;
      spec.day = (v, c) => {
        const d = day(v, c);
        return { ...d, revenue: vScale(d.revenue), cost: vScale(d.cost), ...(d.noncash === undefined ? {} : { noncash: vScale(d.noncash) }) };
      };
    }
  }
  SPECS[spec.kind] = spec;
}

// ───────── 事業實例（同類事業可以開多間） ─────────
// `MallState.ventures` 是 Record<實例鍵, 狀態>：第一間用種類名（hotel），第二間起是 hotel#2、hotel#3。
// 已存在的鍵就是「第一間」，不用遷移。指令的 kind 欄位是實例鍵。
export const MAX_INSTANCES = 3;
/** 多開（第 2 間起）的門檻：商場等級、最近一間的累計淨利要達到開辦費的幾倍、開辦費隨間數放大 */
export const EXTRA_MIN_LEVEL = 8;
export const EXTRA_PROFIT_MULT = 5;
export const EXTRA_COST_MULT = 3;

export const baseKind = (key: string): string => key.split("#")[0]!;
export const specOfKey = (key: string): VentureSpec | undefined => SPECS[baseKind(key)];

/** 這座商場某種事業現有的實例鍵（依開辦順序） */
export function instanceKeys(ventures: object | undefined, kind: string): string[] {
  if (!ventures) return [];
  return Object.keys(ventures)
    .filter((k) => baseKind(k) === kind)
    .sort((a, b) => (Number(a.split("#")[1] ?? 1) || 1) - (Number(b.split("#")[1] ?? 1) || 1));
}

/** 下一間的實例鍵：第一間是種類名，之後 #2、#3 */
export function nextInstanceKey(ventures: object | undefined, kind: string): string {
  const n = instanceKeys(ventures, kind).length;
  return n === 0 ? kind : `${kind}#${n + 1}`;
}

/** 第 n+1 間的開辦費（n＝已有的間數）：第一間原價，之後 ×3、×9 */
export const instanceCost = (baseCost: number, existing: number): number => baseCost * EXTRA_COST_MULT ** existing;

export const instanceName = (spec: VentureSpec, key: string, v?: { name?: string }): string => v?.name ?? (key.includes("#") ? `${spec.name} ${key.split("#")[1]}` : spec.name);

type WithVentures = Partial<Pick<MallState, "ventures" | "groupVentures" | "group" | "tick">> & { level?: number };

/** 這座商場所有事業合起來的影響（每次呼叫都重算，量很小；沒有事業＝全部 1） */
export function ventureFx(s: WithVentures): Required<MallFx> {
  const vs = (s.groupVentures ?? s.ventures) as Record<string, unknown> | undefined;
  const cm = s.group?.cmOut;
  if (!vs && !cm?.length) return NO_FX;
  const list: MallFx[] = cm?.length ? commissionFx(cm, dayOfTick(s.tick ?? 0)) : []; // 發包出去的事業間委託：商場的好處
  if (!vs) return list.length === 0 ? NO_FX : mergeFx(list);
  for (const [key, raw] of Object.entries(vs)) {
    const spec = specOfKey(key);
    if (spec?.fx && raw) list.push(spec.fx(raw as GState, s.level ?? 1));
    const deepFx = spec && raw ? deepOf(spec.kind)?.fx : undefined;
    if (deepFx) list.push(deepFx(raw as GState, s.level ?? 1));
  }
  return list.length === 0 ? NO_FX : mergeFx(list);
}
