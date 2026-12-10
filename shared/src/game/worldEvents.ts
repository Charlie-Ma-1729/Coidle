// 共同事件排程（跟現實一樣：同一件事同一時間影響所有符合條件的商場，而不是每座各自擲骰）。
// 排程是「伺服器日／tick」的純函式：每座商場模擬到那個 tick 時各自套用（和供應衝擊 supplyShock.ts 同一套做法，所以商場落後也不會漏掉）。
//   region   同氣候區的商場一起遇到（沒有位置的商場當關東）
//   nation   全國一起（商場自己的條件，例如有沒有戲院區，仍然各自判斷）
//   supplier 用同一家主力供應商的商場一起遇到（漲價、醜聞…）
// 個別小事（慶生、失物招領…）沒有 scope，照舊各自隨機。
import { EVENTS, GAME_UTC_OFFSET_HOURS, TICKS_PER_DAY, TICKS_PER_HOUR } from "./data";
import { calendarDay } from "./calendar";
import { EVENT_LOCAL } from "./eventRegional";
import { SITE_ZONES, SITE_ZONE_IDS, type SiteZoneId } from "./site/zones";
import { SUPPLIERS } from "./supply";
import { dayWeather, isWet } from "./weather";
import { dayOfTick } from "./time";
import type { EventDef } from "./types";

const SEED = 0x7e5a3c19;
/** 遊戲日的第 0 點對應的 tick（遊戲時鐘是 UTC+9） */
const dayStartTick = (day: number): number => day * TICKS_PER_DAY - GAME_UTC_OFFSET_HOURS * TICKS_PER_HOUR;
/** 每個權重單位、每天大約幾次（約等於原本個別隨機時，一座商場感受到的頻率） */
const RATE_PER_WEIGHT_DAY = 0.025;

export interface WorldEventHit {
  def: EventDef;
  tick: number;
  /** 區域事件發生的氣候區；沒有位置的商場（全國基準天氣）是 undefined 加上 def.scope === "region" */
  zone?: SiteZoneId;
  supplierId?: string;
}

function mix(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
}
function stream(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SHARED_EVENTS: EventDef[] = EVENTS.filter((e) => e.scope);

/** 某個事件對某個 key（區域／全國／供應商）在第 day 天有沒有發生；有就回傳 tick */
function fireTick(def: EventDef, keyId: string, weightMult: number, months: number[] | undefined, day: number): number | null {
  const cal = calendarDay(day);
  if (months && !months.includes(cal.m)) return null;
  const [h0, h1] = def.when?.hours ?? (def.fixedDate ? [20, 23] : [0, 24]);
  if (def.fixedDate) {
    if (cal.m !== def.fixedDate[0] || cal.d !== def.fixedDate[1]) return null;
    const r = stream(mix(mix(SEED, hashStr(def.id)), day));
    return dayStartTick(day) + Math.floor((h0 + r() * (h1 - h0)) * TICKS_PER_HOUR);
  }
  const cd = Math.max(1, Math.round(def.cooldownTicks / TICKS_PER_DAY));
  const slot = Math.floor(day / cd);
  const r = stream(mix(mix(SEED, hashStr(def.id)), mix(hashStr(keyId), slot)));
  if (r() >= Math.min(0.9, RATE_PER_WEIGHT_DAY * def.weight * weightMult * cd)) return null;
  if (slot * cd + Math.floor(r() * cd) !== day) return null;
  return dayStartTick(day) + Math.floor((h0 + r() * (h1 - h0)) * TICKS_PER_HOUR);
}

const MONTH_BASE_TEMP = [6, 6, 10, 15, 20, 23, 27, 29, 25, 19, 13, 8];

/**
 * 天氣觸發的事件（天氣是唯一真相）：這一天這區的天氣符合條件才發生，不擲骰。
 * 回傳當天發生的 tick（本地時間幾點），沒有就 null。
 */
function weatherFireTick(def: EventDef, zone: SiteZoneId | undefined, months: number[] | undefined, day: number): number | null {
  const cal = calendarDay(day);
  if (months && !months.includes(cal.m)) return null;
  const w = dayWeather(day, zone);
  const base = (MONTH_BASE_TEMP[cal.m - 1] ?? 15) + (zone ? SITE_ZONES[zone].tempOffset : 0);
  let ok = false;
  let hour = 9;
  switch (def.trigger) {
    case "typhoon":
      ok = w.typhoon?.day === 0;
      hour = 8 + (day % 3); // 登陸前的上午預警（風雨最早 12 點起）
      break;
    case "rain_streak":
      ok = isWet(w) && isWet(dayWeather(day - 1, zone)) && isWet(dayWeather(day - 2, zone)) && !isWet(dayWeather(day - 3, zone));
      break;
    case "cold":
      ok = w.temp <= base - 3 && dayWeather(day - 1, zone).temp > base - 3;
      break;
    case "heat":
      ok = w.temp >= base + 3 && dayWeather(day - 1, zone).temp < base + 3;
      break;
  }
  return ok ? dayStartTick(day) + hour * TICKS_PER_HOUR : null;
}

const dayCache = new Map<number, WorldEventHit[]>();

/** 第 day 天（伺服器日）會發生的所有共同事件（已排好、不含各商場自己的條件） */
export function worldEventsOnDay(day: number): WorldEventHit[] {
  const hit = dayCache.get(day);
  if (hit) return hit;
  const out: WorldEventHit[] = [];
  for (const def of SHARED_EVENTS) {
    if (def.scope === "region") {
      // 加上「沒有位置」（全國基準天氣）的商場；它沒有區域改寫
      for (const zone of [...SITE_ZONE_IDS, undefined]) {
        const l = zone ? EVENT_LOCAL[def.id]?.[zone] : undefined;
        if (l?.skip) continue;
        const months = l?.months ?? def.when?.months;
        const t = def.trigger ? weatherFireTick(def, zone, months, day) : fireTick(def, zone ?? "base", l?.w ?? 1, months, day);
        if (t !== null) out.push({ def, tick: t, ...(zone ? { zone } : {}) });
      }
    } else if (def.scope === "nation") {
      const t = fireTick(def, "nation", 1, def.when?.months, day);
      if (t !== null) out.push({ def, tick: t });
    } else if (def.scope === "supplier") {
      for (const sup of SUPPLIERS) {
        if (sup.family !== def.needsFamily) continue;
        const t = fireTick(def, sup.id, 1, def.when?.months, day);
        if (t !== null) out.push({ def, tick: t, supplierId: sup.id });
      }
    }
  }
  if (dayCache.size > 400) dayCache.clear();
  dayCache.set(day, out);
  return out;
}

/** 這個 tick 發生、且與這個區域有關的共同事件（zone 是 undefined＝沒有位置的商場；供應商事件不分區，由商場自己比對主力供應商） */
export function worldEventsAtTick(tick: number, zone: SiteZoneId | undefined): WorldEventHit[] {
  const day = dayOfTick(tick);
  const all = worldEventsOnDay(day);
  if (all.length === 0) return all;
  return all.filter((h) => h.tick === tick && (h.def.scope !== "region" || h.zone === zone));
}
