// 商場經濟的可調參數：全部集中在這裡。
// 現行節奏（勤勞機器人）：L2≈d24、L3≈d44、L4≈d68、L5≈d107（見 docs/settings.md）。
// 原則：營收高沒關係，但成本要跟著長大——蓋店／升級／擴建／固定開銷／科技都依「單店毛利能力」放大。
// 這個檔案不能 import data.ts（data.ts 用它算業態建造費）。

export const ECON = {
  /** 蓋店：buildCost ≈ buildK × margin^buildExp（margin＝參考價 × 基本容量 × (1 − 成本率)），四捨五入到 buildRound */
  buildK: 2600,
  buildExp: 0.85,
  buildRound: 50_000,
  /** 大型設施類業態（旅館、停車場、活動場地…）沿用各自的基準價，再乘這個倍率 */
  facilityBuildMult: 2.5,
  /** 升級店面：每級基本價 ＝ 該業態蓋店費 × 這個倍率（再乘目前等級與面積係數） */
  upgradeOfBuild: 1.3,
  /** 擴建基本價 */
  expandBase: 5_000_000,
  /** 每日固定開銷 */
  utilitiesPerDay: 120_000,
  /** 清潔員／維修技師每人每天（見 upkeep.ts） */
  cleanerWage: 30_000,
  techWage: 35_000,
  /** 薪資倍率（乘在各業態的 wage 上） */
  wageMult: 1.3,
  /** 新鮮活動費（×店面等級） */
  refreshCost: 200_000,
  /** 研發基本費倍率 */
  rndMult: 3,
  /** 科技研發費倍率 */
  techMult: 3,
  /** 大型設施每個單位的建造費倍率 */
  facilityMult: 2,
  /** 大型設施規模：容量、基準客量、固定成本、建造費同乘（回收期不變，只是整座設施變大；畫面仍畫原本的代表量） */
  facilityScale: 8,
  /** 起始資金 */
  initialFunds: 4_000_000,
} as const;

/**
 * 事業（集團）的規模旋鈕。事業的格局放大到「相當甚至勝過商場」，成本高、獲利高：
 * - scale：單位價值——資產單價、每日收入與營運成本、薪資、租金／票價同乘（每單位資產的回收期不變）
 * - capMult：資產數量上限與需求池同乘（私鐵、電力、物流可以擴展到全國，要長期投入才到得了）
 * - openMult：開辦費額外加成（在 scale 之外）；GROUP_FEE 另外直接寫在 ventures.ts
 * 起步規模（開辦後第一批資產）的日利潤約為同級商場的 10–20%，滿規模約 120–200%。
 */
export const VENTURE = {
  scale: 12,
  capMult: 3,
  openMult: 2.5,
} as const;

/**
 * 各事業的收入係數（2026-12-01，放大後統一調回收期；每日結算的營收乘它，成本不動）。
 * 目標：起步回收 150–250 遊戲日、起步日利潤約 L5 商場的 10–20%、滿規模約 120–200%。
 * 要調事業的賺錢速度，優先動這裡，不要動 VENTURE.scale。
 */
export const VENTURE_REV: Record<string, number> = { logistics: 0.9, hotel: 1.4, energy: 1.8, ads: 2.0, rail: 1.7, estate: 2.0, talent: 0.35, pharma: 1.12, tech: 1.45, food: 1.3, finance: 2.3, keiba: 1.15 };
/**
 * 建置成本倍率（開辦費、資產單價）：事業是商場後期資金的出口，要投得多、回收得慢，大後期才賺。
 * 只動成本不動每日收入；退款比例在 registerSpec 會除回來，舊資產不會因漲價而賺差價。
 */
export const VENTURE_CAPEX: Record<string, number> = { logistics: 4, hotel: 3, energy: 3.5, ads: 3, pharma: 2.7, tech: 2.5, "food.outlet": 6, finance: 1.3, keiba: 3 };
export const ventureCapexMult = (kind: string): number => VENTURE_CAPEX[kind] ?? 1;
export const ventureRevMult = (kind: string): number => VENTURE_REV[kind] ?? 1;

export const vScale = (n: number): number => Math.round(n * VENTURE.scale);
export const vCap = (n: number): number => Math.max(1, Math.round(n * VENTURE.capMult));

export function marginOf(refPrice: number, baseCapacity: number, costRatio: number): number {
  return refPrice * baseCapacity * (1 - costRatio);
}

/** 一般業態的蓋店費 */
export function buildCostFromMargin(margin: number): number {
  const raw = ECON.buildK * Math.pow(Math.max(1, margin), ECON.buildExp);
  return Math.max(ECON.buildRound, Math.round(raw / ECON.buildRound) * ECON.buildRound);
}
