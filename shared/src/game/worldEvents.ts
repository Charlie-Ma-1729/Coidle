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

const dayCache = new Map<number, WorldEventHit[]>();

/** 第 day 天（伺服器日）會發生的所有共同事件（已排好、不含各商場自己的條件） */
export function worldEventsOnDay(day: number): WorldEventHit[] {
  const hit = dayCache.get(day);
  if (hit) return hit;
  const out: WorldEventHit[] = [];
  for (const def of SHARED_EVENTS) {
    if (def.scope === "region") {
      for (const zone of SITE_ZONE_IDS) {
        const l = EVENT_LOCAL[def.id]?.[zone];
        if (l?.skip) continue;
        const wm = (l?.w ?? 1) * (def.id === "typhoon_warning" ? SITE_ZONES[zone].typhoon : 1);
        const t = fireTick(def, zone, wm, l?.months ?? def.when?.months, day);
        if (t !== null) out.push({ def, tick: t, zone });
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

/** 這個 tick 發生、且與這個區域有關的共同事件（供應商事件不分區，由商場自己比對主力供應商） */
export function worldEventsAtTick(tick: number, zone: SiteZoneId): WorldEventHit[] {
  const day = dayOfTick(tick);
  const all = worldEventsOnDay(day);
  if (all.length === 0) return all;
  return all.filter((h) => h.tick === tick && (h.zone === undefined || h.zone === zone));
}
