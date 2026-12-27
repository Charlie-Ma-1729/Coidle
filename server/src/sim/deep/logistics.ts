// logistics 的深度模擬（server 端）。設計見 docs/venture-logistics.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「logistics」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫；act 處理 ventureAct 指令。
// 狀態在 v.deep.logistics（可選欄位；沒有就是舊事業，走舊的 spec.day 公式，要玩家按「升級調度系統」才切換）。
import { LOGI_ZONE_OF_SITE, ventureRevMult, SITE_FEATURE, activeSupplyShocks, shockIsLive, worldEntity, zoneOfSite, type GCtx, type GDay, type GState, type MallState, ventureCapexMult } from "@coidle/shared";
import { LG, PERMITS, ROUTES, SHIPPER_BY_ENTITY, VEHICLES, canCarry, ZONE_BY_ID, ROUTE_BY_ID, VEHICLE_BY_ID, VEHICLE_REFUND, WAREHOUSE_BY_ID, WAREHOUSE_MAX, WAREHOUSE_REFUND, fuelIndex, strHash, u01 } from "../../../../shared/src/game/deep/logistics";
import { LG_EVENTS, LG_EVENT_BY_ID, type LgEventOption } from "../../../../shared/src/game/deep/logisticsEvents";
import { AR, fleetCount, fleetTotal, logiLocalGroup, routeUnlocked, runLogisticsDay, shipperUnlocked, whCount, type ShockMap } from "../../../../shared/src/game/deep/logisticsSim";
import { DEFAULT_CREW, type LogisticsExt } from "../../../../shared/src/game/deep/logisticsTypes";
import { CONTRACT_DAYS, CONTRACT_PRICE, TECH_BY_ID, contractCap, contractOffers } from "../../../../shared/src/game/deep/logisticsTech";
import { fleetAt, materializeHome, settleFleet, transferQuote, zoneHops } from "../../../../shared/src/game/deep/logisticsQual";
import { addLog } from "../state";
import { credit, pay, walletOf } from "../wallet";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

export const lgOf = (v: GState): LogisticsExt | undefined => v.deep?.logistics as LogisticsExt | undefined;

/** 商場位置 → 物流總部地方（沒有位置＝近畿） */
export const logiHqOf = (s: MallState): string => {
  const z = zoneOfSite(s.site);
  return SITE_FEATURE.enabled && z ? (LOGI_ZONE_OF_SITE[z] ?? "kinki") : "kinki";
};

export function newLogistics(hq = "kinki"): LogisticsExt {
  // 起步線：近畿＝大阪市內與灣岸線；其他地方＝該地方路線群裡開線費最低的兩條
  const local = logiLocalGroup(hq);
  const starters = hq === "kinki" ? ["rk_osaka", "rk_bay"] : ROUTES.filter((r) => r.group === local).sort((a, b) => a.openFee - b.openFee || (a.id < b.id ? -1 : 1)).slice(0, 2).map((r) => r.id);
  return {
    v: 1,
    region: hq,
    bases: [hq],
    ...(hq === "kinki" ? {} : { hq }),
    permit: 3,
    routes: Object.fromEntries(starters.map((id) => [id, { open: true, price: LG.defaultPrice }])),
    fleet: {},
    wh: {},
    rent: {},
    crew: { ...DEFAULT_CREW },
    policy: { maint: "repair", insure: 0 },
    rep: LG.repStart,
    score: 0.95,
    trips: 0,
  };
}

/** 全服供應衝擊 → 貨量倍率表（供應商 id 與 family:<家族>） */
export function shockMap(tick: number): ShockMap {
  const out: ShockMap = {};
  for (const [supId, sh] of activeSupplyShocks(tick)) {
    if (!shockIsLive(sh, tick)) continue;
    if (sh.kind === "price_spike" || sh.kind === "typhoon") continue;
    const m = clamp(sh.fill, 0.3, 1);
    out[supId] = m;
    const fk = `family:${sh.family}`;
    out[fk] = Math.min(out[fk] ?? 1, m);
  }
  return out;
}

/** 付費並記帳（和 ventureOps 同一套：進當日固定成本、記到事業損益） */
function spend(s: MallState, v: GState, n: number): void {
  pay(s, v, n);
  s.today.fixed += n;
  v.profit -= n;
}
function receive(s: MallState, v: GState, n: number): void {
  credit(s, v, n);
  s.today.repairs = Math.max(0, s.today.repairs - n); // 賣出回收款沖掉當天費用，不當營收
  v.profit += n;
}

function applyOption(s: MallState, v: GState, st: LogisticsExt, opt: LgEventOption, evId: string, day: number, auto: boolean): Err {
  const ev = LG_EVENT_BY_ID[evId];
  if (!ev) return "沒有這個事件";
  const dayCost = Math.max(v.last?.cost ?? 0, 50_000);
  const cost = Math.round(opt.costDays * dayCost);
  if (cost > 0) {
    if (!auto && walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
    spend(s, v, cost);
  }
  let note = "";
  if (opt.rep) st.rep = clamp(st.rep + opt.rep, 0, 100);
  if (opt.fatigue) st.crew.fatigue = clamp(st.crew.fatigue + opt.fatigue, 0, 100);
  if (opt.sales) st.fx = { until: day + opt.sales.days, share: opt.sales.share, shipperMult: opt.sales.shipperMult };
  if (opt.down) st.down = { until: day + opt.down.days, frac: opt.down.frac };
  if (opt.risk) {
    const roll = u01(s.seed ^ strHash(evId + opt.id), day, st.trips | 0);
    if (roll < opt.risk.p) {
      if (opt.risk.fineDays) {
        const fine = Math.round(opt.risk.fineDays * dayCost);
        spend(s, v, fine);
        st.lastViol = day;
        note += `，花了 ${money(fine)}`;
      }
      if (opt.risk.rep) st.rep = clamp(st.rep + opt.risk.rep, 0, 100);
      if (opt.risk.sales) st.fx = { until: day + opt.risk.sales.days, share: opt.risk.sales.share };
      if (opt.risk.down) st.down = { until: day + opt.risk.down.days, frac: opt.risk.down.frac };
      if (!note) note = "，狀況沒有完全避開";
    }
  }
  delete st.ev;
  addLog(s, "info", `${ev.icon} 物流：${ev.title}→${opt.label}${auto ? "（沒人處理，自動採預設）" : ""}${note}。`);
  return null;
}

/** 到期的應收帳款收現（少數倒帳；貨物保險分擔），今天長約的運費記成應收。框架之後照常入帳整天營收，所以這裡先把應收的部分扣回 */
export function settleReceivables(s: MallState, v: GState, st: LogisticsExt, day: number, deferred: { entity: string; amount: number; days: number }[]): void {
  const keep: NonNullable<LogisticsExt["ar"]> = [];
  for (const x of st.ar ?? []) {
    if (x.due > day) {
      keep.push(x);
      continue;
    }
    let got = x.amount;
    if (u01(s.seed ^ strHash(x.entity), x.due, 0xbad) < AR.badP) {
      const covered = st.policy.insure === 2 ? 0.9 : st.policy.insure === 1 ? 0.5 : 0;
      const lost = Math.round(x.amount * (1 - covered));
      got -= lost;
      v.profit -= lost;
      st.badDebt = (st.badDebt ?? 0) + lost;
      addLog(s, "info", `🚚 物流：有一筆長約運費收不回來，損失 ${money(lost)}。`);
    }
    credit(s, v, got);
  }
  for (const d of deferred) {
    const amount = Math.min(Math.round(d.amount * ventureRevMult("logistics")), Math.max(0, Math.floor(walletOf(s, v))));
    if (amount <= 0) continue;
    pay(s, v, amount);
    keep.push({ due: day + d.days, amount, entity: d.entity });
  }
  if (keep.length) st.ar = keep;
  else delete st.ar;
}

export const logisticsSim: DeepSim = {
  init(s, v) {
    v.deep ??= {};
    v.deep.logistics ??= newLogistics(logiHqOf(s));
  },

  daily(s: MallState, v: GState, key: string, c: GCtx, base: GDay): GDay {
    const st = lgOf(v);
    if (!st) return base; // 舊事業：照舊
    const day = c.day;
    // 逾時的專屬事件採預設
    if (st.ev && st.ev.deadline <= day) {
      const ev = LG_EVENT_BY_ID[st.ev.id];
      const opt = ev?.options.find((o) => o.id === ev.defaultOption);
      if (ev && opt) applyOption(s, v, st, opt, ev.id, day, true);
      else delete st.ev;
    }
    const out = runLogisticsDay(v, st, { day, c, seed: s.seed, shocks: shockMap(s.tick), salt: strHash(key) });
    for (const n of out.notes) addLog(s, "info", `🚚 物流：${n}。`);
    // 抽新的專屬事件
    const active = fleetTotal(v, st) > 0;
    if (!st.ev && active && u01(s.seed ^ strHash(key), day, 0x11e7) * 100 < LG.eventPct) {
      const eligible = LG_EVENTS.filter((e) => e.when({ c, st }));
      if (eligible.length > 0) {
        const ev = eligible[Math.floor(u01(s.seed ^ strHash(key), day, 0x22e8) * eligible.length)]!;
        st.ev = { id: ev.id, deadline: day + LG.eventDays };
        addLog(s, "info", `${ev.icon} 物流：${ev.title}。${LG.eventDays} 天內處理，沒處理就採預設。`);
      }
    }
    settleReceivables(s, v, st, day, out.deferred);
    out.day.m.ar = Math.round((st.ar ?? []).reduce((n, x) => n + x.amount, 0));
    return out.day;
  },

  act(s, v, _key, action, args, day): Err {
    const st = lgOf(v);
    if (action === "upgrade") {
      if (st) return "調度系統已經啟用";
      v.deep ??= {};
      v.deep.logistics = newLogistics(logiHqOf(s));
      addLog(s, "info", "🚚 物流：升級調度系統，改用貨單撮合。");
      return null;
    }
    if (!st) return "請先升級調度系統";
    const level = s.level;
    switch (action) {
      case "route": {
        const id = String(args.id ?? "");
        const r = ROUTE_BY_ID[id];
        if (!r) return "沒有這條路線";
        const cur = (st.routes[id] ??= { open: false });
        cur.price ??= LG.defaultPrice;
        if (args.open !== undefined) {
          const open = !!args.open;
          if (open && !cur.open) {
            if (!routeUnlocked(st, r)) return r.permit > st.permit ? `需要許可 P${r.permit}` : "這個區域要先設營業所才能跑（之後的版本開放）";
            if (r.openFee > 0) {
              if (walletOf(s, v) < r.openFee) return `資金不足（開線費 ${money(r.openFee)}）`;
              spend(s, v, r.openFee);
            }
          }
          cur.open = open;
        }
        if (args.price !== undefined) {
          const p = Number(args.price);
          if (!Number.isFinite(p) || p < 0.7 || p > 1.5) return "倍率要在 0.7–1.5 之間";
          cur.price = Math.round(p * 100) / 100;
        }
        if (args.floor !== undefined) {
          const f = Number(args.floor);
          if (!Number.isFinite(f) || f < 0 || f > 20_000) return "最低接單價要在 0–20,000 之間";
          cur.floor = Math.round(f);
        }
        return null;
      }
      case "fleet": {
        const id = String(args.id ?? "");
        const def = VEHICLE_BY_ID[id];
        if (!def) return "沒有這種車";
        const n = Number(args.n);
        if (!Number.isInteger(n) || n < 0) return "數量無效";
        const cur = fleetCount(v, st, id);
        if (n > cur) {
          if (def.permit > st.permit) return `需要許可 P${def.permit}`;
          if (fleetTotal(v, st) - cur + n > LG.fleetMax(level)) return `以現在的規模，車隊最多 ${LG.fleetMax(level)} 輛`;
          const cost = (n - cur) * def.price;
          if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
          spend(s, v, cost);
        } else if (n < cur) {
          receive(s, v, (cur - n) * def.price * (id === "trucks" ? 0.35 / ventureCapexMult("logistics") : VEHICLE_REFUND));
        }
        if (id === "trucks") v.assets.trucks = n;
        else st.fleet[id] = n;
        settleFleet(v, st, day);
        return null;
      }
      case "warehouse": {
        const id = String(args.id ?? "");
        const def = WAREHOUSE_BY_ID[id];
        if (!def) return "沒有這種倉庫";
        const n = Number(args.n);
        if (!Number.isInteger(n) || n < 0) return "數量無效";
        const max = id === "cold" ? Math.max(0, Math.min(WAREHOUSE_MAX, level - 3)) : WAREHOUSE_MAX;
        const cur = whCount(v, st, id);
        if (n > cur) {
          if (def.permit > st.permit) return `需要許可 P${def.permit}`;
          if (n > max) return `以現在的規模，${def.name}最多 ${max} 座`;
          const cost = (n - cur) * def.price;
          if (walletOf(s, v) < cost) return `資金不足（要 ${money(cost)}）`;
          spend(s, v, cost);
        } else if (n < cur) {
          receive(s, v, (cur - n) * def.price * WAREHOUSE_REFUND);
        }
        if (id === "cold") v.assets.cold = n;
        else st.wh[id] = n;
        return null;
      }
      case "rent": {
        const id = String(args.id ?? "");
        const def = WAREHOUSE_BY_ID[id];
        const m = Number(args.mult);
        if (!def || def.pallets <= 0) return "這種倉庫不出租";
        if (!Number.isFinite(m) || m < 0.7 || m > 1.5) return "倍率要在 0.7–1.5 之間";
        st.rent[id] = Math.round(m * 100) / 100;
        return null;
      }
      case "policy": {
        if (args.wage !== undefined) {
          const w = Number(args.wage);
          if (!Number.isFinite(w) || w < 0.85 || w > 1.25) return "薪資倍率要在 0.85–1.25 之間";
          st.crew.wage = Math.round(w * 100) / 100;
        }
        if (args.overtime !== undefined) {
          const o = Number(args.overtime);
          if (!Number.isFinite(o) || o < 0 || o > 0.3) return "加班上限要在 0–0.3 之間";
          st.crew.overtime = Math.round(o * 100) / 100;
        }
        if (args.maint !== undefined) {
          if (args.maint !== "prevent" && args.maint !== "repair") return "維修策略無效";
          st.policy.maint = args.maint;
        }
        if (args.insure !== undefined) {
          const i = Number(args.insure);
          if (i !== 0 && i !== 1 && i !== 2) return "保險等級無效";
          st.policy.insure = i;
        }
        if (args.internal !== undefined) {
          const n = Number(args.internal);
          if (n !== 0 && n !== 1 && n !== 2) return "內部運量保留等級無效";
          st.internal = n;
        }
        if (args.outsource !== undefined) {
          const o = Number(args.outsource);
          if (!Number.isFinite(o) || o < 0 || o > 1) return "轉包比例要在 0–1 之間";
          if (o > 0 && st.permit < 6) return "轉包要許可 P6";
          st.outsource = Math.round(o * 100) / 100;
        }
        if (args.hedge !== undefined) {
          const d = Number(args.hedge);
          if (d === 0) delete st.hedge;
          else if (d === 7 || d === 14 || d === 30) st.hedge = { until: day + d, index: Math.round(Math.min(1.5, fuelIndex(day) * 1.03) * 100) / 100 };
          else return "避險天數只有 7／14／30";
        }
        return null;
      }
      case "base": {
        const z = ZONE_BY_ID[String(args.region ?? "")];
        if (!z) return "沒有這個地方";
        const has = st.bases.includes(z.id);
        if (args.close) {
          if (!has) return "這裡沒有營業所";
          if (z.id === (st.hq ?? "kinki")) return `總部所在的${z.name}不能關`;
          if (st.region === z.id) return "營運重心不能關，先改重心";
          if (Object.entries(st.routes).some(([id, r]) => r.open && ROUTE_BY_ID[id]?.group === z.id)) return "這個地方還有開通的路線，先關線";
          if (st.home && (Object.values(st.home[z.id] ?? {}).some((n) => n > 0) || (st.moving ?? []).some((m) => m.to === z.id))) return "這個營業所還有常駐的車，先調走";
          st.bases = st.bases.filter((b) => b !== z.id);
          return null;
        }
        if (has) return "已經有營業所了";
        if (z.permit === 0) return `${z.name}目前沒有可跑的路線`;
        if (z.permit > st.permit) return `${z.name}要許可 P${z.permit} 才能設營業所`;
        if (z.fee > 0) {
          if (walletOf(s, v) < z.fee) return `資金不足（開辦費 ${money(z.fee)}）`;
          spend(s, v, z.fee);
        }
        st.bases = [...st.bases, z.id];
        st.qual = { ...(st.qual ?? {}), [z.id]: { grade: "D", pts: 0, since: day } };
        addLog(s, "info", `🚚 物流：在${z.name}開了營業所（入札資格從 D 級起算）。`);
        return null;
      }
      case "hub": {
        const id = String(args.region ?? "");
        if (!st.bases.includes(id)) return "要先在那裡設營業所";
        if (st.home) materializeHome(v, st);
        st.region = id;
        return null;
      }
      case "zone": {
        const id = String(args.region ?? "");
        const p = Number(args.priority);
        if (!ZONE_BY_ID[id]) return "沒有這個地方";
        if (!Number.isFinite(p) || p < 0.5 || p > 1.5) return "優先度要在 0.5–1.5 之間";
        st.zonePri = { ...(st.zonePri ?? {}), [id]: Math.round(p * 100) / 100 };
        return null;
      }
      case "permit": {
        const to = Number(args.to);
        const def = PERMITS.find((x) => x.to === to);
        if (!def) return "沒有這個許可";
        if (to !== st.permit + 1) return `要一階一階申請（下一階是 P${st.permit + 1}）`;
        if (st.permitUntil) return "已經有一份許可在申請中";
        if (level < def.minLevel) return `商場要 Lv.${def.minLevel} 才能申請 P${to}`;
        if (st.rep < def.minRep) return `信用要 ${def.minRep} 以上（現在 ${Math.round(st.rep)}）`;
        if (st.trips < def.minTrips) return `累計趟數要 ${def.minTrips.toLocaleString("en-US")}（現在 ${Math.round(st.trips)}）`;
        if (def.minXp && (v.xp[def.minXp.line] ?? 0) < def.minXp.n) return `${def.minXp.line === "freight" ? "貨運" : "倉儲"}專精要累積 ${def.minXp.n}（現在 ${Math.round(v.xp[def.minXp.line] ?? 0)}）`;
        if (def.minTechs && (st.tech?.length ?? 0) < def.minTechs) return `要研發 ${def.minTechs} 項技術（現在 ${st.tech?.length ?? 0}）`;
        if (def.holdDays && day - (st.permitAt ?? day) < def.holdDays) return `P${st.permit} 要持有滿 ${def.holdDays} 天（還差 ${def.holdDays - (day - (st.permitAt ?? day))} 天）`;
        if (def.noMajor && st.lastMajor !== undefined && st.lastMajor >= (st.permitAt ?? 0)) return "持有期間發生過重大事故，不能申請";
        if (walletOf(s, v) < def.fee) return `資金不足（申請費 ${money(def.fee)}）`;
        spend(s, v, def.fee);
        st.permitUntil = { to, at: day + def.days };
        addLog(s, "info", `🚚 物流：送出 P${to}「${def.name}」申請，${def.days} 天後核發。`);
        return null;
      }
      case "dispatch": {
        // 把車從一個營業所調到另一個（轉運）：要付運費、途中幾天不能出車；第一次調派就啟用「營業所常駐制」
        const id = String(args.id ?? "");
        const from = String(args.from ?? "");
        const to = String(args.to ?? "");
        const n = Number(args.n);
        if (!VEHICLE_BY_ID[id]) return "沒有這種車";
        if (!st.bases.includes(from) || !st.bases.includes(to)) return "兩端都要有營業所";
        if (from === to) return "起訖是同一個營業所";
        if (!Number.isInteger(n) || n <= 0) return "數量無效";
        if (!st.home) materializeHome(v, st);
        if (fleetAt(v, st, from, id) < n) return `${ZONE_BY_ID[from]?.name}營業所只有 ${fleetAt(v, st, from, id)} 輛可調`;
        if ((st.moving ?? []).length >= 12) return "轉運中的批次太多了，等一批到站再調";
        const q = transferQuote(from, to, id, n);
        if (walletOf(s, v) < q.cost) return `資金不足（轉運費 ${money(q.cost)}）`;
        spend(s, v, q.cost);
        if (from !== st.region) st.home![from]![id] = (st.home![from]![id] ?? 0) - n;
        (st.moving ??= []).push({ id, n, to, at: day + q.days });
        addLog(s, "info", `🚚 物流：${n} 輛${VEHICLE_BY_ID[id]!.name}從${ZONE_BY_ID[from]!.name}轉運到${ZONE_BY_ID[to]!.name}（${zoneHops(from, to).toFixed(1)} 站，${q.days} 天，運費 ${money(q.cost)}）。`);
        return null;
      }
      case "tech": {
        const t = TECH_BY_ID[String(args.id ?? "")];
        if (!t) return "沒有這項技術";
        if (st.tech?.includes(t.id)) return "已經研發完了";
        if (st.techUntil) return `研發中：${TECH_BY_ID[st.techUntil.id]?.name ?? st.techUntil.id}（一次只能一項）`;
        if (t.permit && st.permit < t.permit) return `需要許可 P${t.permit}`;
        if (walletOf(s, v) < t.cost) return `資金不足（研發費 ${money(t.cost)}）`;
        spend(s, v, t.cost);
        st.techUntil = { id: t.id, at: day + t.days };
        addLog(s, "info", `🚚 物流：開始研發「${t.name}」，${t.days} 天完成。`);
        return null;
      }
      case "contract": {
        const op = String(args.op ?? "");
        const list = (st.contracts ??= []);
        const id = String(args.id ?? "");
        const days = Number(args.days ?? 60);
        if (op === "sign") {
          if (!(CONTRACT_DAYS as readonly number[]).includes(days)) return "期間只有 30／60／90 天";
          const offer = contractOffers(st, (sh) => shipperUnlocked(st, sh), (rid) => !!ROUTE_BY_ID[rid] && routeUnlocked(st, ROUTE_BY_ID[rid]!)).find((o) => o.id === id);
          if (!offer) return "沒有這份長約（貨主還沒解鎖、或路線沒開通）";
          if (list.some((x) => x.id === id && x.until > day)) return "已經簽了這份長約";
          if (list.filter((x) => x.until > day).length >= contractCap(st.permit)) return `長約張數已滿（目前許可上限 ${contractCap(st.permit)} 張）`;
          const shp = SHIPPER_BY_ENTITY[offer.entity]!;
          if (!VEHICLES.some((veh) => fleetCount(v, st, veh.id) > 0 && canCarry(veh, ROUTE_BY_ID[offer.route]!, shp.tags))) return "車隊裡沒有能載這種貨的車，簽了只會賠違約金";
          if (st.rep < offer.minRep) return `信用要 ${offer.minRep} 以上（現在 ${Math.round(st.rep)}）`;
          list.push({ id, entity: offer.entity, route: offer.route, jobs: offer.jobs, price: CONTRACT_PRICE, since: day, until: day + days });
          addLog(s, "info", `🚚 物流：簽下長約（${worldEntity(offer.entity)?.name ?? offer.entity}・${ROUTE_BY_ID[offer.route]?.name}，每天保證 ${offer.jobs} 趟，${days} 天）。`);
          return null;
        }
        const cur = list.find((x) => x.id === id && x.until > day);
        if (!cur) return "沒有這份長約";
        if (op === "renew") {
          if (!(CONTRACT_DAYS as readonly number[]).includes(days)) return "期間只有 30／60／90 天";
          cur.until += days;
          return null;
        }
        if (op === "cut") {
          const r = ROUTE_BY_ID[cur.route]!;
          const fine = Math.round(5 * cur.jobs * r.fare * LG.fare * cur.price);
          if (walletOf(s, v) < fine) return `資金不足（提前終止違約金 ${money(fine)}）`;
          spend(s, v, fine);
          st.contracts = list.filter((x) => x !== cur);
          st.rep = clamp(st.rep - 2, 0, 100);
          return null;
        }
        return "長約動作無效（sign／renew／cut）";
      }
      case "event": {
        if (!st.ev) return "現在沒有待處理的調度事件";
        const ev = LG_EVENT_BY_ID[st.ev.id];
        const opt = ev?.options.find((o) => o.id === String(args.option ?? ""));
        if (!ev || !opt) return "沒有這個選項";
        return applyOption(s, v, st, opt, ev.id, day, false);
      }
    }
    return "沒有這個動作";
  },
};
