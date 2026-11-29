// 電力深度事業的核心：開辦、動作（選址／蓋機組／併網／賣電制度／蓄電調度／賣出）與每日逐小時結算。
// 純函式（只改傳進來的 EnergyDeep），錢透過 EnergyEnv 的 pay／credit／cash 進出——server 接 sim/wallet，掃描腳本接簡單計數器。
// 決定性：只用 h32／u01 與日期；追趕與一次補算等價。
import { BRAND_BY_ENTITY, DEFAULT_BRAND, NODE_CURTAIL, SITE_BY_ID, brandOf, type SiteDef } from "./energyPool";
import { curtailKeep, fuelPrice, genHourly, priceCurves, u01 } from "./energyPrice";
import {
  BALANCE,
  GEN_TYPES,
  UNIT_NAME,
  type Battery,
  type BatteryMode,
  type BuildOrder,
  type EnergyDay,
  type EnergyDeep,
  type EnergyHour,
  type EnergySite,
  type GenType,
  type GridTier,
  type Route,
  type UnitType,
} from "./energyTypes";

type Err = string | null;

export interface EnergyEnv {
  /** 實例種子（場址天氣之外的雜訊） */
  seed: number;
  /** 世界鹽（全服相同、玩家看不到） */
  salt: number;
  /** 目前可用現金 */
  cash: () => number;
  /** 付錢（n>0＝支出） */
  pay: (n: number) => void;
  credit: (n: number) => void;
}

export const initEnergyDeep = (): EnergyDeep => ({ v: 1, rank: 0, rep: 10, sites: [], accProfit: 0, stats: { genKWh: 0, revenue: 0 } });

const yen = (n: number): string => `¥${Math.round(n).toLocaleString("en-US")}`;
const FIT_EPOCH = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

/** FIT 的現行價（每季遞減，有地板） */
export function fitPriceNow(type: GenType, day: number): number {
  const q = Math.max(0, Math.floor((day - FIT_EPOCH) / BALANCE.fitQuarter));
  return BALANCE.fit[type] * Math.max(BALANCE.fitFloor, BALANCE.fitDecay ** q);
}

const siteOf = (e: EnergyDeep, id: unknown): EnergySite | undefined => e.sites.find((s) => s.id === id);

/** 場址目前的機組數（含施工中的機組，用來檢查槽位） */
export function slotsUsed(s: EnergySite): number {
  return s.units.reduce((p, u) => p + u.n, 0) + s.builds.filter((b) => b.type !== "battery").reduce((p, b) => p + b.n, 0);
}
const batteryCount = (s: EnergySite): number => (s.battery?.n ?? 0) + s.builds.filter((b) => b.type === "battery").reduce((p, b) => p + b.n, 0);

/** 場址目前併網等級的每小時上限 */
export const gridCapOf = (s: EnergySite, day: number): number => {
  const p = s.grid.pending;
  const tier = p && day >= p.ready ? p.tier : s.grid.tier;
  return BALANCE.gridCap[tier]!;
};

const unitCapex = (type: UnitType, brand: string, site: SiteDef): number =>
  Math.round(BALANCE.unit[type].capex * (brandOf(brand)?.capex ?? 1) * (site.capexMult ?? 1));

/** 額定容量（度／小時），算容量因數用 */
const ratedOf = (s: EnergySite): number => s.units.reduce((p, u) => p + (u.type === "bio" ? BALANCE.bioMaxH : BALANCE.unit[u.type].kwhDay / 24) * u.n, 0);

// ───────── 動作 ─────────
const int = (x: unknown): number | null => (typeof x === "number" && Number.isInteger(x) ? x : null);

/** 向場址池申請一個場址：付土地費，許可期後才能開工 */
export function siteApply(e: EnergyDeep, env: EnergyEnv, args: Record<string, unknown>, day: number): Err {
  const def = typeof args.pool === "string" ? SITE_BY_ID[args.pool] : undefined;
  if (!def) return "沒有這個場址";
  if (e.sites.some((s) => s.pool === def.id)) return "這個場址已經在你手上了";
  if (def.rank > e.rank) return `需要電氣事業資格 rank ${def.rank}`;
  if (e.sites.length >= (BALANCE.sitesByRank[e.rank] ?? 1)) return `目前資格最多 ${BALANCE.sitesByRank[e.rank] ?? 1} 個場址`;
  if (env.cash() < def.land) return `現金不足：土地費 ${yen(def.land)}`;
  env.pay(def.land);
  const s: EnergySite = {
    id: def.id,
    pool: def.id,
    opened: day,
    permit: { doneDay: day + def.permitDays },
    units: [],
    builds: [],
    grid: { tier: def.gridTier ?? 0, firm: false },
    route: "market",
    bioMinMargin: 2,
  };
  if (def.geology !== undefined) s.geoOk = u01(env.salt, hashStr(def.id), 0x6e0) < def.geology;
  e.sites.push(s);
  return null;
}

function hashStr(x: string): number {
  let h = 2166136261;
  for (let i = 0; i < x.length; i++) h = Math.imul(h ^ x.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** 蓋機組（或蓄電）：付 30% 開工款，之後 40%、30% 里程碑 */
export function unitBuild(e: EnergyDeep, env: EnergyEnv, args: Record<string, unknown>, day: number): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const def = SITE_BY_ID[s.pool]!;
  const type = args.type as UnitType;
  if (type !== "battery" && !GEN_TYPES.includes(type as GenType)) return "沒有這種電源";
  const n = int(args.n);
  if (n === null || n < 1 || n > 20) return "數量無效";
  if (type !== "battery" && !def.allow.includes(type as GenType)) return `${def.name}不能蓋${UNIT_NAME[type]}`;
  if (type === "wind" && e.rank < 2) return "風力需要 rank 2（特高壓併網事業者）";
  if ((type === "hydro" || type === "bio") && e.rank < 1) return `${UNIT_NAME[type]}需要 rank 1（發電事業者登錄）`;
  if (type === "geo" && e.rank < 5) return "地熱需要 rank 5（先進電源許可）";
  if (type === "battery" && e.rank < 3) return "蓄電需要 rank 3（蓄電・需給調整者）";
  if (type === "geo" && s.geoOk === false && day >= s.permit.doneDay) return "探勘結果：這裡的地質不適合地熱";
  const brand = typeof args.brand === "string" && args.brand ? args.brand : DEFAULT_BRAND[type];
  const b = brandOf(brand);
  if (!b || !b.types.includes(type) && !(brand === "std" && type === "bio")) return "這個廠牌不做這種設備";
  if (type === "battery") {
    if (batteryCount(s) + n > BALANCE.batMax) return `單一場址最多 ${BALANCE.batMax} 組蓄電`;
    const existing = s.battery?.brand ?? s.builds.find((x) => x.type === "battery")?.brand;
    if (existing && existing !== brand) return "同一場址的蓄電要用同一個廠牌";
  } else {
    if (slotsUsed(s) + n > def.slots) return `${def.name}的槽位只剩 ${def.slots - slotsUsed(s)} 個`;
    if (e.rank === 0 && slotsUsed(s) + n > BALANCE.rank0MaxUnits) return `rank 0 單一場址最多 ${BALANCE.rank0MaxUnits} 組`;
  }
  const total = unitCapex(type, brand, def) * n;
  const first = Math.round(total * 0.3);
  if (env.cash() < first) return `現金不足：開工款 ${yen(first)}`;
  env.pay(first);
  const start = Math.max(day, s.permit.doneDay);
  const dur = Math.max(1, Math.round(BALANCE.unit[type].build * b.lead));
  s.builds.push({ type, brand, n, total, paid: first, stage: 0, start, done: start + dur, stalled: 0 });
  return null;
}

/** 併網等級升級：付工事費，排隊後生效；firm 遇壅塞不被抑制 */
export function gridApply(e: EnergyDeep, env: EnergyEnv, args: Record<string, unknown>, day: number): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const tier = int(args.tier);
  if (tier === null || tier < 0 || tier > 3) return "併網等級無效";
  const firm = args.firm === true;
  if (tier >= 1 && e.rank < 1) return "高壓併網需要 rank 1";
  if (tier >= 2 && e.rank < 2) return "特別高壓需要 rank 2";
  if (tier >= 3 && e.rank < 3) return "送電幹線需要 rank 3";
  if (s.grid.pending) return "已有申請在排隊";
  if (tier < s.grid.tier || (tier === s.grid.tier && firm === s.grid.firm)) return "沒有變化";
  const cost = Math.round(BALANCE.gridCost[tier]! * (firm ? 1 : 1 - BALANCE.gridNonFirmDiscount) + (firm && tier === s.grid.tier ? 500_000 : 0));
  if (env.cash() < cost) return `現金不足：併網工事費 ${yen(cost)}`;
  env.pay(cost);
  s.grid.pending = { tier: tier as GridTier, firm, ready: day + Math.max(1, BALANCE.gridDays[tier]!) };
  return null;
}

/** 賣電制度：市場或 FIT（FIT 鎖定 360 天，價格取今日現行價） */
export function setRoute(e: EnergyDeep, args: Record<string, unknown>, day: number): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const route = args.route as Route;
  if (route !== "market" && route !== "fit") return "沒有這種賣電制度";
  if (route === "fit") {
    if (s.fit && s.fit.until > day) return "FIT 期間內不能更換";
    s.fit = { prices: Object.fromEntries(GEN_TYPES.map((t) => [t, fitPriceNow(t, day)])) as Partial<Record<GenType, number>>, until: day + BALANCE.fitDays };
  }
  s.route = route;
  return null;
}

/** 蓄電與生質調度 */
export function setDispatch(e: EnergyDeep, args: Record<string, unknown>): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  if (args.mode !== undefined) {
    if (!s.battery) return "這個場址還沒有蓄電";
    const mode = args.mode as BatteryMode;
    if (mode !== "idle" && mode !== "arb" && mode !== "shift") return "沒有這個蓄電模式";
    s.battery.mode = mode;
  }
  if (args.reserve !== undefined) {
    if (!s.battery) return "這個場址還沒有蓄電";
    const r = Number(args.reserve);
    if (!Number.isFinite(r) || r < 0 || r > 100) return "保留比例無效";
    s.battery.reserve = Math.round(r);
  }
  if (args.curtailBelow !== undefined) {
    if (!s.battery) return "這個場址還沒有蓄電";
    const c = Number(args.curtailBelow);
    if (!Number.isFinite(c) || c < 0 || c > 60) return "價格門檻無效";
    s.battery.curtailBelow = Math.round(c * 10) / 10;
  }
  if (args.minMargin !== undefined) {
    const m = Number(args.minMargin);
    if (!Number.isFinite(m) || m < 0 || m > 30) return "價差門檻無效";
    s.bioMinMargin = Math.round(m * 10) / 10;
  }
  return null;
}

/** 賣出機組：退回 30%（以平均每組已付資本支出計） */
export function unitSell(e: EnergyDeep, env: EnergyEnv, args: Record<string, unknown>): Err {
  const s = siteOf(e, args.site);
  if (!s) return "沒有這個場址";
  const type = args.type as UnitType;
  const n = int(args.n);
  if (n === null || n < 1) return "數量無效";
  if (type === "battery") {
    if (!s.battery || s.battery.n < n) return "蓄電沒有那麼多組";
    const per = s.battery.capex / s.battery.n;
    s.battery.n -= n;
    s.battery.capex -= per * n;
    env.credit(Math.round(per * n * BALANCE.refund));
    if (s.battery.n === 0) delete s.battery;
    return null;
  }
  const groups = s.units.filter((u) => u.type === type && (typeof args.brand !== "string" || u.brand === args.brand));
  const have = groups.reduce((p, u) => p + u.n, 0);
  if (have < n) return "沒有那麼多組";
  let left = n;
  let refund = 0;
  for (const g of groups) {
    const take = Math.min(left, g.n);
    const per = g.capex / g.n;
    g.n -= take;
    g.capex -= per * take;
    refund += per * take * BALANCE.refund;
    left -= take;
    if (left === 0) break;
  }
  s.units = s.units.filter((u) => u.n > 0);
  env.credit(Math.round(refund));
  return null;
}

// ───────── 每日結算 ─────────

function advanceBuilds(s: EnergySite, env: EnergyEnv, day: number): number {
  let paidToday = 0;
  const stillBuilding: BuildOrder[] = [];
  for (const b of s.builds) {
    if (day < b.start) {
      stillBuilding.push(b);
      continue;
    }
    const mid = b.start + Math.ceil((b.done - b.start) / 2);
    if (b.stage === 0 && day >= mid) {
      const amt = Math.round(b.total * 0.4);
      if (env.cash() >= amt) {
        env.pay(amt);
        b.paid += amt;
        b.stage = 1;
        paidToday += amt;
      } else {
        b.stalled++;
        b.done++;
      }
    }
    if (b.stage === 1 && day >= b.done) {
      const amt = b.total - b.paid;
      if (env.cash() >= amt) {
        env.pay(amt);
        b.paid += amt;
        paidToday += amt;
        finishBuild(s, b, day);
        continue;
      }
      b.stalled++;
      b.done++;
    }
    stillBuilding.push(b);
  }
  s.builds = stillBuilding;
  return paidToday;
}

function finishBuild(s: EnergySite, b: BuildOrder, day: number): void {
  if (b.type === "battery") {
    if (s.battery) {
      s.battery.n += b.n;
      s.battery.capex += b.total;
    } else s.battery = { n: b.n, brand: b.brand, soh: 1, cycles: 0, since: day, capex: b.total, mode: "idle", reserve: 0, curtailBelow: 10 };
    return;
  }
  const g = s.units.find((u) => u.type === b.type && u.brand === b.brand && u.since === day);
  if (g) {
    g.n += b.n;
    g.capex += b.total;
  } else s.units.push({ type: b.type, brand: b.brand, n: b.n, since: day, capex: b.total });
}

const sum = (a: number[]): number => a.reduce((p, c) => p + c, 0);

/**
 * 一個場址一天的逐小時運轉。回傳該場址的明細；**電池與機組狀態在這裡更新**。
 * hourly（共用）：整個事業 24 小時的 spot／da，場址各自處理併網上限、出力抑制、蓄電與生質。
 */
function runSite(
  s: EnergySite,
  env: EnergyEnv,
  day: number,
  spot: number[],
  da: number[],
  hours: EnergyHour[],
  gen: Partial<Record<GenType, number>>,
): { sold: { market: number; fit: number }; revenue: number; revMarket: number; curtailed: number; cost: number; fuel: number; batteryNet: number; genTotal: number } {
  const def = SITE_BY_ID[s.pool]!;
  const cap = gridCapOf(s, day);
  const keep = curtailKeep(day, NODE_CURTAIL[def.node], env.salt, s.grid.firm || (s.grid.pending !== undefined && day >= s.grid.pending.ready && s.grid.pending.firm));
  const fitOn = s.route === "fit" && s.fit !== undefined && s.fit.until > day;
  // 各電源每小時發電（不調度的）
  const perType = new Map<GenType, number[]>();
  for (const u of s.units) {
    if (u.type === "bio") continue;
    const b = brandOf(u.brand);
    const arr = genHourly(u.type, u.n, day, { seed: env.seed ^ hashStr(s.id), site: def, age: day - u.since, degrade: b?.degrade ?? 0.006, out: b?.out ?? 1 });
    const prev = perType.get(u.type);
    perType.set(u.type, prev ? prev.map((x, i) => x + arr[i]!) : arr);
  }
  const bioUnits = s.units.filter((u) => u.type === "bio").reduce((p, u) => p + u.n, 0);
  const fuel = fuelPrice(day, env.salt) * (1 - (def.fuelDiscount ?? 0));
  const bat = s.battery;
  // 蓄電的充放時段（以日前價決定）
  const k = bat ? Math.max(1, Math.round(((bat.n * BALANCE.batCap * bat.soh) / (bat.n * BALANCE.batPower)))) : 0;
  const order = da.map((p, h) => ({ p, h })).sort((a, b) => a.p - b.p || a.h - b.h);
  const chargeH = new Set(order.slice(0, k).map((x) => x.h));
  const dischargeH = new Set(order.slice(-k).map((x) => x.h));
  const capKwh = bat ? bat.n * BALANCE.batCap * bat.soh : 0;
  const power = bat ? bat.n * BALANCE.batPower : 0;
  const rte = bat ? (brandOf(bat.brand)?.rte ?? 0.88) : 0.88;
  let stored = 0;
  let throughput = 0;
  const sold = { market: 0, fit: 0 };
  let revenue = 0;
  let revMarket = 0;
  let curtailed = 0;
  let cost = 0;
  let fuelCost = 0;
  let batteryNet = 0;
  let genTotal = 0;
  let bioOn = false;
  const reserveKwh = bat ? (capKwh * bat.reserve) / 100 : 0;
  for (let h = 0; h < 24; h++) {
    let genH = 0;
    for (const t of GEN_TYPES) {
      const a = perType.get(t);
      if (a && t !== "bio") {
        genH += a[h]!;
        gen[t] = (gen[t] ?? 0) + a[h]!;
      }
    }
    // 生質：價差夠才開機
    let bioKwh = 0;
    if (bioUnits > 0) {
      const on = spot[h]! - fuel >= s.bioMinMargin;
      if (on) {
        bioKwh = bioUnits * BALANCE.bioMaxH;
        fuelCost += bioKwh * fuel;
        if (!bioOn) cost += bioUnits * BALANCE.bioStart;
      }
      bioOn = on;
      genH += bioKwh;
      gen.bio = (gen.bio ?? 0) + bioKwh;
    }
    genTotal += genH;
    let exportable = genH; // 先扣出力抑制（發電被削減，無補償）
    const keepH = keep[h]!;
    let curt = genH * (1 - keepH);
    exportable = genH * keepH;
    // 蓄電
    let battOut = 0;
    if (bat && bat.mode !== "idle") {
      if (bat.mode === "arb" && chargeH.has(h) && spot[h]! <= bat.curtailBelow + 100) {
        const room = Math.max(0, capKwh - stored);
        const inKwh = Math.min(power, room / rte);
        if (inKwh > 0) {
          const fromGen = Math.min(exportable, inKwh);
          exportable -= fromGen;
          const buy = inKwh - fromGen;
          cost += buy * spot[h]! + inKwh * BALANCE.batWear;
          batteryNet -= buy * spot[h]! + inKwh * BALANCE.batWear + fromGen * spot[h]!; // 自家電的機會成本
          stored += inKwh * rte;
          throughput += inKwh;
        }
      } else if (bat.mode === "shift") {
        // 太陽能移位：只吃被抑制與超過併網上限的電、以及低於門檻的午間電
        const over = Math.max(0, exportable - cap);
        const lowPrice = spot[h]! < bat.curtailBelow ? Math.min(exportable, power) : 0;
        const intake = Math.min(Math.max(over + curt, lowPrice), power, Math.max(0, capKwh - stored) / rte);
        if (intake > 0) {
          const fromCurt = Math.min(curt, intake);
          curt -= fromCurt;
          exportable -= Math.min(exportable, intake - fromCurt);
          stored += intake * rte;
          throughput += intake;
          cost += intake * BALANCE.batWear;
          batteryNet -= intake * BALANCE.batWear;
        }
      }
      const canDischarge = stored > reserveKwh && ((bat.mode === "arb" && dischargeH.has(h)) || (bat.mode === "shift" && dischargeH.has(h)));
      if (canDischarge) {
        battOut = Math.min(power, stored - reserveKwh);
        stored -= battOut;
        batteryNet += battOut * spot[h]!;
      }
    }
    // 併網上限：超出的發電白白棄電（蓄電的放電也要走併網）
    const total = exportable + battOut;
    const sentOut = Math.min(total, cap);
    curtailed += curt + (total - sentOut);
    // 賣出：發電部分走 FIT 或市場，蓄電放電一律賣市場
    const genShare = total > 0 ? exportable / total : 0;
    const genOut = sentOut * genShare;
    const batOut = sentOut - genOut;
    if (fitOn && genOut > 0) {
      // 以場址的電源組成加權計 FIT 價（以當日各電源發電比重）
      const wp = fitBlend(s, perType, h, bioKwh);
      revenue += genOut * wp;
      sold.fit += genOut;
    } else {
      revenue += genOut * spot[h]!;
      revMarket += genOut * spot[h]!;
      sold.market += genOut;
    }
    revenue += batOut * spot[h]!;
    revMarket += batOut * spot[h]!;
    sold.market += batOut;
    hours[h]!.gen += genH;
    hours[h]!.out += sentOut;
  }
  if (bat) {
    const cycles = throughput / Math.max(1, capKwh);
    bat.cycles += cycles;
    bat.soh = Math.max(0.5, bat.soh - cycles * BALANCE.batSohPerCycle);
  }
  return { sold, revenue, revMarket, curtailed, cost, fuel: fuelCost, batteryNet, genTotal };
}

/** 某小時各電源的 FIT 價加權（沒有 FIT 快照的電源用現行價） */
function fitBlend(s: EnergySite, perType: Map<GenType, number[]>, h: number, bioKwh: number): number {
  let num = 0;
  let den = 0;
  for (const [t, a] of perType) {
    const w = a[h]!;
    num += w * (s.fit!.prices[t] ?? 0);
    den += w;
  }
  if (bioKwh > 0) {
    num += bioKwh * (s.fit!.prices.bio ?? 0);
    den += bioKwh;
  }
  return den > 0 ? num / den : 0;
}

/**
 * 一天的結算：施工款、許可、併網、24 小時運轉、運維與折舊。回傳明細與要計入帳的現金收支。
 * `revenue`＝賣電收入；`cashCost`＝現金成本（運維、租金、人事、保險、燃料、蓄電磨損、買電）；資本支出另外直接 pay。
 */
export function energyDaily(e: EnergyDeep, env: EnergyEnv, day: number): EnergyDay {
  const pc = priceCurves(day, env.salt);
  const hours: EnergyHour[] = pc.spot.map((p) => ({ spot: Math.round(p * 100) / 100, gen: 0, out: 0 }));
  const gen: Partial<Record<GenType, number>> = {};
  let revenue = 0;
  let cashCost = 0;
  let fuel = 0;
  let depr = 0;
  let capexPaid = 0;
  let curtailed = 0;
  let batteryNet = 0;
  let genTotal = 0;
  let rated = 0;
  const sold = { market: 0, fit: 0 };
  for (const s of e.sites) {
    const def = SITE_BY_ID[s.pool]!;
    if (s.grid.pending && day >= s.grid.pending.ready) {
      s.grid.tier = s.grid.pending.tier;
      s.grid.firm = s.grid.pending.firm;
      delete s.grid.pending;
    }
    if (s.fit && s.fit.until <= day && s.route === "fit") s.route = "market";
    capexPaid += advanceBuilds(s, env, day);
    if (day < s.permit.doneDay) {
      cashCost += def.lease + BALANCE.laborDay * 0.5;
      continue;
    }
    const r = runSite(s, env, day, pc.spot, pc.da, hours, gen);
    revenue += r.revenue;
    cashCost += r.cost;
    fuel += r.fuel;
    curtailed += r.curtailed;
    batteryNet += r.batteryNet;
    genTotal += r.genTotal;
    sold.market += r.sold.market;
    sold.fit += r.sold.fit;
    rated += ratedOf(s);
    // 運維、租金、人事、保險
    let assets = 0;
    for (const u of s.units) {
      const spec = BALANCE.unit[u.type];
      cashCost += u.n * spec.opex;
      assets += u.capex;
      if (day - u.since < spec.deprDays) depr += u.capex / spec.deprDays;
    }
    if (s.battery) {
      cashCost += s.battery.n * BALANCE.unit.battery.opex;
      assets += s.battery.capex;
      if (day - s.battery.since < BALANCE.unit.battery.deprDays) depr += s.battery.capex / BALANCE.unit.battery.deprDays;
    }
    cashCost += def.lease + BALANCE.laborDay + (assets * BALANCE.insuranceYear) / 360;
  }
  cashCost += fuel;
  const spotAvg = sum(pc.spot) / 24;
  const out = sum(hours.map((h) => h.out));
  const rev = revenue;
  const day_: EnergyDay = {
    day,
    gen,
    genTotal,
    sold,
    curtailed,
    spotAvg,
    captureAvg: out > 0 ? rev / out : 0,
    revenue: rev,
    cashCost,
    fuel,
    depr,
    capexPaid,
    cf: rated > 0 ? genTotal / (rated * 24) : 0,
    lcoe: genTotal > 0 ? (depr + cashCost) / genTotal : 0,
    batteryNet,
    hours,
  };
  e.accProfit += rev - cashCost - depr;
  e.stats.genKWh += genTotal;
  e.stats.revenue += rev;
  e.last = day_;
  return day_;
}

/** 這個事業目前的總資產（折舊基礎）與額定容量，畫面與平衡掃描用 */
export function energyAssets(e: EnergyDeep): { capex: number; rated: number } {
  let capex = 0;
  let rated = 0;
  for (const s of e.sites) {
    capex += s.units.reduce((p, u) => p + u.capex, 0) + (s.battery?.capex ?? 0);
    rated += ratedOf(s);
  }
  return { capex, rated };
}

export { BRAND_BY_ENTITY };
