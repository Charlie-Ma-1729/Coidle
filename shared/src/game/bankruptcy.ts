// 破產與商場重開（設計見 docs/bankruptcy.md）。純函式：判定、清算價值、配當順序、再生表決、冷卻。
// 所有數字集中在 BANKRUPTCY，要調就改這張表；狀態推進在 server/src/sim/bankruptcy.ts。

import { TICKS_PER_DAY } from "./data";
import { debtOf } from "./finance";
import { REIT_UNIT_PRICE } from "./reitConst";
import type { MallState } from "./types";
import { fixedAssetValue, inventoryValue } from "./valuation";

export const BANKRUPTCY = {
  /** 支付不能的判定 */
  negCashDays: 14, // 重整中現金為負連續幾個遊戲日
  missedPeriods: 6, // 任一筆貸款連續沒繳足的期數
  taxLateDays: 30, // 稅單逾期幾個遊戲日仍繳不出
  /** 破產預告（真實 24 小時＝6 遊戲日）；期間沒有任何成員上線就延長，最多延 2 次 */
  warnDays: 6,
  warnExtMax: 2,
  /** 否認權：申立前這麼多遊戲日內的股利、撤資、賣股可以追回 */
  lookbackDays: 28,
  /** 民事再生各段（遊戲日） */
  rehab: { openDays: 1, claimDays: 2, planDays: 7, voteDays: 3, payDays: 60, missMax: 2, bankMargin: 1.15, peerMargin: 1.05 },
  /** 破產各段（遊戲日） */
  bankrupt: { openDays: 1, claimDays: 3, sellDays: 7, payDays: 1 },
  /** 變價回收率：庫存、設備折舊價、法人持股（已是扣過一次手續費的淨值） */
  recover: { stock: 0.5, equip: 0.5, hold: 0.97 },
  /** 管財費用＝財團收入 × rate，下限 min、上限 max（離開遊戲）；小額簡易版收固定費 */
  fee: { rate: 0.04, min: 200_000, max: 30_000_000, simple: 100_000 },
  /** 破產期間對客人的吸引力（沿用搬遷的歇業係數） */
  closedTraffic: 0.02,
  /** 冷卻：6 遊戲日 × 前科階乘 */
  cooldownDays: 6,
  cooldownMult: [1, 3, 9],
  /** 信用紀錄期（遊戲日）、授信評等上限、營業中斷險保費加成、開辦費加成 */
  recordDays: 240,
  gradeCap: "C" as const,
  premiumUp: 0.3,
  foundingUp: 0.25,
  /** 重開出資：每人下限／上限、合計下限；再起金（每帳號終生一次，只能拿來重開出資） */
  reopen: { perMin: 1_000_000, perMax: 2_000_000, totalMin: 1_000_000, relief: 1_000_000 },
  /** 重開後的口碑折損 */
  reopenRepCut: 5,
  /** 展期協議：剩餘期數乘幾倍 */
  extendMult: 2,
} as const;

export const TRUSTEES = ["桐生・平野法律事務所", "神楽坂綜合法律事務所", "青嵐パートナーズ法律事務所", "白雲総合法律事務所", "常盤橋リーガル"] as const;

// ───────── 狀態 ─────────

export type InsolvencyStage = "warn" | "rehab" | "bankrupt" | "closed";

export interface RehabPlan {
  /** 一般債權清償率（%）；沒給＝採預設（清算價值保障下限） */
  rate?: number;
  /** 表決結果（只有履行後才有） */
  vote?: RehabVote;
  /** 計畫生效的 tick */
  approvedAt?: number;
}

export interface Insolvency {
  stage: InsolvencyStage;
  since: number;
  /** 破產預告：誰申立、預告到哪個 tick、延長次數、期間是否有人上線 */
  filing?: "self" | "bank";
  warnEnd?: number;
  warnExt?: number;
  seen?: boolean;
  /** 再生：階段與計畫 */
  plan?: RehabPlan;
  /** 暫停還款與扣款（保全令）：再生計畫生效前、破產全程 */
  stay?: boolean;
  /** 破產：管財人、債權人名單（開始決定後 1 日凍結）、小額簡易版、已變價比例 */
  trustee?: string;
  claims?: Claim[];
  simple?: boolean;
  sold?: number;
  /** 否認權：追回這個 tick 之後的股利、撤資（伺服器處理後設 clawDone） */
  clawFrom?: number;
  clawDone?: boolean;
  clawed?: number;
  /** 法人持股已在變價階段結清（伺服器清掉持股資料表） */
  holdCleared?: boolean;
  /** 配當結果（日報與畫面用）與要發給 REIT 持有人的錢（伺服器發完歸零） */
  result?: BankruptcyResult;
  reitOwed?: number;
  /** 歇業中：可以重開的 tick */
  reopenAt?: number;
  /** 伺服器已作廢股份、發完 REIT 配當 */
  voided?: boolean;
}

/** 追蹤支付不能的計數器（每日更新；沒有麻煩時不存在） */
export interface Distress {
  negDays: number;
}

/** 破產紀錄（商場層）：前科次數與信用紀錄期；重開後仍保留 */
export interface BankruptcyRecord {
  count: number;
  until: number;
  lastAt: number;
  /** 最近一次是再生（不累計前科）還是破產 */
  kind: "rehab" | "bankrupt";
}

export interface BankruptcyResult {
  pool: number;
  fee: number;
  clawed: number;
  /** 各類債權受償：申報額與實付 */
  classes: { cls: ClaimClass; claimed: number; paid: number }[];
  /** 一般債權受償率（0–1） */
  generalRate: number;
  residual: number;
  tick: number;
}

// ───────── 債權 ─────────

export type ClaimClass = "secured" | "priority" | "general";
export type ClaimKind = "bank" | "peer" | "tax" | "wage" | "reit" | "trade" | "reitArrears";

export interface Claim {
  id: string;
  cls: ClaimClass;
  kind: ClaimKind;
  /** 放款玩家的商場編號（peer）或貸款序號（bank／peer） */
  owner?: number;
  ref?: string;
  /** 表決時算同一位債權人的分組（銀行＝機構、放款玩家＝商場） */
  grp?: string;
  amount: number;
  /** 擔保債權：擔保品變價上限 */
  cap?: number;
}

const sumTaxDue = (s: Pick<MallState, "tax">): number => (s.tax?.bills ?? []).reduce((a, b) => a + Math.max(0, b.amount + b.lateFee - b.paid), 0);

/** 商場現在的全部債務（申報額），依受償順序分類 */
export function claimsOf(s: Pick<MallState, "funds" | "finance" | "tax" | "reit" | "shops" | "equipment">): Claim[] {
  const out: Claim[] = [];
  for (const l of s.finance?.loans ?? []) out.push({ id: `bank:${l.id}`, cls: "general", kind: "bank", ref: l.id, grp: `bank:${l.lender}`, amount: Math.round(l.outstanding) });
  for (const l of s.finance?.peer ?? []) out.push({ id: `peer:${l.id}`, cls: "general", kind: "peer", owner: l.lender, ref: l.id, grp: `peer:${l.lender}`, amount: Math.round(l.outstanding) });
  const tax = Math.round(sumTaxDue(s));
  if (tax > 0) out.push({ id: "tax", cls: "priority", kind: "tax", amount: tax });
  const neg = Math.max(0, Math.round(-s.funds));
  if (neg > 0) {
    const wage = Math.ceil(neg / 2); // 負現金視為欠薪與賒帳各半
    out.push({ id: "wage", cls: "priority", kind: "wage", amount: wage });
    if (neg - wage > 0) out.push({ id: "trade", cls: "general", kind: "trade", amount: neg - wage });
  }
  const units = s.reit?.units ?? 0;
  if (units > 0) out.push({ id: "reit", cls: "secured", kind: "reit", amount: units * REIT_UNIT_PRICE, cap: Math.floor(fixedAssetValue(s) * BANKRUPTCY.recover.equip) });
  if ((s.reit?.arrears ?? 0) > 0) out.push({ id: "reitArrears", cls: "general", kind: "reitArrears", amount: Math.round(s.reit!.arrears!) });
  return out.filter((c) => c.amount > 0);
}

/** 負債合計（債務超過判定用） */
export function liabilitiesOf(s: Parameters<typeof claimsOf>[0]): number {
  return claimsOf(s).reduce((a, c) => a + c.amount, 0);
}

/** 清算價值：現金（不含負數）＋庫存×回收率＋設備折舊價×回收率＋法人持股市值×回收率；裝潢、科技、口碑、品牌、集團資金都是 0 */
export function liquidationValue(s: Pick<MallState, "funds" | "shops" | "equipment" | "holdMark">): number {
  return Math.max(0, s.funds) + inventoryValue(s) * BANKRUPTCY.recover.stock + fixedAssetValue(s) * BANKRUPTCY.recover.equip + Math.max(0, s.holdMark ?? 0) * BANKRUPTCY.recover.hold;
}

export interface Assessment {
  assets: number;
  liabilities: number;
  /** 債務超過 */
  insolvent: boolean;
  /** 支付不能的原因；沒有＝null */
  unable: string | null;
  /** 可以申請民事再生（重整中或現金為負） */
  rehabOk: boolean;
}

export function assess(s: Parameters<typeof claimsOf>[0] & Pick<MallState, "holdMark" | "tick" | "distress">): Assessment {
  const assets = liquidationValue(s);
  const liabilities = liabilitiesOf(s);
  const insolvent = assets < liabilities;
  let unable: string | null = null;
  const f = s.finance;
  if (f?.restructure && (s.distress?.negDays ?? 0) >= BANKRUPTCY.negCashDays) unable = `重整中現金為負已連續 ${s.distress!.negDays} 個遊戲日`;
  else if ([...(f?.loans ?? []), ...(f?.peer ?? [])].some((l) => l.missedDays >= BANKRUPTCY.missedPeriods)) unable = `貸款連續 ${BANKRUPTCY.missedPeriods} 期以上沒繳足`;
  else if ((s.tax?.bills ?? []).some((b) => b.amount + b.lateFee - b.paid > 0 && s.tick - b.dueTick >= BANKRUPTCY.taxLateDays * TICKS_PER_DAY)) unable = `稅單逾期超過 ${BANKRUPTCY.taxLateDays} 個遊戲日`;
  const rehabOk = !!f?.restructure || s.funds < 0;
  return { assets, liabilities, insolvent, unable, rehabOk };
}

/** 破產原因＝支付不能 且 債務超過 */
export const bankruptcyCause = (a: Assessment): boolean => a.insolvent && a.unable !== null;

// ───────── 配當 ─────────

export interface Distribution {
  fee: number;
  /** 各債權（含擔保不足轉入一般的差額，id 加 :def）實付 */
  paid: Record<string, number>;
  /** 擔保債權不足額轉入一般債權的差額 */
  deficiency: Claim[];
  generalRate: number;
  residual: number;
  classes: { cls: ClaimClass; claimed: number; paid: number }[];
}

function prorata(pool: number, items: { id: string; amount: number }[]): Record<string, number> {
  const out: Record<string, number> = {};
  const total = items.reduce((a, c) => a + c.amount, 0);
  if (total <= 0) return out;
  if (pool >= total) {
    for (const c of items) out[c.id] = c.amount;
    return out;
  }
  let used = 0;
  for (const c of items) {
    out[c.id] = Math.floor((pool * c.amount) / total);
    used += out[c.id]!;
  }
  // 零頭：金額大的先多拿 ¥1（決定性）
  const order = items.slice().sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  for (let i = 0; used < pool && i < order.length * 2; i++) {
    const c = order[i % order.length]!;
    if (out[c.id]! < c.amount) {
      out[c.id]!++;
      used++;
    }
  }
  return out;
}

export const trusteeFee = (pool: number): number => Math.min(Math.max(0, Math.floor(pool)), Math.min(BANKRUPTCY.fee.max, Math.max(BANKRUPTCY.fee.min, Math.round(pool * BANKRUPTCY.fee.rate))));

/** 配當：財團債權（管財費）→ 擔保（就擔保品）→ 優先 → 一般（按比例，含擔保不足額）→ 殘餘給股東 */
export function distribute(pool: number, claims: Claim[]): Distribution {
  let left = Math.max(0, Math.floor(pool));
  const fee = trusteeFee(left);
  left -= fee;
  const paid: Record<string, number> = {};
  const classes: Distribution["classes"] = [];
  const deficiency: Claim[] = [];
  // 擔保：只能就擔保品變價款受償（上限 cap）
  const sec = claims.filter((c) => c.cls === "secured").sort((a, b) => a.id.localeCompare(b.id));
  let secPaid = 0;
  for (const c of sec) {
    const p = Math.min(c.amount, c.cap ?? c.amount, left);
    paid[c.id] = p;
    left -= p;
    secPaid += p;
    if (c.amount - p > 0) deficiency.push({ id: `${c.id}:def`, cls: "general", kind: c.kind === "reit" ? "reitArrears" : c.kind, ...(c.owner !== undefined ? { owner: c.owner } : {}), ref: c.ref ?? c.id, amount: c.amount - p });
  }
  if (sec.length) classes.push({ cls: "secured", claimed: sec.reduce((a, c) => a + c.amount, 0), paid: secPaid });
  for (const cls of ["priority", "general"] as const) {
    const items = [...claims.filter((c) => c.cls === cls), ...(cls === "general" ? deficiency : [])];
    if (!items.length) continue;
    const r = prorata(left, items);
    const p = Object.values(r).reduce((a, b) => a + b, 0);
    for (const [id, v] of Object.entries(r)) paid[id] = v;
    left -= p;
    classes.push({ cls, claimed: items.reduce((a, c) => a + c.amount, 0), paid: p });
  }
  const gen = classes.find((c) => c.cls === "general");
  return { fee, paid, deficiency, generalRate: gen && gen.claimed > 0 ? gen.paid / gen.claimed : 1, residual: left, classes };
}

/** 若現在破產清算，一般債權可以拿回幾成（再生計畫的清算價值保障下限） */
export function liquidationRate(s: Parameters<typeof claimsOf>[0] & Pick<MallState, "holdMark">): number {
  return distribute(liquidationValue(s), claimsOf(s)).generalRate;
}

/** 預估管財費用：資產連這個都不夠就走小額簡易版 */
export const estFee = (pool: number): number => Math.min(BANKRUPTCY.fee.max, Math.max(BANKRUPTCY.fee.min, Math.round(pool * BANKRUPTCY.fee.rate)));

// ───────── 民事再生：表決 ─────────

export interface VoteLine {
  who: string;
  kind: "bank" | "peer";
  amount: number;
  yes: boolean;
  reason: string;
}

export interface RehabVote {
  rate: number;
  liqRate: number;
  lines: VoteLine[];
  yesAmount: number;
  totalAmount: number;
  approved: boolean;
}

/** 債權人表決（決定性）：銀行要求 清償率 ≥ 清算預估 × 1.15 且近 7 日營收為正；放款玩家要求 ≥ × 1.05。同意金額過半＋人數過半才通過；沒有一般債權＝自動通過 */
export function rehabVote(rate: number, claims: Claim[], liqRate: number, revenueOk: boolean): RehabVote {
  const groups = new Map<string, VoteLine>();
  for (const c of claims) {
    if (c.cls !== "general") continue;
    if (c.kind !== "bank" && c.kind !== "peer") continue;
    const key = c.grp ?? c.id;
    const g = groups.get(key) ?? { who: c.kind === "peer" ? `放款玩家 #${c.owner}` : key.replace("bank:", "").replace("tokiwa_fin", "常盤フィナンシャル").replace("kodama_securities", "木霊証券").replace("kasumi_life", "霞生命保険"), kind: c.kind, amount: 0, yes: false, reason: "" };
    g.amount += c.amount;
    groups.set(key, g);
  }
  const lines = [...groups.values()];
  for (const l of lines) {
    const margin = l.kind === "bank" ? BANKRUPTCY.rehab.bankMargin : BANKRUPTCY.rehab.peerMargin;
    const need = Math.min(1, liqRate * margin);
    if (rate < need - 1e-9) {
      l.yes = false;
      l.reason = `清償率 ${(rate * 100).toFixed(0)}% 低於 ${(need * 100).toFixed(0)}%（清算預估 ${(liqRate * 100).toFixed(0)}% 的 ${margin} 倍）`;
    } else if (l.kind === "bank" && !revenueOk) {
      l.yes = false;
      l.reason = "近 7 日營收沒有起色，履行有疑慮";
    } else {
      l.yes = true;
      l.reason = "清償率優於清算，同意";
    }
  }
  const totalAmount = lines.reduce((a, l) => a + l.amount, 0);
  const yesAmount = lines.filter((l) => l.yes).reduce((a, l) => a + l.amount, 0);
  const approved = lines.length === 0 || (yesAmount * 2 > totalAmount && lines.filter((l) => l.yes).length * 2 > lines.length);
  return { rate, liqRate, lines, yesAmount, totalAmount, approved };
}

// ───────── 冷卻與信用紀錄 ─────────

/** 重開冷卻（tick）：第 1 次 ×1、第 2 次 ×3、第 3 次起 ×9 */
export function cooldownTicks(count: number): number {
  const m = BANKRUPTCY.cooldownMult[Math.min(Math.max(count, 1), BANKRUPTCY.cooldownMult.length) - 1]!;
  return BANKRUPTCY.cooldownDays * m * TICKS_PER_DAY;
}

export const recordActive = (r: BankruptcyRecord | undefined, tick: number): boolean => !!r && tick < r.until;

/** 前科次數對信用紀錄期的倍增（累犯加倍） */
export const recordTicks = (count: number): number => BANKRUPTCY.recordDays * TICKS_PER_DAY * Math.max(1, Math.min(count, 3));

export const insolvencyBlocksCommands = (s: Pick<MallState, "insolvency">): boolean => s.insolvency?.stage === "bankrupt" || s.insolvency?.stage === "closed";

// ───────── 給畫面的視圖（GET /api/malls/:id/bankruptcy） ─────────

export interface PledgeView {
  userId: number;
  name: string;
  amount: number;
  relief: boolean;
}

export interface BankruptcyView {
  mallId: number;
  stage: "none" | InsolvencyStage;
  /** 目前的資產（清算價值）、負債與判定 */
  assets: number;
  liabilities: number;
  insolvent: boolean;
  unable: string | null;
  /** 清算預估：一般債權可拿回幾成 */
  liqRate: number;
  claims: Claim[];
  result?: BankruptcyResult;
  record: { count: number; untilTick: number; kind: string } | null;
  generation: number;
  /** 歇業中：重開條件 */
  reopen?: {
    cooldownLeftDays: number;
    perMin: number;
    perMax: number;
    totalMin: number;
    pledges: PledgeView[];
    total: number;
    reliefAvailable: boolean;
    mine?: { amount: number; relief: boolean };
    ready: boolean;
  };
  /** 這位玩家自己的破產紀錄（使用者層） */
  userRecord?: { count: number; untilMs: number };
}

export const STAGE_LABEL: Record<InsolvencyStage, string> = { warn: "破產預告", rehab: "民事再生", bankrupt: "破產清算", closed: "歇業" };

/** 還有多少債務、資產（給畫面用的小摘要） */
export const debtSummary = (s: Parameters<typeof claimsOf>[0]): { debt: number; loans: number } => ({ debt: liabilitiesOf(s), loans: debtOf(s.finance) });
