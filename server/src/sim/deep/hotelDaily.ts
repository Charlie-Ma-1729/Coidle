// 飯店的每日模擬（第一期：預約管線與收益管理）。設計見 docs/venture-hotel.md §2-D。
// 決定性：亂數只用 (seed, 實例, 日) 的雜湊，依階段分流（取消、滿意度、需求各自一條，改一段不影響別段）。
// 錢：預約金進事業現金並記 escrow 負債；入住或取消時轉成營收（營收由框架統一入帳，所以這裡要把已收的預約金沖回去）。
import type { GCtx, GDay, GState, MallState } from "@coidle/shared";
import { CHANNELS, MEALS, ROOM_IDS, ROOM_TYPES, SEGMENTS, SEG_IDS, SHIFTS, TUNE, type HotelDeep, type PipeEntry, type RoomId, type SegId } from "../../../../shared/src/game/deep/hotelData";
import {
  bookedByDay,
  cancelRate,
  channelWeights,
  demandCtx,
  fixedCostDay,
  leisureSeason,
  mealFit,
  pacing,
  priceFit,
  ratePrice,
  refPrice,
  roomWeights,
  segDemand,
  totalRooms,
} from "../../../../shared/src/game/deep/hotelRules";
import { createRng, hash32, type Rng } from "../rng";
import { credit, pay } from "../wallet";

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export const hotelOf = (v: GState): HotelDeep | undefined => v.deep?.hotel as HotelDeep | undefined;

const entryKey = (e: PipeEntry): string => `${e.a}|${e.s}|${e.r}|${e.c}|${e.n}|${e.m}|${e.p}`;
const cmpEntry = (x: PipeEntry, y: PipeEntry): number => (entryKey(x) < entryKey(y) ? -1 : entryKey(x) > entryKey(y) ? 1 : 0);

/** 客房資產與深度狀態對齊：舊面板買的客房算雙床房，賣掉的從便宜的扣；之後以深度狀態為準 */
export function reconcileRooms(v: GState, h: HotelDeep): void {
  const have = v.assets.rooms ?? 0;
  let total = totalRooms(h);
  if (have > total) h.rooms.twin = (h.rooms.twin ?? 0) + (have - total);
  else if (have < total) {
    let drop = total - have;
    for (const r of ["twin", "single", "tatami", "wayo", "bathview", "open_air", "hanare", "suite"] as RoomId[]) {
      const d = Math.min(drop, h.rooms[r] ?? 0);
      if (d > 0) {
        h.rooms[r] = (h.rooms[r] ?? 0) - d;
        drop -= d;
      }
    }
  }
  total = totalRooms(h);
  v.assets.rooms = total;
}

const instHash = (v: GState, key: string): number => hash32(v.since, key.length * 131 + key.charCodeAt(key.length - 1));

export function hotelDay(s: MallState, v: GState, key: string, c: GCtx, base: GDay): GDay {
  const h = hotelOf(v);
  if (!h) return base; // 舊飯店沒有深度狀態：照舊走 spec.day
  reconcileRooms(v, h);
  const day = c.day;
  const rooms = totalRooms(h);
  const seed = hash32(hash32(s.seed ^ 0x4801, day), instHash(v, key));
  const stream = (n: number): Rng => createRng(hash32(seed, n));
  const ctxToday = demandCtx(day);
  const costs: Record<string, number> = {};
  const addCost = (k: string, n: number): void => {
    costs[k] = (costs[k] ?? 0) + n;
  };

  h.pipe.sort(cmpEntry);

  // 1. 抵達日：取消
  const rngC = stream(1);
  let cancelled = 0;
  let feeRev = 0;
  let arrivals = 0;
  for (const e of h.pipe) {
    if (e.a !== day) continue;
    const p = cancelRate(h, e.s, e.c, ctxToday);
    let kc = 0;
    for (let i = 0; i < e.k; i++) if (rngC.next() < p) kc++;
    arrivals += e.k;
    if (kc === 0) continue;
    const dep = (e.d / e.k) * kc;
    const retain = dep * TUNE.RETAIN[h.policy.cancel];
    feeRev += retain;
    pay(s, v, dep); // 預約金離開口袋：退款部分還給客人，留成部分變成營收（營收由框架入帳）
    h.escrow -= dep;
    e.k -= kc;
    e.d -= dep;
    cancelled += kc;
    h.stat.cancels += kc;
  }
  h.pipe = h.pipe.filter((e) => e.k > 0);

  // 2. 翻房：抵達的比空房多，多出來的轉介他館
  let walked = 0;
  let walkCost = 0;
  const walkPenalty: { w: number } = { w: 0 };
  for (const r of ROOM_IDS) {
    const cap = h.rooms[r] ?? 0;
    const cont = h.pipe.filter((e) => e.r === r && e.a < day && e.a + e.n > day).reduce((a, e) => a + e.k, 0);
    const arr = h.pipe.filter((e) => e.r === r && e.a === day);
    let over = arr.reduce((a, e) => a + e.k, 0) - Math.max(0, cap - cont);
    for (let i = arr.length - 1; i >= 0 && over > 0; i--) {
      const e = arr[i]!;
      const w = Math.min(e.k, over);
      const dep = (e.d / e.k) * w;
      pay(s, v, dep);
      h.escrow -= dep;
      e.d -= dep;
      e.k -= w;
      over -= w;
      walked += w;
      walkCost += TUNE.WALK_COST * e.p * w;
      walkPenalty.w += w;
    }
  }
  h.pipe = h.pipe.filter((e) => e.k > 0);
  h.stat.walks += walked;
  addCost("walk", walkCost);

  // 3. 住客：今晚在住的每一筆
  const inHouse = h.pipe.filter((e) => e.a <= day && e.a + e.n > day);
  const soldRooms = inHouse.reduce((a, e) => a + e.k, 0);
  const load = rooms > 0 ? soldRooms / rooms : 0;
  const rngS = stream(2);
  let roomRev = 0;
  let mealRev = 0;
  let bizNights = 0;
  const reviews: { w: number; r: number }[] = [];
  const shift = SHIFTS[h.shift];
  const cover = shift.cap / (0.4 + 0.6 * Math.max(0.2, load));
  const service = 100 * Math.pow(Math.min(1, cover), 0.7) * 0.88 * (h.manager ? 0.97 : 1);
  const clean = 0.5 * h.cond + 40 * Math.min(1, cover);
  for (const e of inHouse) {
    const seg = SEGMENTS[e.s];
    const room = ROOM_TYPES[e.r];
    const meal = MEALS[e.m];
    const guests = e.k * seg.guests;
    roomRev += e.p * e.k;
    mealRev += guests * meal.price;
    addCost("food", guests * meal.price * meal.foodRate);
    addCost("kitchen", guests * meal.labor);
    addCost("commission", e.p * e.k * CHANNELS[e.c].fee);
    if (e.s === "biz") bizNights += e.k;
    if (e.a === day) {
      // 抵達日：預約金轉為營收的一部分（現金早收了，營收由框架入帳，這裡沖回去）
      pay(s, v, e.d);
      h.escrow -= e.d;
      e.d = 0;
      // 住客滿意度（逐預約）
      const ref = refPrice(h.site, e.r, day);
      const comp = [
        clamp(40 + 12 * room.q + 0.2 * (h.cond - 70), 0, 100),
        clamp(service, 0, 100),
        clamp(meal.score - (h.shift === "slim" && meal.tier >= 3 ? 10 : 0), 0, 100),
        55,
        clamp(clean, 0, 100),
        clamp(60 + 40 * (1 - e.p / CHANNELS[e.c].disc / ref), 0, 100),
      ];
      let sat = 0;
      for (let i = 0; i < 6; i++) sat += seg.w[i]! * comp[i]!;
      sat = clamp(sat + rngS.gauss() * 6, 0, 100);
      reviews.push({ w: e.k * TUNE.REVIEW_RATE, r: 1 + 4 * Math.pow(sat / 100, 1.4) });
    }
  }
  if (walkPenalty.w > 0) reviews.push({ w: walkPenalty.w * 0.5, r: 1.3 });
  h.stat.nights += soldRooms;
  h.stat.roomRev += roomRev;
  h.stat.mealRev += mealRev;
  // 評價：近 90 天加權（半衰期 45 天）
  const nDecay = h.rep.n * TUNE.RATING_DECAY;
  const wNew = reviews.reduce((a, x) => a + x.w, 0);
  if (wNew > 0 || nDecay !== h.rep.n) {
    const sum = h.rep.rating * nDecay + reviews.reduce((a, x) => a + x.w * x.r, 0);
    h.rep.n = Math.min(400, nDecay + wNew);
    h.rep.rating = clamp(sum / Math.max(1e-6, nDecay + wNew), 1, 5);
  }
  h.pipe = h.pipe.filter((e) => e.a + e.n > day + 1);

  // 4. 新預約：未來 1–21 天抵達
  bookNew(s, v, h, day, stream(3));

  // 5. 維護與成本
  let maint = 0;
  const wear = TUNE.COND_DECAY * (0.5 + load);
  if (h.maintain === "prevent") {
    maint += TUNE.PREVENT_ROOM * rooms;
    h.cond = Math.min(95, h.cond + TUNE.COND_PREVENT - wear);
  } else {
    h.cond = Math.max(0, h.cond - wear);
    if (h.cond < 40) {
      maint += TUNE.EMERGENCY_ROOM * rooms;
      h.cond = Math.min(100, h.cond + 40);
    }
  }
  addCost("maintain", maint);
  addCost("fixed", fixedCostDay(h));
  addCost("variable", (TUNE.VAR_NIGHT + TUNE.UTIL_NIGHT) * soldRooms);
  if (h.rate.mode === "demand" && !h.manager) addCost("rms", TUNE.RMS_DAY);
  const revenue = roomRev + mealRev + feeRev;
  if (h.manager) addCost("manager", revenue * TUNE.MANAGER_FEE);
  let cost = 0;
  for (const k of Object.keys(costs)) cost += costs[k]!;

  const adr = soldRooms > 0 ? roomRev / soldRooms : 0;
  const gop = revenue - cost;
  h.today = {
    day,
    occ: rooms > 0 ? soldRooms / rooms : 0,
    adr: Math.round(adr),
    revpar: rooms > 0 ? Math.round(roomRev / rooms) : 0,
    trevpar: rooms > 0 ? Math.round(revenue / rooms) : 0,
    rooms,
    sold: soldRooms,
    arrivals,
    cancelled,
    walked,
    roomRev: Math.round(roomRev),
    mealRev: Math.round(mealRev),
    feeRev: Math.round(feeRev),
    costs: Object.fromEntries(Object.entries(costs).map(([k, n]) => [k, Math.round(n)])),
    rating: Math.round(h.rep.rating * 100) / 100,
    gop: Math.round(gop),
  };
  h.stat.revenue += revenue;
  return {
    day,
    revenue: Math.round(revenue),
    cost: Math.round(cost),
    m: {
      soldBiz: bizNights,
      soldResort: soldRooms - bizNights,
      occ: rooms > 0 ? Math.min(1, soldRooms / rooms) : 0,
      travel: Math.round(leisureSeason(h.site, day) * 100) / 100,
      adr: Math.round(adr),
      revpar: h.today.revpar,
      trevpar: h.today.trevpar,
      cancel: arrivals > 0 ? cancelled / arrivals : 0,
      walked,
      rating: h.today.rating,
      rooms,
    },
  };
}

/** 新預約：對未來 21 天的每個抵達日、每個客群、每個房型抽預約數，檢查容量與價格，收預約金 */
function bookNew(s: MallState, v: GState, h: HotelDeep, day: number, rng: Rng): void {
  const rooms = totalRooms(h);
  if (rooms === 0) return;
  const span = TUNE.LEAD_MAX + 6;
  const booked = bookedByDay(h, day + 1, span);
  const ob = h.policy.overbook;
  const capOf = (r: RoomId): number => (h.rooms[r] ?? 0) + Math.round(((h.rooms[r] ?? 0) * ob) / 100);
  const mode = h.manager ? "season" : h.rate.mode;
  const index = new Map<string, PipeEntry>(h.pipe.map((e) => [entryKey(e), e]));
  for (let L = 1; L <= TUNE.LEAD_MAX; L++) {
    const a = day + L;
    const ctx = demandCtx(a);
    const totalBooked = Object.values(booked[L - 1]!).reduce((x, y) => x + y, 0);
    const pace = mode === "demand" ? pacing(totalBooked / rooms, L) : 1;
    for (const sid of SEG_IDS) {
      const seg = SEGMENTS[sid];
      const [lo, hi] = [Math.max(1, seg.lead[0]), Math.min(TUNE.LEAD_MAX, seg.lead[1])];
      if (L < lo || L > hi) continue;
      const lam0 = (segDemand(h, sid, a, ctx) / (hi - lo + 1)) / ((seg.nights[0] + seg.nights[1]) / 2) / ((seg.party[0] + seg.party[1]) / 2);
      const cw = channelWeights(h, sid);
      const cwTot = Object.values(cw).reduce((x, y) => x + y, 0);
      const rw = roomWeights(sid, h.rooms);
      for (const r of ROOM_IDS) {
        const wr = rw[r];
        if (!wr) continue;
        const price = ratePrice(h, r, a, pace);
        const fit = priceFit(price / refPrice(h.site, r, a), seg.sens);
        const meal = h.plans[r] ?? "none";
        const lam = lam0 * wr * fit * mealFit(sid, meal);
        const n = rng.poisson(lam);
        for (let i = 0; i < n; i++) {
          const k = seg.party[0] === seg.party[1] ? seg.party[0] : rng.int(seg.party[0], seg.party[1]);
          const nights = seg.nights[0] === seg.nights[1] ? seg.nights[0] : rng.int(seg.nights[0], seg.nights[1]);
          const chIdx = cwTot > 0 ? rng.weighted(Object.values(cw)) : 0;
          const ch = (Object.keys(cw) as (keyof typeof cw)[])[Math.max(0, chIdx)]!;
          let free = capOf(r);
          for (let d = 0; d < nights; d++) free = Math.min(free, capOf(r) - (booked[L - 1 + d]?.[r] ?? 0));
          const take = Math.min(k, free);
          if (take < 1) continue;
          const p = Math.round((price * CHANNELS[ch].disc) / 100) * 100;
          const dep = Math.round(TUNE.DEPOSIT * p * take * nights);
          const e: PipeEntry = { a, s: sid as SegId, r, c: ch, n: nights, k: take, p, m: meal, d: dep };
          const key = entryKey(e);
          const hit = index.get(key);
          if (!hit && h.pipe.length >= TUNE.PIPE_MAX) continue;
          if (hit) {
            hit.k += take;
            hit.d += dep;
          } else {
            h.pipe.push(e);
            index.set(key, e);
          }
          for (let d = 0; d < nights; d++) if (booked[L - 1 + d]) booked[L - 1 + d]![r] += take;
          h.escrow += dep;
          credit(s, v, dep);
          h.stat.bookings += take;
        }
      }
    }
  }
}

