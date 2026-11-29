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
import { ensureP2, hotelDay, hotelOf, reconcileRooms } from "./hotelDaily";
import { applyHotelOption } from "./hotelEventSim";
import { createRng, hash32 } from "../rng";
import {
  ANALYSIS_COST,
  BATHS,
  COURSES,
  DISHES,
  DRILL_COST,
  DRILL_SUCCESS,
  FIRE_COST,
  LEASE_COST,
  MAX_SPRINGS,
  ROLES,
  SITE_SPRINGS,
  SOURCING,
  STYLES,
  type BathId,
  type RoleId,
  type SpringKind,
  type SpringMode,
  type Sourcing,
  type StyleId,
} from "../../../../shared/src/game/deep/hotelSpa";
import { analysisDue } from "../../../../shared/src/game/deep/hotelSpaRules";
import { addLog } from "../state";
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
    ensureP2(h, totalRooms(h), day);
    switch (action) {
      case "leaseSpring":
      case "drill": {
        const springs = h.springs!;
        if (springs.length >= MAX_SPRINGS) return `源泉最多 ${MAX_SPRINGS} 條`;
        const allowed = SITE_SPRINGS[h.site];
        const lease = action === "leaseSpring";
        const kind = String(args.kind ?? allowed[0]) as SpringKind;
        if (lease && !allowed.includes(kind)) return "這個溫泉地沒有這種泉質";
        const e = spend(s, v, lease ? LEASE_COST : DRILL_COST);
        if (e) return e;
        if (lease) {
          springs.push({ kind, flow: 60, mode: "flow", wear: 0, own: false });
          return null;
        }
        const rng = createRng(hash32(hash32(s.seed ^ 0x5b17, day), springs.length * 977 + v.since));
        const ok = rng.next() < DRILL_SUCCESS + (h.site === "beppu" ? 0.1 : 0);
        if (ok) springs.push({ kind: allowed[rng.int(0, allowed.length - 1)]!, flow: rng.int(100, 220), mode: "flow", wear: 0, own: true });
        addLog(s, "info", ok ? "♨️ 飯店：掘削成功，湧出了新的源泉！" : "♨️ 飯店：掘削沒有出水，費用白花了。");
        return null;
      }
      case "setSpring": {
        const sp = h.springs![Number(args.i)];
        if (!sp) return "沒有這條源泉";
        const mode = String(args.mode ?? "") as SpringMode;
        if (mode !== "flow" && mode !== "mix" && mode !== "circ") return "利用方式無效";
        sp.mode = mode;
        return null;
      }
      case "setLabel":
        h.labelFlow = !!args.flow;
        return null;
      case "buildBath": {
        const b = String(args.bath ?? "") as BathId;
        const n = Number(args.n ?? 1);
        const def = BATHS[b];
        if (!def) return "沒有這種浴場設施";
        if (!Number.isInteger(n) || n < 1 || n > 4) return "一次最多蓋 4 座";
        if (def.units > 0 && (h.springs?.length ?? 0) === 0) return "要先有源泉（租賃或掘削）";
        if ((h.baths![b] ?? 0) + n > 4) return "同一種設施最多 4 座";
        const e = spend(s, v, def.cost * n);
        if (e) return e;
        h.baths![b] = (h.baths![b] ?? 0) + n;
        if (def.units > 0 && (h.staff!.yumori?.n ?? 0) === 0) h.staff!.yumori = { n: 1, lv: 1 };
        return null;
      }
      case "setBathOps": {
        const o = { ...h.bathOps! };
        if (args.dayVisit !== undefined) o.dayVisit = !!args.dayVisit;
        if (args.dayPrice !== undefined) {
          const n = Number(args.dayPrice);
          if (!Number.isFinite(n) || n < 500 || n > 3000) return "日歸り入浴價格要在 ¥500–3,000";
          o.dayPrice = Math.round(n / 50) * 50;
        }
        if (args.privatePrice !== undefined) {
          const n = Number(args.privatePrice);
          if (!Number.isFinite(n) || n < 1500 || n > 6000) return "貸切風呂價格要在 ¥1,500–6,000";
          o.privatePrice = Math.round(n / 100) * 100;
        }
        h.bathOps = o;
        return null;
      }
      case "setKitchen": {
        const k = { ...h.kitchen! };
        if (args.style !== undefined) {
          if (!STYLES[String(args.style) as StyleId]) return "沒有這種料理風格";
          k.style = String(args.style) as StyleId;
        }
        if (args.sourcing !== undefined) {
          if (!SOURCING[String(args.sourcing) as Sourcing]) return "沒有這種食材來源";
          k.sourcing = String(args.sourcing) as Sourcing;
        }
        if (args.theme !== undefined) {
          if (args.theme === "" || args.theme === null) delete k.theme;
          else if (!DISHES.some((d) => d.id === args.theme)) return "沒有這個菜單主題";
          else k.theme = String(args.theme);
        }
        h.kitchen = k;
        return null;
      }
      case "hire": {
        const role = String(args.role ?? "") as RoleId;
        const n = Number(args.n);
        if (!ROLES[role]) return "沒有這個職位";
        if (!Number.isInteger(n * 2) || n < 0 || n > 40) return "人數要在 0–40 之間（可以半人，代表兼職）";
        (h.staff![role] ??= { n: 0, lv: 1 }).n = n;
        return null;
      }
      case "train": {
        const role = String(args.role ?? "") as RoleId;
        const course = COURSES.find((c) => c.id === args.course);
        const st = h.staff![role];
        if (!course || course.role !== role) return "沒有這門課，或這門課不是這個職位的";
        if (!st || st.n < 1) return "這個職位沒有人可以派去研修";
        if (st.train && st.train.until > day) return "已經有人在研修了";
        if (st.lv >= 5) return "這個職位已經是最高等級";
        if (st.done?.includes(course.id)) return "這門課修過了";
        const e = spend(s, v, course.cost);
        if (e) return e;
        st.train = { course: course.id, until: day + course.days };
        return null;
      }
      case "renewLicense": {
        const which = String(args.which ?? "");
        if (which !== "analysis" && which !== "fire") return "要更新的是成分分析書還是消防點檢";
        const e = spend(s, v, which === "analysis" ? ANALYSIS_COST : FIRE_COST);
        if (e) return e;
        if (which === "analysis") h.lic!.analysis = analysisDue(day);
        else h.lic!.fire = day;
        return null;
      }
      case "resolveEvent": {
        if (!h.ev) return "現在沒有待處理的事";
        return applyHotelOption(s, v, h, String(args.option ?? ""), day, s.seed, false);
      }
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
        if ((room === "bathview" || room === "open_air") && (h.springs?.length ?? 0) === 0) return "溫泉客房要先有源泉";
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
