// 廣告事業第三期：成長線（升階費、媒體技術樹）、每日／每週目標、成就、報表資料。純資料與純函式。
// 設計見 docs/venture-ads.md 的 C、F 節。這個檔案歸「ads」那個子對話所有。
import type { AdsDeep } from "./adsData";
import { vScale } from "../economy";

// ───────── 升階（花錢；媒體分與商場等級是門檻） ─────────
/** 升到第 n 階的費用（第 1 階是開辦，不收） */
export const STAGE_FEE: Record<number, number> = { 2: vScale(1_200_000), 3: vScale(3_200_000), 4: vScale(7_200_000), 5: vScale(16_000_000), 6: vScale(32_000_000), 7: vScale(60_000_000) };
export const MAX_STAGE = 7;

// ───────── 媒體技術樹（12 項；成本從事業現金出，一次研發一項） ─────────
export interface AdTech {
  id: string;
  name: string;
  icon: string;
  cost: number;
  days: number;
  need: string[];
  /** 效果（白話） */
  fx: string;
}
export const TECHS: AdTech[] = [
  { id: "led_hi", name: "高亮度面板", icon: "☀️", cost: vScale(500_000), days: 3, need: [], fx: "雨天、日照時戶外看板曝光多 6%（不超過原本）" },
  { id: "cms", name: "內容管理系統", icon: "🗂️", cost: vScale(800_000), days: 4, need: [], fx: "素材換版費 −20%" },
  { id: "sensor", name: "觀眾計數感測器", icon: "📡", cost: vScale(1_000_000), days: 5, need: ["cms"], fx: "曝光量測更準，曝光保證合約的 CPM 收入 +5%" },
  { id: "privacy", name: "匿名人流分析", icon: "🔒", cost: vScale(1_200_000), days: 6, need: ["sensor"], fx: "廣告主滿意度 +3" },
  { id: "qr", name: "QR／NFC 互動", icon: "📲", cost: vScale(900_000), days: 4, need: ["cms"], fx: "互動導覽機曝光 ×1.4" },
  { id: "lowpower", name: "低功耗面板", icon: "🔋", cost: vScale(1_000_000), days: 5, need: ["led_hi"], fx: "每面運轉成本 −20%" },
  { id: "autodim", name: "自動調光與防眩光", icon: "🌗", cost: vScale(800_000), days: 4, need: ["led_hi"], fx: "嫌吵點數 −15%" },
  { id: "programmatic", name: "程序化廣告平台", icon: "🤖", cost: vScale(2_000_000), days: 7, need: ["cms", "sensor"], fx: "剩餘聯播的單價從 35% 提到 50%" },
  { id: "dco", name: "動態創意優化", icon: "🧪", cost: vScale(1_800_000), days: 7, need: ["sensor"], fx: "素材品質 +0.08、疲勞累積 −15%" },
  { id: "attrib", name: "轉換歸因分析", icon: "📈", cost: vScale(1_500_000), days: 6, need: ["qr"], fx: "廣告主滿意度 +6" },
  { id: "ar", name: "AR 體感看板", icon: "🕶️", cost: vScale(2_500_000), days: 8, need: ["dco", "qr"], fx: "形象廣告收入 +12%" },
  { id: "network", name: "聯播傳輸與計費協定", icon: "🛰️", cost: vScale(3_000_000), days: 10, need: ["programmatic", "attrib"], fx: "解鎖看板聯播網（第六期）" },
];
export const TECH_BY_ID: Record<string, AdTech> = Object.fromEntries(TECHS.map((t) => [t.id, t]));
export const hasTech = (a: AdsDeep | undefined, id: string): boolean => !!a?.tech?.includes(id);

/** 技術效果：每個回傳的是倍率或加減值，沒研發就是中性值 */
export const techFx = (a: AdsDeep) => ({
  weatherBoost: hasTech(a, "led_hi") ? 1.06 : 1,
  refreshCost: hasTech(a, "cms") ? 0.8 : 1,
  cpmRev: hasTech(a, "sensor") ? 1.05 : 1,
  satAdd: (hasTech(a, "privacy") ? 3 : 0) + (hasTech(a, "attrib") ? 6 : 0),
  kioskImps: hasTech(a, "qr") ? 1.4 : 1,
  opCost: hasTech(a, "lowpower") ? 0.8 : 1,
  remnant: hasTech(a, "programmatic") ? 50 / 35 : 1,
  qAdd: hasTech(a, "dco") ? 0.08 : 0,
  fatigue: hasTech(a, "dco") ? 0.85 : 1,
  imageRev: hasTech(a, "ar") ? 1.12 : 1,
});

/** 這項技術現在能不能開始研發；回傳原因（null＝可以） */
export function researchBlock(a: AdsDeep, id: string, day: number): string | null {
  const t = TECH_BY_ID[id];
  if (!t) return "沒有這項技術";
  if (hasTech(a, id)) return "已經研發完成了";
  if (a.research) return a.research.doneDay > day ? "已經有一項研發在進行" : "已經有一項研發在進行";
  const miss = t.need.find((n) => !hasTech(a, n));
  if (miss) return `要先研發「${TECH_BY_ID[miss]!.name}」`;
  return null;
}

// ───────── 目標 ─────────
export interface AdGoal {
  id: string;
  name: string;
  /** 完成的獎勵：媒體分 */
  score: number;
}
export const DAILY_GOALS: AdGoal[] = [
  { id: "d_guar", name: "今日交付達保證（要有曝光保證合約）", score: 3 },
  { id: "d_sign", name: "今天簽下 1 案", score: 3 },
  { id: "d_fresh", name: "所有在檔素材疲勞 < 0.8", score: 2 },
  { id: "d_quiet", name: "嫌吵點數不超過門檻", score: 2 },
  { id: "d_event", name: "今天沒有事件逾時", score: 2 },
  { id: "d_auction", name: "黃金檔以 1.2 倍以上的價成交", score: 5 },
];
export const WEEKLY_GOALS: AdGoal[] = [
  { id: "w_sat", name: "本週結案的平均滿意度 ≥ 70", score: 20 },
  { id: "w_fill", name: "本週平均利用率 ≥ 75%", score: 20 },
  { id: "w_clean", name: "本週零違規", score: 15 },
  { id: "w_auction", name: "本週沒有流標的黃金檔", score: 15 },
];
export const GOAL_BY_ID: Record<string, AdGoal> = Object.fromEntries([...DAILY_GOALS, ...WEEKLY_GOALS].map((g) => [g.id, g]));

/** 目標狀態（可選欄位）：day＝今天這組每日目標的日子；week＝本週這組的週次 */
export interface AdGoalState {
  day: number;
  ids: string[];
  done: string[];
  week: number;
  wids: string[];
  wdone: string[];
}

// ───────── 成就 ─────────
export interface AdAchievement {
  id: string;
  name: string;
  icon: string;
  how: string;
}
export const ACHIEVEMENTS: AdAchievement[] = [
  { id: "first", name: "初次上檔", icon: "🎬", how: "第一個合約結案" },
  { id: "imp1m", name: "百萬曝光", icon: "👁️", how: "累計交付 100 萬次曝光" },
  { id: "imp10m", name: "千萬曝光", icon: "🌟", how: "累計 1,000 萬次" },
  { id: "imp100m", name: "億級曝光", icon: "🏙️", how: "累計 1 億次" },
  { id: "full", name: "滿載一日", icon: "🧩", how: "所有版位一天內全滿（要有 6 面以上）" },
  { id: "auc2x", name: "黃金檔拍賣王", icon: "🔨", how: "單檔競標成交價 ≥ 參考價 2 倍" },
  { id: "clean84", name: "零違規一季", icon: "🛡️", how: "84 天沒有違規事件" },
  { id: "nat8", name: "品牌殺手", icon: "🏷️", how: "同時有 8 家全國級廣告主在檔" },
  { id: "storm", name: "風暴中的看板", icon: "🌀", how: "暴風雨日仍全額達成曝光保證" },
  { id: "rep75", name: "一流媒體", icon: "🏅", how: "口碑到「一流」（75）" },
  { id: "m5", name: "全通路媒體", icon: "📺", how: "升到第 5 階" },
  { id: "tech12", name: "技術完備", icon: "🔬", how: "研發完全部 12 項技術" },
];
export const ACH_BY_ID: Record<string, AdAchievement> = Object.fromEntries(ACHIEVEMENTS.map((x) => [x.id, x]));
export const ACH_SCORE = 25;
export const ACH_REP = 0.5;

// ───────── 報表（最近 28 天的逐日摘要） ─────────
export interface AdHist {
  day: number;
  rev: number;
  cost: number;
  imp: number;
  /** 版位利用率 0–1 */
  fill: number;
  sat: number;
  /** 當日活躍合約的平均滿意度 */
  csat: number;
}
export const HIST_DAYS = 28;

/** 一組統計（從 hist 湊週報／月報） */
export function summarize(hist: AdHist[], days: number): { rev: number; cost: number; profit: number; imp: number; fill: number; n: number } {
  const h = hist.slice(-days);
  const rev = h.reduce((t, x) => t + x.rev, 0);
  const cost = h.reduce((t, x) => t + x.cost, 0);
  return { rev, cost, profit: rev - cost, imp: h.reduce((t, x) => t + x.imp, 0), fill: h.length ? h.reduce((t, x) => t + x.fill, 0) / h.length : 0, n: h.length };
}
