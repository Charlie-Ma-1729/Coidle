// 飯店第三期的每日結算：旅館格審查、企劃到期、常客、每日／每週目標、成就、月財報與季 RGI。
// 全部是決定性的（只用日期與當日數字），不抽亂數。目標點數不是現金。
import type { GState, MallState } from "@coidle/shared";
import { SEG_IDS, type HotelDeep, type MonthRep, type SegId } from "../../../../shared/src/game/deep/hotelData";
import { compsetDay } from "../../../../shared/src/game/deep/hotelCompset";
import {
  ACH_BY_ID,
  ACHIEVEMENTS,
  CAMP_BY_ID,
  DAILY_CAP,
  GOALS_DAILY,
  GOALS_WEEKLY,
  gradeOf,
  dailyGoalIds,
  monthIndex,
  regsCap,
} from "../../../../shared/src/game/deep/hotelGrowth";
import { labelHonest } from "../../../../shared/src/game/deep/hotelSpaRules";
import { calendarDay } from "../../../../shared/src/game/calendar";
import { credit } from "../wallet";
import { addLog } from "../state";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;

/** 當天結算出來的數字（goals／成就／月報用） */
export interface DayMetrics {
  occ: number;
  adr: number;
  roomRev: number;
  mealRev: number;
  spaRev: number;
  wellRev: number;
  revenue: number;
  cost: number;
  arrivals: number;
  cancelled: number;
  sold: number;
  rooms: number;
  mealShare: number;
  fancyShare: number;
  directShare: number;
  minReview: number;
  avgReview: number;
  coverMin: number;
  dayVisitors: number;
  segs: SegId[];
  newEvent: boolean;
}

export function ensureP3(h: HotelDeep, day: number): void {
  h.born ??= day;
  h.lastInc ??= day;
  h.cnt ??= {};
  h.ach ??= [];
  h.points ??= 0;
  h.months ??= [];
  h.camp ??= [];
  h.campDone ??= [];
  h.regs ??= 0;
  h.rgiQ ??= [];
}

/** 重大事故：停業、重罰、浴場長期停用 */
export const markIncident = (h: HotelDeep, day: number): void => {
  h.lastInc = day;
};

const emptyMonth = (m: number): MonthRep => ({ m, days: 0, rev: 0, cost: 0, roomRev: 0, mealRev: 0, spaRev: 0, wellRev: 0, sold: 0, avail: 0, cpar: 0 });

export function stepGrowth(s: MallState, v: GState, h: HotelDeep, day: number, seed: number, m: DayMetrics): void {
  ensureP3(h, day);
  const comp = compsetDay(h.site, day);
  const cal = calendarDay(day);
  const unlock = (id: string): void => {
    if (h.ach!.includes(id)) return;
    h.ach!.push(id);
    addLog(s, "info", `🏅 飯店成就「${ACH_BY_ID[id]?.name ?? id}」達成！`);
  };

  // 1. 升格審查
  if (h.up) {
    const start = h.up.at - 7;
    if ((h.lastInc ?? 0) >= start) {
      const refund = Math.round(h.up.cost * 0.5);
      if (refund > 0) {
        credit(s, v, refund);
        v.profit += refund;
        s.today.fixed = Math.max(0, s.today.fixed - refund);
      }
      addLog(s, "warn", `🏨 飯店升格審查期間發生重大事故，審查未通過，退還一半費用 ${money(refund)}。`);
      delete h.up;
    } else if (day >= h.up.at) {
      h.grade = h.up.to;
      addLog(s, "info", `🏨 飯店升格審查通過，晉升為第 ${h.up.to} 格！`);
      delete h.up;
    }
  }
  // 2. 企劃與臨時變動到期
  for (const c of h.camp!) if (c.until <= day && !h.campDone!.includes(c.id)) h.campDone!.push(c.id);
  h.camp = h.camp!.filter((c) => c.until > day);
  if (h.mod && h.mod.until <= day) delete h.mod;

  // 3. 常客：滿意的住客慢慢變熟客，口碑差會流失
  const cap = regsCap(h);
  let regs = h.regs! * 0.999;
  if (m.sold > 0 && m.avgReview >= 4.1) regs += 0.012 * m.sold * (m.avgReview - 3.9);
  else if (m.sold > 0 && m.avgReview < 3.4) regs -= 0.02 * m.sold;
  h.regs = Math.min(cap, Math.max(0, regs));

  // 4. 水質連續合格、本月出現過的客群、かけ流し天數
  h.waterStreak = (h.water ?? 0) >= 85 ? (h.waterStreak ?? 0) + 1 : 0;
  const mi = monthIndex(day);
  if (!h.segMonth || h.segMonth.m !== mi) h.segMonth = { m: mi, segs: [] };
  for (const sg of m.segs) if (!h.segMonth.segs.includes(sg)) h.segMonth.segs.push(sg);
  if (h.labelFlow && labelHonest(h)) h.cnt!.flowDays = (h.cnt!.flowDays ?? 0) + 1;
  else if (h.labelFlow) h.cnt!.flowDays = 0;

  // 5. 每日目標
  const salt = seed & 0xffff;
  if (!h.goals || h.goals.day !== day) h.goals = { day, ids: dailyGoalIds(day, salt), done: [], got: 0 };
  const g = h.goals;
  const target = 6000 + 1800 * gradeOf(h);
  const revpar = m.rooms > 0 ? m.roomRev / m.rooms : 0;
  const prevAdr = h.prevAdr ?? 0;
  const hit: Record<string, boolean> = {
    occ80: m.occ >= 0.8,
    adrUp: prevAdr > 0 && m.adr >= prevAdr * 1.03,
    meal60: m.mealShare >= 0.6,
    noBad: m.sold === 0 ? false : m.minReview >= 2,
    water: (h.water ?? 0) >= 85,
    revpar: revpar >= target,
    lowCancel: m.arrivals > 0 && m.cancelled / m.arrivals <= 0.05,
    fancy: m.fancyShare >= 0.3,
    direct40: m.directShare >= 0.4,
    cover: m.coverMin >= 0.85,
    gop: m.revenue - m.cost > 0,
    dayvisit: m.dayVisitors >= 15,
  };
  for (const id of g.ids) {
    if (!hit[id] || g.done.includes(id)) continue;
    g.done.push(id);
    const pts = Math.min(GOALS_DAILY.find((x) => x.id === id)!.pts, DAILY_CAP - g.got);
    if (pts > 0) {
      g.got += pts;
      h.points = (h.points ?? 0) + pts;
    }
  }
  h.prevAdr = m.adr;
  const prevGoals = { ids: g.ids, done: g.done };

  // 6. 週累計與每週目標
  const wk = (h.wk ??= { start: day, occ: [], roomRev: 0, avail: 0, cpar: 0, days: 0, gop: 0, rev: 0, cancels: 0, arrivals: 0, ev: 0, run: 0, best: 0, rate: 0 });
  wk.occ.push(m.occ);
  wk.roomRev += m.roomRev;
  wk.avail += m.rooms;
  wk.cpar += comp.revpar * m.rooms;
  wk.days++;
  wk.gop += m.revenue - m.cost;
  wk.rev += m.revenue;
  wk.cancels += m.cancelled;
  wk.arrivals += m.arrivals;
  wk.ev += m.newEvent ? 1 : 0;
  wk.rate += h.rep.rating;
  if (cal.offDay && m.occ >= 0.9) wk.best = Math.max(wk.best, ++wk.run);
  else if (cal.offDay) wk.run = 0;
  if (wk.days >= 7) {
    const rgi = wk.cpar > 0 ? (wk.roomRev / wk.cpar) * 100 : 0;
    const w: Record<string, boolean> = {
      rgi105: rgi >= 105,
      rate42: wk.rate / wk.days >= 4.2,
      weekend: wk.best >= 2,
      cancel8: wk.arrivals > 0 && wk.cancels / wk.arrivals < 0.08,
      gop20: wk.rev > 0 && wk.gop / wk.rev >= 0.2,
      noEvent: wk.ev === 0,
    };
    const done = GOALS_WEEKLY.filter((x) => w[x.id]).map((x) => x.id);
    const pts = GOALS_WEEKLY.filter((x) => w[x.id]).reduce((a, x) => a + x.pts, 0);
    h.points = (h.points ?? 0) + pts;
    h.wk = { start: day + 1, occ: [], roomRev: 0, avail: 0, cpar: 0, days: 0, gop: 0, rev: 0, cancels: 0, arrivals: 0, ev: 0, run: 0, best: 0, rate: 0, last: { done, pts } };
  }

  // 7. 月財報
  const acc = (h.acc ??= emptyMonth(mi));
  if (acc.m !== mi) {
    h.months!.push(acc);
    if (h.months!.length > 12) h.months!.shift();
    if (acc.m % 12 === 5 && acc.rev - acc.cost > 0) unlock("rainy");
    h.acc = emptyMonth(mi);
  }
  const a = h.acc!;
  a.days++;
  a.rev += m.revenue;
  a.cost += m.cost;
  a.roomRev += m.roomRev;
  a.mealRev += m.mealRev;
  a.spaRev += m.spaRev;
  a.wellRev += m.wellRev;
  a.sold += m.sold;
  a.avail += m.rooms;
  a.cpar += comp.revpar * m.rooms;
  // 季 RGI
  const q = Math.floor(mi / 3);
  const qa = (h.qAcc ??= { q, rp: 0, cp: 0, n: 0 });
  if (qa.q !== q) {
    if (qa.cp > 0 && qa.n >= 45) {
      h.rgiQ!.push((qa.rp / qa.cp) * 100);
      if (h.rgiQ!.length > 8) h.rgiQ!.shift();
    }
    h.qAcc = { q, rp: 0, cp: 0, n: 0 };
  }
  h.qAcc!.rp += m.roomRev;
  h.qAcc!.cp += comp.revpar * m.rooms;
  h.qAcc!.n++;

  // 8. 成就
  if (h.stat.nights > 0) unlock("first");
  if (m.rooms >= 6 && m.occ >= 0.999) unlock("full");
  if (h.stat.nights >= 1000) unlock("k1");
  if (h.stat.nights >= 10000) unlock("k10");
  if ((h.waterStreak ?? 0) >= 30) unlock("yumori");
  if (gradeOf(h) >= 6) unlock("meito");
  if (gradeOf(h) >= 7) unlock("star5");
  const seasons = new Set(h.campDone!.map((c) => CAMP_BY_ID[c]?.season).filter(Boolean));
  if (seasons.size >= 4) unlock("seasons");
  if ((h.regs ?? 0) >= 10) unlock("regs10");
  if (day - (h.lastInc ?? day) >= 365) unlock("safe365");
  if ((h.cnt!.shelter ?? 0) >= 3) unlock("shelter");
  if (h.segMonth.segs.length >= SEG_IDS.length) unlock("allseg");
  if ((h.cnt!.flowDays ?? 0) >= 180 && !h.exposed) unlock("honest");
  if ((h.cnt!.celeb ?? 0) >= 3) unlock("celeb3");

  // 明天的目標先抽好（畫面顯示用）
  h.goals = { day: day + 1, ids: dailyGoalIds(day + 1, salt), done: [], got: 0, prev: prevGoals };
}
void ACHIEVEMENTS;
