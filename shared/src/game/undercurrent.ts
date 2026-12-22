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
export const deptWages = (s: { guard?: number; pr?: number; intel?: number; legalDept?: number }): number => guardWage(s) + legalWage(s) + (UNDERCURRENT.enabled ? PR_DEPTS[prOf(s)]!.wage + INTEL_DEPTS[intelOf(s)]!.wage : 0);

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

