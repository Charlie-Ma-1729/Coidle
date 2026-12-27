// ───────── 集團內授權（階段 3 的 0b） ─────────
// 現實對照：公司裡「做決定」和「執行」分開——股東（掌權者）決定規模與方向、任命經營者；被任命的人在自己的職能內執行日常業務，
// 大額支出要「稟議」（簽核）。遊戲簡化成三種角色：
//   掌權者（持股過半的實際控制人；沒有就是創辦人）：能做全部；人事與「改變規模與方向」的事只有他。
//   營運：日常經營（定價、補貨、營業時間、促銷、研發、招商、升級、事件…）。
//   財務：資金與風險（還款、保險、事業的營運支出以外的金融操作）。
// **沒有被授權的成員＝維持現狀**（有股份就能經營），所以舊商場、沒用授權的商場行為完全不變；
// 掌權者替某位成員設定了授權，那位成員才受下面的限制。

import type { Command } from "./commands";

export type PermLevel = "none" | "view" | "operate" | "decide";
export type PermDomain = "ops" | "fin";

export const PERM_LEVELS: PermLevel[] = ["none", "view", "operate", "decide"];
export const PERM_LEVEL_NAME: Record<PermLevel, string> = { none: "無（不顯示）", view: "檢視", operate: "經辦（有額度）", decide: "決裁（無額度）" };
export const PERM_DOMAIN_NAME: Record<PermDomain, string> = { ops: "營運", fin: "財務" };

/** 經辦的預設額度（單筆；一天累計是單筆的 3 倍）。營運偏寬、財務偏保守 */
export const DEFAULT_LIMIT: Record<PermDomain, number> = { ops: 1_000_000, fin: 500_000 };
/** 額度另外不能超過商場現金的這個比例（絕對金額與現金比例取小者） */
export const LIMIT_CASH_PCT = 0.1;
export const DAILY_LIMIT_MULT = 3;
/** 待核准的指令放多久（真實毫秒）：3 天沒處理就作廢 */
export const APPROVAL_TTL_MS = 3 * 86_400_000;
export const LIMIT_MAX = 100_000_000;

export interface MemberPerm {
  userId: number;
  ops: PermLevel;
  fin: PermLevel;
  opsLimit: number;
  finLimit: number;
}

export const isPermLevel = (v: unknown): v is PermLevel => PERM_LEVELS.includes(v as PermLevel);

/**
 * 指令屬於哪個範圍：
 * - authority：改變規模與方向（開店、關店、搬遷、擴建、蓋設施、概念定位、設立集團與事業…），只有掌權者
 * - fin：資金與風險
 * - free：不影響經營（觸碰、更新造訪）
 * - ops：其餘一律是日常營運
 */
export type CommandScope = "authority" | "fin" | "ops" | "free";

const AUTHORITY = new Set([
  "buildShop", "cancelBuild", "closeShop", "moveShop", "convertShop", "enlargeShop", "clearLegacy", "expandZone", "buildFacility", "endFacilityLease", "setConcept",
  "fileRehab", "fileBankruptcy", "submitPlan", "extendLoans", "foundGroup", "renameGroup", "foundVenture", "renameVenture", "upgradeGroupFunds", "reviewChoice", "withdrawVenture",
]);
const FIN = new Set(["takeLoan", "repayLoan", "setInsurance", "setBizInsurance", "payBill", "groupTransfer", "groupBorrow", "groupRepay", "agency", "opsSet", "tenderBid", "tenderWithdraw"]);
const FREE = new Set(["touch"]);

export function scopeOf(type: Command["type"] | string): CommandScope {
  if (AUTHORITY.has(type)) return "authority";
  if (FIN.has(type)) return "fin";
  if (FREE.has(type)) return "free";
  return "ops";
}

/** 這一筆的額度：設定的絕對金額與「現金的一成」取小者 */
export function effectiveLimit(limit: number, funds: number): number {
  return Math.max(0, Math.min(limit, Math.floor(Math.max(0, funds) * LIMIT_CASH_PCT)));
}

// ───────── 給畫面看的資料 ─────────
export interface ApprovalView {
  id: number;
  userId: number;
  userName: string;
  domain: PermDomain;
  label: string;
  cost: number;
  createdAt: number;
  status: "pending" | "approved" | "rejected" | "expired" | "failed";
  note?: string;
}

export interface PermsView {
  /** 我是不是掌權者（能設定授權與核准） */
  isAuthority: boolean;
  /** 我自己的授權；沒有＝維持現狀（沒被限制） */
  mine: MemberPerm | null;
  /** 掌權者看得到每位成員的授權 */
  members: { userId: number; displayName: string; perm: MemberPerm | null }[];
  approvals: ApprovalView[];
}
