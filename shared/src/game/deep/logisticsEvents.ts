// 物流專屬事件（框架本來的 5 個事件之外，再加 7 個，見 docs/venture-logistics.md §E）。
// 事件放在 v.deep.logistics.ev，和框架的 v.event 分開；每個事件 2–3 個有取捨的選項，沒處理就採預設。
import { calendarDay } from "../calendar";
import type { GCtx } from "../ventureKit";
import { fuelSpikeWeek, priceWarWeek } from "./logisticsData";
import type { LogisticsExt } from "./logisticsTypes";

export interface LgEventOption {
  id: string;
  label: string;
  hint: string;
  /** 費用＝事業一天成本的倍數 */
  costDays: number;
  /** 立刻改變的信用／疲勞 */
  rep?: number;
  fatigue?: number;
  /** 一段時間的市占倍率（<1 吃虧、>1 有利） */
  sales?: { days: number; share?: number; shipperMult?: number };
  /** 車輛送修：這幾天運力打折 */
  down?: { days: number; frac: number };
  /** 機率性的後果（用決定性雜湊擲） */
  risk?: { p: number; fineDays?: number; rep?: number; sales?: { days: number; share?: number }; down?: { days: number; frac: number } };
}
export interface LgEvent {
  id: string;
  icon: string;
  title: string;
  text: string;
  options: LgEventOption[];
  defaultOption: string;
  when: (x: { c: GCtx; st: LogisticsExt }) => boolean;
}

const hasTag = (day: number, ...tags: string[]): boolean => {
  const t = calendarDay(day).tags as string[];
  return tags.some((x) => t.includes(x));
};

export const LG_EVENTS: LgEvent[] = [
  {
    id: "labor_inspect", icon: "👮", title: "勞動基準監督署來訪", text: "有人檢舉司機連續長時間駕駛，監督署要求說明排班（2024 年問題）。", defaultOption: "defend",
    when: ({ st }) => st.crew.fatigue >= 60 || st.crew.overtime >= 0.2,
    options: [
      { id: "rest", label: "補休整班", hint: "花 2 天成本（車隊停擺的損失），疲勞清零", costDays: 2, fatigue: -100 },
      { id: "defend", label: "提出申辯", hint: "不花錢；60% 被罰約 4 天成本並扣信用 10", costDays: 0, risk: { p: 0.6, fineDays: 4, rep: -10 } },
      { id: "hire", label: "立刻增聘司機", hint: "花 1 天成本，疲勞大降", costDays: 1, fatigue: -40 },
    ],
  },
  {
    id: "snow_closure", icon: "❄️", title: "山區降雪封路", text: "名神與東名沿線降雪，幹線貨主問你能不能照常到貨。", defaultOption: "wait",
    when: ({ c }) => (c.weather?.temp ?? 15) <= 2,
    options: [
      { id: "wait", label: "滯留等待", hint: "不花錢，但這 3 天長程貨主改找同業（市占 ×0.9）", costDays: 0, sales: { days: 3, share: 0.9 } },
      { id: "detour", label: "繞行下道", hint: "花 0.6 天成本，不損失市占", costDays: 0.6 },
      { id: "chains", label: "加掛雪地胎與鏟雪", hint: "花 0.4 天成本；70% 順利，30% 還是塞住（市占 ×0.93，2 天）", costDays: 0.4, risk: { p: 0.3, sales: { days: 2, share: 0.93 } } },
    ],
  },
  {
    id: "holiday_jam", icon: "🚦", title: "連休前夕大塞車預報", text: "明天起連休，高速公路預計大塞車，貨主在問能不能準時。", defaultOption: "normal",
    when: ({ c }) => hasTag(c.day + 1, "golden_week", "obon", "year_end", "long_weekend") && !hasTag(c.day, "golden_week", "obon", "year_end"),
    options: [
      { id: "midnight", label: "午夜出發避開車潮", hint: "花 0.3 天成本，疲勞 +20，準點有保證", costDays: 0.3, fatigue: 20 },
      { id: "normal", label: "照常出發", hint: "不花錢；信用 −3", costDays: 0, rep: -3 },
      { id: "surcharge", label: "向貨主加收連休附加費", hint: "不花錢；40% 貨主接受（營收 +8%，3 天），其餘轉同業（市占 ×0.92）", costDays: 0, risk: { p: 0.6, sales: { days: 3, share: 0.92 } } },
    ],
  },
  {
    id: "rival_dump", icon: "💥", title: "同業打價格戰", text: "同業這週大幅降價搶單，貨主開始問你要不要跟進。", defaultOption: "hold",
    when: ({ c }) => priceWarWeek(Math.floor(c.day / 7)),
    options: [
      { id: "follow", label: "跟進降價 10%", hint: "7 天內市占守住但單價 −10%（以 0.95 倍市占折算）", costDays: 0, sales: { days: 7, share: 1.05 } },
      { id: "hold", label: "守住價格", hint: "不花錢；3 天市占 ×0.92，信用 +2", costDays: 0, rep: 2, sales: { days: 3, share: 0.92 } },
      { id: "punctual", label: "主打準點", hint: "花 0.2 天成本宣傳，7 天市占 ×1.04", costDays: 0.2, sales: { days: 7, share: 1.04 } },
    ],
  },
  {
    id: "cargo_claim", icon: "📦", title: "貨主提出貨損索賠", text: "最近的冷鏈與精密貨有破損，貨主要求賠償。", defaultOption: "pay",
    when: ({ st }) => (st.claims ?? 0) >= 6,
    options: [
      { id: "pay", label: "全額賠償", hint: "花 0.5 天成本，信用 +3", costDays: 0.5, rep: 3 },
      { id: "dispute", label: "爭議處理", hint: "60% 勝訴免賠；40% 賠 1 天成本且信用 −4", costDays: 0, risk: { p: 0.4, fineDays: 1, rep: -4 } },
    ],
  },
  {
    id: "vehicle_inspection", icon: "🔧", title: "車輛法定檢查", text: "到了定期檢查（車検）的月份，部分車輛要送檢。", defaultOption: "rotate",
    when: ({ c }) => new Date(Date.UTC(1970, 0, 1) + c.day * 86400000).getUTCMonth() % 6 === 2,
    options: [
      { id: "batch", label: "集中檢查", hint: "花 1 天成本，不停運", costDays: 1 },
      { id: "rotate", label: "輪流送檢", hint: "不花錢，但 2 天運力 −15%", costDays: 0, down: { days: 2, frac: 0.15 } },
      { id: "delay", label: "延後再說", hint: "不花錢；30% 被查到罰 3 天成本", costDays: 0, risk: { p: 0.3, fineDays: 3 } },
    ],
  },
  {
    id: "ec_surge", icon: "🛍️", title: "電商大促暴量", text: "電商貨主預告大促，宅配量會暴增，問你接不接得下。", defaultOption: "limit",
    when: ({ c }) => hasTag(c.day, "year_end", "payday"),
    options: [
      { id: "scale", label: "雇臨時工並租車", hint: "花 0.9 天成本，4 天宅配需求 ×1.3", costDays: 0.9, sales: { days: 4, shipperMult: 1.3 } },
      { id: "limit", label: "限量接單", hint: "花 0.3 天成本，4 天宅配需求 ×1.1，信用 +1", costDays: 0.3, rep: 1, sales: { days: 4, shipperMult: 1.1 } },
      { id: "decline", label: "婉拒", hint: "不花錢，司機趁機輪休（疲勞 −10）", costDays: 0, fatigue: -10 },
    ],
  },
];
export const LG_EVENT_BY_ID: Record<string, LgEvent> = Object.fromEntries(LG_EVENTS.map((e) => [e.id, e]));
void fuelSpikeWeek;
