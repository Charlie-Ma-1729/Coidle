// 私鐵與沿線（階段 5 ①）：蓋區間、設車站、買編成，通車後載通勤客與行楽客；站前導流契約讓商場多一點客流（有上限）。
// 設計見 docs/venture-rail.md。規格是純函式（給 spec.day 用）；施工佇列與動作在 server/src/sim/deep/rail.ts。
import { calendarDay } from "./calendar";
import { VENTURE, vScale } from "./economy";
import { railLineDemand, type RailNetState, type RailQueueItem } from "./railLines";
import { priceFactor } from "./facilityOps";
import { railPkgLift } from "./synergy";
import { cardEffect, cardStepShare, type RailCard } from "./railCard";
import { assetOf, lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState, type VentureSpec } from "./ventureKit";

export const RAIL = {
  /** 開辦費（鐵道事業許可、與沿線自治體協議） */
  openCost: 70_000_000,
  /** 工期（遊戲日）：區間最久，車站次之，編成最快 */
  buildDays: { tracks: 360, stations: 180, trains: 180 } as Record<string, number>,
  /** 同時施工的案子上限 */
  maxQueue: 3,
  /** 平日每個車站的通勤客（人），第 n 個車站打 decay^n（邊際遞減：線拉太長不划算） */
  perStation: 180,
  decay: 0.88,
  /** 每個車站的行楽客（人），乘上行楽旺度與假日 */
  leisurePerStation: 65,
  /** 每種班次密度下，一個編成一天的運行趟數（索引＝密度 1/2/3） */
  trips: [0, 8, 12, 16],
  /** 每趟的平均載客（人） */
  loadPerTrip: 30,
  /** 基本運賃（日圓／人）；票價倍率有認可上限 */
  fare: vScale(220),
  fareCap: 1.2,
  /** 每日成本 */
  trackCost: vScale(9_000),
  stationCost: vScale(7_000),
  trainCost: vScale(6_000),
  /** 中古車：價格、交車天數、運行成本加成、乘客喜好扣減（依中古比例）；整修＝舊車翻新 */
  usedCar: { price: 0.45, days: 45, upkeep: 0.35, demand: 0.05, refitPrice: 0.3, refitDays: 60 },
  fixedCost: vScale(25_000),
  /** 班次密度的成本倍率 */
  serviceCost: [0, 1, 1.25, 1.6],
  /** 站前導流契約：每日協力費與對商場客流的最大加成（依車站數與營運狀況打折，合計最多 +4%） */
  contractFee: [0, vScale(6_000), vScale(15_000)],
  contractBoost: [0, 0.015, 0.03],
  fxCap: 0.04,
  /** 折舊（占資產購入價，每日；不動現金） */
  depreciation: 0.0004,
} as const;

export interface RailDeep extends RailNetState {
  /** 施工中的案子：資產種類、完工日（遊戲日序）、開工日；車站帶 node（路線與路網見 railLines.ts） */
  /** 中古車的編成數（故障多、耗電高、乘客較不愛） */
  used?: number;
  /** 整修中的中古車：完工日 */
  refit?: number;
  /** 直通運轉：對象與啟用日 */
  through?: { id: ThroughId; since: number }[];
  queue?: RailQueueItem[];
  /** 班次密度 1 疏／2 標準／3 密（預設 2） */
  service?: 1 | 2 | 3;
  /** 站前導流契約 0 無／1 標準／2 加強 */
  contract?: 0 | 1 | 2;
  /** 協同收入（廣告車廂看板租金、飯店套票分潤）：inbox＝還沒入帳的暫存，earned＝累計 */
  inbox?: { ads?: number; pkg?: number; card?: number };
  earned?: { ads?: number; pkg?: number; card?: number };
  /** 交通卡（可選；docs/venture-transit-card.md）。沒有發卡櫃台就沒有效果 */
  card?: RailCard;
}
export const railOf = (v: { deep?: Record<string, unknown> }): RailDeep => (v.deep?.rail as RailDeep | undefined) ?? {};
export const serviceOf = (v: GState): 1 | 2 | 3 => railOf(v).service ?? 2;
export const contractOf = (v: GState): 0 | 1 | 2 => railOf(v).contract ?? 0;

/** 行楽旺度：連休、櫻花、紅葉、年末年始；梅雨與盛夏白天偏淡 */
export const leisureSeason = (day: number): number => ({ 4: 1.25, 5: 1.4, 8: 1.2, 10: 1.3, 11: 1.15, 12: 1.3, 1: 1.1, 6: 0.7, 2: 0.85 } as Record<number, number>)[calendarDay(day).m] ?? 1;

const scaleOf = (c: GCtx): number => 1 + 0.03 * Math.max(0, c.shops - 5);
const r = (n: number): number => Math.round(n);

/** 通車的車站能帶來的通勤客總量（平日）：第 n 個車站打 decay^n */
export function commuterBase(stations: number, tracks: number): number {
  const served = Math.min(stations, tracks + 1); // 沒有區間連起來的車站沒有客
  let sum = 0;
  for (let i = 0; i < served; i++) sum += RAIL.decay ** i;
  return sum * RAIL.perStation;
}

/** 一天的運能（人次）：編成 × 趟數 × 平均載客；沒有區間就沒有車可跑 */
export const capacityOf = (trains: number, tracks: number, service: 1 | 2 | 3): number => (tracks > 0 ? trains * RAIL.trips[service]! * RAIL.loadPerTrip : 0);

export type ThroughId = "metro" | "coast" | "airport";
export const THROUGH: Record<ThroughId, { name: string; fee: number; daily: number; demand: number; stations: number; days: number; hint: string }> = {
  metro: { name: "市營地下鐵", fee: vScale(40_000_000), daily: vScale(40_000), demand: 0.08, stations: 4, days: 90, hint: "通勤客不用換車" },
  coast: { name: "灣岸高速線", fee: vScale(90_000_000), daily: vScale(90_000), demand: 0.13, stations: 6, days: 150, hint: "長程客變多" },
  airport: { name: "機場聯絡線", fee: vScale(180_000_000), daily: vScale(180_000), demand: 0.2, stations: 9, days: 240, hint: "觀光客直達沿線" },
};
export const THROUGH_IDS = Object.keys(THROUGH) as ThroughId[];
const throughOn = (v: GState, day: number): ThroughId[] => (railOf(v).through ?? []).filter((t) => day >= t.since).map((t) => t.id);

export function railDay(v: GState, c: GCtx): GDay {
  const tracks = assetOf(v, "tracks");
  const stations = assetOf(v, "stations");
  const trains = assetOf(v, "trains");
  const service = serviceOf(v);
  const running = tracks > 0 && stations >= 2 && trains > 0;
  const off = calendarDay(c.day).offDay;
  const storm = c.weather?.hours.storm ?? 0;
  const rain = c.weather?.hours.rain ?? 0;
  const suspended = storm >= 6;
  const pf = priceFactor(Math.min(priceOf(v, "fare"), RAIL.fareCap));
  const price = Math.min(priceOf(v, "fare"), RAIL.fareCap);
  const oldShare = trains > 0 ? Math.min(1, (railOf(v).used ?? 0) / trains) : 0;
  const scale = scaleOf(c) * railLineDemand(v) * (1 - RAIL.usedCar.demand * oldShare) * (1 + throughOn(v, c.day).reduce((n, id) => n + THROUGH[id].demand, 0)); // 路線需求倍率：沿線人口與市況（railLines.ts）
  const counters = assetOf(v, "counter");
  const card = railOf(v).card;
  const fx = cardEffect(card, counters, c.railCardPartners); // 交通卡：持卡乘客搭得多、運賃打折（沒有櫃台＝全 1）
  const commuters = running ? commuterBase(stations, tracks) * (off ? 0.4 : 1) * (rain >= 8 ? 0.95 : 1) * scale * pf * (1 + (c.railEstateLift ?? 0)) * fx.demandMult : 0;
  const leisure = running ? stations * RAIL.leisurePerStation * leisureSeason(c.day) * (off ? 1.6 : 0.6) * (rain >= 8 ? 0.6 : 1) * scale * pf * railPkgLift(c.railPkgHotels ?? 0) * fx.demandMult : 0;
  const cap = running && !suspended ? capacityOf(trains - (railOf(v).refit ? 1 : 0), tracks, service) : 0;
  const demand = suspended ? 0 : commuters + leisure;
  const riders = Math.min(demand, cap);
  const share = demand > 0 ? riders / demand : 0;
  const cRiders = commuters * share;
  const lRiders = leisure * share;
  const active = [cRiders > 0 ? "commuter" : "", lRiders > 0 ? "leisure" : ""].filter(Boolean);
  const gross = (cRiders * lineMult(v, "commuter", active) + lRiders * lineMult(v, "leisure", active) * 1.15) * RAIL.fare * price * fx.fareMult; // 行楽客的平均乘距較長
  const through = throughOn(v, c.day).reduce((n, id) => n + THROUGH[id].daily, 0);
  const base = through + tracks * RAIL.trackCost + stations * RAIL.stationCost + trains * RAIL.trainCost * (1 + RAIL.usedCar.upkeep * oldShare) * RAIL.serviceCost[service]! * (suspended ? 0.4 : 1);
  const fee = RAIL.contractFee[contractOf(v)]!;
  const assetsValue = (tracks * 6_000_000 + stations * 3_000_000 + trains * 5_000_000) * VENTURE.scale;
  const dep = assetsValue * RAIL.depreciation;
  const cost = (running || tracks + stations + trains > 0 ? base + RAIL.fixedCost : 0) + (running ? fee : 0) + dep + multiLineFee(active, gross) + fx.upkeep;
  const swipes = riders * fx.share;
  if (card) {
    card.share = cardStepShare(card.share ?? 0, counters); // 隔天的持卡比例
    card.swipes = r(swipes);
  }
  return {
    day: c.day,
    revenue: r(gross),
    cost: r(cost),
    noncash: r(dep),
    m: { riders: r(riders), util: cap > 0 ? Math.min(1, riders / cap) : 0, commuters: r(cRiders), leisure: r(lRiders), cap: r(cap), susp: suspended ? 1 : 0, estLift: Math.round((c.railEstateLift ?? 0) * 1000) / 1000, cardShare: Math.round(fx.share * 1000) / 1000, swipes: r(swipes) },
  };
}

const stormHours = (c: GCtx): number => c.weather?.hours.storm ?? 0;

export const RAIL_SPEC: VentureSpec = {
  kind: "rail",
  name: "私鐵・沿線開發",
  icon: "🚃",
  blurb: "蓋區間、設車站、買編成，通車後每天載通勤與行楽的客人。平日早晚與連休、櫻花與紅葉季最忙，颱風停駛、梅雨偏淡。車站越多邊際客流越少，線拉太長會虧；和商場簽站前導流契約，商場的客流多一點點（有上限）。",
  cost: RAIL.openCost,
  minLevel: 6,
  assets: [
    { id: "tracks", name: "區間（軌道）", icon: "🛤️", unit: "段", cost: 6_000_000, refund: 0.2, max: (l) => Math.min(8, Math.max(0, l - 3)), hint: "工期 20 遊戲日；沒有區間連起來的車站沒有客" },
    { id: "stations", name: "車站", icon: "🚉", unit: "座", cost: 3_000_000, refund: 0.2, max: (l) => Math.min(9, Math.max(0, l - 3) + 1), hint: "工期 12 遊戲日；最多比區間多 1 座，越後面的車站客流越少" },
    { id: "trains", name: "車輛編成", icon: "🚆", unit: "編成", cost: 5_000_000, refund: 0.25, max: (l) => Math.min(16, 2 * Math.max(0, l - 3)), hint: "工期 6 遊戲日；運能不足就載不完，過剩就是空車燒錢" },
    { id: "counter", name: "交通卡發卡櫃台", icon: "💳", unit: "座", cost: 3_000_000, refund: 0, max: () => 1, hint: "商場 Lv7 起可設；每座撐 25% 的乘客持卡（最多 75%）；要有櫃台才有交通卡，持卡乘客搭得多但運賃打折，櫃台每天有維持費" },
  ],
  prices: [{ id: "fare", label: "運賃倍率", hint: `鐵道運賃是認可制，最高只能 ×${RAIL.fareCap}；越貴客人越少` }],
  lines: [
    { id: "commuter", name: "通勤輸送" },
    { id: "leisure", name: "行楽輸送" },
  ],
  metrics: [
    { id: "riders", label: "昨日載客（人）", fmt: "int" },
    { id: "util", label: "運能利用率", fmt: "pct" },
    { id: "commuters", label: "通勤客（人）", fmt: "int" },
    { id: "leisure", label: "行楽客（人）", fmt: "int" },
    { id: "estLift", label: "沿線大樓通勤加成", fmt: "pct" },
    { id: "cardShare", label: "交通卡持卡乘客", fmt: "pct" },
  ],
  eventPct: 7,
  events: [
    {
      id: "typhoon", icon: "🌀", title: "颱風接近，要不要預防性停駛？", text: "風速快到運行基準，沿線的樹與看板有倒塌風險。", defaultOption: "run",
      when: (c) => stormHours(c) >= 2,
      options: [
        { id: "halt", label: "預防性停駛並巡檢", hint: "花 0.4 天成本，客人沒意見", costDays: 0.4 },
        { id: "run", label: "照常運行", hint: "不花錢，但 40% 機率設備受損、接下來 3 天營收 6 成", costDays: 0, risk: { p: 0.4, effect: "slump", value: 0.6, days: 3 } },
      ],
    },
    {
      id: "accident", icon: "🚨", title: "平交道發生事故", text: "列車延誤，擠在月台的乘客越來越多。", defaultOption: "apologize",
      options: [
        { id: "refund", label: "發給延誤證明並退票", hint: "花 0.6 天成本，口碑不受影響", costDays: 0.6 },
        { id: "apologize", label: "廣播致歉就好", hint: "不花錢，但 50% 機率被媒體報導、接下來 3 天營收 8 折", costDays: 0, risk: { p: 0.5, effect: "slump", value: 0.8, days: 3 } },
      ],
    },
    {
      id: "festival", icon: "🏮", title: "沿線神社舉辦大祭", text: "地方請你們加開臨時列車。", defaultOption: "extra",
      options: [
        { id: "extra", label: "加開臨時列車", hint: "花 0.3 天成本，90% 機率接下來 3 天營收 +30%", costDays: 0.3, risk: { p: 0.9, effect: "boost", value: 1.3, days: 3 } },
        { id: "skip", label: "維持原班次", hint: "不花錢，不變", costDays: 0 },
      ],
    },
    {
      id: "vehicle", icon: "🔧", title: "車輛故障需要檢修", text: "編成的轉向架出現異音。", defaultOption: "defer",
      options: [
        { id: "repair", label: "立刻入場檢修", hint: "花 0.5 天成本", costDays: 0.5 },
        { id: "defer", label: "延後檢修", hint: "不花錢，但 60% 機率故障停駛、接下來 4 天營收 85 折", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.85, days: 4 } },
      ],
    },
  ],
  activeLines: (v) => (assetOf(v, "tracks") > 0 && assetOf(v, "stations") >= 2 && assetOf(v, "trains") > 0 ? ["commuter", "leisure"] : []),
  day: railDay,
  fx: (v) => {
    const tier = contractOf(v);
    const running = (v.last?.m.riders ?? 0) > 0;
    if (tier === 0 || !running) return {};
    return { stationTraffic: 1 + Math.min(RAIL.fxCap, RAIL.contractBoost[tier]! * Math.min(1, assetOf(v, "stations") / 4)) };
  },
  season: (day) => ({ 4: "櫻花季：行楽客多", 5: "黃金週：連休最忙", 8: "盂蘭盆：返鄉人潮", 10: "紅葉季：行楽回升", 12: "年末年始：初詣特別班", 6: "梅雨：行楽淡季" } as Record<number, string>)[calendarDay(day).m] ?? "平常月份",
  tips: ["區間、車站與編成要配成套：只有車站沒有車是白蓋，只有車沒有站也跑不起來。", "車站越多，每多一座的客流越少（約 ×0.88）；運能比需求多就是空車燒錢。", "站前導流契約要每天付協力費，換商場客流 +1.5%／+3%（最多 +4%，和其他客流加成共用上限）。"],
};
