// 飯店事件（第二期）：觸發與選項結算。決定性：只用 (seed, 日, 實例) 的雜湊。
import type { GState, MallState } from "@coidle/shared";
import { addLog } from "../state";
import { createRng, hash32 } from "../rng";
import { pay } from "../wallet";
import { HOTEL_EVENTS, EVENT_DEADLINE_DAYS, type HotelEventDef, type HotelEventOption } from "../../../../shared/src/game/deep/hotelSpa";
import { labelHonest } from "../../../../shared/src/game/deep/hotelSpaRules";
import { SITES, type HotelDeep } from "../../../../shared/src/game/deep/hotelData";
import { gradeOf } from "../../../../shared/src/game/deep/hotelGrowth";
import { markIncident } from "./hotelGrowthSim";

const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
export const eventDef = (id: string): HotelEventDef | undefined => HOTEL_EVENTS.find((e) => e.id === id);

/** 口碑直接增減：用一批假評價加權進評分（delta 是評分點，正負） */
export function addRep(h: HotelDeep, delta: number): void {
  const w = Math.abs(delta) * 2;
  const r = delta > 0 ? 5 : 1;
  const n = h.rep.n + w;
  h.rep.rating = Math.min(5, Math.max(1, (h.rep.rating * h.rep.n + r * w) / n));
  h.rep.n = Math.min(400, n);
}

export interface EventEnv {
  day: number;
  /** 事業一天的成本（算費用倍數用） */
  dayCost: number;
  /** 今天的情況（觸發用） */
  cookCover: number;
  mealsServed: boolean;
  water: number;
  cond: number;
  hasSprings: boolean;
  compliance: number;
  storm?: boolean;
  rating?: number;
}

/** 今天會不會出事件（最多一件待處理）。回傳事件 id 或 null */
export function rollEvent(h: HotelDeep, seed: number, env: EventEnv): string | null {
  if (h.ev) return null;
  const rng = createRng(hash32(seed, 7));
  const month = new Date(env.day * 86_400_000).getUTCMonth() + 1;
  if (env.day >= (h.inspectAt ?? Infinity)) {
    h.inspectAt = env.day + 183;
    return "inspection";
  }
  const chef = h.staff?.cook;
  const p = (x: number): boolean => rng.next() < x;
  // 順序固定，每個事件各抽一次（亂數消耗固定，改一個條件不影響後面的抽）
  const hits: Record<string, boolean> = {
    food_poison: p(env.mealsServed ? 0.0012 * (month === 7 || month === 8 || month === 12 || month === 1 ? 1.5 : 1) * (1.4 - env.cookCover) : 0),
    onsen_break: p(env.hasSprings ? 0.002 * (1 + Math.max(0, 80 - env.cond) / 20) : 0),
    legionella: p(env.water < 75 ? 0.02 : 0),
    label_exposed: p(!labelHonest(h) ? 0.004 : 0),
    chef_poach: p(chef && chef.lv >= 3 && chef.n > 0 ? 0.0015 : 0),
    pipe_leak: p(env.cond < 60 ? 0.01 : 0),
    spring_decline: p((h.springs ?? []).some((x) => x.own && x.wear > 40) ? 0.003 : 0),
    typhoon: p(env.storm && month >= 7 && month <= 10 ? 0.4 : 0),
    epidemic: p(month === 12 || month <= 2 ? 0.0018 : 0),
    group_tour: p(h.channel.agent >= 10 ? 0.0025 : 0),
    celeb: p(gradeOf(h) >= 3 ? 0.0012 : 0),
    volcano: p(["hakone", "kusatsu", "beppu", "noboribetsu"].includes(h.site) ? 0.0007 : 0),
    snow_stranded: p((month === 12 || month <= 2) && ["kusatsu", "noboribetsu", "kinosaki", "kinugawa"].includes(h.site) ? 0.004 : 0),
    review_storm: p((env.rating ?? 4) < 3.4 ? 0.01 : 0.0006),
    inbound_tour: p((SITES[h.site].mix.inbound ?? 0) >= 10 ? 0.0025 : 0),
    fireworks: p(month === 8 ? 0.03 : 0),
    rival_cut: p(0.0018),
  };
  for (const id of Object.keys(hits)) if (hits[id]) return id;
  return null;
}

/** 套用一個選項。回傳錯誤字串或 null；auto＝沒人處理自動採預設 */
export function applyHotelOption(s: MallState, v: GState, h: HotelDeep, optId: string, day: number, seedKey: number, auto: boolean): string | null {
  const ev = h.ev && eventDef(h.ev.id);
  const opt = ev?.options.find((o) => o.id === optId);
  if (!ev || !opt) return "沒有這個選項";
  const dayCost = Math.max(v.last?.cost ?? 0, 50_000);
  const cost = Math.round(opt.costDays * dayCost);
  if (cost > 0) {
    pay(s, v, cost);
    s.today.fixed += cost;
    v.profit -= cost;
  }
  const roll = createRng(hash32(hash32(seedKey ^ 0x77a1, day), opt.id.charCodeAt(0) * 131 + ev.id.length)).next();
  let note = "";
  const hit = !!opt.risk && roll < opt.risk.p;
  const fineDays = (opt.risk && hit ? opt.risk.fine ?? 0 : 0) * 1;
  if (fineDays > 0) {
    const fine = Math.round(fineDays * dayCost);
    pay(s, v, fine);
    s.today.fixed += fine;
    v.profit -= fine;
    note += `，罰款／賠償 ${money(fine)}`;
  }
  const rep = (opt.rep ?? 0) + (hit ? opt.risk?.rep ?? 0 : 0);
  if (rep !== 0) addRep(h, rep / 10);
  const shut = (opt.shut ?? 0) + (hit ? opt.risk?.shut ?? 0 : 0);
  if (shut > 0) {
    h.shut = Math.max(h.shut ?? 0, day + shut);
    note += `，停業 ${shut} 天`;
  }
  const cb = (opt.closeBath ?? 0) + (hit ? opt.risk?.closeBath ?? 0 : 0);
  if (cb > 0) h.closeBath = Math.max(h.closeBath ?? 0, day + cb);
  if (opt.dem) h.mod = { until: day + opt.dem.days, dem: opt.dem.pct, cancel: h.mod && h.mod.until > day ? h.mod.cancel : 0, label: ev.title };
  if (opt.cancel) h.mod = { until: Math.max(day + opt.cancel.days, h.mod?.until ?? 0), dem: h.mod && h.mod.until > day ? h.mod.dem : 0, cancel: opt.cancel.add, label: ev.title };
  if (opt.count) h.cnt = { ...h.cnt, [opt.count]: (h.cnt?.[opt.count] ?? 0) + 1 };
  if (ev.id === "label_exposed") h.exposed = true;
  if (shut > 0 || (hit && fineDays > 0) || cb >= 7) markIncident(h, day);
  if (opt.cond) h.cond = Math.min(100, Math.max(0, h.cond + opt.cond));
  if (opt.water) h.water = Math.min(100, (h.water ?? 90) + opt.water);
  special(h, opt, day, roll);
  delete h.ev;
  addLog(s, "info", `${ev.icon} 飯店：${ev.title}→${opt.label}${auto ? "（沒人處理，自動採預設）" : ""}${note}。`);
  return null;
}

function special(h: HotelDeep, opt: HotelEventOption, day: number, roll: number): void {
  switch (opt.special) {
    case "declineFix":
    case "declineIgnore": {
      const sp = h.springs?.find((x) => x.own && x.wear > 40) ?? h.springs?.find((x) => x.own);
      if (sp) sp.flow = Math.max(20, Math.round(sp.flow * (opt.special === "declineFix" ? 1.1 : 0.8)));
      break;
    }
    case "declineEase": {
      const sp = h.springs?.find((x) => x.own && x.wear > 40) ?? h.springs?.find((x) => x.own);
      if (sp) {
        sp.mode = "mix";
        sp.wear = Math.max(0, sp.wear - 20);
      }
      break;
    }
    case "raise":
      h.cookRaise = true;
      break;
    case "letgo":
      if (h.staff?.cook) h.staff.cook.n = Math.max(0, h.staff.cook.n - 1);
      h.mealPen = { until: day + 20, pts: 10 };
      break;
    case "promote":
      h.mealPen = { until: day + 10, pts: 4 };
      break;
    case "delay":
      h.inspectAt = day + 7;
      break;
    case "prep":
      h.prep = 15;
      h.inspectAt = day + 1;
      break;
    case "inspect": {
      const c = (h.lic?.compliance ?? 90) + (h.prep ?? 0);
      delete h.prep;
      if (c < 70) {
        // 不合格：罰款（用口碑與暫停浴場表示）
        h.closeBath = Math.max(h.closeBath ?? 0, day + Math.ceil((70 - c) / 10));
        addRep(h, -0.3);
      }
      break;
    }
    case "fixLabel":
    case "confess":
      h.labelFlow = false;
      break;
    case "denyLabel":
      if (roll < 0.5) h.labelFlow = false;
      break;
  }
}

export const newEvent = (id: string, day: number): { id: string; deadline: number } => ({ id, deadline: day + EVENT_DEADLINE_DAYS });
