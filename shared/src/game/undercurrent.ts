// 暗潮湧動（docs/undercurrent.md）。總開關關閉時：不能出手、保全不收薪水、畫面不顯示任何入口。

export const UNDERCURRENT = {
  /** 總開關：整個更新完成並驗收前維持 false */
  enabled: false,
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
export const guardOf = (s: { guard?: number }): GuardLevel => (s.guard === 1 || s.guard === 2 || s.guard === 3 ? s.guard : 0);
/** 保全部每日薪水 */
export const guardWage = (s: { guard?: number }): number => (UNDERCURRENT.enabled ? GUARDS[guardOf(s)]!.wage : 0);

/** 鬧場的效果（起始值，之後用模擬調）。抓到人就提早結束。 */
export const ROWDY_HIT = { trafficMult: 0.96, ticks: 144, cleanliness: -12, rep: -1 };
export const ROWDY_CAUGHT = { trafficMult: 0.98, ticks: 24, cleanliness: -3, rep: 0 };

/** 抓到人後報警：警方查出金主的機率與所需的真實時間 */
export const POLICE_SOLVE_P = 0.4;
export const POLICE_MS = 8 * 3_600_000;
/** 查到後：出手者掉的口碑；賠償＝出手費用（付不出來就沒有） */
export const EXPOSED_REP = -3;

// ───────── 做文章、公關部、情報室、週刊（L3） ─────────
export const SMEAR_MIN_LEVEL = 3;
export const SMEAR_COST_PER_LEVEL = 500_000;
export const smearCost = (level: number): number => SMEAR_COST_PER_LEVEL * Math.max(1, level);

export type SmearTopic = "dirty" | "stockout" | "service" | "equipment";
export const SMEAR_TOPICS: readonly { id: SmearTopic; name: string; headline: string }[] = [
  { id: "dirty", name: "環境髒亂", headline: "館內髒亂、垃圾沒人清" },
  { id: "stockout", name: "老是缺貨", headline: "招牌商品天天賣完、白跑一趟" },
  { id: "service", name: "風評很差", headline: "附近居民的評價越來越差" },
  { id: "equipment", name: "設備老舊", headline: "設備老舊、令人不安" },
];
/** 爆料是不是真的：看對方商場當下的狀況 */
export function smearTrue(s: { cleanliness: number; equipment: number; localRep: number; shops: { mode?: string; stock: number; tenant?: unknown }[] }, topic: SmearTopic): boolean {
  if (topic === "dirty") return s.cleanliness < 65;
  if (topic === "equipment") return s.equipment < 50;
  if (topic === "service") return s.localRep < 40;
  return s.shops.some((x) => x.mode === "direct" && !x.tenant && x.stock <= 0);
}

/** 有憑有據的爆料傷得重；捏造的幾乎沒用，出手者反而容易露餡 */
export const SMEAR_HIT = { trafficMult: 0.95, ticks: 288, rep: -4 };
export const SMEAR_FAKE = { trafficMult: 0.99, ticks: 144, rep: -1 };
/** 週刊跟進：只會跟進真的料 */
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
export const FAKE_TRACE_BONUS = 0.3;
export const prOf = (s: { pr?: number }): PrLevel => (s.pr === 1 || s.pr === 2 || s.pr === 3 ? s.pr : 0);
export const intelOf = (s: { intel?: number }): IntelLevel => (s.intel === 1 || s.intel === 2 ? s.intel : 0);
/** 暗潮各部門的每日薪水 */
export const deptWages = (s: { guard?: number; pr?: number; intel?: number; legalDept?: number; shady?: ShadyState }): number => acctWage(s) + guardWage(s) + legalWage(s) + (UNDERCURRENT.enabled ? PR_DEPTS[prOf(s)]!.wage + INTEL_DEPTS[intelOf(s)]!.wage : 0);

// ───────── 水軍、法務部、內鬼（L4） ─────────
export const TROLL_MIN_LEVEL = 4;
export const TROLL_COST_PER_LEVEL = 400_000;
export const trollCost = (level: number): number => TROLL_COST_PER_LEVEL * Math.max(1, level);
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
export interface MoleReport {
  /** 現在爆料會屬實的題材 */
  topics: SmearTopic[];
  guard: number;
  pr: number;
  intel: number;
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

// ───────── 事業的捷徑（各事業獨有招式） ─────────
export interface CutDef {
  name: string;
  desc: string;
  /** 每天多賺的比例（以該事業當天營收計） */
  gain: number;
  /** 每個遊戲日被查獲的機率 */
  expose: number;
  /** 查獲時的新聞 */
  news: string;
}
export const CUTS: Record<string, CutDef> = {
  finance: { name: "做帳", desc: "粉飾財報、幫自家迂迴融資", gain: 0.3, expose: 0.008, news: "財報不實被查出來" },
  logistics: { name: "夾帶", desc: "貨車裡順便帶些報不得關的東西", gain: 0.22, expose: 0.008, news: "貨車上查到走私品" },
  ads: { name: "帶風向", desc: "接水軍的案子", gain: 0.2, expose: 0.007, news: "代操風向的帳號群被起底" },
  talent: { name: "壓新聞", desc: "花錢把旗下藝人的醜聞壓下來", gain: 0.15, expose: 0.006, news: "壓醜聞的內幕上了週刊" },
  estate: { name: "地上げ", desc: "用手段逼住戶搬走", gain: 0.25, expose: 0.007, news: "逼遷手段遭到告發" },
  tech: { name: "賣資料", desc: "偷偷把客流資料賣出去", gain: 0.2, expose: 0.006, news: "客流資料外流案曝光" },
  pharma: { name: "修數據", desc: "把試驗數據修得漂亮一點", gain: 0.25, expose: 0.005, news: "試驗數據造假被揭發" },
  food: { name: "改標示", desc: "便宜原料掛上產地招牌", gain: 0.2, expose: 0.007, news: "產地偽裝被檢舉" },
  hotel: { name: "密會包廂", desc: "提供不留紀錄的包廂，收封口費", gain: 0.15, expose: 0.005, news: "密會包廂遭記者直擊" },
  rail: { name: "搶先買地", desc: "利用還沒公開的沿線計畫", gain: 0.15, expose: 0.005, news: "內部人炒地案爆發" },
  energy: { name: "補紀錄", desc: "沒做的檢查照樣蓋章", gain: 0.2, expose: 0.005, news: "檢查紀錄造假曝光" },
  staffing: { name: "假承攬", desc: "名為承攬、實為派遣", gain: 0.2, expose: 0.007, news: "偽裝承攬被勞動局查獲" },
};
export const cutDefOf = (vkey: string): CutDef | undefined => CUTS[vkey.split("#")[0]!];
/** 查獲罰款＝最近一天營收的這個倍數；被查獲後這個事業的捷徑停掉 */
export const CUT_FINE_DAYS = 20;
export const CUT_REP = -6;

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
