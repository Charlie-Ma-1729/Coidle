import { CATEGORY_BY_ID, categoryHasStock } from "./data";
// 暗潮湧動（docs/undercurrent.md）。總開關關閉時：不能出手、保全不收薪水、畫面不顯示任何入口。

export const UNDERCURRENT = {
  /** 總開關：整個更新完成並驗收前維持 false */
  enabled: true,
};

/** 派人鬧場與保全的解鎖等級 */
export const ROWDY_MIN_LEVEL = 2;
export const ROWDY_COST_PER_LEVEL = 400_000;
export const rowdyCost = (level: number): number => ROWDY_COST_PER_LEVEL * Math.max(1, level);

export type GuardLevel = 0 | 1 | 2 | 3;
export const GUARDS: readonly { name: string; wage: number; catchP: number }[] = [
  { name: "沒有保全", wage: 0, catchP: 0.1 },
  { name: "巡邏員", wage: 15_000, catchP: 0.4 },
  { name: "監視器＋巡邏", wage: 40_000, catchP: 0.65 },
  { name: "保全室", wage: 90_000, catchP: 0.85 },
];
/** 各級在館內走動的保全人數（畫面用） */
export const GUARD_COUNT: readonly number[] = [0, 1, 2, 4];
export const guardOf = (s: { guard?: number }): GuardLevel => (s.guard === 1 || s.guard === 2 || s.guard === 3 ? s.guard : 0);
/** 保全部每日薪水 */
export const guardWage = (s: { guard?: number }): number => (UNDERCURRENT.enabled ? GUARDS[guardOf(s)]!.wage : 0);

/** 鬧場的效果（起始值，之後用模擬調）。抓到人就提早結束。 */
export type RowdyScale = 1 | 2 | 3;
/** 出手規模：費用、傷害、被追查的機率、鬧大後停業的店數 */
export const ROWDY_SCALES: Record<RowdyScale, { name: string; cost: number; power: number; trace: number; shops: number }> = {
  1: { name: "小", cost: 0.6, power: 0.5, trace: 0.6, shops: 1 },
  2: { name: "中", cost: 1, power: 1, trace: 1, shops: 1 },
  3: { name: "大", cost: 2.5, power: 1.5, trace: 1.6, shops: 2 },
};
/**
 * 鬧事是持續中的狀況（docs/rowdy-response-plan.md）。時間單位是 tick（5 遊戲分鐘）；
 * 傷害是中規模、完全不處理一整天的值
 */
export const ROWDY = {
  ticks: 288,
  escalateTicks: 12,
  /** 鬧事的人每隔多久換一層（1 遊戲小時） */
  moveTicks: 12,
  traffic: { noisy: 0.06, escalated: 0.15 },
  clean: { start: 4, total: 35 },
  rep: { start: 0.5, total: 4 },
  /** 鬧大的那一刻砸東西：清潔、口碑再掉一截（算在上面的總量裡），修理費＝這個數 × 商場等級 */
  burst: { clean: 14, rep: 1.2, repair: 200_000 },
  /** 警察到場：20–90 遊戲分鐘 */
  police: { min: 4, max: 18 },
  returnP: { plain: 0.35, gang: 0.55 },
  returnAfter: { min: 12, max: 36 },
  /** 店長出面：剩下的傷害打折；花費＝這個數 × 商場等級 */
  calmMult: 0.6,
  calmCost: 30_000,
  statement: { good: 1.5, bad: -1 },
  /** 警方查出主使的基本機率：當場抓人／勸離但有錄影 */
  solve: { arrested: 0.6, record: 0.3 },
};
export type RowdyOutcome = "arrested" | "persuaded" | "left";
/** 鬧事還沒結束 */
export const rowdyActive = (s: { tick: number; rowdy?: { until: number; power?: number; done?: RowdyOutcome } }): boolean => !!s.rowdy?.power && !s.rowdy.done && s.tick < s.rowdy.until;

/** 抓到人後報警：警方查出金主的機率與所需的真實時間 */
export const POLICE_SOLVE_P = 0.4;
export const POLICE_MS = 8 * 3_600_000;
/** 查到後：出手者掉的口碑；賠償＝出手費用（付不出來就沒有） */
export const EXPOSED_REP = -3;

// ───────── 做文章、公關部、情報室、週刊（L3） ─────────
export const SMEAR_MIN_LEVEL = 3;
export const SMEAR_COST_PER_LEVEL = 500_000;
export const smearCost = (level: number): number => SMEAR_COST_PER_LEVEL * Math.max(1, level);

export type SmearTopic = "dirty" | "stockout" | "service" | "equipment" | "rowdy";
export const SMEAR_TOPICS: readonly { id: SmearTopic; name: string; headline: string }[] = [
  { id: "dirty", name: "環境髒亂", headline: "館內髒亂、垃圾沒人清" },
  { id: "stockout", name: "老是缺貨", headline: "招牌商品天天賣完、白跑一趟" },
  { id: "service", name: "風評很差", headline: "附近居民的評價越來越差" },
  { id: "equipment", name: "設備老舊", headline: "設備老舊、令人不安" },
  { id: "rowdy", name: "治安混亂", headline: "館內有人大吵大鬧、讓人不敢久留" },
];
/** 對方商場當下有沒有這個狀況（有狀況才做得了文章） */
/** 直營、要備貨的店（餐飲、零售）賣到沒貨。KTV、電玩館這類服務店本來就沒有庫存 */
export function outOfStock(x: { mode?: string; stock: number; tenant?: unknown; category?: string }): boolean {
  const cat = x.category ? CATEGORY_BY_ID[x.category] : undefined;
  return x.mode === "direct" && !x.tenant && x.stock <= 0 && (!cat || categoryHasStock(cat));
}

export function smearTrue(s: { tick?: number; rowdy?: { until: number }; cleanliness: number; equipment: number; localRep: number; shops: { mode?: string; stock: number; tenant?: unknown; category?: string }[] }, topic: SmearTopic): boolean {
  if (topic === "rowdy") return !!s.rowdy && (s.tick ?? 0) < s.rowdy.until;
  if (topic === "dirty") return s.cleanliness < 65;
  if (topic === "equipment") return s.equipment < 50;
  if (topic === "service") return s.localRep < 40;
  return s.shops.some(outOfStock);
}

/** 自己派人鬧場後，這麼久之內可以接著把它寫出去（不受冷卻與保護期限制，一次鬧場寫一次） */
export const STAGED_MS = 4 * 3_600_000;
/** 鬧事的人當場被抓到時，寫出去更容易被看穿 */
export const STAGED_CAUGHT_TRACE = 0.35;
/** 抓到狀況爆料的殺傷力 */
export const SMEAR_HIT = { trafficMult: 0.95, ticks: 288, rep: -4 };
/** 週刊跟進 */
export const WEEKLY_P = 0.2;
export const WEEKLY_MULT = 1.5;

export type PrLevel = 0 | 1 | 2 | 3;
export const PR_DEPTS: readonly { name: string; wage: number; damage: number }[] = [
  { name: "沒有公關", wage: 0, damage: 1 },
  { name: "公關專員", wage: 20_000, damage: 0.75 },
  { name: "公關小組", wage: 50_000, damage: 0.55 },
  { name: "公關部", wage: 110_000, damage: 0.4 },
];
export type IntelLevel = 0 | 1 | 2;
/** 情報室查出爆料者的機率（料是捏造的再加 fake） */
export const INTEL_DEPTS: readonly { name: string; wage: number; traceP: number }[] = [
  { name: "沒有情報室", wage: 0, traceP: 0.05 },
  { name: "情報窗口", wage: 25_000, traceP: 0.2 },
  { name: "情報室", wage: 70_000, traceP: 0.4 },
];
export const prOf = (s: { pr?: number }): PrLevel => (s.pr === 1 || s.pr === 2 || s.pr === 3 ? s.pr : 0);
export const intelOf = (s: { intel?: number }): IntelLevel => (s.intel === 1 || s.intel === 2 ? s.intel : 0);
/** 暗潮各部門的每日薪水 */
export const deptWages = (s: { guard?: number; pr?: number; intel?: number; legalDept?: number; shady?: ShadyState }): number => acctWage(s) + guardWage(s) + legalWage(s) + (UNDERCURRENT.enabled ? PR_DEPTS[prOf(s)]!.wage + INTEL_DEPTS[intelOf(s)]!.wage : 0);

// ───────── 水軍、法務部、內鬼（L4） ─────────
export const TROLL_MIN_LEVEL = 4;
export const TROLL_COST_PER_LEVEL = 400_000;
export const trollCost = (level: number): number => TROLL_COST_PER_LEVEL * Math.max(1, level);
/** 水軍規模：價格、效果、被查到機率的倍率，以及冒出幾則貼文。預設「一般」 */
export type TrollScale = 0 | 1 | 2;
export const TROLL_SCALES = [
  { name: "零星", cost: 0.5, effect: 0.6, trace: 0.5, posts: 3, risk: "不易被查到" },
  { name: "一般", cost: 1, effect: 1, trace: 1, posts: 7, risk: "有被查到的風險" },
  { name: "鋪天蓋地", cost: 2.2, effect: 1.6, trace: 2.2, posts: 16, risk: "很容易被查到" },
] as const;
export const trollScaleOf = (v: unknown): TrollScale => (v === 0 || v === 2 ? v : 1);
/** 灌自己好評：每真實日一次 */
export const TROLL_PRAISE = { trafficMult: 1.03, ticks: 288, rep: 2 };
export const TROLL_HIT = { trafficMult: 0.97, ticks: 288, rep: -3 };
/** 灌好評被揭發的機率；灌對方負評被查到的機率＝對方情報室 × 這個倍率 */
export const TROLL_PRAISE_TRACE_P = 0.15;
export const TROLL_TRACE_MULT = 0.6;
/** ステマ被公開：口碑重挫 */
export const TROLL_EXPOSED_REP = -8;

export type LegalLevel = 0 | 1 | 2;
export const LEGAL_DEPTS: readonly { name: string; wage: number; discloseP: number; damages: number }[] = [
  { name: "沒有法務", wage: 0, discloseP: 0.2, damages: 1 },
  { name: "顧問律師", wage: 35_000, discloseP: 0.45, damages: 1.5 },
  { name: "法務部", wage: 90_000, discloseP: 0.7, damages: 2 },
];
export const legalOf = (s: { legalDept?: number }): LegalLevel => (s.legalDept === 1 || s.legalDept === 2 ? s.legalDept : 0);
export const legalWage = (s: { legalDept?: number }): number => (UNDERCURRENT.enabled ? LEGAL_DEPTS[legalOf(s)]!.wage : 0);
/** 發信者情報開示：費用、可追查的期限、所需時間 */
export const DISCLOSE_COST = 800_000;
export const DISCLOSE_WINDOW_MS = 3 * 86_400_000;
export const DISCLOSE_MS = 12 * 3_600_000;

export const MOLE_COST_PER_LEVEL = 300_000;
export const moleCost = (level: number): number => MOLE_COST_PER_LEVEL * Math.max(1, level);
export const MOLE_SUCCESS_P = 0.7;
/** 內線潛伏：3 個遊戲日（真實 12 小時），期間情報即時更新 */
export const MOLE_STAY_MS = 12 * 3_600_000;
/** 每個遊戲日（真實 4 小時）曝光的機率 */
export const MOLE_EXPOSE_P = 0.06;
export const MOLE_MAX = 2;
/** 潛伏期間對同一家做文章／洗負評：被追查到的機率打折、效果略增 */
export const MOLE_TRACE_MULT = 0.5;
export const MOLE_HIT_BOOST = 1.15;

export interface MoleReport {
  /** 現在爆料會屬實的題材 */
  topics: SmearTopic[];
  guard: number;
  pr: number;
  intel: number;
  legal: number;
  /** 把柄有多嚴重（清潔 41、缺貨的店名…） */
  details: string[];
  /** 進行中與排定的活動 */
  plans: string[];
  /** 清潔班、維修班目前的等級（看得出多久會補救） */
  crews: string[];
  /** 檯面下的跡象 */
  shady: string[];
}

// ───────── 走私與假貨（L3）、逃漏稅與會計部（L5） ─────────
export type ShadyTier = 0 | 1 | 2 | 3;
export interface ShadyState {
  evade?: ShadyTier;
  smuggle?: ShadyTier;
  acct?: 0 | 1 | 2;
  /** 帳外省下、還沒被查到的稅（追查得到的金額）與做過的最高階級 */
  hidden?: number;
  hiddenTier?: ShadyTier;
  /** 被追徵、還沒繳完的金額 */
  debt?: number;
  /** tick < auditUntil：調查官在館內（畫面用） */
  auditUntil?: number;
  /** 打探中的標案底價：過一個遊戲日才回報 */
  peek?: { kind: string; tenderId: string; day: number };
}

export const SMUGGLE_MIN_LEVEL = 3;
export const SMUGGLE: readonly { name: string; cost: number; risk: string }[] = [
  { name: "正規進貨", cost: 1, risk: "無" },
  { name: "水貨", cost: 0.96, risk: "無" },
  { name: "來路不明", cost: 0.91, risk: "中" },
  { name: "走私仿冒", cost: 0.78, risk: "高" },
];
export const smuggleCostMult = (s: { shady?: ShadyState }): number => (UNDERCURRENT.enabled ? SMUGGLE[s.shady?.smuggle ?? 0]!.cost : 1);
export const SEIZURE_DAILY_P = [0, 0, 0.01, 0.03] as const;
export const SEIZURE_REP = [0, 0, -4, -8] as const;
export const SEIZURE_STOCK = 0.4;
export const SEIZURE_FINE_DAYS = 5;

export const TAX_MIN_LEVEL = 5;
export const EVASION: readonly { name: string; hide: number; risk: string }[] = [
  { name: "老實申報", hide: 0, risk: "無" },
  { name: "灰色節稅", hide: 0.1, risk: "低" },
  { name: "做帳", hide: 0.25, risk: "中" },
  { name: "地下帳", hide: 0.5, risk: "高" },
];
export const AUDIT_DAILY_P = [0, 0.002, 0.006, 0.015] as const;
export const AUDIT_PENALTY = [0, 0.1, 0.35, 0.4] as const;
export const AUDIT_REP = [0, 0, -3, -8] as const;
/** 修正申告：自己先補繳，只加延滯稅 */
export const AMEND_RATE = 1.03;
/** 時效：帳外的漏稅每天有 1/N 過了追徵期。沒有這條，早晚被查到＝逃稅必虧 */
export const HIDDEN_LAPSE_DAYS = 200;
export const ACCT_DEPTS: readonly { name: string; wage: number; risk: number }[] = [
  { name: "沒有會計部", wage: 0, risk: 1 },
  { name: "記帳士", wage: 30_000, risk: 0.8 },
  { name: "會計部", wage: 80_000, risk: 0.6 },
];
export const acctWage = (s: { shady?: ShadyState }): number => (UNDERCURRENT.enabled ? ACCT_DEPTS[s.shady?.acct ?? 0]!.wage : 0);

/** 查帳（徵信社）：費用、每真實日次數、查得出來的機率（依對方階級） */
export const PROBE_COST_PER_LEVEL = 200_000;
export const probeCost = (level: number): number => PROBE_COST_PER_LEVEL * Math.max(1, level);
export const PROBE_MAX_PER_DAY = 3;
/** 暗地裡的事都要花時間（真實毫秒；4 小時＝1 遊戲日）：徵信社查帳、內線混熟、媒體查證、國稅局受理 */
export const PROBE_MS = 4 * 3_600_000;
export const MOLE_SETTLE_MS = 2 * 3_600_000;
export const EXPOSE_VERIFY_MS = 4 * 3_600_000;
export const TAX_OFFICE_MS = 4 * 3_600_000;
export const PROBE_P = [0, 0.3, 0.55, 0.8] as const;

// ───────── 官員、幫派、商店街自治會（L6） ─────────
export const TIES_MIN_LEVEL = 6;
export type TieKind = "gang" | "official" | "guild";
export interface TiesState {
  /** 付保護費開始的遊戲日 */
  gang?: number;
  official?: boolean;
  guild?: boolean;
  /** 收過勸告的遊戲日 */
  warned?: number;
  /** 斷了往來但行賄紀錄還在：這天之前仍可能被查 */
  bribedUntil?: number;
}
export const TIE_FEE: Record<TieKind, number> = { gang: 60_000, official: 80_000, guild: 10_000 };
/** 保護費越要越多：每 7 天加一成，最多三倍 */
export const gangFee = (since: number, day: number): number => Math.round(TIE_FEE.gang * Math.min(3, 1 + 0.1 * Math.floor(Math.max(0, day - since) / 7)));
export const GANG_EXPOSE_P = 0.004;
export const OFFICIAL_EXPOSE_P = 0.003;
export const BRIBE_TRAIL_P = 0.001;
export const BRIBE_TRAIL_DAYS = 90;
/** 幫派撐腰：鬧場更兇、警方更難查到你 */
export const GANG_ROWDY_BOOST = 1.5;
export const GANG_TRACE_MULT = 0.5;
export const OFFICIAL_AUDIT_MULT = 0.5;
export const GUILD_DAMAGE_MULT = 0.8;
/** 請官員「關照」一座對手 */
export const SIC_COST = 2_000_000;
export const EXPOSE_REP = { gangPublic: -12, gangPenalty: -8, official: -15, confess: -5 };
/** 設有暴力排除特別強化地域的都府縣 */
export const SPECIAL_ZONE_PREFS: readonly string[] = ["osaka", "tokyo", "gunma", "kumamoto", "toyama", "kanagawa", "okinawa", "miyagi", "ibaraki"];
/** 違反時直接罰款（而不是先勸告）：繁華街的站前商場、有餐飲店 */
export const directPenalty = (station: { pref: string; type: string; tier: string } | undefined, hasFood: boolean): boolean =>
  !!station && hasFood && station.type === "shop" && (station.tier === "xl" || station.tier === "l") && SPECIAL_ZONE_PREFS.includes(station.pref);

// ───────── 集團層：醜聞、政界、標案黑幕、集團法務本部 ─────────
/** 醜聞期間股權估值打折 */
export const SCANDAL_VALUE_MULT = 0.9;
export const scandalMult = (scandalUntil: number | undefined, day: number): number => (UNDERCURRENT.enabled && (scandalUntil ?? 0) > day ? SCANDAL_VALUE_MULT : 1);
/** 爆對手集團的黑料 */
export const EXPOSE_GROUP_COST = 3_000_000;
/** 爆的是假料：賠償金（散布不實消息影響股價） */
export const EXPOSE_GROUP_FINE = 9_000_000;
export const POLITICS = [
  { name: "不沾政治", cost: 0, credit: 0, expose: 0 },
  { name: "政治獻金", cost: 3_000_000, credit: 4, expose: 0 },
  { name: "扶植人脈", cost: 8_000_000, credit: 10, expose: 0.003 },
] as const;
export const POLITICS_FALLBACK_DAYS = 90;
export const HQ_LEGAL = [
  { name: "沒有法務本部", wage: 0, fineMult: 1, scandalDays: 7 },
  { name: "法務室", wage: 100_000, fineMult: 0.7, scandalDays: 5 },
  { name: "法務本部", wage: 300_000, fineMult: 0.4, scandalDays: 3 },
] as const;
export const politicsCredit = (p: { level: number; until: number } | undefined, day: number): number => (UNDERCURRENT.enabled && p && p.until > day ? (POLITICS[p.level]?.credit ?? 0) : 0);
export const PEEK_COST_RATE = 0.3;
export const PEEK_CAUGHT_P = 0.05;
export const PEEK_FINE_MULT = 5;
export const TENDER_PEEK_HINT = "投標前可以花錢打探對手的底價（在標案清單裡）。";
