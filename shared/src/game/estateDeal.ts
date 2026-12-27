// 不動產的預售與都更（docs/reality-overhaul-plan.md §15）。
// 預售：住宅大樓施工中就賣（手付金一成、交屋收尾款），賣不掉的成屋繼續賣或轉出租。
// 都更（市街地再開發）：收同意書過三分之二 → 權利變換與施工 → 保留床出售或自己持有。
import { vScale } from "./economy";

export type PriceTier = "low" | "mid" | "high";
export const PRESALE = {
  /** 全案售價＝（地價＋造價）× 這個倍率 */
  tiers: {
    low: { name: "親民價", mult: 1.25, perDay: 0.3, hint: "賣得快，賺得薄" },
    mid: { name: "行情價", mult: 1.4, perDay: 0.17, hint: "完工前大約賣得完" },
    high: { name: "惜售高價", mult: 1.65, perDay: 0.08, hint: "賺得多，常剩成屋" },
  } as Record<PriceTier, { name: string; mult: number; perDay: number; hint: string }>,
  deposit: 0.1,
  /** 中止時手付金加倍返還 */
  refundMult: 2,
  /** 成屋比預售難賣 */
  builtRate: 0.6,
} as const;

export interface UnitSale {
  tier: PriceTier;
  /** 每戶售價 */
  unit: number;
  sold: number;
  /** 已收的手付金 */
  paid: number;
  /** 累積未滿一戶的銷售進度 */
  acc: number;
}

/** 今天賣出幾戶（會改 sale.sold／acc） */
export function sellUnits(sale: UnitSale, units: number, market: number, built: boolean): number {
  sale.acc += PRESALE.tiers[sale.tier].perDay * market * (built ? PRESALE.builtRate : 1);
  const n = Math.min(units - sale.sold, Math.floor(sale.acc));
  sale.acc -= Math.floor(sale.acc);
  sale.sold += n;
  return n;
}

export type Approach = "generous" | "normal" | "hard";
export const RENEWAL = {
  prepFee: vScale(8_000_000),
  buildCost: vScale(80_000_000),
  buildDays: 540,
  /** 完工後全部樓地板的價值＝投入 × 這個倍率 */
  valueMult: 2.4,
  startConsent: 20,
  need: 200 / 3,
  visitCost: vScale(800_000),
  visitGain: 4,
  visitCooldown: 20,
  approaches: {
    generous: { name: "厚待地主", share: 0.5, perDay: 0.45, setback: 0, hint: "地主分一半樓地板，談得快" },
    normal: { name: "照行情談", share: 0.4, perDay: 0.3, setback: 0.004, hint: "均衡" },
    hard: { name: "強勢整合", share: 0.3, perDay: 0.2, setback: 0.012, hint: "分得多，常有人反悔、風評差" },
  } as Record<Approach, { name: string; share: number; perDay: number; setback: number; hint: string }>,
} as const;

export interface Renewal {
  pref: string;
  approach: Approach;
  /** 保留床：出售，或蓋好自己出租 */
  exit: "sale" | "hold";
  consent: number;
  stage: "consent" | "build";
  due?: number;
  visitAt?: number;
  note?: string;
}

/** 完工時自己分到的價值（出售用） */
export const renewalPayout = (r: Pick<Renewal, "approach">, index: number): number => Math.round((RENEWAL.prepFee + RENEWAL.buildCost) * RENEWAL.valueMult * (1 - RENEWAL.approaches[r.approach].share) * index);
/** 自己持有時，相當於幾棟駅前住宅大樓 */
export const renewalScale = (r: Pick<Renewal, "approach">): number => Math.round(4 * (1 - RENEWAL.approaches[r.approach].share) * 10) / 10;
