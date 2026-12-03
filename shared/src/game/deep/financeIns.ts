// finance 8.1b：玩家保險。金融業開保險公司，承保其他玩家（及之後的 NPC）商場的「營業中斷險」。
// 純函式（client 與 server 共用）；伺服器端的跨商場收付在 server/src/world/insurance.ts，資金規範見 docs/equity.md 第十一條。
// 安全閥（使用者 2026-12-01 定案）：
//  - 鎖定準備金才能承保：承保額度（各保單「一次理賠上限」加總）≤（準備金 − 點數負債）× exposureMult，也不超過玩家自己設的承保上限。
//  - 賠不起時由系統「再保險」先墊付，保險公司進重整（不收新單），墊付額從準備金與現金長期償還。
//  - 不承保關係企業與同集團；保費率、保額、負擔額全由系統公式（BIZ_INSURANCE）決定，玩家只選承保與否、承保上限。
//  - 理賠只來自已發生的停業事件（災害、設備故障、事件），不接受自選；理賠等於商場日營收×比例，不會賠超過損失；
//    被保人 7 天內的理賠總額另有上限（weekCapMult × 單次上限），串通出事拿理賠到不了多少。
import { TICKS_PER_DAY } from "../data";
import { BIZ_INSURANCE } from "../finance";
import { financeOf } from "./financeRules";
import { hash01 } from "./financeLend";

export const INS = {
  /** 承保額度上限 =（準備金 − 點數負債）× 此值 */
  exposureMult: 1,
  /** 同時有效的保單數上限 */
  maxPolicies: 40,
  /** 重整中每天還墊付款：可動用現金的比例＋準備金的比例（先扣現金、不夠才扣準備金） */
  repayCashPct: 0.25,
  repayReservePct: 0.05,
  /** 被保人 7 天內理賠總額 ≤ 此值 × 該方案單次理賠上限 */
  weekCapMult: 2,
  weekTicks: 7 * TICKS_PER_DAY,
  /** 畫面與統計保留的天數 */
  recentDays: 14,
  /** NPC 被保人（虛擬商家）：同時最多幾張、每天上門機率、保期（遊戲日）、每天出險機率、一次理賠＝幾天的保費 */
  npcMax: 3,
  npcP: 0.15,
  npcTermDays: 20,
  npcClaimP: 0.02,
  npcClaimDays: 35,
};

const NPC_INSURED = ["松風藥局", "辻村書房", "鈴蘭洋菓子", "大野金物", "汐見食堂", "桐生吳服"];

/** 今天有沒有 NPC 來投保（決定性）：方案、店數 → 每天保費（和玩家商場同一套費率） */
export function npcPolicyOffer(key: string, day: number): { name: string; level: 1 | 2; premium: number } | null {
  if (hash01(`${key}|ins|${day}`) >= INS.npcP) return null;
  const level = hash01(`${key}|inslv|${day}`) < 0.5 ? 1 : 2;
  const shops = 8 + Math.floor(hash01(`${key}|insn|${day}`) * 17);
  return { name: NPC_INSURED[Math.floor(hash01(`${key}|insname|${day}`) * NPC_INSURED.length)]!, level, premium: shops * BIZ_INSURANCE[level]!.premium };
}

/** NPC 保單今天出險的理賠金額（0＝沒事） */
export function npcClaim(key: string, policy: string, day: number, level: number, premium: number): number {
  if (hash01(`${key}|insclm|${policy}|${day}`) >= INS.npcClaimP) return 0;
  return Math.min(capOf(level), premium * INS.npcClaimDays);
}

export interface InsPolicy {
  level: 1 | 2;
  /** 開始的 tick */
  since: number;
  premiums: number;
  claims: number;
  /** NPC 被保人（鍵是 npc-<天>）：名稱、每天保費、到期 tick */
  npc?: { name: string; premium: number; until: number };
}

export interface InsDeep {
  /** 是否開放承保新保單（關掉後既有保單仍有效、直到被保人自己離開） */
  open: boolean;
  /** 玩家自訂的承保上限（各保單單次理賠上限加總）；0＝不收新單 */
  maxExposure: number;
  /** 被保商場 id（字串）→ 保單 */
  policies: Record<string, InsPolicy>;
  /** 歷來收到的保費、付出的理賠（統計） */
  premiums: number;
  claims: number;
  /** 系統再保險墊付、尚未還清的金額（>0＝重整中，不收新單） */
  advance: number;
  /** 歷來墊付與還款（統計；守恆測試對帳用） */
  advancedTotal?: number;
  repaidTotal?: number;
  /** 最近幾天的保費／理賠（今天累積在最後一列） */
  recent: { day: number; prem: number; claim: number }[];
}

export const newIns = (): InsDeep => ({ open: false, maxExposure: 0, policies: {}, premiums: 0, claims: 0, advance: 0, recent: [] });
export const insOf = (v: { deep?: Record<string, unknown> }): InsDeep => (financeOf(v).ins ??= newIns());
export const insView = (v: { deep?: Record<string, unknown> }): InsDeep => (v.deep?.finance as { ins?: InsDeep } | undefined)?.ins ?? newIns();

const capOf = (level: number): number => BIZ_INSURANCE[level]?.cap ?? 0;
/** 目前承保額度：各保單單次理賠上限加總 */
export const exposureOf = (ins: Pick<InsDeep, "policies">): number => Object.values(ins.policies).reduce((n, p) => n + capOf(p.level), 0);
/** 準備金撐得住的承保額度（扣掉點數負債） */
export const exposureLimit = (reserve: number, cardLiab: number): number => Math.max(0, reserve - Math.max(0, cardLiab)) * INS.exposureMult;
/** 有效的承保額度上限：玩家設的與準備金撐得住的取小 */
export const exposureRoom = (ins: Pick<InsDeep, "policies" | "maxExposure">, reserve: number, cardLiab: number): number => Math.max(0, Math.min(ins.maxExposure, exposureLimit(reserve, cardLiab)) - exposureOf(ins));

/** 能不能再收這一等級的新保單（回傳 null＝可以，否則原因）。replacing＝同一個被保人換方案時，先扣掉舊的額度 */
export function underwriteBlock(ins: InsDeep, reserve: number, cardLiab: number, level: number, replacing?: string): string | null {
  if (level < 1 || level >= BIZ_INSURANCE.length) return "沒有這個保險方案";
  if (!ins.open) return "這家保險公司目前不接新單";
  if (ins.advance > 0) return "保險公司重整中，暫停承保";
  const old = replacing ? ins.policies[replacing] : undefined;
  const count = Object.keys(ins.policies).length - (old ? 1 : 0);
  if (count >= INS.maxPolicies) return "保單數已達上限";
  const room = exposureRoom(ins, reserve, cardLiab) + (old ? capOf(old.level) : 0);
  if (capOf(level) > room) return "承保額度已滿（準備金或承保上限不夠）";
  return null;
}

/** 一筆理賠怎麼付：先付可動用的現金，不夠的由系統再保險墊付 */
export function splitClaim(freeCash: number, amount: number): { fromCash: number; advanced: number } {
  const fromCash = Math.max(0, Math.min(amount, Math.floor(freeCash)));
  return { fromCash, advanced: amount - fromCash };
}

/** 重整中今天還多少墊付款：先從可動用的現金拿、不夠才動用準備金 */
export function repayPlan(advance: number, freeCash: number, reserve: number): { fromCash: number; fromReserve: number } {
  if (advance <= 0) return { fromCash: 0, fromReserve: 0 };
  const fromCash = Math.min(advance, Math.floor(Math.max(0, freeCash) * INS.repayCashPct));
  const fromReserve = Math.min(advance - fromCash, Math.floor(Math.max(0, reserve) * INS.repayReservePct));
  return { fromCash, fromReserve };
}

/** 被保人 7 天窗口內還能領多少（超過就截斷）；hist 是 {tick, amount} */
export function weekRoom(level: number, hist: { tick: number; amount: number }[], tick: number): number {
  const used = hist.filter((h) => tick - h.tick < INS.weekTicks).reduce((n, h) => n + h.amount, 0);
  return Math.max(0, capOf(level) * INS.weekCapMult - used);
}

/** 保險公司名錄（被保人看到的） */
export interface InsurerView {
  mallId: number;
  mallName: string;
  ventureName: string;
  /** 目前承保額度／可承保上限 */
  exposure: number;
  limit: number;
  policies: number;
  lossRatio: number;
  /** 各方案能不能承保：null＝可以，字串＝原因（關係企業、額度滿、重整中…） */
  block: Record<number, string | null>;
}

/** 保險公司自己的保單清單 */
export interface PolicyView {
  insured: number;
  insuredName: string;
  level: number;
  levelName: string;
  premiums: number;
  claims: number;
}

/** 損失率（理賠／保費），畫面與稽核用 */
export const lossRatio = (ins: Pick<InsDeep, "premiums" | "claims">): number => (ins.premiums > 0 ? ins.claims / ins.premiums : 0);
