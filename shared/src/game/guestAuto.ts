// 離線自動處理的細部偏好（客訴、評價、法律糾紛）。純函式，client 與 server 共用。
// 規則：沒設定的欄位一律沿用舊行為（complaintStance／autoReplyReviews），舊存檔不受影響。
import { COMPLAINT_OPTIONS, complaintCost, defaultComplaintOption } from "./guests";
import { SMALL_CLAIM_LIMIT, defaultLegalOption, legalOptions } from "./legal";
import type { ComplaintTone, GuestPrefs, LawsuitCase, LegalStage, ReviewReplyId } from "./types";

export type ComplaintChoice = (typeof COMPLAINT_OPTIONS)[number]["id"];
export const COMPLAINT_CHOICES: ComplaintChoice[] = ["apologize", "comp", "refund", "decline"];

/** 法律糾紛的處理方針（各階段對應的選項見 planOption） */
export type LegalPlan = "settle" | "self" | "lawyer" | "hard";
export const LEGAL_PLANS: { id: LegalPlan; label: string; hint: string }[] = [
  { id: "settle", label: "和解", hint: "各階段都付錢了結（請求書 80%、調停／訴訟和解 50%）" },
  { id: "self", label: "自己處理", hint: "協商、自己出席、自己應訴，不花律師費" },
  { id: "lawyer", label: "委任律師", hint: "律師費換取較高勝算與成功率" },
  { id: "hard", label: "強硬", hint: "請求書直接拒絕，之後自己應訴" },
];

/** 糾紛金額分級（請求金額，円）：少額＝少額訴訟上限，中額到 500 萬円，其餘大額 */
export const LEGAL_MID_LIMIT = 5_000_000;
export type LegalTier = "small" | "mid" | "large";
export const LEGAL_TIERS: { id: LegalTier; label: string }[] = [
  { id: "small", label: "少額（60 萬円以下）" },
  { id: "mid", label: "中額（到 500 萬円）" },
  { id: "large", label: "大額（500 萬円以上）" },
];
export const legalTierOf = (claim: number): LegalTier => (claim <= SMALL_CLAIM_LIMIT ? "small" : claim <= LEGAL_MID_LIMIT ? "mid" : "large");

const PLAN_IDS: Record<LegalPlan, Record<LegalStage, string>> = {
  settle: { demand: "settle", mediation: "settle", trial: "settle" },
  self: { demand: "negotiate", mediation: "attend", trial: "contest" },
  lawyer: { demand: "lawyer", mediation: "lawyer", trial: "lawyer" },
  hard: { demand: "refuse", mediation: "attend", trial: "contest" },
};
export const planOption = (stage: LegalStage, plan: LegalPlan): string => PLAN_IDS[plan][stage];

type Prefs = Pick<GuestPrefs, "complaintStance"> & Partial<GuestPrefs>;

/** 逾期的法律糾紛：依金額分級的方針選項；超過「每階段自動花費上限」就退回不花錢的自己處理 */
export function autoLegalOption(c: Pick<LawsuitCase, "stage" | "claim" | "lawyer">, p: Prefs): string {
  const plan = p.legal?.[legalTierOf(c.claim)];
  let id = plan ? planOption(c.stage, plan) : defaultLegalOption(c.stage, p.complaintStance);
  const cap = p.legal?.cap ?? 0;
  if (cap > 0) {
    const o = legalOptions(c).find((x) => x.id === id);
    if (o && o.cost > cap) id = planOption(c.stage, "self");
  }
  return id;
}

/** 逾期的客訴：語氣強勢與否各自設定；單筆金額超過上限就改成免費的道歉（婉拒本身免費，不受限） */
export function autoComplaintOption(tone: ComplaintTone, shopPrice: number, p: Prefs): ComplaintChoice {
  const set = tone === "demanding" ? p.complaint?.demanding : p.complaint?.normal;
  let id: ComplaintChoice = set ?? defaultComplaintOption(tone, p.complaintStance);
  const cap = p.complaint?.cap ?? 0;
  if (cap > 0 && complaintCost(id, shopPrice) > cap) id = "apologize";
  return id;
}

/** 逾期的評價：依星數設定；沒設定該星數就沿用「自動禮貌回覆」開關。null＝不回覆 */
export function autoReviewReply(stars: number, p: Prefs): ReviewReplyId | "auto" | null {
  const set = p.reviewByStars?.[String(Math.min(5, Math.max(1, Math.round(stars))))];
  if (set !== undefined) return set === "ignore" ? null : set;
  return p.autoReplyReviews ? "auto" : null;
}
