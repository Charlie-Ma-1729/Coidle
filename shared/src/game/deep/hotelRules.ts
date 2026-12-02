// 飯店溫泉・第一期規則（純函式；server 的每日模擬與 client 的預約日曆共用）。
import { calendarDay } from "../calendar";
import { priceFactor } from "../facilityOps";
import { dayWeather } from "../weather";
import {
  BUILDABLE,
  CHANNELS,
  CHANNEL_IDS,
  DEFAULT_CHANNEL,
  MEALS,
  ROOM_IDS,
  ROOM_TYPES,
  SEGMENTS,
  SHIFTS,
  SITES,
  STARTER_ROOMS,
  TRAVEL_SEASON,
  TUNE,
  type ChannelId,
  type HotelDeep,
  type MealId,
  type PipeEntry,
  type RoomId,
  type SegId,
  type SiteId,
  siteDist,
} from "./hotelData";
import { BATHS, BATH_IDS, ROLES, ROLE_IDS, SPRINGS, wageOf } from "./hotelSpa";
import { spaDemand } from "./hotelSpaRules";
import { campMult, gradeCap, gradeDemand, modCancel, modDemand, regsMult } from "./hotelGrowth";
import { vScale } from "../economy";

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const r0 = Math.round;

/** 商場等級能蓋的客房上限（和通用規格的客房資產上限同一條，client 與舊面板看到的數字一致）；再受溫泉地地形限制 */
export const roomCap = (level: number, site: SiteId): number => Math.min(SITES[site].roomMax, Math.min(80, 16 + 8 * Math.max(0, level - 4)));
/** 實際客房上限：商場等級、溫泉地地形、旅館格三者取小 */
export const roomCapOf = (h: Pick<HotelDeep, "grade" | "site">, level: number): number => Math.min(roomCap(level, h.site), gradeCap(h));
export const totalRooms = (h: Pick<HotelDeep, "rooms">): number => ROOM_IDS.reduce((a, r) => a + (h.rooms[r] ?? 0), 0);

export function newHotelDeep(site: SiteId): HotelDeep {
  return {
    v: 1,
    site,
    rooms: { ...STARTER_ROOMS },
    rate: { mode: "season", mult: {} },
    plans: { single: "bkfst", twin: "bkfst" },
    channel: { ...DEFAULT_CHANNEL },
    policy: { cancel: "std", overbook: 0 },
    maintain: "repair",
    shift: "std",
    manager: false,
    cond: 90,
    rep: { rating: TUNE.RATING_START, n: TUNE.RATING_PRIOR_N },
    pipe: [],
    escrow: 0,
    stat: { nights: 0, revenue: 0, cancels: 0, walks: 0, bookings: 0, roomRev: 0, mealRev: 0 },
  };
}

/** 全國旅遊季 × 溫泉地偏好 */
export function leisureSeason(site: SiteId, day: number): number {
  const m = calendarDay(day).m;
  return (TRAVEL_SEASON[m] ?? 1) * (SITES[site].bias[m] ?? 1);
}

/** 週末與連休的價格溢價 */
const offPremium = (day: number): number => (calendarDay(day).offDay ? 1.1 : 1);

/** 同地區參考價（旺季跟著漲 60%，週末 +10%）。客人用它判斷貴不貴；旺季調價有空間，但最佳點仍在 ×1.2 內 */
export function refPrice(site: SiteId, room: RoomId, day: number): number {
  return ROOM_TYPES[room].base * SITES[site].priceCoef * (1 + 0.6 * (leisureSeason(site, day) - 1)) * offPremium(day);
}

/**
 * 實際標價（每間每夜，不含餐）。
 * fixed：基準價 × 倍率，不跟季節；season：參考價 × 倍率；demand：再依預約進度浮動（pace＝1 為不浮動）。
 */
export function ratePrice(h: HotelDeep, room: RoomId, day: number, pace = 1): number {
  const m = clamp(h.rate.mult[room] ?? 1, 0.7, 1.5);
  const mode = h.manager ? "season" : h.rate.mode;
  const mult = h.manager ? 1 : m;
  if (mode === "fixed") return r0(ROOM_TYPES[room].base * SITES[h.site].priceCoef * mult);
  const ref = refPrice(h.site, room, day);
  return r0(ref * mult * (mode === "demand" ? pace : 1));
}

/** 需求模式的價格浮動：預約進度高於預期就漲、低於預期就降（±） */
export function pacing(bookedShare: number, lead: number): number {
  const expected = 0.88 * Math.exp(-lead / 9);
  return clamp(1 + 0.7 * (bookedShare - expected), 0.88, 1.22);
}

/** 通路對各客群的權重（占比 × 流量 × 親和度） */
export function channelWeights(h: Pick<HotelDeep, "channel" | "rep">, seg: SegId): Record<ChannelId, number> {
  const out = {} as Record<ChannelId, number>;
  const direct = clamp(0.8 + 0.15 * (h.rep.rating - 3.6), 0.6, 1.1);
  for (const c of CHANNEL_IDS) {
    const reach = c === "direct" ? direct : c === "ota" ? 1.1 : 1;
    out[c] = ((h.channel[c] ?? 0) / 100) * reach * SEGMENTS[seg].aff[c];
  }
  return out;
}

/** 房型權重（只算這一期能蓋的房型，正規化） */
export function roomWeights(seg: SegId, built: Partial<Record<RoomId, number>>): Partial<Record<RoomId, number>> {
  const pref = SEGMENTS[seg].pref;
  const tot = BUILDABLE.reduce((a, r) => a + (pref[r] ?? 0), 0) || 1;
  const out: Partial<Record<RoomId, number>> = {};
  for (const r of BUILDABLE) if ((built[r] ?? 0) > 0) out[r] = (pref[r] ?? 0) / tot;
  return out;
}

export interface DemandCtx {
  /** 抵達日的天氣：storm 為暴風雨 */
  storm: boolean;
  rain: boolean;
  off: boolean;
  streak: boolean;
}
export function demandCtx(day: number): DemandCtx {
  const cal = calendarDay(day);
  const w = dayWeather(day);
  return { storm: w.kind === "storm", rain: w.kind === "rain", off: cal.offDay, streak: !!cal.streak };
}

/** 設備狀態對需求的倍率（70 以上沒事，往下打折，最差 0.6） */
export const condFactor = (cond: number): number => (cond >= 70 ? 1 : Math.max(0.6, 0.6 + (0.4 * Math.max(0, cond)) / 70));

/**
 * 某客群在某抵達日、整體的基準需求（間／夜，還沒乘房型權重與價格契合度）。
 * 不看商場店數：市場由溫泉地、季節、日曆、天氣、口碑與規模決定。
 */
export function segDemand(h: HotelDeep, seg: SegId, day: number, ctx: DemandCtx = demandCtx(day)): number {
  const d = SEGMENTS[seg];
  const site = SITES[h.site];
  const mixAvg = Object.values(SEGMENTS).reduce((a, x) => a + (site.mix[x.id] ?? 8), 0) / Object.keys(SEGMENTS).length;
  const mixMult = (site.mix[seg] ?? 8) / mixAvg;
  const season = 1 + d.seasonK * (leisureSeason(h.site, day) - 1);
  let cal = 1;
  if (seg === "biz") cal = ctx.off ? (ctx.streak ? 0.45 : 0.55) : 1;
  else cal = ctx.off ? (ctx.streak ? 1.45 : 1.2) : 0.95;
  const weather = ctx.storm ? (seg === "biz" ? 0.45 : 0.5) : ctx.rain && seg !== "biz" ? 0.93 : 1;
  const rooms = Math.max(1, totalRooms(h));
  const size = Math.pow(rooms / 6, TUNE.SIZE_EXP);
  const repMult = clamp(0.75 + 0.5 * ((h.rep.rating - 3) / 2), 0.6, 1.3);
  const chan = CHANNEL_IDS.reduce((a, c) => a + channelWeights(h, seg)[c], 0);
  const mgr = h.manager ? TUNE.MANAGER_EFF : 1;
  return d.base * site.vol * mixMult * season * cal * weather * size * repMult * condFactor(h.cond) * TUNE.CONV_POLICY[h.policy.cancel] * mgr * chan * spaDemand(h, seg) * gradeDemand(h) * campMult(h, seg, day) * regsMult(h) * modDemand(h, day);
}

/** 餐方案契合度（客群對這個方案的需求倍率） */
export const mealFit = (seg: SegId, meal: MealId): number => SEGMENTS[seg].meal[meal];

/** 取消機率（抵達日擲） */
export function cancelRate(h: Pick<HotelDeep, "policy" | "mod">, seg: SegId, ch: ChannelId, ctx: DemandCtx, day = -1): number {
  const w = ctx.storm ? 3 : ctx.rain ? 1.15 : 1;
  return clamp(SEGMENTS[seg].cancel * TUNE.CANCEL_POLICY[h.policy.cancel] * CHANNELS[ch].cancel * w + (day >= 0 ? modCancel(h, day) : 0), 0, 0.95);
}

/** 價格契合度：標價相對參考價的需求倍率（和商場店面同一條曲線，>1.2 倍急劇流失），再乘客群敏感度 */
export const priceFit = (ratio: number, sens: number): number => Math.pow(Math.max(0.05, priceFactor(clamp(ratio, 0.7, 1.5))), sens);

/** 每日預約進度：某抵達日各房型已訂的房間夜（含連泊在住） */
export function bookedByDay(h: Pick<HotelDeep, "pipe">, from: number, days: number): Record<RoomId, number>[] {
  const out: Record<RoomId, number>[] = [];
  for (let i = 0; i < days; i++) out.push(Object.fromEntries(ROOM_IDS.map((r) => [r, 0])) as Record<RoomId, number>);
  for (const e of h.pipe) {
    for (let d = Math.max(from, e.a); d < e.a + e.n && d < from + days; d++) out[d - from]![e.r] += e.k;
  }
  return out;
}

/** 一筆預約的總房價與餐費（未扣抽成） */
export const entryRoomRev = (e: PipeEntry): number => e.p * e.k * e.n;

/** 每間房每日的固定成本（人事、水電、保險、行銷、稅），距離加成已含 */
export function fixedCostDay(h: HotelDeep): number {
  const rooms = totalRooms(h);
  if (rooms === 0) return 0;
  const stf = staffCostDay(h, rooms);
  let build = 0;
  for (const r of ROOM_IDS) build += (h.rooms[r] ?? 0) * ROOM_TYPES[r].cost * SITES[h.site].buildK;
  for (const b of BATH_IDS) build += (h.baths?.[b] ?? 0) * BATHS[b].cost;
  const raw =
    stf + facilityCostDay(h) + rooms * TUNE.UTIL_ROOM + TUNE.INSURE_BASE + TUNE.INSURE_ROOM * rooms + TUNE.MARKET_BASE + TUNE.MARKET_ROOM * rooms + build * TUNE.TAX_RATE / 365;
  return raw * (1 + TUNE.DIST_COST * siteDist(h.site, h.home));
}

export const mealTier = (m: MealId): number => MEALS[m].tier;

/** 人事費（每日）：有員工名冊就逐職位算，否則用第一期的每房固定費 */
export function staffCostDay(h: HotelDeep, rooms = totalRooms(h)): number {
  const shift = SHIFTS[h.shift].cost;
  if (!h.staff) return TUNE.STAFF_ROOM * rooms * shift;
  let sum = 0;
  for (const r of ROLE_IDS) {
    const st = h.staff[r];
    if (st) sum += st.n * wageOf(r, st.lv) * (r === "cook" && h.cookRaise ? 1.15 : 1);
  }
  return sum * shift;
}

/** 浴場運轉與源泉維護（每日） */
export function facilityCostDay(h: HotelDeep): number {
  let sum = 0;
  for (const b of BATH_IDS) sum += (h.baths?.[b] ?? 0) * BATHS[b].run;
  for (const s of h.springs ?? []) sum += vScale(3_000) * SPRINGS[s.kind].wear * (1 + s.wear / 100) * (SPRINGS[s.kind].heat > 1 ? 1.2 : 1) * (s.temp === undefined ? 1 : 1 + Math.max(0, 42 - s.temp) / 40);
  return sum;
}

export const roleName = (r: keyof typeof ROLES): string => ROLES[r].name;
