// hotel 的深度模擬（server 端）。設計見 docs/venture-hotel.md；框架見 docs/venture-deep-framework.md。
// 這個檔案歸「hotel」那個子對話所有。daily 在 spec.day 之後、入帳之前呼叫；act 處理 ventureAct 指令。
// 狀態全在 v.deep.hotel（可選欄位、不遷移）：沒有這份狀態的舊飯店 daily 原樣放行，act 只接受 chooseSite（升級為新版）。
import type { GState, MallState } from "@coidle/shared";
import { baseKind } from "@coidle/shared";
import {
  BUILDABLE,
  CHANNEL_IDS,
  HOME_SITES,
  MEAL_IDS,
  ROOM_IDS,
  ROOM_TYPES,
  SITES,
  SITE_IDS,
  TUNE,
  type CancelPolicy,
  type ChannelId,
  type HotelDeep,
  type MealId,
  type RateMode,
  type RoomId,
  type ShiftLevel,
  type SiteId,
} from "../../../../shared/src/game/deep/hotelData";
import { bookedByDay, newHotelDeep, roomCap, totalRooms } from "../../../../shared/src/game/deep/hotelRules";
import { walletOf, credit, pay } from "../wallet";
import { hotelDay, hotelOf, reconcileRooms } from "./hotelDaily";
import type { DeepSim } from "./index";

type Err = string | null;
const money = (n: number) => `¥${Math.round(n).toLocaleString("en-US")}`;
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** 同一個商場裡其他飯店用掉的溫泉地（同集團不可重複） */
function usedSites(s: MallState, selfKey: string): Set<SiteId> {
  const out = new Set<SiteId>();
  for (const [k, raw] of Object.entries((s.ventures ?? {}) as Record<string, GState>)) {
    if (k === selfKey || baseKind(k) !== "hotel") continue;
    const h = hotelOf(raw);
    if (h) out.add(h.site);
  }
  return out;
}

function pickSite(s: MallState, key: string): SiteId {
  const used = usedSites(s, key);
  return HOME_SITES.find((x) => !used.has(x)) ?? SITE_IDS.find((x) => !used.has(x)) ?? "arima";
}

/** 花錢：從事業自己的口袋出，記到當天費用與事業損益 */
function spend(s: MallState, v: GState, n: number): Err {
  if (n <= 0) return null;
  if (walletOf(s, v) < n) return `資金不足（要 ${money(n)}）`;
  pay(s, v, n);
  s.today.fixed += n;
  v.profit -= n;
  return null;
}

function setRooms(v: GState, h: HotelDeep): void {
  v.assets.rooms = totalRooms(h);
}

export const hotelSim: DeepSim = {
  init(s, v, key) {
    v.deep ??= {};
    v.deep.hotel = newHotelDeep(pickSite(s, key));
    setRooms(v, v.deep.hotel as HotelDeep); // 讓通用的事件（食安、颱風…）照常觸發
  },

  daily(s, v, key, c, base) {
    return hotelDay(s, v, key, c, base);
  },

  act(s, v, key, action, args, day) {
    let h = hotelOf(v);
    if (action === "chooseSite") {
      const site = String(args.site ?? "") as SiteId;
      if (!SITES[site]) return "沒有這個溫泉地";
      if (usedSites(s, key).has(site)) return "集團裡已經有旅館在那個溫泉地了";
      if (!h) {
        // 舊飯店升級為新版：原有客房全部算雙床房
        v.deep ??= {};
        h = newHotelDeep(site);
        h.rooms = { twin: Math.max(1, v.assets.rooms ?? 6) };
        v.deep.hotel = h;
        setRooms(v, h);
        return null;
      }
      if (h.stat.nights > 0) return "已經開始營業了，不能換溫泉地";
      if (h.site === site) return null;
      if (totalRooms(h) > SITES[site].roomMax) return "客房數超過那個溫泉地的上限";
      const fee = Math.round(TUNE.VENTURE_COST * TUNE.ENTRY_COST * SITES[site].dist);
      const e = spend(s, v, fee);
      if (e) return e;
      // 開張前的預約全部退款
      for (const p of h.pipe) pay(s, v, p.d);
      h.escrow = 0;
      h.pipe = [];
      h.site = site;
      return null;
    }
    if (!h) return "這間飯店還是舊版，先在「溫泉地」選一處升級";
    reconcileRooms(v, h);
    switch (action) {
      case "setRates": {
        const mode = args.mode === undefined ? h.rate.mode : (String(args.mode) as RateMode);
        if (mode !== "fixed" && mode !== "season" && mode !== "demand") return "房價模式無效";
        const mult: Partial<Record<RoomId, number>> = { ...h.rate.mult };
        if (args.mult !== undefined) {
          if (!isObj(args.mult)) return "倍率格式無效";
          for (const [r, raw] of Object.entries(args.mult)) {
            if (!ROOM_IDS.includes(r as RoomId)) return "沒有這個房型";
            if (typeof raw !== "number" || !Number.isFinite(raw) || raw < 0.7 || raw > 1.5) return "倍率要在 0.7–1.5 之間";
            mult[r as RoomId] = Math.round(raw * 100) / 100;
          }
        }
        h.rate = { mode, mult };
        return null;
      }
      case "setMealPlans": {
        if (!isObj(args.plans)) return "餐方案格式無效";
        const plans = { ...h.plans };
        for (const [r, m] of Object.entries(args.plans)) {
          if (!ROOM_IDS.includes(r as RoomId)) return "沒有這個房型";
          if (!MEAL_IDS.includes(m as MealId)) return "沒有這個餐方案";
          plans[r as RoomId] = m as MealId;
        }
        h.plans = plans;
        return null;
      }
      case "setChannels": {
        const next = { ...h.channel };
        for (const c of CHANNEL_IDS) {
          if (args[c] === undefined) continue;
          const n = args[c];
          if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > 100) return "通路占比要是 0–100 的整數";
          next[c as ChannelId] = n;
        }
        if (CHANNEL_IDS.reduce((a, c) => a + next[c], 0) !== 100) return "通路占比加起來要剛好 100";
        h.channel = next;
        return null;
      }
      case "setPolicy": {
        const cancel = args.cancel === undefined ? h.policy.cancel : (String(args.cancel) as CancelPolicy);
        if (cancel !== "flex" && cancel !== "std" && cancel !== "strict") return "取消政策無效";
        const ob = args.overbook === undefined ? h.policy.overbook : Number(args.overbook);
        if (ob !== 0 && ob !== 5 && ob !== 10 && ob !== 15) return "超賣比例只能是 0、5、10、15";
        h.policy = { cancel, overbook: ob };
        return null;
      }
      case "setShifts": {
        const lv = String(args.level ?? "") as ShiftLevel;
        if (lv !== "slim" && lv !== "std" && lv !== "full") return "排班強度無效";
        h.shift = lv;
        return null;
      }
      case "maintain": {
        const m = String(args.mode ?? "");
        if (m !== "prevent" && m !== "repair") return "維護計畫無效";
        h.maintain = m;
        return null;
      }
      case "setManager": {
        h.manager = !!args.on;
        return null;
      }
      case "build": {
        const room = String(args.room ?? "") as RoomId;
        const n = Number(args.n ?? 1);
        if (!BUILDABLE.includes(room)) return ROOM_TYPES[room] ? "這種房型還不能蓋" : "沒有這個房型";
        if (!Number.isInteger(n) || n < 1 || n > 20) return "一次最多蓋 20 間";
        const cap = roomCap(s.level, h.site);
        if (totalRooms(h) + n > cap) return `以現在的規模與溫泉地，客房最多 ${cap} 間`;
        const e = spend(s, v, Math.round(ROOM_TYPES[room].cost * SITES[h.site].buildK * n));
        if (e) return e;
        h.rooms[room] = (h.rooms[room] ?? 0) + n;
        setRooms(v, h);
        return null;
      }
      case "demolish": {
        const room = String(args.room ?? "") as RoomId;
        const n = Number(args.n ?? 1);
        if (!ROOM_IDS.includes(room)) return "沒有這個房型";
        if (!Number.isInteger(n) || n < 1) return "數量無效";
        const have = h.rooms[room] ?? 0;
        if (n > have) return "沒有那麼多間";
        if (totalRooms(h) - n < 1) return "至少要留一間客房";
        const peak = Math.max(...bookedByDay(h, day, 27).map((b) => b[room]));
        if (have - n < peak) return `未來 4 週最多有 ${peak} 間該房型已被預訂，不能拆到比這少`;
        const refund = Math.round(ROOM_TYPES[room].cost * SITES[h.site].buildK * n * TUNE.REMOVE_REFUND);
        credit(s, v, refund);
        s.today.repairs = Math.max(0, s.today.repairs - refund);
        v.profit += refund;
        h.rooms[room] = have - n;
        setRooms(v, h);
        return null;
      }
      default:
        return "沒有這個動作";
    }
  },
};
