import { STAFF_CLIENT, staffFill } from "./staffingClients";
import { EMPLOYER_SOCIAL_RATE } from "./tax";
import { VENTURE, vCap, vScale } from "./economy";
import { priceFactor } from "./facilityOps";
import { calendarDay } from "./calendar";
import type { GState } from "./ventureKit";
import type { JointBook } from "./tender/joint";
import type { BrandState } from "./groupReview";
import type { JvStake } from "./jv";
import type { CmNote, CmOut } from "./groupDeals";

// ───────── 集團與事業（階段 3） ─────────
// 商場長成「集團」之後，可以開辦事業（子公司）。事業是 `MallState.ventures` 的選填欄位，收支進同一套每日帳／稅／報表。
// 這個檔案只有規則與資料（純函式）；結算在 server/src/sim/ventures.ts。

export const GROUP_MIN_LEVEL = 5;
/** 累計營收達這個數字才能設立集團（Lv5 的 25 億與 Lv6 的 65 億之間；2026-12-06 隨升級門檻調高到 45 億） */
export const GROUP_MIN_REVENUE = 4_500_000_000;
/** 設立集團（控股公司）的登記與專家費用 */
export const GROUP_FEE = 600_000_000;
export const GROUP_NAME_MAX = 16;

export type VentureKind = "staffing" | "logistics" | "ads" | "hotel" | "energy" | "rail" | "estate" | "talent" | "pharma" | "tech" | "food" | "finance" | "keiba" | "baseball" | "soccer";

export interface VentureDef {
  kind: VentureKind;
  name: string;
  icon: string;
  /** 開辦費 */
  cost: number;
  minLevel: number;
  blurb: string;
}

export const VENTURE_DEFS: VentureDef[] = [
  {
    kind: "staffing",
    name: "人力派遣・教育",
    icon: "🧑‍🏫",
    cost: Math.round(5_000_000 * VENTURE.scale * VENTURE.openMult),
    minLevel: 4,
    blurb: "派遣業在四月新年度與年末補人最忙；補習班在新學期最旺。手上人力與班級要跟著季節調，閒置的人與教室照樣付錢。",
  },
];
export const VENTURE_BY_KIND: Record<string, VentureDef> = Object.fromEntries(VENTURE_DEFS.map((d) => [d.kind, d]));

/** 集團名稱檢查：1–16 字、不含控制字元 */
export function cleanGroupName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const t = raw.replace(/\s+/g, " ").trim();
  if (/[\u0000-\u001f<>]/.test(t)) return null;
  return t.length >= 1 && [...t].length <= GROUP_NAME_MAX ? t : null;
}

export interface GroupState {
  name: string;
  foundedTick: number;
  /**
   * 集團庫（母公司的資金池）。有這個欄位＝「分配制」：商場與每個事業各有自己的現金，
   * 集團用 groupTransfer 在它們之間撥款；事業的收支只動自己的現金。沒有＝舊集團（事業的收支直接進商場現金）。
   */
  treasury?: number;
  /** 集團借款（見 groupFinance.ts） */
  loans?: import("./groupFinance").GroupLoan[];
  loanSeq?: number;
  arrears?: { amount: number; since: number };
  loanBanUntil?: number;
  /** 共同企業體投標的帳（集團層級；沒有就是空的）。見 tender/joint.ts */
  tj?: JointBook;
  /** 夥伴方的合資持分（鍵是合資編號；沒有就是空的）。見 jv.ts */
  jvStakes?: Record<string, JvStake>;
  /** 集團品牌（沒有就是起始值 50）。見 groupReview.ts */
  brand?: BrandState;
  /** 發包出去的事業間委託（每天從集團庫付款）與待寄出的付款通知。見 groupDeals.ts */
  cmOut?: CmOut[];
  cmOutbox?: CmNote[];
  /** 加入業界公會（同意公開集團名與事業近 7 日平均日利潤給同業排行）。見 guild.ts */
  guild?: boolean;
}

/** 分配制：集團庫存在 */
export const groupMode = (s: { group?: GroupState }): boolean => s.group?.treasury !== undefined;

/** 集團內所有口袋（集團庫＋各事業現金）的合計，不含商場現金；估值與額度試算要把它算進去，資金在口袋之間搬不會讓估值變動 */
export function groupCashOf(s: { group?: GroupState; ventures?: object }): number {
  let sum = s.group?.treasury ?? 0;
  for (const raw of Object.values(s.ventures ?? {})) sum += (raw as { cash?: number } | undefined)?.cash ?? 0;
  return sum;
}

// ───────── 專攻（通用層，之後的事業共用） ─────────
/** 專精度加成上限 +12%（專攻的領域滿額，沒專攻的領域只拿一半），有遞減 */
export const SPEC_MAX = 0.12;
export const SPEC_SCALE = 80;
/** 兩條線都開卻沒有專攻：兩邊都分心打折 */
export const DISTRACTION_MULT = 0.94;
/** 兩條線都開的管理費（占收入） */
export const MULTI_LINE_FEE = 0.025;

export function specMult(xp: number, focused: boolean): number {
  return 1 + SPEC_MAX * (1 - Math.exp(-Math.max(0, xp) / SPEC_SCALE)) * (focused ? 1 : 0.5);
}

// ───────── 人力派遣・教育 ─────────
export type StaffingLine = "dispatch" | "training";

export const STAFF_WAGE = vScale(9_500); // 一位派遣人員一天的薪資
export const STAFF_RATE = vScale(13_800); // 派遣報價（每人每日）
export const STAFF_HIRE_COST = vScale(180_000); // 招募與訓練
export const STAFF_RELEASE_DAYS = 5; // 資遣：5 天薪水
export const STAFF_BASE_DEMAND = vCap(30); // 一天的派遣需求（人日）
export const CLASS_OPEN_COST = vScale(1_200_000);
export const CLASS_SEATS = 30;
export const CLASS_UPKEEP = vScale(40_000); // 一班一天的講師與教室
export const TUITION = vScale(1_750); // 一位學生一天
export const TRAIN_BASE_POOL = vCap(72); // 一天想上課的人數

export const maxWorkers = (level: number): number => vCap(Math.min(80, 20 + 10 * Math.max(0, level - 4)));
export const maxClasses = (level: number): number => vCap(Math.min(6, 2 + Math.max(0, level - 4)));

export interface StaffingDay {
  day: number;
  demand: number;
  placed: number;
  students: number;
  revenue: number;
  cost: number;
}

export interface StaffingState {
  /** 營運看板：據點狀態與待裁決的事（見 ops.ts） */
  ops?: import("./ops").OpsState;
  /** 客戶契約與邀約（見 staffingClients.ts）；沒有＝還沒換到新制 */
  contracts?: import("./staffingClients").StaffContract[];
  /** 開過研修講座的職種 */
  certs?: string[];
  offers?: import("./staffingClients").StaffContract[];
  cseq?: number;
  /** 欠錢的起算日（見 distress.ts） */
  distress?: { since: number; told?: number };
  /** 招募／開班中（見 orders.ts） */
  orders?: import("./orders").VentureOrder[];
  /** 實例名稱與自己的現金（分配制；沒有 cash＝舊事業，收支直接進商場現金） */
  name?: string;
  cash?: number;
  /** 開辦的遊戲日序 */
  since: number;
  /** 自有品牌進駐商場（補習班、研修中心）。見 entryProviders.ts */
  entry?: import("./entryProviders").VentureEntry;
  workers: number;
  classes: number;
  priceMult?: number;
  tuitionMult?: number;
  focus?: StaffingLine;
  xp: { dispatch: number; training: number };
  /** 大客戶縮編等造成的營收折扣（到期失效；until 是遊戲日序） */
  slump?: { until: number; mult: number };
  /** 町聲宣傳帶來的營收加成（until 是遊戲日序） */
  promo?: { until: number; mult: number };
  /** 等待處理的事件（逾時採預設；deadline 是遊戲日序） */
  event?: { id: string; deadline: number };
  last?: StaffingDay;
  hist: StaffingDay[];
  profit: number;
}

export interface VenturesState {
  staffing?: StaffingState;
  /** 階段 4 的事業（通用框架 GState，見 ventureKit.ts） */
  logistics?: GState;
  ads?: GState;
  hotel?: GState;
  energy?: GState;
  rail?: GState;
  estate?: GState;
  talent?: GState;
  pharma?: GState;
  tech?: GState;
  food?: GState;
  finance?: GState;
  keiba?: GState;
  baseball?: GState;
  soccer?: GState;
}

/** 派遣需求的季節：四月新年度與年末最忙，盛夏較淡；假日少 */
export function dispatchSeason(day: number): number {
  const c = calendarDay(day);
  const month = ({ 4: 1.7, 3: 1.25, 12: 1.35, 1: 0.9, 8: 0.85, 5: 1.1 } as Record<number, number>)[c.m] ?? 1;
  return month * (c.offDay ? 0.55 : 1);
}

/** 想上課的人的季節：四月新學期最旺，夏季講習與秋季開學、一月受験期也高 */
export function trainingSeason(day: number): number {
  const c = calendarDay(day);
  const month = ({ 4: 1.9, 3: 1.2, 7: 1.1, 8: 1.1, 9: 1.15, 1: 1.15, 12: 0.85 } as Record<number, number>)[c.m] ?? 1;
  return month * (c.offDay ? 1.1 : 1);
}

export const staffingPrice = (v: StaffingState): number => Math.min(1.5, Math.max(0.7, v.priceMult ?? 1));
export const tuitionPrice = (v: StaffingState): number => Math.min(1.5, Math.max(0.7, v.tuitionMult ?? 1));
export const staffingPayroll = (v: StaffingState): number => v.workers * STAFF_WAGE * (1 + EMPLOYER_SOCIAL_RATE);

/** 一天的結算（純函式）：需求隨季節與商場規模，成交受人手與座位限制，薪資與教室不論有沒有生意都照付 */
export function staffingDay(v: StaffingState, day: number, shops: number, slump = 1): StaffingDay {
  const scale = 1 + 0.03 * Math.max(0, shops - 5); // 商場越大，周邊的人力與課程需求越多
  const both = v.workers > 0 && v.classes > 0;
  const focusD = v.focus === "dispatch";
  const focusT = v.focus === "training";
  const dm = specMult(v.xp.dispatch, focusD) * (both && !focusD ? DISTRACTION_MULT : 1);
  const tm = specMult(v.xp.training, focusT) * (both && !focusT ? DISTRACTION_MULT : 1);
  // 專精度與分心是「單價」的差別（口碑好的業者報得起價），不是需求量；需求只看季節、商場規模與報價
  const demand = STAFF_BASE_DEMAND * dispatchSeason(day) * scale * priceFactor(staffingPrice(v));
  const placed = Math.min(v.workers, demand);
  const pool = TRAIN_BASE_POOL * trainingSeason(day) * scale * priceFactor(tuitionPrice(v));
  const students = Math.min(v.classes * CLASS_SEATS, pool);
  // 有客戶契約後：派出去的照契約單價，閒置的人接日雇零工
  let dispatch = placed * STAFF_RATE * staffingPrice(v);
  if (v.contracts) {
    const { filled, idle } = staffFill(v);
    dispatch = filled.reduce((n, heads, i) => n + heads * v.contracts![i]!.rate, 0) * STAFF_RATE * staffingPrice(v) + Math.min(idle, demand) * STAFF_RATE * staffingPrice(v) * STAFF_CLIENT.spot;
  }
  const gross = (dispatch * dm + students * TUITION * tuitionPrice(v) * tm) * slump;
  const fee = both ? gross * MULTI_LINE_FEE : 0;
  const cost = staffingPayroll(v) + v.classes * CLASS_UPKEEP + fee;
  return {
    day,
    demand: Math.round(demand * 10) / 10,
    placed: Math.round(placed * 10) / 10,
    students: Math.round(students * 10) / 10,
    revenue: Math.round(gross),
    cost: Math.round(cost),
  };
}

/** 研修班對商場的好處：三班以上、練過一段時間，店員的研發手藝 +1（有上限） */
export const TRAINING_SKILL_CLASSES = 3;
export const TRAINING_SKILL_XP = 60;
export function trainingSkillBonus(ventures: VenturesState | undefined): number {
  const v = ventures?.staffing;
  return v && v.classes >= TRAINING_SKILL_CLASSES && v.xp.training >= TRAINING_SKILL_XP ? 1 : 0;
}

// ───────── 事件 ─────────
export interface StaffingOption {
  id: string;
  label: string;
  hint: string;
  /** 費用＝目前一天薪資的倍數 */
  costDays: number;
  /** 另有 p 的機率發生 effect */
  risk?: { p: number; effect: "fine" | "quit" | "slump"; value: number };
}
export interface StaffingEvent {
  id: string;
  icon: string;
  title: string;
  text: string;
  options: StaffingOption[];
  defaultOption: string;
}

export const STAFFING_EVENTS: StaffingEvent[] = [
  {
    id: "labor_audit",
    icon: "📋",
    title: "勞動局來查派遣契約",
    text: "主管機關抽查派遣業者的契約與勞動條件，文件要補齊。",
    defaultOption: "brave",
    options: [
      { id: "fix", label: "請顧問補齊文件", hint: "花 0.6 天薪資，安全過關", costDays: 0.6 },
      { id: "brave", label: "自己應付", hint: "不花錢，40% 機率被罰款（約 2.5 天薪資）", costDays: 0, risk: { p: 0.4, effect: "fine", value: 2.5 } },
    ],
  },
  {
    id: "client_cancel",
    icon: "📉",
    title: "大客戶臨時縮編",
    text: "一家長期客戶宣布縮減外包人力，接下來幾天的訂單會變少。",
    defaultOption: "absorb",
    options: [
      { id: "resell", label: "趕快轉派其他客戶", hint: "花 0.4 天薪資，把損失降到最低", costDays: 0.4 },
      { id: "absorb", label: "吃下這波損失", hint: "不花錢，接下來 3 天營收打 8 折", costDays: 0, risk: { p: 1, effect: "slump", value: 0.8 } },
    ],
  },
  {
    id: "poaching",
    icon: "🧲",
    title: "同業來挖角",
    text: "別家派遣公司開出更高的薪水，想把你的人帶走。",
    defaultOption: "let_go",
    options: [
      { id: "retain", label: "加薪留人", hint: "花 1.2 天薪資，人都留下", costDays: 1.2 },
      { id: "let_go", label: "任他們去", hint: "不花錢，50% 機率走掉一成人手", costDays: 0, risk: { p: 0.5, effect: "quit", value: 0.1 } },
    ],
  },
];
export const STAFFING_EVENT_BY_ID: Record<string, StaffingEvent> = Object.fromEntries(STAFFING_EVENTS.map((e) => [e.id, e]));
/** 每天出事件的機率（%）與處理期限（遊戲日） */
export const STAFFING_EVENT_PCT = 6;
export const STAFFING_EVENT_DAYS = 2;
