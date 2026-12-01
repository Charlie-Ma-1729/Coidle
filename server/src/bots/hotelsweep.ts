// 飯店溫泉（第一期）的平衡掃描：只呼叫每日模擬 hotelDay（不啟動整座商場），用真實的日曆與天氣跑多年。
// 用法：npx tsx --tsconfig tsconfig.json server/src/bots/hotelsweep.ts [溫泉地,…] [策略,…] [年數] [種子數] [商場等級]
//   例：npx tsx --tsconfig tsconfig.json server/src/bots/hotelsweep.ts arima,hakone idle,lazy,diligent 3 8 7
// 看的是：回收天數（開辦費＋追加投資 ÷ 最後一年日均淨利）、住房率、ADR、RevPAR、GOP 率、最大單月虧損。
// 不含：通用事件（食安、颱風…）、稅（框架另算）、商場側的觀光客加成。
import type { GCtx, GDay, GState, MallState } from "@coidle/shared";
import { ventureRevMult } from "@coidle/shared";
import { calendarDay } from "@coidle/shared";
import { SITES, SITE_IDS, ROOM_TYPES, TUNE, type HotelDeep, type RoomId, type SiteId } from "../../../shared/src/game/deep/hotelData";
import { BATHS, LEASE_COST, SITE_SPRINGS, defaultStaff, type BathId, type RoleId } from "../../../shared/src/game/deep/hotelSpa";
import { wetBaths } from "../../../shared/src/game/deep/hotelSpaRules";
import { fixedCostDay, newHotelDeep, roomCapOf, totalRooms } from "../../../shared/src/game/deep/hotelRules";
import { ensureP2, hotelDay } from "../sim/deep/hotelDaily";
import { CAMPAIGNS, campCost, campReady, campSlots, gradeCheck, gradeOf, GRADES } from "../../../shared/src/game/deep/hotelGrowth";

const START_DAY = Math.floor(Date.UTC(2027, 3, 1) / 86_400_000);

type Strategy = (h: HotelDeep, ctx: { day: number; cash: number; level: number }) => RoomId | null;

interface Step {
  cost: number;
  apply: (h: HotelDeep, site: SiteId) => void;
}
const bath = (b: BathId): Step => ({ cost: BATHS[b].cost, apply: (h) => (h.baths![b] = (h.baths![b] ?? 0) + 1) });
const room = (r: RoomId): Step => ({ cost: ROOM_TYPES[r].cost, apply: (h, site) => ((h.rooms[r] = (h.rooms[r] ?? 0) + 1), void site) });
/** 溫泉升級路線：租源泉→大浴場→露天→溫泉客房→日歸り入浴 */
const SPA_STEPS: Step[] = [
  { cost: LEASE_COST, apply: (h, site) => h.springs!.push({ kind: SITE_SPRINGS[site][0]!, flow: 60, mode: "flow", wear: 0, own: false }) },
  bath("main_bath"),
  bath("open_bath"),
  room("bathview"),
  room("bathview"),
  room("open_air"),
  { cost: 0, apply: (h) => (h.bathOps = { ...h.bathOps!, dayVisit: true }) },
  bath("private_bath"),
  room("open_air"),
];

interface Bot {
  setup: (h: HotelDeep) => void;
  /** 溫泉升級步驟（照順序，錢夠就做） */
  steps?: Step[];
  /** 要新增的下一間房型（null＝不蓋） */
  grow?: Strategy;
  /** 目標房數上限（沒寫＝商場等級上限） */
  maxRooms?: number;
  /** 會開季節企劃 */
  camps?: boolean;
}

const mixGrow =
  (order: RoomId[]): Strategy =>
  (h) => {
    // 依 order 輪流補，讓各房型數量接近 order 的比例
    let best: RoomId | null = null;
    let bestRatio = Infinity;
    order.forEach((r, i) => {
      const ratio = (h.rooms[r] ?? 0) / (order.length - i);
      if (ratio < bestRatio) {
        bestRatio = ratio;
        best = r;
      }
    });
    return best;
  };

const BOTS: Record<string, Bot> = {
  // 放置：預設值，什麼都不動，也不擴建
  idle: { setup: () => undefined },
  // 預設值但會擴建（和其他策略比同樣房數時的差距）
  plain: { setup: () => undefined, grow: mixGrow(["twin", "tatami", "wayo", "single"]), maxRooms: 24 },
  // 委任支配人：季節調價、預防維護，慢慢擴建
  lazy: {
    setup: (h) => {
      h.manager = true;
      h.maintain = "prevent";
      h.plans = { twin: "bkfst", single: "bkfst", tatami: "dinner", wayo: "dinner" };
    },
    grow: mixGrow(["twin", "tatami", "wayo", "single"]),
    maxRooms: 24,
  },
  // 用心：需求調價、餐方案配客群、通路調整、預防維護、超賣 5%
  diligent: {
    setup: (h) => {
      h.rate = { mode: "demand", mult: { single: 1.1, twin: 1.1, tatami: 1.1, wayo: 1.12 } };
      h.plans = { twin: "bkfst", single: "bkfst", tatami: "dinner", wayo: "kaiseki" };
      h.channel = { direct: 35, ota: 40, agent: 10, corp: 15 };
      h.policy = { cancel: "std", overbook: 5 };
      h.maintain = "prevent";
    },
    grow: mixGrow(["twin", "tatami", "wayo", "single"]),
    maxRooms: 24,
    camps: true,
  },
  // 用心＋溫泉投資
  spa: {
    setup: (h) => {
      h.rate = { mode: "demand", mult: { single: 1.1, twin: 1.1, tatami: 1.1, wayo: 1.12, bathview: 1.1, open_air: 1.1 } };
      h.plans = { twin: "bkfst", single: "bkfst", tatami: "dinner", wayo: "kaiseki", bathview: "kaiseki", open_air: "kaiseki" };
      h.channel = { direct: 35, ota: 40, agent: 10, corp: 15 };
      h.policy = { cancel: "std", overbook: 5 };
      h.maintain = "prevent";
    },
    steps: SPA_STEPS,
    grow: mixGrow(["twin", "tatami", "wayo", "single"]),
    maxRooms: 24,
    camps: true,
  },
  // 只做商務
  biz: {
    setup: (h) => {
      h.rate = { mode: "demand", mult: { single: 1.18, twin: 1.18 } };
      h.plans = { twin: "bkfst", single: "bkfst" };
      h.channel = { direct: 25, ota: 35, agent: 0, corp: 40 };
      h.shift = "slim";
      h.maintain = "prevent";
    },
    grow: mixGrow(["single", "twin"]),
    maxRooms: 24,
  },
  // 只做度假
  resort: {
    setup: (h) => {
      h.rate = { mode: "season", mult: { tatami: 1.1, wayo: 1.12, twin: 1.1 } };
      h.plans = { twin: "dinner", tatami: "kaiseki", wayo: "kaiseki" };
      h.channel = { direct: 40, ota: 40, agent: 20, corp: 0 };
      h.maintain = "prevent";
    },
    steps: SPA_STEPS,
    grow: mixGrow(["wayo", "tatami", "twin"]),
    maxRooms: 24,
    camps: true,
  },
  // 薄利多銷：全面降價、OTA 為主、只蓋便宜房
  volume: {
    setup: (h) => {
      h.rate = { mode: "season", mult: { single: 0.8, twin: 0.8, tatami: 0.8, wayo: 0.8 } };
      h.channel = { direct: 10, ota: 80, agent: 10, corp: 0 };
    },
    grow: mixGrow(["single", "twin"]),
    maxRooms: 24,
  },
  // 全面漲價：所有房型 ×1.4
  pricey: {
    setup: (h) => {
      h.rate = { mode: "season", mult: { single: 1.4, twin: 1.4, tatami: 1.4, wayo: 1.4 } };
      h.maintain = "prevent";
    },
    grow: mixGrow(["twin", "tatami", "wayo", "single"]),
    maxRooms: 24,
  },
  // 貪多：有錢就蓋到上限，不看需求
  overbuild: {
    setup: (h) => {
      h.rate = { mode: "demand", mult: {} };
      h.maintain = "prevent";
    },
    steps: SPA_STEPS.slice(0, 1),
    grow: mixGrow(["twin", "tatami", "wayo", "single"]),
  },
  // 不維護、不排班：設備爛掉
  neglect: {
    setup: (h) => {
      h.shift = "slim";
      h.maintain = "repair";
    },
    grow: mixGrow(["twin", "single"]),
    maxRooms: 24,
  },
};

interface Result {
  occ: number;
  adr: number;
  revpar: number;
  trevpar: number;
  gop: number;
  yearNet: number;
  payback: number;
  worstMonth: number;
  rating: number;
  rooms: number;
  invest: number;
  grade: number;
}

function simulate(site: SiteId, botName: string, years: number, seed: number, level: number): Result {
  const bot = BOTS[botName]!;
  const h = newHotelDeep(site);
  bot.setup(h);
  ensureP2(h, totalRooms(h), START_DAY);
  let stepIdx = 0;
  const v: GState = { since: START_DAY, assets: { rooms: totalRooms(h) }, prices: {}, xp: {}, hist: [], profit: 0, cash: 200_000_000, deep: { hotel: h } };
  const s = { seed, funds: 0, tick: 0, log: [], today: { fixed: 0, repairs: 0 } } as unknown as MallState;
  let invest = 0;
  const days = 365 * years;
  const monthNet = new Map<string, number>();
  const last: { rev: number; cost: number; occ: number; sold: number; roomRev: number; rooms: number; n: number; rating: number }[] = [];
  for (let i = 0; i < days; i++) {
    const day = START_DAY + i;
    const c: GCtx = { day, shops: 20, level, groups: 5000 };
    const base: GDay = { day, revenue: 0, cost: 0, m: {} };
    const r0 = hotelDay(s, v, "hotel", c, base);
    const r = { ...r0, revenue: Math.round(r0.revenue * ventureRevMult("hotel")) }; // 事業收入係數（economy.ts）
    v.cash = (v.cash ?? 0) + r.revenue - r.cost;
    const cal = calendarDay(day);
    const mk = `${cal.y}-${cal.m}`;
    monthNet.set(mk, (monthNet.get(mk) ?? 0) + r.revenue - r.cost);
    if (i >= days - 365) {
      const t = h.today!;
      last.push({ rev: r.revenue, cost: r.cost, occ: t.occ, sold: t.sold, roomRev: t.roomRev, rooms: t.rooms, n: 1, rating: t.rating });
    }
    // 玩家會隨規模補人手
    if (botName !== "idle" && i % 15 === 0) {
      const d = defaultStaff(totalRooms(h), wetBaths(h) > 0, Object.values(h.plans).some((m) => m && m !== "none"), Object.values(h.plans).some((m) => m && m !== "none" && m !== "bkfst"));
      for (const r of Object.keys(d) as RoleId[]) {
        const st = (h.staff![r] ??= { n: 0, lv: 1 });
        st.n = Math.max(st.n, d[r]!.n);
      }
    }
    // 溫泉升級
    if (bot.steps && stepIdx < bot.steps.length && i % 3 === 0) {
      const st = bot.steps[stepIdx]!;
      if ((v.cash ?? 0) - h.escrow > st.cost + 60 * fixedCostDay(h)) {
        v.cash = (v.cash ?? 0) - st.cost;
        st.apply(h, site);
        v.assets.rooms = totalRooms(h);
        invest += st.cost;
        stepIdx++;
      }
    }
    // 升格（條件齊了、錢夠、房間快蓋滿了就申請）與季節企劃
    if (bot.grow && i % 3 === 0 && !h.up) {
      const chk = gradeCheck(h, day, level);
      if (chk?.ok && (bot.maxRooms ?? 99) > GRADES[gradeOf(h) - 1]!.cap && totalRooms(h) >= GRADES[gradeOf(h) - 1]!.cap - 2 && (v.cash ?? 0) - h.escrow > chk.def.cost + 60 * fixedCostDay(h)) {
        v.cash = (v.cash ?? 0) - chk.def.cost;
        invest += chk.def.cost;
        h.up = { to: chk.to, at: day + 7, cost: chk.def.cost, from: gradeOf(h) };
      }
    }
    if (bot.camps && i % 3 === 0) {
      h.camp = (h.camp ?? []).filter((x) => x.until > day);
      if (h.camp.length < campSlots(h)) {
        const m = calendarDay(day).m;
        const pick = CAMPAIGNS.find((x) => x.months?.includes(m) && !h.camp!.some((y) => y.id === x.id) && campReady(h, x.id, day)) ?? CAMPAIGNS.find((x) => !x.months && !h.camp!.some((y) => y.id === x.id) && campReady(h, x.id, day) && h.campDone!.length >= 4);
        if (pick) {
          const cost = campCost(pick, totalRooms(h));
          if ((v.cash ?? 0) - h.escrow > cost + 60 * fixedCostDay(h)) {
            v.cash = (v.cash ?? 0) - cost;
            invest += cost;
            h.camp.push({ id: pick.id, from: day + 1, until: day + 1 + pick.days });
            (h.campLast ??= {})[pick.id] = day + 1 + pick.days;
          }
        }
      }
    }
    // 擴建：買得起（留 60 天固定成本當緩衝）就蓋下一間
    if (bot.grow && i % 3 === 0) {
      const cap = Math.min(bot.maxRooms ?? 99, roomCapOf(h, level));
      const next = bot.grow(h, { day, cash: v.cash ?? 0, level });
      if (next && totalRooms(h) < cap) {
        const cost = ROOM_TYPES[next].cost * SITES[site].buildK;
        if ((v.cash ?? 0) - h.escrow > cost + 60 * fixedCostDay(h)) {
          v.cash = (v.cash ?? 0) - cost;
          h.rooms[next] = (h.rooms[next] ?? 0) + 1;
          v.assets.rooms = totalRooms(h);
          invest += cost;
        }
      }
    }
  }
  const sum = (f: (x: (typeof last)[number]) => number): number => last.reduce((a, x) => a + f(x), 0);
  const yearRev = sum((x) => x.rev);
  const yearNet = yearRev - sum((x) => x.cost);
  const sold = sum((x) => x.sold);
  const roomNights = sum((x) => x.rooms);
  const dailyNet = yearNet / 365;
  return {
    occ: sold / Math.max(1, roomNights),
    adr: sum((x) => x.roomRev) / Math.max(1, sold),
    revpar: sum((x) => x.roomRev) / Math.max(1, roomNights),
    trevpar: yearRev / Math.max(1, roomNights),
    gop: yearRev > 0 ? yearNet / yearRev : 0,
    yearNet,
    payback: dailyNet > 0 ? (TUNE.VENTURE_COST + invest) / dailyNet : Infinity,
    worstMonth: Math.min(...monthNet.values()),
    rating: last[last.length - 1]!.rating,
    rooms: totalRooms(h),
    invest,
    grade: gradeOf(h),
  };
}

const sites = (process.argv[2] ?? "arima").split(",").map((x) => (x === "all" ? SITE_IDS : [x as SiteId])).flat();
const bots = (process.argv[3] ?? "idle,lazy,diligent").split(",");
const years = Number(process.argv[4] ?? 3);
const seeds = Number(process.argv[5] ?? 6);
const level = Number(process.argv[6] ?? 7);
const f0 = (n: number): string => Math.round(n).toLocaleString("en-US");
const pct = (n: number): string => `${(n * 100).toFixed(0)}%`;

console.log(`飯店掃描：${years} 年 × ${seeds} 種子，商場 Lv.${level}（最後一年的數字）`);
console.log("溫泉地     策略       房數  住房率  ADR     RevPAR  TRevPAR  GOP率  年淨利(M)  回收天數  最差單月(M)  評分  追加投資(M)  旅館格");
for (const site of sites) {
  for (const b of bots) {
    const rs: Result[] = [];
    for (let k = 0; k < seeds; k++) rs.push(simulate(site, b, years, 1000 + k * 7919, level));
    const avg = (f: (r: Result) => number): number => rs.reduce((a, r) => a + f(r), 0) / rs.length;
    const pay = avg((r) => (Number.isFinite(r.payback) ? r.payback : 99_999));
    console.log(
      `${SITES[site].name.padEnd(6, "　")} ${b.padEnd(10)} ${String(Math.round(avg((r) => r.rooms))).padStart(4)}  ${pct(avg((r) => r.occ)).padStart(5)}  ${f0(avg((r) => r.adr)).padStart(6)}  ${f0(avg((r) => r.revpar)).padStart(6)}  ${f0(avg((r) => r.trevpar)).padStart(7)}  ${pct(avg((r) => r.gop)).padStart(5)}  ${(avg((r) => r.yearNet) / 1e6).toFixed(1).padStart(8)}  ${(pay >= 99_999 ? "∞" : f0(pay)).padStart(8)}  ${(avg((r) => r.worstMonth) / 1e6).toFixed(1).padStart(10)}  ${avg((r) => r.rating).toFixed(2)}  ${(avg((r) => r.invest) / 1e6).toFixed(1).padStart(10)}  ${avg((r) => r.grade).toFixed(1)}`,
    );
  }
}

if (process.env.HOTEL_DBG) {
  // 診斷：印最後一天的覆蓋率與各項成本
  const site = sites[0]!;
  const bot = BOTS[bots[0]!]!;
  const h = newHotelDeep(site);
  bot.setup(h);
  ensureP2(h, totalRooms(h), START_DAY);
  h.rooms = { twin: 8, tatami: 6, wayo: 6, single: 4 };
  h.staff = undefined;
  ensureP2(h, totalRooms(h), START_DAY);
  const v: GState = { since: START_DAY, assets: { rooms: 24 }, prices: {}, xp: {}, hist: [], profit: 0, cash: 9e9, deep: { hotel: h } };
  const s = { seed: 5, funds: 0, tick: 0, log: [], today: { fixed: 0, repairs: 0 } } as unknown as MallState;
  for (let i = 0; i < 200; i++) hotelDay(s, v, "hotel", { day: START_DAY + i, shops: 20, level: 7, groups: 0 }, { day: 0, revenue: 0, cost: 0, m: {} });
  console.log(JSON.stringify({ staff: h.staff, cover: h.today2, costs: h.today!.costs, rating: h.rep.rating }, null, 1));
}
