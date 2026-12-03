// 物流每日模擬（純函式、決定性）：貨單撮合 → 派車 → 執行 → 倉儲 → 記帳。設計見 docs/venture-logistics.md §2 D。
// 同 (seed, day, 狀態, 輸入) 同結果；不讀真實時間、不用 Math.random。server 的 sim/deep/logistics.ts 負責把結果入帳。
import { calendarDay } from "../calendar";
import { priceFactor } from "../facilityOps";
import { lineMult, multiLineFee, priceOf, type GCtx, type GDay, type GState } from "../ventureKit";
import {
  CARGO,
  LG,
  LOCAL_RIVAL_WEIGHT,
  RIVALS,
  ROUTE_BY_ID,
  SHIPPERS,
  VEHICLES,
  WAREHOUSES,
  ZONE_BY_ID,
  zoneOfRoute,
  canCarry,
  fuelIndex,
  monthOfDay,
  rivalTariff,
  routeSlots,
  u01,
  type RouteDef,
  type ShipperDef,
} from "./logisticsData";
import { CONTRACT_PENALTY, CONTRACT_SLOTS, hasTech } from "./logisticsTech";
import { INTERNAL, type LogisticsExt } from "./logisticsTypes";
import { GRADE_SHARE, REVIEW_DAYS, fleetAt, homePenalty, qualOf, reviewGrade, settleFleet } from "./logisticsQual";
import { vScale } from "../economy";

const r0 = (n: number): number => Math.round(n);
const r1 = (n: number): number => Math.round(n * 10) / 10;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const CARGO_MULT: Record<string, number> = Object.fromEntries(CARGO.map((c) => [c.id, c.mult]));

export const scaleOf = (c: GCtx): number => 1 + 0.03 * Math.max(0, c.shops - 5);

/** 某條路線這天的車速係數 0.3–1.1（D 步驟 1） */
export function roadIndex(route: RouteDef, c: GCtx): number {
  const storm = c.weather?.hours.storm ?? 0;
  const rain = c.weather?.hours.rain ?? 0;
  const temp = c.weather?.temp ?? 15;
  const cal = calendarDay(c.day);
  let idx = 1;
  if (storm >= 6) idx = route.risks.includes("storm_coast") ? 0.3 : 0.5;
  else if (rain >= 8) idx = route.risks.includes("mountain") ? 0.85 : 0.95;
  if (temp <= 2 && route.risks.includes("snow")) idx = Math.min(idx, 0.55);
  const jam = cal.tags.includes("golden_week") || cal.tags.includes("obon") || cal.tags.includes("year_end") || cal.tags.includes("long_weekend");
  if (jam && route.risks.includes("jam") && route.id !== "r_night") idx = Math.min(idx, route.cls === "L" ? 0.7 : 0.85);
  if (route.risks.includes("koyo") && (monthOfDay(c.day) === 11 || monthOfDay(c.day) === 10)) idx = Math.min(idx, 0.85);
  return clamp(idx, 0.3, 1.1);
}

/** 供應衝擊（server 算好傳進來）：供應商 id（不含 sup:）或 `family:<家族>` → 貨量倍率（0.3–1.5） */
export type ShockMap = Record<string, number>;

export function shipperShock(sh: ShipperDef, shocks: ShockMap): number {
  const own = sh.entity.startsWith("sup:") ? shocks[sh.entity.slice(4)] : undefined;
  return own ?? (sh.family ? shocks[`family:${sh.family}`] : undefined) ?? 1;
}

export const fleetCount = (v: Pick<GState, "assets">, st: LogisticsExt, id: string): number => (id === "trucks" ? v.assets.trucks ?? 0 : st.fleet[id] ?? 0);
/** 內部運量保留（每級保留運力）與長約應收帳款的倒帳 */
export const AR = { badP: 0.01 } as const;
export const whCount = (v: Pick<GState, "assets">, st: LogisticsExt, id: string): number => (id === "cold" ? v.assets.cold ?? 0 : st.wh[id] ?? 0);
export const fleetTotal = (v: Pick<GState, "assets">, st: LogisticsExt): number => VEHICLES.reduce((n, x) => n + fleetCount(v, st, x.id), 0);

/** 總部地方 → 起步的路線群（中國・四國沒有自己的路線群，借近畿線） */
export const logiLocalGroup = (hq: string | undefined): string => (!hq || hq === "chugoku" || hq === "shikoku" ? "kinki" : hq);

/** 路線可不可以開（許可與區域據點）；第 1 期只有近畿線與幹線 */
export function routeUnlocked(st: LogisticsExt, r: RouteDef): boolean {
  if (r.permit > st.permit) return false;
  return r.group === logiLocalGroup(st.hq) || r.group === "trunk" || st.bases.includes(r.group);
}

export function shipperUnlocked(st: LogisticsExt, sh: ShipperDef): boolean {
  return sh.permit <= st.permit && st.rep >= sh.minRep;
}

export interface DayInput {
  day: number;
  c: GCtx;
  seed: number;
  shocks: ShockMap;
  /** 這個事業實例的識別（讓兩個物流實例的雜訊不同） */
  salt: number;
}

export interface DayOut {
  day: GDay;
  /** 重大事故（供 server 寫日誌） */
  major: boolean;
  notes: string[];
  /** 長約運費（依帳期延後收現） */
  deferred: { entity: string; amount: number; days: number }[];
}

interface Job {
  sh: ShipperDef;
  route: RouteDef;
  jobs: number;
  fare: number;
  slots: number;
  /** 路線車速係數（慢＝耗更多 slot） */
  ri: number;
  tags: ShipperDef["tags"];
  net: number;
  /** 路線所在的地方（幹線沒有） */
  zone?: string;
  /** 長約：保證趟數、固定價、最優先派車，做不到要賠 */
  contract?: boolean;
}

/** 玩家在某條路線的價格倍率（全域運價 × 路線價；事件加成另算） */
const priceOfRoute = (v: GState, st: LogisticsExt, id: string): number => clamp(priceOf(v, "freight") * (st.routes[id]?.price ?? 1), 0.5, 1.8);

/** 價格對權重的影響：沿用通用的 priceFactor（約 ×1.2 內客人接受，再高貨主改找同業），乘上貨主的敏感度 */
const priceWeight = (rel: number, beta: number): number => Math.pow(priceFactor(rel), Math.min(1.5, Math.max(0.5, beta)));

/** 同業在一條路線上對某貨主的總權重（D 步驟 4）與其平均價 */
function rivalPool(route: RouteDef, tags: ShipperDef["tags"], beta: number, week: number): { total: number; avgPrice: number } {
  let total = LOCAL_RIVAL_WEIGHT;
  let wsum = LOCAL_RIVAL_WEIGHT;
  let psum = LOCAL_RIVAL_WEIGHT;
  for (const r of RIVALS) {
    if (r.storage || r.weight <= 0) continue;
    if (r.classes && !r.classes.includes(route.cls)) continue;
    if (r.only && !r.only.some((t) => tags.includes(t))) continue;
    const p = rivalTariff(r, week);
    total += r.weight * r.quality * priceWeight(p, beta);
    wsum += r.weight;
    psum += r.weight * p;
  }
  return { total, avgPrice: psum / wsum };
}

/**
 * 跑一天。st 會被修改（疲勞、士氣、信用、累計趟數、今日明細）；v 只讀（現金與損益由 server 入帳）。
 * 回傳 GDay（營收＝外部營收，成本＝全部）。
 */
export function runLogisticsDay(v: GState, st: LogisticsExt, inp: DayInput): DayOut {
  const { c, day } = inp;
  const notes: string[] = [];
  const week = Math.floor(day / 7);
  const month = monthOfDay(day);
  const cal = calendarDay(day);
  const fuelRaw = fuelIndex(day);
  const fuel = st.hedge && st.hedge.until > day ? st.hedge.index : fuelRaw;
  const sales = st.fx && st.fx.until > day ? st.fx : undefined;
  const share = sales?.share ?? 1;

  // ── 車隊與運力（每種車的 slot 池）
  const crew = st.crew;
  const overtime = clamp(crew.overtime, 0, 0.3);
  const moraleCap = crew.morale < 30 ? 0.95 : 1;
  const repairCap = st.policy.maint === "repair" ? 0.97 : 1;
  const xdock = whCount(v, st, "wh_xdock") > 0 ? 1.06 : 1;
  const cap = (1 + overtime) * moraleCap * repairCap * xdock * (1 - INTERNAL.reserve * (st.internal ?? 0)) * (st.down && st.down.until > day ? 1 - st.down.frac : 1);
  for (const n of settleFleet(v, st, day)) notes.push(n);
  // 沒啟用營業所常駐制＝全國共用一個車池（zone 空）；啟用後每個營業所一個車池，外地車跑區域線較耗 slot
  const zonesOfPools: (string | undefined)[] = st.home ? [...new Set([st.region, ...st.bases])] : [undefined];
  const pools = VEHICLES.flatMap((veh) =>
    zonesOfPools.map((zone) => {
      const n = zone === undefined ? fleetCount(v, st, veh.id) : fleetAt(v, st, zone, veh.id);
      return { veh, zone, n, left: n * veh.slots * cap, used: 0 };
    }),
  ).filter((p) => p.n > 0);
  const totalSlots = pools.reduce((n, p) => n + p.n * p.veh.slots * cap, 0);
  const vfuel = (veh: (typeof VEHICLES)[number]): number => veh.fuel * (hasTech(st, "eco") ? 0.9 : 1) * (hasTech(st, "ev") && (veh.id === "van" || veh.id === "t2") ? 0.55 : 1);
  const zoneTrips: Record<string, number> = {};

  // ── 貨主需求 × 撮合
  const scale = scaleOf(c);
  const jobs: Job[] = [];
  let demandJobs = 0;
  let baselineSlots = 0;
  const repQ = 0.55 + 0.45 * clamp(st.rep / 100, 0, 1);
  const routeStat: Record<string, { demand: number; placed: number; rev: number; fuel: number }> = {};
  for (const sh of SHIPPERS) {
    if (!shipperUnlocked(st, sh)) continue;
    const shock = shipperShock(sh, inp.shocks);
    const entries: [string, number][] = [...sh.routes, ...(sh.ext ?? []).map(([id, x]): [string, number] => [id, x * LG.extDemand])];
    for (const [rid, w] of entries) {
      const route = ROUTE_BY_ID[rid];
      if (!route) continue;
      if (!st.routes[rid]?.open || !routeUnlocked(st, route)) continue;
      const noise = 1 + (u01(inp.salt ^ 0x51a1, day, (sh.entity.length << 8) ^ rid.length ^ (w * 100)) - 0.5) * 0.2;
      const calMult = (cal.tags.includes("year_end") && sh.cargo === "dry_food" ? 1.1 : 1) * (cal.tags.includes("payday") && sh.tags.includes("parcel") ? 1.15 : 1);
      const evMult = sales?.shipperMult && sh.tags.includes("parcel") ? sales.shipperMult : 1;
      const wantAll = sh.baseJobs * LG.demand * w * (sh.season[month] ?? 1) * calMult * shock * scale * noise * evMult;
      const ctr = (st.contracts ?? []).find((x) => x.entity === sh.entity && x.route === rid && x.until > day);
      const want = Math.max(0, wantAll - (ctr?.jobs ?? 0));
      demandJobs += want;
      // 價格 → 市占
      const p = priceOfRoute(v, st, rid);
      const pool = rivalPool(route, sh.tags, sh.priceSens, week);
      let wp = repQ * priceWeight(p, sh.priceSens) * share * (hasTech(st, "forecast") ? 1.06 : 1) * (hasTech(st, "portal") ? 1.05 : 1) * (hasTech(st, "coldchain") && (sh.tags.includes("cold") || sh.tags.includes("frozen")) ? 1.03 : 1) * (route.group === st.region ? 1.05 : 1) * GRADE_SHARE[qualOf(st, zoneOfRoute(route) ?? st.region).grade];
      if (p > LG.expensive * Math.max(1, pool.avgPrice) + 1e-9) wp *= LG.expensiveMult;
      const mine = wp / (wp + pool.total);
      const placedWant = want * mine;
      const cargoMult = CARGO_MULT[sh.cargo] ?? 1;
      const parcelMult = sh.tags.includes("parcel") ? 0.9 : 1;
      const fare = route.fare * LG.fare * cargoMult * parcelMult * p * (hasTech(st, "app") ? 1.01 : 1);
      const ri = roadIndex(route, c);
      const slots = (routeSlots(route) * (sh.tags.includes("parcel") ? 0.5 : 1) * (hasTech(st, "aidispatch") ? 0.93 : 1) * (hasTech(st, "backhaul") && route.cls !== "S" && route.cls !== "M" ? 0.92 : 1)) / ri;
      baselineSlots += placedWant * slots;
      jobs.push({ sh, route, jobs: placedWant, fare, slots, ri, tags: sh.tags, net: 0, zone: zoneOfRoute(route) });
      const rs = (routeStat[rid] ??= { demand: 0, placed: 0, rev: 0, fuel: 0 });
      rs.demand += want;
      if (ctr) {
        const cfare = route.fare * LG.fare * cargoMult * parcelMult * ctr.price;
        jobs.push({ sh, route, jobs: ctr.jobs, fare: cfare, slots: slots * CONTRACT_SLOTS, ri, tags: sh.tags, net: 0, zone: zoneOfRoute(route), contract: true });
        demandJobs += ctr.jobs;
        rs.demand += ctr.jobs;
      }
    }
  }

  // ── 派車：每 slot 利潤高者優先；每筆挑「油料最便宜且有空位」的相容車
  for (const j of jobs) {
    let bestFuel = Infinity;
    for (const p of pools) if (canCarry(p.veh, j.route, j.tags)) bestFuel = Math.min(bestFuel, p.veh.fuel * (j.tags.includes("parcel") ? 1 : p.veh.bulk) * (1 + homePenalty(p.zone, j.zone, st.region)));
    j.net = bestFuel === Infinity ? -1 : j.fare / j.slots - bestFuel * fuel * j.route.dist;
  }
  const pri = (j: Job): number => (j.contract ? 1e9 : 1) * (st.zonePri?.[j.route.group] ?? 1) * j.net;
  jobs.sort((a, b) => pri(b) - pri(a) || (a.route.id + a.sh.entity < b.route.id + b.sh.entity ? -1 : 1));
  let placedJobs = 0;
  let revenue = 0;
  let fuelCost = 0;
  let lateRev = 0;
  let damageValue = 0;
  let slotsUsed = 0;
  let timedLate = 0;
  let missedContract = 0;
  const contractRev: Record<string, number> = {};
  let contractPenalty = 0;
  let outsourceMargin = 0;
  let outsourced = 0;
  let parcelJobs = 0;
  const sortBoost = whCount(v, st, "wh_sort") > 0 ? 1.15 : 1;
  const placedByShipper: Record<string, number> = {};
  const placements: { job: Job; n: number; veh: string }[] = [];
  for (const j of jobs) {
    if (!j.contract && (j.net < (st.routes[j.route.id]?.floor ?? 0) || j.net <= 0)) continue;
    let remain = j.jobs;
    const unit = (p: (typeof pools)[number]): number => p.veh.fuel * (j.tags.includes("parcel") ? 1 : p.veh.bulk) * (1 + homePenalty(p.zone, j.zone, st.region));
    const compat = pools.filter((p) => canCarry(p.veh, j.route, j.tags)).sort((a, b) => unit(a) - unit(b));
    for (const p of compat) {
      if (remain <= 0) break;
      const slotsPer = j.slots * (j.tags.includes("parcel") ? 1 : p.veh.bulk) * (1 + homePenalty(p.zone, j.zone, st.region));
      const parcelCap = j.tags.includes("parcel") ? sortBoost : 1;
      const can = Math.min(remain, (p.left * parcelCap) / slotsPer);
      if (can <= 0) continue;
      p.left -= (can * slotsPer) / parcelCap;
      p.used += (can * slotsPer) / parcelCap;
      remain -= can;
      placements.push({ job: j, n: can, veh: p.veh.id });
      const f = can * slotsPer * vfuel(p.veh) * fuel * j.route.dist;
      fuelCost += f;
      slotsUsed += can * slotsPer;
      placedJobs += can;
      const zk = j.zone ?? st.region;
      zoneTrips[zk] = (zoneTrips[zk] ?? 0) + can;
      if (j.tags.includes("parcel")) parcelJobs += can;
      const rs = routeStat[j.route.id]!;
      rs.placed += can;
      rs.fuel += f;
      placedByShipper[j.sh.entity] = (placedByShipper[j.sh.entity] ?? 0) + can;
    }
    if (remain > 1e-9) {
      if (j.contract) {
        missedContract += remain;
        contractPenalty += remain * j.fare * CONTRACT_PENALTY;
      } else if (st.permit >= 6 && (st.outsource ?? 0) > 0) {
        // 轉包：做不完的單轉給同業，自己賺 10% 價差，但品質拖累信用
        const n = remain * Math.min(1, Math.max(0, st.outsource!));
        outsourceMargin += n * j.fare * 0.1;
        outsourced += n;
      }
    }
  }

  // ── 執行：準點、貨損
  const usedSlots = pools.reduce((n, p) => n + p.used, 0);
  const util = totalSlots > 0 ? clamp(usedSlots / totalSlots, 0, 1) : 0;
  const runAvg = placedJobs > 0 ? placements.reduce((n, p) => n + p.n * p.job.ri, 0) / placedJobs : 1;
  const sortOn = whCount(v, st, "wh_sort") > 0 ? 0.02 : 0;
  const pOn = clamp(0.97 - 0.35 * Math.max(0, util - 0.9) - (1 - Math.min(1, runAvg)) * 0.4 - crew.fatigue / 400 + (st.policy.maint === "prevent" ? 0.005 : 0) + sortOn + (st.tech?.includes("gps") ? 0.02 : 0), 0.5, 0.995);
  for (const pl of placements) {
    const gross = pl.n * pl.job.fare;
    let late = gross * (1 - pOn);
    if (pl.job.tags.includes("timed")) {
      late = gross * (1 - pOn) * 1.0;
      timedLate += pl.n * (1 - pOn);
    }
    const timedHit = pl.job.tags.includes("timed") ? 0.5 : 0.15;
    revenue += gross - late * timedHit;
    if (pl.job.contract && pl.job.sh.payDays > 0) contractRev[pl.job.sh.entity] = (contractRev[pl.job.sh.entity] ?? 0) + gross - late * timedHit;
    lateRev += late;
    if (pl.job.tags.some((t) => t === "fragile" || t === "cold" || t === "frozen")) damageValue += gross;
    const rs = routeStat[pl.job.route.id]!;
    rs.rev += gross - late * timedHit;
  }
  const insure = st.policy.insure;
  const damage = damageValue * LG.damageRate * (st.tech?.includes("coldchain") ? 0.5 : 1);
  const damagePaid = damage * (insure === 2 ? 0.1 : insure === 1 ? 0.5 : 1);
  st.claims = (st.claims ?? 0) * 0.97 + damage / vScale(5000);

  // ── 倉儲（出租）
  let storageRev = 0;
  let pallets = 0;
  let palletCap = 0;
  let whCost = 0;
  const wmsBonus = st.tech?.includes("wms") ? 0.08 : 0;
  for (const wh of WAREHOUSES) {
    const n = whCount(v, st, wh.id);
    if (n <= 0) continue;
    whCost += n * wh.daily * (hasTech(st, "autowh") ? 0.85 : 1);
    if (wh.pallets <= 0) continue;
    const rentMult = clamp(st.rent[wh.id] ?? priceOf(v, "rent"), 0.5, 1.8);
    const seasonal = month === 12 ? 1.2 : month === 7 || month === 8 ? 1.05 : 1;
    const rivalRent = 0.95 + 0.1 * u01(0x6e71, week, wh.id.length);
    const dem = wh.demand * seasonal * scale * priceFactor(rentMult / rivalRent) * (wh.id === "wh_dry" ? 1 : 1);
    const capPallets = n * wh.pallets * (hasTech(st, "autowh") ? 1.4 : 1);
    const used = Math.min(capPallets * (LG.utilCap + wmsBonus), dem);
    pallets += used;
    palletCap += capPallets;
    storageRev += used * wh.rent * rentMult;
  }

  // ── 線與專精：貨運線與倉儲線（沿用 lineMult）
  const hasFleet = totalSlots > 0;
  const hasWh = palletCap > 0;
  const lines = [hasFleet ? "freight" : "", hasWh ? "storage" : ""].filter(Boolean);
  // 宅配線專精（parcel）與冷鏈線（cold）第 1 期併入貨運線的專精，之後再拆
  const freightRev = (revenue + outsourceMargin) * lineMult(v, "freight", lines);
  const stRev = storageRev * lineMult(v, "storage", lines);
  const gross = freightRev + stRev;

  // ── 成本：人事＋固定（閒置也付）＋油＋倉庫＋保險＋事故
  const wage = clamp(crew.wage, 0.85, 1.25);
  let labor = 0;
  let fixed = 0;
  for (const veh of VEHICLES) {
    const n = fleetCount(v, st, veh.id);
    labor += n * veh.labor * wage * (1 + overtime * 0.5);
    fixed += n * veh.fixed;
  }
  if (st.policy.maint === "prevent") fixed *= 1.06;
  const premium = gross * (insure === 2 ? 0.022 : insure === 1 ? 0.008 : 0);
  const expAcc = slotsUsed * LG.accidentPerSlot * (1 + ((c.weather?.hours.storm ?? 0) >= 6 ? 1 : 0) + ((c.weather?.temp ?? 15) <= 2 ? 1.5 : 0) + crew.fatigue / 100) * (st.policy.maint === "prevent" ? 0.65 : 1) * (st.tech?.includes("recorder") ? 0.85 : 1);
  const accCost = expAcc * LG.accidentCost * (insure === 2 ? 0.2 : insure === 1 ? 0.5 : 1);
  const extraBases = st.bases.filter((b) => b !== (st.hq ?? "kinki")).length;
  const baseCost = labor + fixed + fuelCost + whCost + extraBases * vScale(6000);
  let major = false;
  let majorCost = 0;
  const pMajor = LG.majorP * (1 + crew.fatigue / 100 + ((c.weather?.hours.storm ?? 0) >= 6 ? 1 : 0)) * (st.policy.maint === "prevent" ? 0.65 : 1) * Math.min(3, slotsUsed / 10);
  if (u01(inp.seed ^ inp.salt, day, 0x3a77) < pMajor) {
    major = true;
    st.lastMajor = day;
    st.lastViol = day;
    majorCost = baseCost * LG.majorDays * (insure === 2 ? 0.2 : insure === 1 ? 0.5 : 1);
    notes.push(`重大事故，損失約 ¥${r0(majorCost).toLocaleString("en-US")}`);
  }
  const cost = contractPenalty + baseCost + premium + accCost + damagePaid + majorCost + multiLineFee(lines, gross) + gross * Math.min(0.04, 0.01 * Math.max(0, st.bases.length - 2));

  // ── 後處理：士氣、疲勞、信用、累計
  const targetMorale = 55 + (wage - 1) * 120 - Math.max(0, crew.fatigue - 50) * 0.4;
  crew.morale = clamp(crew.morale + (targetMorale - crew.morale) * 0.1, 0, 100);
  crew.fatigue = clamp(crew.fatigue + overtime * 60 + Math.max(0, util - 0.95) * 30 - 4, 0, 100);
  const punctualRep = clamp((pOn - 0.85) / 0.14, 0, 1) * 100;
  const repGain = (punctualRep - st.rep) * 0.03;
  st.rep = clamp(st.rep + (repGain > 0 && hasTech(st, "portal") ? repGain * 1.25 : repGain) - timedLate * 0.02 - Math.min(5, missedContract * 0.1) - Math.min(2, outsourced * 0.03), 0, 100);
  // 長約到期、技術研發完成
  if (st.contracts?.length) {
    const keep = st.contracts.filter((x) => x.until > day);
    for (const x of st.contracts) if (x.until <= day) notes.push(`長約到期：${x.entity.replace(/^[a-z]+:/, "")}`);
    st.contracts = keep;
  }
  if (st.techUntil && st.techUntil.at <= day) {
    (st.tech ??= []).push(st.techUntil.id);
    notes.push(`技術研發完成：${st.techUntil.id}`);
    delete st.techUntil;
  }
  st.score = st.score * 0.9 + pOn * 0.1;
  st.trips += placedJobs;
  // 入札資格：累計各地方履約趟數；每 28 日審查一次（升降一階）
  for (const z of st.bases) {
    const q = ((st.qual ??= {})[z] ??= { grade: "D", pts: 0, since: day });
    q.trips = (q.trips ?? 0) + (zoneTrips[z] ?? 0);
  }
  if (day % REVIEW_DAYS === 0) {
    for (const z of st.bases) {
      const q = st.qual![z]!;
      const r = reviewGrade(v, st, q, day);
      q.pts = r.pts;
      if (r.grade !== q.grade) {
        notes.push(`${ZONE_BY_ID[z]?.name ?? z}的入札資格${q.grade}→${r.grade}（審查分 ${r.pts}）`);
        q.grade = r.grade;
        q.since = day;
      }
    }
  }
  if (st.permitUntil && st.permitUntil.at <= day) {
    st.permit = Math.max(st.permit, st.permitUntil.to);
    st.permitAt = day;
    notes.push(`許可 P${st.permitUntil.to} 核發了`);
    delete st.permitUntil;
  }
  if (st.down && st.down.until <= day) delete st.down;
  if (st.hedge && st.hedge.until <= day) delete st.hedge;
  if (st.fx && st.fx.until <= day) delete st.fx;

  // 今日明細（日報用）
  let bestRoute = "";
  let worstRoute = "";
  let best = -Infinity;
  let worst = Infinity;
  for (const [rid, rs] of Object.entries(routeStat)) {
    const prof = rs.rev - rs.fuel;
    if (rs.placed <= 0) continue;
    if (prof > best) {
      best = prof;
      bestRoute = rid;
    }
    if (prof < worst) {
      worst = prof;
      worstRoute = rid;
    }
  }
  st.today = {
    day,
    demand: r1(demandJobs),
    placed: r1(placedJobs),
    share: demandJobs > 0 ? Math.round((placedJobs / demandJobs) * 100) / 100 : 0,
    util: Math.round(util * 100) / 100,
    onTime: Math.round(pOn * 1000) / 1000,
    fuel: Math.round(fuel * 100) / 100,
    freightRev: r0(freightRev),
    storageRev: r0(stRev),
    best: bestRoute ? { id: bestRoute, v: r0(best) } : undefined,
    worst: worstRoute && worstRoute !== bestRoute ? { id: worstRoute, v: r0(worst) } : undefined,
    routes: Object.fromEntries(Object.entries(routeStat).filter(([, x]) => x.demand > 0).map(([k, x]) => [k, { d: r1(x.demand), p: r1(x.placed), r: r0(x.rev) }])),
    baselineSlots: r1(baselineSlots),
  };

  const gd: GDay = {
    day,
    revenue: r0(gross),
    cost: r0(cost),
    m: {
      demand: r1(demandJobs),
      placed: r1(placedJobs),
      util: Math.round(util * 1000) / 1000,
      pallets: r0(pallets),
      ontime: Math.round(pOn * 1000) / 1000,
      fuel: Math.round(fuel * 100) / 100,
      fatigue: r0(crew.fatigue),
      morale: r0(crew.morale),
      rep: r0(st.rep),
      parcel: r1(parcelJobs),
      palletUtil: palletCap > 0 ? Math.round((pallets / palletCap) * 1000) / 1000 : 0,
    },
  };
  // 長約的運費照貨主的帳期收現（金額已含專精倍率）
  const deferred = Object.entries(contractRev).map(([entity, x]) => ({ entity, amount: x * lineMult(v, "freight", lines), days: SHIPPERS.find((s) => s.entity === entity)!.payDays }));
  return { day: gd, major, notes, deferred };
}
