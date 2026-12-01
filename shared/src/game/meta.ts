import { CATEGORY_BY_ID, LEVELS } from "./data";
import { playerScore, rivalScore } from "./rivals";
import { REGULARS } from "./regulars";
import { TECHS } from "./tech";
import type { MallState } from "./types";

// 目標、團隊事件、成就、線索收集、商場評鑑星級。全部是資料＋純函式。

// ───────── 目標 ─────────
export type GoalMetric = "groups" | "revenue" | "regularVisits" | "handled" | "walks" | "research" | "signatures" | "promos" | "tenants" | "techs" | "inspections" | "instant";

export interface GoalDef {
  id: string;
  scope: "day" | "week";
  icon: string;
  /** 顯示用的名稱，{n} 會換成目標數字 */
  name: string;
  metric: GoalMetric;
  /** 固定目標；省略時依近期平均（groups／revenue）乘上 scale */
  target?: number;
  scale?: number;
  /** 獎金＝近期平均日營收 × ratio（至少 1 萬） */
  ratio: number;
  minLevel?: number;
  needs?: "lease" | "tech";
}

export const GOALS: GoalDef[] = [
  // 每日
  { id: "d_groups", scope: "day", icon: "👥", name: "今天接待 {n} 組客人", metric: "groups", scale: 1.0, ratio: 0.008 },
  { id: "d_revenue", scope: "day", icon: "💴", name: "今天營收達 ¥{n}", metric: "revenue", scale: 1.05, ratio: 0.01 },
  { id: "d_handled", scope: "day", icon: "💬", name: "處理 {n} 則客訴或評價", metric: "handled", target: 2, ratio: 0.006 },
  { id: "d_walk", scope: "day", icon: "🚶", name: "巡場 {n} 次，聽聽客人怎麼說", metric: "walks", target: 1, ratio: 0.005 },
  { id: "d_regular", scope: "day", icon: "💞", name: "迎接常客造訪 {n} 次", metric: "regularVisits", target: 6, ratio: 0.008, minLevel: 1 },
  { id: "d_promo", scope: "day", icon: "📣", name: "辦 {n} 場優惠活動", metric: "promos", target: 1, ratio: 0.01 },
  { id: "d_clean", scope: "day", icon: "🧹", name: "打烊時館內清潔維持在 80 以上", metric: "instant", target: 1, ratio: 0.006 },
  { id: "d_stock", scope: "day", icon: "📦", name: "今天沒有任何缺貨", metric: "instant", target: 1, ratio: 0.01 },
  // 每週（團隊）
  { id: "w_groups", scope: "week", icon: "👥", name: "本週累計接待 {n} 組客人", metric: "groups", scale: 7.0, ratio: 0.06 },
  { id: "w_revenue", scope: "week", icon: "💴", name: "本週累計營收達 ¥{n}", metric: "revenue", scale: 7.2, ratio: 0.08 },
  { id: "w_handled", scope: "week", icon: "💬", name: "本週處理 {n} 則客訴或評價", metric: "handled", target: 6, ratio: 0.04 },
  { id: "w_regular", scope: "week", icon: "💞", name: "本週常客造訪累計 {n} 次", metric: "regularVisits", target: 40, ratio: 0.05 },
  { id: "w_research", scope: "week", icon: "🧪", name: "本週完成 {n} 次研發", metric: "research", target: 2, ratio: 0.05 },
  { id: "w_signature", scope: "week", icon: "🌟", name: "本週研發出 {n} 道新招牌", metric: "signatures", target: 1, ratio: 0.08 },
  { id: "w_promo", scope: "week", icon: "📣", name: "本週辦 {n} 場優惠活動", metric: "promos", target: 2, ratio: 0.05 },
  { id: "w_walk", scope: "week", icon: "🚶", name: "本週巡場 {n} 次", metric: "walks", target: 4, ratio: 0.03 },
  { id: "w_inspect", scope: "week", icon: "🧼", name: "本週通過 {n} 次稽查", metric: "inspections", target: 1, ratio: 0.05 },
  { id: "w_tenant", scope: "week", icon: "🏪", name: "本週簽下 {n} 個新租戶", metric: "tenants", target: 1, ratio: 0.08, needs: "lease", minLevel: 3 },
  { id: "w_tech", scope: "week", icon: "🔬", name: "本週完成 {n} 項科技研發", metric: "techs", target: 1, ratio: 0.08, needs: "tech", minLevel: 1 },
];
export const GOAL_BY_ID = Object.fromEntries(GOALS.map((g) => [g.id, g])) as Record<string, GoalDef>;
export const DAILY_PICKS = 3;
export const WEEKLY_PICKS = 3;
export const WEEK_DAYS = 7;
/** 一週三項全達成的額外獎勵（週獎金的倍數）與口碑 */
export const WEEK_BONUS_MULT = 1.5;

export function goalLabel(def: GoalDef, target: number): string {
  const n = def.metric === "revenue" ? target.toLocaleString("en-US") : String(target);
  return def.name.replace("{n}", n);
}

/** 目前進度：累計 − 週期開始時的累計；今天還沒結算的接待與營收也算進去 */
export function goalProgress(s: Pick<MallState, "meta" | "today" | "cleanliness" | "shops">, def: GoalDef, period: "day" | "week"): number {
  const p = period === "day" ? s.meta.day : s.meta.week;
  if (def.metric === "instant") {
    if (def.id === "d_clean") return s.cleanliness >= 80 ? 1 : 0;
    if (def.id === "d_stock") return s.shops.every((x) => x.day.stockouts === 0) ? 1 : 0;
    return 0;
  }
  const base = p.base[def.metric] ?? 0;
  let v = (s.meta.tally[def.metric] ?? 0) - base;
  if (def.metric === "groups") v += s.today.groups;
  if (def.metric === "revenue") v += s.today.revenue + s.today.rentIncome;
  if (def.metric === "regularVisits") v += s.today.regularVisits;
  return Math.max(0, v);
}

// ───────── 團隊事件 ─────────
export interface TeamTaskDef {
  id: string;
  label: string;
  cost: number;
}
export interface TeamEventDef {
  id: string;
  icon: string;
  title: string;
  text: string;
  months?: number[];
  tasks: TeamTaskDef[];
  /** 完成獎金＝近期平均日營收 × ratio */
  ratio: number;
  idx: number;
}

export const TEAM_EVENTS: TeamEventDef[] = [
  { id: "team_typhoon", icon: "🌀", title: "颱風前的全館防災", text: "氣象局發布颱風警報，商場需要在風雨來臨前做好準備。需要不同的隊員各自認領一項任務，一起把防災做完。", months: [8, 9, 10], ratio: 0.15, idx: 1.5,
    tasks: [{ id: "sign", label: "加固招牌與玻璃", cost: 20_000 }, { id: "sandbag", label: "備妥沙包與抽水機", cost: 30_000 }, { id: "route", label: "確認逃生動線並廣播", cost: 10_000 }, { id: "notify", label: "通知所有店家與租戶", cost: 5_000 }] },
  { id: "team_yearend", icon: "🎍", title: "跨年倒數籌備", text: "年底的倒數活動是一年一度的大事，燈飾、節目與人流管制都要提前準備。大家分工合作吧。", months: [12], ratio: 0.2, idx: 2,
    tasks: [{ id: "lights", label: "佈置燈飾與倒數看板", cost: 40_000 }, { id: "show", label: "排定倒數節目", cost: 30_000 }, { id: "flow", label: "規劃人流動線與保全", cost: 15_000 }, { id: "snack", label: "準備熱飲與點心", cost: 20_000 }] },
  { id: "team_summer", icon: "🎆", title: "夏日祭典籌備", text: "對面老街要辦夏日祭典，商場想一起參與：攤位、浴衣體驗與煙火觀賞區，都需要人手。", months: [6, 7, 8], ratio: 0.15, idx: 1.5,
    tasks: [{ id: "booth", label: "規劃攤位與抽籤", cost: 25_000 }, { id: "yukata", label: "準備浴衣體驗區", cost: 20_000 }, { id: "view", label: "開放屋頂觀賞區", cost: 15_000 }, { id: "clean", label: "安排活動後的清掃", cost: 10_000 }] },
  { id: "team_spring", icon: "🌸", title: "春季大掃除", text: "新年度開始，商場要來一次徹底的大掃除與設備檢修，讓客人在櫻花季一進門就覺得煥然一新。", months: [3, 4], ratio: 0.12, idx: 1,
    tasks: [{ id: "deep", label: "深層清潔公共區域", cost: 20_000 }, { id: "equip", label: "檢修電梯與空調", cost: 30_000 }, { id: "sign2", label: "更新樓層導覽牌", cost: 15_000 }, { id: "plants", label: "換上春季盆栽與佈置", cost: 10_000 }] },
  { id: "team_anniv", icon: "🎉", title: "商場週年慶籌備", text: "開幕週年快到了！想一起辦個像樣的慶祝：抽獎、折扣與感謝老主顧的小禮物。", ratio: 0.15, idx: 1.5,
    tasks: [{ id: "lottery", label: "準備抽獎獎品", cost: 30_000 }, { id: "gift", label: "包裝老主顧小禮物", cost: 20_000 }, { id: "deco", label: "佈置慶祝裝飾", cost: 15_000 }, { id: "post", label: "製作活動海報與推播", cost: 10_000 }] },
];
export const TEAM_EVENT_BY_ID = Object.fromEntries(TEAM_EVENTS.map((e) => [e.id, e])) as Record<string, TeamEventDef>;
/** 團隊事件的期限：3 個遊戲日（標準流速約 18 個真實小時） */
export const TEAM_EVENT_TICKS = 3 * 288;
export const TEAM_EVENT_GAP_DAYS = 7;
export const TEAM_PARTIAL_RATIO = 0.4;

// ───────── 成就 ─────────
export interface AchievementDef {
  id: string;
  icon: string;
  name: string;
  desc: string;
  /** 隱藏成就在解鎖前只顯示「？」 */
  secret?: boolean;
  /** 解鎖獎金（固定） */
  reward?: number;
  /** 稱號：解鎖後可以掛在商場名稱旁 */
  title?: string;
  check: (s: MallState) => boolean;
}

const tally = (s: MallState, k: string) => s.meta.tally[k] ?? 0;
const metRegulars = (s: MallState) => s.regulars.filter((r) => r.met).length;
const days = (s: MallState) => Math.floor((s.tick - s.meta.startTick) / 288);
const tenants = (s: MallState) => s.shops.filter((x) => x.tenant && !x.tenant.own).length;
const branchDone = (s: MallState, b: string) => TECHS.filter((t) => t.branch === b).every((t) => s.tech.done.includes(t.id));

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: "a_day1", icon: "🎊", name: "開幕大吉", desc: "商場平安營業滿一個遊戲日", reward: 20_000, check: (s) => days(s) >= 1 },
  { id: "a_day30", icon: "📆", name: "站穩腳步", desc: "商場營業滿 30 個遊戲日", reward: 200_000, title: "新銳", check: (s) => days(s) >= 30 },
  { id: "a_day100", icon: "🏯", name: "老字號的味道", desc: "商場營業滿 100 個遊戲日", reward: 1_000_000, title: "老字號", check: (s) => days(s) >= 100 },
  { id: "a_year", icon: "🎂", name: "週年快樂", desc: "商場營業滿一整年（365 個遊戲日）", reward: 5_000_000, title: "百年計畫", check: (s) => days(s) >= 365 },
  { id: "a_rev1", icon: "💴", name: "累計營收一億", desc: "累計營收達 ¥100,000,000", reward: 100_000, check: (s) => s.totalRevenue >= 1e8 },
  { id: "a_rev2", icon: "💰", name: "累計營收十億", desc: "累計營收達 ¥1,000,000,000", reward: 1_000_000, check: (s) => s.totalRevenue >= 1e9 },
  { id: "a_rev3", icon: "🏦", name: "累計營收百億", desc: "累計營收達 ¥10,000,000,000", reward: 10_000_000, title: "巨擘", check: (s) => s.totalRevenue >= 1e10 },
  { id: "a_lv3", icon: "⬆️", name: "升級！Lv.3", desc: "商場升到 Lv.3", reward: 300_000, check: (s) => s.level >= 3 },
  { id: "a_lv5", icon: "🌆", name: "升級！Lv.5", desc: "商場升到 Lv.5", reward: 1_000_000, check: (s) => s.level >= 5 },
  { id: "a_lvmax", icon: "👑", name: "頂級複合商場", desc: `商場升到最高等級（Lv.${LEVELS.length}）`, reward: 10_000_000, title: "殿堂", check: (s) => s.level >= LEVELS.length },
  { id: "a_shops8", icon: "🏬", name: "八間店的美食街", desc: "同時經營 8 間店", reward: 100_000, check: (s) => s.shops.length >= 8 },
  { id: "a_shops25", icon: "🏙️", name: "大型複合商場", desc: "同時經營 25 間店", reward: 2_000_000, check: (s) => s.shops.length >= 25 },
  { id: "a_regular1", icon: "🤝", name: "第一位熟客", desc: "認識第一位常客", reward: 20_000, check: (s) => metRegulars(s) >= 1 },
  { id: "a_regular_all", icon: "💞", name: "街坊都來了", desc: `認識全部 ${REGULARS.length} 位常客`, reward: 1_500_000, title: "街坊的朋友", check: (s) => metRegulars(s) >= REGULARS.length },
  { id: "a_friend", icon: "🍶", name: "老朋友", desc: "和一位常客的親密度達到 100", reward: 200_000, check: (s) => s.regulars.some((r) => r.affinity >= 100) },
  { id: "a_handle10", icon: "🙇", name: "有問必答", desc: "累計處理 10 則客訴或評價", reward: 50_000, check: (s) => tally(s, "handled") >= 10 },
  { id: "a_handle100", icon: "🛎️", name: "客服達人", desc: "累計處理 100 則客訴或評價", reward: 500_000, title: "服務之星", check: (s) => tally(s, "handled") >= 100 },
  { id: "a_walk20", icon: "🚶", name: "愛巡場的老闆", desc: "巡場 20 次", reward: 100_000, check: (s) => tally(s, "walks") >= 20 },
  { id: "a_research1", icon: "🧪", name: "實驗室誕生", desc: "完成第一次研發", reward: 30_000, check: (s) => tally(s, "research") >= 1 },
  { id: "a_sig1", icon: "🌟", name: "第一道招牌", desc: "研發出第一道隱藏配方的招牌", reward: 200_000, check: (s) => s.workshop.discovered.length >= 1 },
  { id: "a_sig5", icon: "📖", name: "配方收藏家", desc: "發現 5 道隱藏配方", reward: 1_000_000, title: "匠人", check: (s) => s.workshop.discovered.length >= 5 },
  { id: "a_sig15", icon: "🧑‍🍳", name: "傳說的配方", desc: "發現 15 道隱藏配方", reward: 5_000_000, title: "傳說的味道", check: (s) => s.workshop.discovered.length >= 15 },
  { id: "a_oldfriend", icon: "📦", name: "老交情", desc: "和一家供應商的關係達到 80", reward: 300_000, check: (s) => s.supply.suppliers.some((x) => x.relationship >= 80) },
  { id: "a_top", icon: "🏆", name: "評鑑榜首", desc: "在商場評鑑榜上排名第一", reward: 500_000, check: (s) => playerScore(s) >= Math.max(...s.rivals.list.map((r) => rivalScore(r, s.tick))) },
  { id: "a_tenant1", icon: "🏪", name: "第一位房客", desc: "與第一個品牌簽下租約", reward: 100_000, check: (s) => tally(s, "tenants") >= 1 },
  { id: "a_tenant5", icon: "🏢", name: "品牌聚集地", desc: "同時有 5 個簽約租戶", reward: 1_000_000, title: "房東", check: (s) => tenants(s) >= 5 },
  { id: "a_tech1", icon: "🔬", name: "科技的起點", desc: "完成第一項科技研發", reward: 100_000, check: (s) => s.tech.done.length >= 1 },
  { id: "a_tech_branch", icon: "🤖", name: "專精一門", desc: "完成一整條科技線", reward: 1_500_000, check: (s) => ["guide", "ops", "energy", "tenant"].some((b) => branchDone(s, b)) },
  { id: "a_tech_all", icon: "🏙️", name: "科技大樓", desc: "完成所有科技", reward: 10_000_000, title: "近未來", check: (s) => s.tech.done.length >= TECHS.length },
  { id: "a_tax1", icon: "🧾", name: "依法納稅", desc: "繳納第一筆稅金", reward: 0, check: (s) => Object.values(s.tax.totalPaid).some((v) => v > 0) },
  { id: "a_tax_big", icon: "🏛️", name: "納稅大戶", desc: "累計繳納稅金與保險 ¥10 億", reward: 2_000_000, title: "納稅大戶", check: (s) => Object.values(s.tax.totalPaid).reduce((a, b) => a + b, 0) >= 1e9 },
  { id: "a_inspect", icon: "🧼", name: "優良事業所", desc: "累計通過 5 次稽查", reward: 300_000, check: (s) => tally(s, "inspections") >= 5 },
  { id: "a_promo10", icon: "📣", name: "活動名人", desc: "累計辦 10 場優惠活動", reward: 300_000, check: (s) => tally(s, "promos") >= 10 },
  { id: "a_team", icon: "🧑‍🤝‍🧑", name: "大家一起來", desc: "完成一次團隊事件", reward: 500_000, check: (s) => tally(s, "teamDone") >= 1 },
  { id: "a_goals", icon: "🎯", name: "目標達人", desc: "累計達成 30 個目標", reward: 500_000, check: (s) => tally(s, "goalsDone") >= 30 },
  { id: "a_clues10", icon: "🔎", name: "留心的人", desc: "收集 10 則線索（線索收集已於 7.5j 移除，已解鎖的保留）", reward: 100_000, secret: true, check: () => false },
  { id: "a_place", icon: "🗺️", name: "我知道這是哪裡", desc: "猜出這座商場的所在地（猜地點已於 7.5j 移除，已解鎖的保留）", reward: 3_000_000, title: "在地通", secret: true, check: () => false },
  { id: "a_station", icon: "🚉", name: "站前開張", desc: "選定商場所在的車站", reward: 200_000, check: (s) => !!s.site },
];
export const ACHIEVEMENT_BY_ID = Object.fromEntries(ACHIEVEMENTS.map((a) => [a.id, a])) as Record<string, AchievementDef>;

// ───────── 商場評鑑星級 ─────────
/** 綜合分數 0–100：等級、口碑、合規、成就、規模與多樣性 */
export function mallScore(s: MallState): number {
  const sum = mallScoreParts(s).reduce((a, p) => a + p.score, 0);
  return Math.max(0, Math.min(100, sum));
}

export interface ScorePart {
  id: "level" | "rep" | "compliance" | "achievements" | "scale";
  label: string;
  score: number;
  max: number;
  /** 還能怎麼補（給玩家看的一句話） */
  tip: string;
}

/** 綜合分數的 5 個項目（加總＝mallScore，沒夾限之前） */
export function mallScoreParts(s: MallState): ScorePart[] {
  const maxLv = LEVELS.length;
  const next = LEVELS.find((l) => l.level === s.level + 1);
  const avg = (s.localRep + s.touristHeat) / 2;
  let lvTip = "已是最高等級";
  if (next) {
    const needs: string[] = [];
    if (s.totalRevenue < next.minRevenue) needs.push(`累計營收還差 ${Math.ceil((next.minRevenue - s.totalRevenue) / 10_000).toLocaleString("en-US")} 萬`);
    if (avg < next.minIndexAvg) needs.push(`口碑平均要到 ${next.minIndexAvg}（現在 ${avg.toFixed(0)}）`);
    lvTip = needs.length ? `升 Lv.${next.level}：${needs.join("、")}` : `升 Lv.${next.level} 的條件已達成，下個日結算會升級`;
  }
  const doneAch = Object.keys(s.meta.achievements).filter((k) => ACHIEVEMENT_BY_ID[k]).length;
  const cats = new Set(s.shops.map((x) => CATEGORY_BY_ID[x.category]?.group)).size;
  const compliance = s.inspections.compliance;
  const scaleTips: string[] = [];
  if (cats < 4) scaleTips.push(`再開 ${4 - cats} 個不同大類的業態`);
  if (s.shops.length < 30) scaleTips.push(`店數 ${s.shops.length}／30`);
  return [
    { id: "level", label: "商場等級", score: (s.level / maxLv) * 35, max: 35, tip: lvTip },
    {
      id: "rep",
      label: "整體口碑",
      score: (avg / 100) * 25,
      max: 25,
      tip: avg >= 80 ? "口碑很高，維持就好" : `在地 ${s.localRep.toFixed(0)}・觀光 ${s.touristHeat.toFixed(0)}；提高客人滿意度（品質、新鮮感、整潔、價格）`,
    },
    {
      id: "compliance",
      label: "稽查合規",
      score: (compliance / 100) * 10,
      max: 10,
      tip: compliance >= 90 ? "合規良好" : `合規度 ${compliance.toFixed(0)}：稅單準時繳、稽查前做好準備、巡店時選專業處理`,
    },
    { id: "achievements", label: "成就", score: (doneAch / ACHIEVEMENTS.length) * 15, max: 15, tip: `已完成 ${doneAch}／${ACHIEVEMENTS.length}（新手任務不算）` },
    {
      id: "scale",
      label: "規模與多樣性",
      score: (Math.min(cats, 4) / 4) * 5 + Math.min(1, s.shops.length / 30) * 10,
      max: 15,
      tip: scaleTips.length ? scaleTips.join("、") : "規模與多樣性已滿",
    },
  ];
}

export interface RepCause {
  /** 越高越嚴重 */
  severity: number;
  text: string;
}
export interface RepTrend {
  /** 近幾日口碑平均的變化（沒有日報時為 null） */
  delta: number | null;
  days: number;
  direction: "up" | "flat" | "down";
  causes: RepCause[];
}

/** 口碑走向：用近 5 份日報看趨勢，再從現況找出拖累滿意度的原因（由重到輕） */
export function repTrend(s: MallState): RepTrend {
  const rs = s.reports.slice(-5);
  const first = rs[0];
  const last = rs[rs.length - 1];
  const delta = first && last ? (last.localRep.end + last.touristHeat.end) / 2 - (first.localRep.start + first.touristHeat.start) / 2 : null;
  const direction = delta === null || Math.abs(delta) < 0.5 ? "flat" : delta > 0 ? "up" : "down";

  const causes: RepCause[] = [];
  if (s.cleanliness < 60) causes.push({ severity: 60 - s.cleanliness, text: `整潔度只有 ${s.cleanliness.toFixed(0)}，所有客人的滿意度都被打折（簽清潔、提高等級）` });
  if (s.equipment < 60) causes.push({ severity: 60 - s.equipment, text: `設備度只有 ${s.equipment.toFixed(0)}，滿意度被打折且容易故障（簽維護）` });
  const own = s.shops.filter((x) => x.mode !== "lease" && !x.tenant);
  const stale = own.filter((x) => x.freshness < 50);
  if (stale.length > 0) causes.push({ severity: 40 + stale.length, text: `${stale.length} 間店新鮮感低於 50（如「${stale[0]!.name}」），品質大打折扣：辦新鮮活動或研發新品補回來` });
  const pricey = own.filter((x) => {
    const ref = CATEGORY_BY_ID[x.category]?.refPrice;
    return ref ? x.price > ref * 1.25 : false;
  });
  if (pricey.length > 0) causes.push({ severity: 35 + pricey.length, text: `${pricey.length} 間店標價高過參考價 1.25 倍（如「${pricey[0]!.name}」），客人買了也不開心` });
  if (s.inspections.compliance < 60) causes.push({ severity: 30, text: `稽查合規度只有 ${s.inspections.compliance.toFixed(0)}，要注意稅單與稽查` });
  const lastDay = rs[rs.length - 1];
  if (lastDay && lastDay.groups === 0 && s.shops.length > 0) causes.push({ severity: 25, text: "昨天沒有任何客人上門，口碑被慢慢淡忘" });
  causes.sort((a, b) => b.severity - a.severity);
  return { delta, days: rs.length, direction, causes: causes.slice(0, 4) };
}
export function mallStars(s: MallState): number {
  return Math.max(1, Math.min(5, Math.ceil(mallScore(s) / 20)));
}

// ───────── 新手任務 ─────────
export interface StarterQuest {
  id: string;
  icon: string;
  name: string;
  hint: string;
  reward: number;
  check: (s: MallState) => boolean;
}
const cmd = (s: MallState, type: string) => (s.meta.tally[`cmd_${type}`] ?? 0) > 0;
/** 完成會自動領獎金；用「q_」開頭的 id 記在成就表裡 */
export const STARTER_QUESTS: StarterQuest[] = [
  { id: "q_look", icon: "🏬", name: "逛逛你的店", hint: "點開場景裡任何一間店，看看它的售價、庫存與經營狀況。", reward: 30_000, check: (s) => cmd(s, "touch") || s.tick > s.meta.startTick + 6 },
  { id: "q_price", icon: "🏷️", name: "調整一次售價", hint: "在店面詳情改價格：定太高客人跑掉，定太低又賺不到。", reward: 50_000, check: (s) => cmd(s, "setPrice") },
  { id: "q_hours", icon: "🕒", name: "設定營業時間", hint: "到底部「營運 → 營業時間」看客流曲線，把營業時間調到尖峰時段。", reward: 50_000, check: (s) => cmd(s, "setHours") },
  { id: "q_stock", icon: "📦", name: "設定補貨或手動進貨", hint: "缺貨會讓客人白跑一趟。在店面詳情設定自動補貨，或手動進一批。", reward: 50_000, check: (s) => cmd(s, "setRestock") || cmd(s, "orderStock") },
  { id: "q_walk", icon: "🚶", name: "巡店一次", hint: "到「客人」分頁的「巡店」開始巡店：用行動點檢查各店的角落，找出還沒爆發的問題。", reward: 50_000, check: (s) => cmd(s, "patrolStart") || cmd(s, "walkFloor") },
  { id: "q_report", icon: "📰", name: "迎接第一份日報", hint: "每個遊戲日結束會出一份日報（標準流速約 6 個真實小時）。回來看看賺了多少。", reward: 50_000, check: (s) => s.reports.length >= 1 },
  { id: "q_build", icon: "🏗️", name: "開一間新店", hint: "點場景裡的空地招商開店。業態越多元，整體客流越大。", reward: 100_000, check: (s) => cmd(s, "buildShop") },
  { id: "q_promo", icon: "📣", name: "辦一場優惠活動", hint: "到底部「營運 → 行銷」排一場活動，客流會增加，客人也更滿意。", reward: 50_000, check: (s) => cmd(s, "schedulePromo") },
  { id: "q_research", icon: "🧪", name: "試做一次研發", hint: "到「工坊」選素材試做新菜或新品，搭配對了會做出隱藏的招牌。", reward: 100_000, check: (s) => cmd(s, "startRnd") },
  { id: "q_invite", icon: "👥", name: "邀請一位朋友", hint: "到「☰ 選單 → 設定 → 團隊」複製邀請碼給朋友。團隊事件需要不同的隊員一起完成。", reward: 200_000, check: (s) => s.meta.team.size >= 2 },
];
export const STARTER_BY_ID = Object.fromEntries(STARTER_QUESTS.map((q) => [q.id, q])) as Record<string, StarterQuest>;
