// 飯店的每日模擬（第一期：預約管線與收益管理）。設計見 docs/venture-hotel.md §2-D。
// 決定性：亂數只用 (seed, 實例, 日) 的雜湊，依階段分流（取消、滿意度、需求各自一條，改一段不影響別段）。
// 錢：預約金進事業現金並記 escrow 負債；入住或取消時轉成營收（營收由框架統一入帳，所以這裡要把已收的預約金沖回去）。
import { HOTEL_LINK, OTA_AR_DAYS, HOTEL_REVIEW } from "../../../../shared/src/game/deep/hotelLinks";
import { hasHotelTech, staffTechMult, utilTechMult } from "../../../../shared/src/game/deep/hotelTech";
import { SYN, vScale, ventureRevMult, hotelPref, pkgBoost, type GCtx, type GDay, type GState, type MallState } from "@coidle/shared";
import { payRail } from "../synergy";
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
import {
  BATHS,
  DEFAULT_BATH_OPS,
  DEFAULT_KITCHEN,
  FIRE_EVERY,
  SOURCING,
  SPRINGS,
  STYLES,
  defaultStaff,
  lvEff,
  staffNeed,
  themeBonus,
  type RoleId,
} from "../../../../shared/src/game/deep/hotelSpa";
import { analysisDue, bathCapHr, circFraction, complianceOf, spaScoreFor, wetBaths } from "../../../../shared/src/game/deep/hotelSpaRules";
import { stepGeo } from "./hotelGeoSim";
import { ensureP3, stepGrowth, type DayMetrics } from "./hotelGrowthSim";
import { gradeExpect } from "../../../../shared/src/game/deep/hotelGrowth";
import { applyHotelOption, eventDef, newEvent, rollEvent } from "./hotelEventSim";
import { createRng, hash32, type Rng } from "../rng";
import { credit, pay, walletOf } from "../wallet";
import { addLog } from "../state";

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
  ensureP2(h, rooms, day);
  ensureP3(h, day);
  if (h.ev && h.ev.deadline <= day) applyHotelOption(s, v, h, eventDef(h.ev.id)?.defaultOption ?? "", day, seed, true);
  const wellRev = stepGeo(s, v, h, day, seed, h.lic?.compliance ?? 90);
  const shutNow = (h.shut ?? 0) > day;
  const syn = c.hotelSyn ?? {};
  h.syn = syn;
  // OTA 應收款到期入帳
  for (const x of h.ar ?? []) if (x.due <= day) credit(s, v, x.amount);
  h.ar = (h.ar ?? []).filter((x) => x.due > day);
  // 買好評被查到
  if ((h.fakeUntil ?? 0) > day && (hash32(seed, 0xfa4e) % 10_000) / 10_000 < HOTEL_REVIEW.fakeCatchPerDay) {
    delete h.fakeUntil;
    h.rep.rating = Math.max(1, h.rep.rating - HOTEL_REVIEW.fakePenalty);
    addLog(s, "info", "♨️ 旅館：買好評被查到（ステマ規制），評價大跌。");
  }
  if (h.techUntil && h.techUntil.at <= day) {
    (h.tech ??= []).push(h.techUntil.id);
    delete h.techUntil;
  }
  for (const r of Object.keys(h.staff ?? {}) as RoleId[]) {
    const st = h.staff![r]!;
    if (st.train && st.train.until <= day) {
      st.lv = Math.min(5, st.lv + 1);
      (st.done ??= []).push(st.train.course);
      delete st.train;
    }
  }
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
    const p = shutNow ? 1 : cancelRate(h, e.s, e.c, ctxToday, day);
    let kc = 0;
    for (let i = 0; i < e.k; i++) if (rngC.next() < p) kc++;
    arrivals += e.k;
    if (kc === 0) continue;
    const dep = (e.d / e.k) * kc;
    const retain = shutNow ? 0 : dep * TUNE.RETAIN[h.policy.cancel];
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
  const inHouse = shutNow ? [] : h.pipe.filter((e) => e.a <= day && e.a + e.n > day);
  const soldRooms = inHouse.reduce((a, e) => a + e.k, 0);
  const load = rooms > 0 ? soldRooms / rooms : 0;
  const rngS = stream(2);
  let roomRev = 0;
  let leisureRev = 0;
  let mealRev = 0;
  let bizNights = 0;
  let otaDue = 0;
  const reviews: { w: number; r: number }[] = [];
  const shift = SHIFTS[h.shift];
  let mealGuests = 0;
  let fancyGuests = 0;
  let dinnerRooms = 0;
  for (const e of inHouse) {
    const g = e.k * SEGMENTS[e.s].guests;
    const tier = MEALS[e.m].tier;
    if (tier >= 1) mealGuests += g;
    if (tier >= 3) fancyGuests += g;
    if (tier >= 2) dinnerRooms += e.k;
  }
  const need = staffNeed({ rooms, soldRooms, dinnerRooms, mealGuests, fancyGuests, wetBaths: wetBaths(h) });
  need.front *= staffTechMult(h, "front");
  need.house *= staffTechMult(h, "house");
  const staff = h.staff!;
  if (h.manager) {
    // 委任支配人會依需求自動補人（不會自己裁員）
    for (const r of Object.keys(need) as RoleId[]) {
      if (r === "sales" || need[r] <= 0) continue;
      const st = (staff[r] ??= { n: 0, lv: 1 });
      st.n = Math.max(st.n, Math.ceil((need[r] * 0.8 * 2) / (lvEff(st.lv) * shift.cap)) / 2);
    }
  }
  const coverOf = (r: RoleId): number => {
    const nd = need[r];
    if (nd <= 0) return 1;
    const st = staff[r];
    if (!st || st.n <= 0) return 0;
    const training = st.train && st.train.until > day ? 1 : 0;
    return clamp(((st.n - training) * lvEff(st.lv) * shift.cap) / nd, 0, 1);
  };
  const cv = { front: coverOf("front"), house: coverOf("house"), nakai: coverOf("nakai"), cook: coverOf("cook"), yumori: coverOf("yumori"), repair: coverOf("repair") };
  const svcCover = (cv.front + cv.house + (need.nakai > 0 ? cv.nakai : 1)) / 3;
  const service = 100 * Math.pow(svcCover, 0.7) * 0.88 * (h.manager ? 0.97 : 1);
  const clean = 0.5 * h.cond + 40 * cv.house;
  const kit = h.kitchen ?? DEFAULT_KITCHEN;
  const style = STYLES[kit.style];
  const styleScore = !style.sites || style.sites.includes(h.site) ? style.score : 0;
  const chefLv = h.staff?.cook?.lv ?? 1;
  const mealPen = (h.mealPen?.until ?? 0) > day ? h.mealPen!.pts : 0;
  const foodMult = style.cost * SOURCING[kit.sourcing].cost;
  // 溫泉：浴場負載與日歸り入浴
  const ops = h.bathOps ?? DEFAULT_BATH_OPS;
  const capHr = bathCapHr(h);
  const bathsOpen = (h.closeBath ?? 0) <= day && !shutNow;
  let dayVisitRev = 0;
  let privRev = 0;
  let dayVisitors = 0;
  const guestsTotal = inHouse.reduce((a, e) => a + e.k * SEGMENTS[e.s].guests, 0);
  if (bathsOpen && (h.baths?.main_bath || h.baths?.open_bath) && ops.dayVisit) {
    const spare = Math.max(0, capHr * 3 - guestsTotal * 0.6);
    const season = 1 + 0.3 * (leisureSeason(h.site, day) - 1);
    const fitP = priceFit(ops.dayPrice / vScale(1200), 1);
    dayVisitors = Math.min(spare, 18 * season * fitP * (0.6 + (h.spaScore ?? 40) / 100) * (ctxToday.off ? 1.4 : 0.8) * (ctxToday.storm ? 0.3 : 1));
    dayVisitRev = dayVisitors * ops.dayPrice;
  }
  if (bathsOpen && h.baths?.private_bath) {
    const slots = h.baths.private_bath * 5;
    privRev = slots * clamp(0.2 + 0.8 * load, 0, 1) * ops.privatePrice * Math.min(1, guestsTotal / Math.max(1, rooms * 1.5) + 0.2);
  }
  const peakLoad = capHr > 0 ? (guestsTotal * 0.8 + dayVisitors * 0.3) / (capHr * 4) : 0;
  for (const e of inHouse) {
    const seg = SEGMENTS[e.s];
    const room = ROOM_TYPES[e.r];
    const meal = MEALS[e.m];
    const guests = e.k * seg.guests;
    roomRev += e.p * e.k;
    if (e.c === "ota") otaDue += e.p * e.k * (1 - TUNE.DEPOSIT);
    if (e.s !== "biz") leisureRev += e.p * e.k;
    mealRev += guests * meal.price;
    addCost("food", guests * meal.price * meal.foodRate * foodMult * (hasHotelTech(h, "haccp") ? 0.97 : 1) * (syn.cold ? HOTEL_LINK.coldFood : 1));
    if (!h.staff) addCost("kitchen", guests * meal.labor);
    addCost("commission", e.p * e.k * CHANNELS[e.c].fee * (e.c === "ota" && hasHotelTech(h, "web") ? 0.9 : 1));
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
        clamp(meal.tier === 0 ? 40 : meal.score + styleScore + SOURCING[kit.sourcing].score + themeBonus(kit.theme, e.s, day) + (chefLv - 1) * 3 - (1 - cv.cook) * 30 - mealPen - (h.shift === "slim" && meal.tier >= 3 ? 10 : 0), 0, 100),
        bathsOpen ? spaScoreFor(h, e.s, peakLoad, day) : 20,
        clamp(clean, 0, 100),
        clamp(60 + 40 * (1 - e.p / CHANNELS[e.c].disc / ref), 0, 100),
      ];
      if (hasHotelTech(h, "roomiot")) comp[0] = clamp(comp[0]! + 4, 0, 100);
      if (hasHotelTech(h, "iot") && bathsOpen) comp[3] = clamp(comp[3]! + 4, 0, 100);
      let sat = (e.s === "inbound" && hasHotelTech(h, "multi") ? 5 : 0) + ((e.s === "senior" || e.s === "family") && hasHotelTech(h, "barrier") ? 4 : 0);
      for (let i = 0; i < 6; i++) sat += seg.w[i]! * comp[i]!;
      sat = clamp(sat + rngS.gauss() * 6 - gradeExpect(h), 0, 100);
      reviews.push({ w: e.k * TUNE.REVIEW_RATE, r: 1 + 4 * Math.pow(sat / 100, 1.4) });
    }
  }
  // 差評累積（等玩家回覆；放著慢慢被洗掉）
  h.bad = Math.min(30, (h.bad ?? 0) * 0.9 + reviews.filter((x) => x.r < 3).reduce((a, x) => a + x.w, 0) / TUNE.REVIEW_RATE);
  if (walkPenalty.w > 0) reviews.push({ w: walkPenalty.w * 0.5, r: 1.3 });
  h.stat.nights += soldRooms;
  h.stat.roomRev += roomRev;
  // 旅客套票：同縣私鐵車站讓休閒客需求變多（bookNew），代價是把休閒客房費的一小部分分給鐵路
  const pkgPref = hotelPref(h.site);
  const pkgStations = h.pkg && pkgPref ? c.railStations?.[pkgPref] ?? 0 : 0;
  if (pkgStations > 0 && leisureRev > 0) {
    const paid = payRail(s, "pkg", leisureRev * SYN.pkgFeeRate, pkgPref);
    if (paid > 0) {
      addCost("pkg", paid);
      h.pkgPaid = (h.pkgPaid ?? 0) + paid;
    }
  }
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
  bookNew(s, v, h, day, stream(3), pkgBoost(pkgStations) * (hasHotelTech(h, "app") ? 1.03 : 1) * (syn.ads ? HOTEL_LINK.adsDemand : 1), 1 + ((pkgPref && c.hotelEstate?.[pkgPref]?.lift) || 0), h.rate.mode === "demand" && !h.manager && (h.staff?.sales?.n ?? 0) === 0 && !hasHotelTech(h, "rms"), syn.travel ? HOTEL_LINK.travelGroup : 1);

  // 4b. 水質、源泉磨耗、合規、溫泉魅力（明天的需求用）
  const circ = circFraction(h);
  const decay = 0.6 + 1.5 * circ + (wetBaths(h) > 0 ? 0.3 * load : 0);
  h.water = clamp((h.water ?? 90) - (wetBaths(h) > 0 ? decay : 0) + (wetBaths(h) > 0 ? 3 * cv.yumori : 3), 0, 95);
  for (const sp of h.springs ?? []) sp.wear = Math.min(100, sp.wear + 0.03 * SPRINGS[sp.kind].wear);
  h.lic!.compliance = complianceOf(h, h.lic!, day, cv.cook);
  h.spaScore = bathsOpen ? spaScoreFor(h, null, peakLoad, day) : 20;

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
  addCost("variable", (TUNE.VAR_NIGHT2 + TUNE.UTIL_NIGHT * utilTechMult(h) * (syn.power ? HOTEL_LINK.powerUtil : 1)) * soldRooms);
  if (h.rate.mode === "demand" && !h.manager) addCost("rms", TUNE.RMS_DAY * (hasHotelTech(h, "rms") ? 0.5 : 1));
  const revenue = roomRev + mealRev + feeRev + dayVisitRev + privRev + wellRev;
  h.stat.revenue += 0;
  if (h.manager) addCost("manager", revenue * TUNE.MANAGER_FEE);
  let cost = 0;
  for (const k of Object.keys(costs)) cost += costs[k]!;
  let evToday = false;
  // 事件：今天有沒有新事件（用今天的成本當費用基準）
  if (!h.ev) {
    const id = rollEvent(h, seed, { day, dayCost: cost, cookCover: cv.cook, mealsServed: mealGuests > 0, water: h.water ?? 90, cond: h.cond, hasSprings: (h.springs?.length ?? 0) > 0, compliance: h.lic!.compliance, storm: ctxToday.storm, rating: h.rep.rating });
    if (id) {
      h.ev = newEvent(id, day);
      evToday = true;
    }
  }
  h.today2 = { wellRev: Math.round(wellRev), dayVisit: Math.round(dayVisitRev), priv: Math.round(privRev), spaScore: Math.round(h.spaScore ?? 0), water: Math.round(h.water ?? 0), compliance: Math.round(h.lic!.compliance), staffCost: Math.round(costs.fixed ?? 0), cover: Object.fromEntries(Object.entries(cv).map(([k, x]) => [k, Math.round(x * 100) / 100])) };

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
  const sr = Math.max(1, soldRooms);
  const revW = reviews.reduce((a, x) => a + x.w, 0);
  const dm: DayMetrics = {
    occ: h.today.occ,
    adr: h.today.adr,
    roomRev,
    mealRev,
    spaRev: dayVisitRev + privRev,
    wellRev,
    revenue,
    cost,
    arrivals,
    cancelled,
    sold: soldRooms,
    rooms,
    mealShare: inHouse.filter((e) => MEALS[e.m].tier >= 1).reduce((a, e) => a + e.k, 0) / sr,
    fancyShare: inHouse.filter((e) => MEALS[e.m].tier >= 2).reduce((a, e) => a + e.k, 0) / sr,
    directShare: inHouse.filter((e) => e.c === "direct").reduce((a, e) => a + e.k, 0) / sr,
    minReview: reviews.length ? Math.min(...reviews.map((x) => x.r)) : 5,
    avgReview: revW > 0 ? reviews.reduce((a, x) => a + x.w * x.r, 0) / revW : 0,
    coverMin: Math.min(...(Object.keys(need) as RoleId[]).filter((r) => need[r] > 0).map((r) => cv[r as keyof typeof cv] ?? 1), 1),
    dayVisitors,
    segs: [...new Set(inHouse.map((e) => e.s))],
    newEvent: evToday,
  };
  stepGrowth(s, v, h, day, seed, dm);
  // 部門損益累到本月報表
  if (h.acc) {
    const cst = (k: string): number => costs[k] ?? 0;
    const dRooms = roomRev + feeRev - cst("commission") - cst("variable") - cst("walk");
    const dMeal = mealRev - cst("food") - cst("kitchen");
    const dSpa = dayVisitRev + privRev + wellRev;
    const d = (h.acc.dept ??= { rooms: 0, meal: 0, spa: 0, other: 0 });
    d.rooms += dRooms;
    d.meal += dMeal;
    d.spa += dSpa;
    d.other += dRooms + dMeal + dSpa - (revenue - cost);
  }
  // OTA 房費 7 天後才收到：框架照常入帳整天營收，這裡先扣回
  const hold = Math.min(Math.round(otaDue * ventureRevMult("hotel")), Math.max(0, Math.floor(walletOf(s, v) - h.escrow)));
  if (hold > 0) {
    pay(s, v, hold);
    h.ar.push({ due: day + OTA_AR_DAYS, amount: hold });
  }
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
function bookNew(s: MallState, v: GState, h: HotelDeep, day: number, rng: Rng, boost: number, bizBoost: number, noSales = false, groupBoost = 1): void {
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
    if (a < (h.shut ?? 0)) continue; // 停業期間不接新預約
    const ctx = demandCtx(a);
    const totalBooked = Object.values(booked[L - 1]!).reduce((x, y) => x + y, 0);
    // 需求調價沒有營業職員時會誤判（±5%，依日雜湊）
    const noise = noSales ? 1 + (((hash32(day * 31 + L, 0x5a) % 1000) / 1000) - 0.5) * 0.1 : 1;
    const pace = mode === "demand" ? pacing(totalBooked / rooms, L) * noise : 1;
    for (const sid of SEG_IDS) {
      const seg = SEGMENTS[sid];
      const [lo, hi] = [Math.max(1, seg.lead[0]), Math.min(TUNE.LEAD_MAX, seg.lead[1])];
      if (L < lo || L > hi) continue;
      const lam0 = (sid === "biz" ? bizBoost : boost) * (sid === "group" ? groupBoost : 1) * (segDemand(h, sid, a, ctx) / (hi - lo + 1)) / ((seg.nights[0] + seg.nights[1]) / 2) / ((seg.party[0] + seg.party[1]) / 2);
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


/** 第二期的欄位全是可選：第一次每日結算時補預設（不遷移）。員工依現有客房與餐方案自動配好，之後玩家自己調 */
export function ensureP2(h: HotelDeep, rooms: number, day: number): void {
  h.springs ??= [];
  h.baths ??= {};
  h.bathOps ??= { ...DEFAULT_BATH_OPS };
  h.kitchen ??= { ...DEFAULT_KITCHEN };
  h.water ??= 90;
  h.lic ??= { analysis: analysisDue(day), fire: day, compliance: 90 };
  h.inspectAt ??= day + 90;
  h.staff ??= defaultStaff(rooms, false, Object.values(h.plans).some((m) => m && m !== "none"), Object.values(h.plans).some((m) => m && m !== "none" && m !== "bkfst"));
}
void FIRE_EVERY;
void BATHS;
