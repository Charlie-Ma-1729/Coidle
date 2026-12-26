// 政府財政與每季政策（docs/government.md）。玩家看不到指數與金額，只看到跟自己有關的政策。
import { h32 } from "../tender";

export type FiscalBand = "surplus" | "rich" | "normal" | "tight" | "deficit";

/** 財政指數：上一季稅收 ÷ 之前四季平均 × 100；沒有歷史就當持平 */
export function fiscalIndex(last: number, before: number[]): number {
  const past = before.filter((x) => x > 0);
  if (past.length === 0) return 100;
  return Math.round((last / (past.reduce((a, x) => a + x, 0) / past.length)) * 100);
}

export const fiscalBand = (index: number): FiscalBand =>
  index >= 120 ? "surplus" : index >= 105 ? "rich" : index >= 90 ? "normal" : index >= 75 ? "tight" : "deficit";

export type PolicyId = "handout" | "refund" | "festival" | "works" | "subsidy" | "points" | "routine" | "bond" | "audit" | "cancel" | "pref_festival" | "pref_cut" | "built";

export interface PolicyDef {
  id: PolicyId;
  name: string;
  reason: string;
  /** 對自己的影響（給玩家看） */
  mine: string;
  /** 來客倍率與期間天數（從季初起算） */
  traffic?: number;
  days?: number;
}

export const POLICIES: Record<PolicyId, PolicyDef> = {
  handout: { id: "handout", name: "普發生活支援金", reason: "稅收充裕，政府回饋", mine: "一個月內商場來客 +12%；你的錢包領一筆支援金", traffic: 1.12, days: 30 },
  refund: { id: "refund", name: "定額減稅", reason: "稅收充裕，政府回饋", mine: "商場收到一筆退稅", },
  festival: { id: "festival", name: "政府加辦活動", reason: "稅收寬裕，政府加碼", mine: "兩週內商場來客 +10%", traffic: 1.1, days: 14 },
  works: { id: "works", name: "站前整備工程", reason: "稅收寬裕，投入公共建設", mine: "本季商場來客 +4%", traffic: 1.04, days: 91 },
  subsidy: { id: "subsidy", name: "事業者支援補助", reason: "稅收寬裕，政府加碼", mine: "商場收到一筆補助金" },
  points: { id: "points", name: "商店街點數回饋", reason: "稅收寬裕，政府加碼", mine: "三週內商場來客 +7%", traffic: 1.07, days: 21 },
  routine: { id: "routine", name: "例行預算", reason: "財政持平", mine: "本季沒有特別措施" },
  bond: { id: "bond", name: "發行公債", reason: "財政吃緊", mine: "本季可以買公債" },
  audit: { id: "audit", name: "加強稅務稽查", reason: "財政吃緊", mine: "本季申報出錯更容易被查到" },
  cancel: { id: "cancel", name: "加辦活動停辦", reason: "財政赤字", mine: "本季沒有政府加辦的活動與補助，三週內來客 −5%", traffic: 0.95, days: 21 },
  pref_festival: { id: "pref_festival", name: "府縣加辦活動", reason: "所在府縣稅收寬裕", mine: "兩週內商場來客 +4%", traffic: 1.04, days: 14 },
  pref_cut: { id: "pref_cut", name: "府縣活動縮減", reason: "所在府縣財政吃緊", mine: "兩週內商場來客 −2%", traffic: 0.98, days: 14 },
  built: { id: "built", name: "公共建設啟用", reason: "歷年稅收累積的建設", mine: "每一項完工讓商場來客長期 +1%", days: 91 },
};

/** 長期建設：稅收寬裕以上的季累積進度，蓋好後長期有效 */
export const BUILD_PROJECTS = [
  { at: 2, name: "站前廣場" },
  { at: 5, name: "轉運站" },
  { at: 9, name: "展覽館" },
] as const;
export function buildState(richQuarters: number): { done: string[]; building: string | null } {
  return {
    done: BUILD_PROJECTS.filter((p) => richQuarters >= p.at).map((p) => p.name),
    building: richQuarters > 0 ? (BUILD_PROJECTS.find((p) => richQuarters < p.at)?.name ?? null) : null,
  };
}

const POOL: Record<FiscalBand, PolicyId[]> = {
  surplus: ["handout", "refund", "festival", "works"],
  rich: ["festival", "points", "subsidy", "works"],
  normal: ["routine"],
  tight: ["bond", "audit"],
  deficit: ["cancel", "bond", "audit"],
};

/** 每季抽 1–3 項（持平只有例行預算） */
export function quarterPolicies(band: FiscalBand, quarter: number): PolicyId[] {
  const pool = [...POOL[band]];
  const n = Math.min(pool.length, 1 + (h32(quarter, 11) % (band === "surplus" || band === "rich" ? 3 : 2)));
  const out: PolicyId[] = [];
  for (let i = 0; i < n; i++) out.push(pool.splice(h32(quarter, 20 + i) % pool.length, 1)[0]!);
  return out;
}

export const POLICY_MONEY = {
  /** 個人支援金 */
  handoutCash: 100_000,
  /** 退稅＝最近四季平均每季納稅額的比例 */
  refundRate: 0.15,
  /** 補助金＝同上 */
  subsidyRate: 0.08,
  /** 「近期有上線」的天數（真實日） */
  activeRealDays: 14,
  /** 公債一季利率 */
  bondRate: 0.012,
  bondMin: 10_000,
  bondMaxPerUser: 500_000_000,
} as const;

/** 商場身上的政策效果 */
export interface GovFx {
  id: PolicyId;
  from: number;
  until: number;
  traffic: number;
}

export const govTraffic = (fx: GovFx[] | undefined, day: number): number =>
  (fx ?? []).reduce((a, x) => (day >= x.from && day <= x.until ? a * x.traffic : a), 1);
