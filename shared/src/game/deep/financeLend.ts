// finance 8.2：玩家放款。金融業把「可動用現金」借給其他玩家商場（也借給 NPC 虛擬借款人）。純函式，client 與 server 共用。
// 資金規範見 docs/equity.md 第十二條；八條約束（使用者 2026-12-01 定案）：
//  ①不借關係企業與同集團；②單筆／總額上限、利率上限、期限固定；③同一對商場來回借貸偵測＋7 天淨流量上限；
//  ④沒有擔保品功能（不能以對方股份擔保）；⑤違約由伺服器依固定天數決定性判定；⑥放款是伺服器層服務，雙方都要追上伺服器時間；
//  ⑦NPC 借款走同一套規則、還款是決定性函式；⑧本金＋利息守恆。
import { TICKS_PER_DAY } from "../data";
import { vScale } from "../economy";
import { GRADE_LIMIT, LENDERS, gradeOf, scoreFactors, type Grade, type PeerLoan, type UnderwriteInput } from "../finance";
import { financeOf } from "./financeRules";

export const LEND = {
  /** 固定期限（遊戲日）；每日還一期本金＋當期利息，最後一期還清 */
  termDays: 20,
  /** 日利率：基準＋評等加減，夾在上下限（②利率上限） */
  baseRate: 0.0012,
  rateMin: 0.0004,
  rateMax: 0.003,
  /** 單筆上限（借款方營收評等額度之外的硬頂）、最低借款額 */
  perLoanCap: vScale(30_000_000),
  minLoan: 1_000_000,
  /** 借款方額度 ＝ 日均營收 × 此天數 × 評等係數 −現有所有負債 */
  limitDays: 10,
  /** 借款方商場至少 Lv.？ */
  borrowerMinLevel: 3,
  /** 放款總額 ≤ 準備金 × 此值，也 ≤ 放款方自己設的上限 */
  reserveMult: 1,
  /** 放款方同時最多幾筆有效借款（含 NPC） */
  maxLoans: 24,
  /** 連續逾期幾期＝進入重整（沿用系統貸款）、幾期且過期＝違約（⑤） */
  restructureMissed: 3,
  defaultMissed: 6,
  /** 違約後 120 遊戲日不能再向玩家借款 */
  banDays: 120,
  /** ③ 7 天內同一對商場單向放款總額 ≤ 此值；淨流量（放出 − 收回新借）也 ≤ 此值 */
  flowDays: 7,
  pairWeekCap: vScale(40_000_000),
  /** 畫面與統計保留的筆數 */
  recentMax: 60,
  /** ⑦ NPC 虛擬借款人：每天有此機率出現一筆、同時最多幾筆、單筆金額、固定日利率、到期違約機率 */
  npcP: 0.2,
  npcMax: 3,
  npcLoan: vScale(6_000_000),
  /** 依評等：日利率、整個期間的違約機率（利息期望值略高於壞帳，評等越差波動越大） */
  npcRate: { A: 0.0006, B: 0.0009, C: 0.0015, D: 0.0025 },
  npcDefaultP: { A: 0.004, B: 0.012, C: 0.025, D: 0.045 },
  /** 舊存檔沒記評等的 NPC 借款照原規則：只在最後一期判定 */
  npcLegacyDefaultP: 0.04,
};

export type LendGrade = "B" | "C" | "D";

export interface LendRec {
  /** 借款方商場 id；NPC 虛擬借款人＝null */
  borrower: number | null;
  /** 對應借款方的 PeerLoan.id；NPC 為 "npc-<序號>" */
  id: string;
  name: string;
  principal: number;
  outstanding: number;
  dailyRate: number;
  startTick: number;
  dueTick: number;
  /** 歷來收到的利息 */
  interest: number;
  /** NPC 專用：評等（舊借款沒有） */
  grade?: LendGrade | "A";
  /** NPC 專用：每期本金 */
  installment?: number;
}

export interface LendDeep {
  open: boolean;
  /** 放款方願意接受的最低評等（B 最保守、D 最積極；E 一律不借） */
  minGrade: LendGrade;
  /** 單筆上限與總額上限（放款方自設，也受 LEND 與準備金限制） */
  maxPerLoan: number;
  maxTotal: number;
  /** key＝LendRec.id 搭配借款方（`<borrower>:<id>`；NPC 為 `npc:<序號>`） */
  loans: Record<string, LendRec>;
  /** 歷來放出本金、收到利息、壞帳損失、違約筆數、NPC 序號 */
  lent: number;
  interest: number;
  losses: number;
  defaults: number;
  npcSeq?: number;
  /** 近期放款紀錄（③ 流量用），day＝遊戲日 */
  recent: { day: number; borrower: number; amount: number }[];
  /** 最近幾天的利息收入與壞帳（畫面走勢用） */
  days: { day: number; interest: number; loss: number }[];
}

export const newLend = (): LendDeep => ({ open: false, minGrade: "C", maxPerLoan: 0, maxTotal: 0, loans: {}, lent: 0, interest: 0, losses: 0, defaults: 0, recent: [], days: [] });
export const lendOf = (v: { deep?: Record<string, unknown> }): LendDeep => (financeOf(v).lend ??= newLend());
export const lendView = (v: { deep?: Record<string, unknown> }): LendDeep => (v.deep?.finance as { lend?: LendDeep } | undefined)?.lend ?? newLend();

const GRADE_ORDER: Grade[] = ["A", "B", "C", "D", "E"];
/** 評等是否達到放款方的最低要求（E 永遠不借） */
export const gradeOk = (g: Grade, min: LendGrade): boolean => g !== "E" && GRADE_ORDER.indexOf(g) <= GRADE_ORDER.indexOf(min);

export const lendOutstanding = (d: Pick<LendDeep, "loans">): number => Object.values(d.loans).reduce((n, l) => n + l.outstanding, 0);
/** 放款總額上限：放款方自設與準備金撐得住的取小 */
export const lendLimit = (d: Pick<LendDeep, "maxTotal">, reserve: number): number => Math.max(0, Math.min(d.maxTotal, reserve * LEND.reserveMult));

/** 借款方的放款評等：沿用營運／口碑／信用三項，用常盤（最保守的機構）的權重 */
export function peerGrade(i: UnderwriteInput): { score: number; grade: Grade } {
  const { factors } = scoreFactors(i);
  const w = LENDERS.tokiwa_fin.weights;
  const score = Math.round(factors.ops * w.ops + factors.rep * w.rep + factors.credit * w.credit);
  return { score, grade: gradeOf(score) };
}

export const peerRate = (g: Grade): number => Math.min(LEND.rateMax, Math.max(LEND.rateMin, LEND.baseRate + ({ A: -0.0003, B: 0, C: 0.0003, D: 0.0007, E: 0.001 } as Record<Grade, number>)[g]));

/** 借款方現在向玩家借款最多能借多少（0＝不能借）與原因 */
export function peerLimit(i: UnderwriteInput, banUntil: number | undefined): { limit: number; grade: Grade; score: number; why: string | null } {
  const { score, grade } = peerGrade(i);
  const no = (why: string) => ({ limit: 0, grade, score, why });
  if (i.level < LEND.borrowerMinLevel) return no(`商場要 Lv.${LEND.borrowerMinLevel} 以上才能向玩家借款`);
  if (i.restructuring) return no("重整期間不能再借款");
  if (banUntil !== undefined && i.tick < banUntil) return no(`違約後 ${Math.ceil((banUntil - i.tick) / TICKS_PER_DAY)} 個遊戲日內不能向玩家借款`);
  if (grade === "E") return no(`綜合評分 ${score} 分（評等 E），借不到`);
  if (i.avgRevenue <= 0) return no("營運資料不足，無法核定額度");
  const raw = Math.min(LEND.perLoanCap, i.avgRevenue * LEND.limitDays * GRADE_LIMIT[grade]);
  const limit = Math.max(0, Math.floor((raw - i.debt) / 10_000) * 10_000);
  if (limit < LEND.minLoan) return no("額度已經用盡（現有負債占掉了核定額度）");
  return { limit, grade, score, why: null };
}

/** 放款方能不能再放這一筆（回傳 null＝可以，否則原因）。free＝放款事業可動用現金 */
export function lendBlock(d: LendDeep, reserve: number, free: number, grade: Grade, amount: number, advance = 0): string | null {
  if (!d.open) return "這家金融業目前不放款";
  if (advance > 0) return "這家金融業的保險部門正在重整，暫停放款";
  if (!gradeOk(grade, d.minGrade)) return `借款方評等 ${grade}，低於這家金融業的最低要求 ${d.minGrade}`;
  if (!Number.isInteger(amount) || amount < LEND.minLoan) return `借款金額至少 ${LEND.minLoan.toLocaleString("en-US")}（整數）`;
  if (amount > Math.min(d.maxPerLoan, LEND.perLoanCap)) return `超過這家金融業的單筆上限 ${Math.min(d.maxPerLoan, LEND.perLoanCap).toLocaleString("en-US")}`;
  if (Object.keys(d.loans).length >= LEND.maxLoans) return "這家金融業的借款筆數已滿";
  const room = lendLimit(d, reserve) - lendOutstanding(d);
  if (amount > room) return `超過這家金融業的放款總額上限（還剩 ${Math.max(0, Math.floor(room)).toLocaleString("en-US")}）`;
  if (amount > free) return "這家金融業的可動用現金不夠";
  return null;
}

/** ③ 同一對商場的來回借貸與 7 天流量。out＝放款方近期借給借款方的紀錄、back＝借款方（若有金融業）近期借給放款方的紀錄 */
export function pairFlowBlock(out: { day: number; amount: number }[], back: { day: number; amount: number }[], amount: number, day: number, reverseOutstanding: boolean): string | null {
  if (reverseOutstanding) return "雙方之間已有反方向的借款還沒還清（不能來回借貸）";
  const since = day - LEND.flowDays;
  const o = out.filter((r) => r.day > since).reduce((n, r) => n + r.amount, 0);
  const b = back.filter((r) => r.day > since).reduce((n, r) => n + r.amount, 0);
  if (o + amount > LEND.pairWeekCap) return "這兩座商場 7 天內的借款總額已達上限";
  if (b > 0 && o + amount - b > LEND.pairWeekCap) return "這兩座商場 7 天內的淨借款流量已達上限";
  return null;
}

/** 借款方這一期應繳：本期本金（最後一期繳清）＋當期利息；逾期時利息 ×1.5 */
export function peerDue(l: Pick<PeerLoan, "outstanding" | "installment" | "dueTick" | "missedDays" | "dailyRate">, tick: number): { principal: number; interest: number; total: number } {
  const daysLeft = Math.max(1, Math.ceil((l.dueTick - tick) / TICKS_PER_DAY));
  const principal = daysLeft <= 1 ? l.outstanding : Math.min(l.outstanding, l.installment);
  const interest = Math.round(l.outstanding * (l.missedDays > 0 ? l.dailyRate * 1.5 : l.dailyRate));
  return { principal, interest, total: principal + interest };
}

export interface LenderView {
  mallId: number;
  mallName: string;
  ventureName: string;
  minGrade: LendGrade;
  maxPerLoan: number;
  /** 還能放出的額度（已扣掉未收回本金，也受準備金與現金限制） */
  room: number;
  loans: number;
  /** 對「請求者」算出的：評等、日利率、最多能借；block＝現在借不到的原因 */
  grade: Grade;
  rate: number;
  limit: number;
  block: string | null;
}

// ───────── NPC 虛擬借款人（⑦）：全部是 (放款事業鍵, 日, 序號) 的決定性函式 ─────────

const NPC_NAMES = ["朝日屋商事", "浪花物產", "千鳥堂", "八幡青果", "鶴見倉庫", "花月百貨", "宵町興業", "城南運輸"];
export const hash01 = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1_000_000) / 1_000_000;
};

/** 今天有沒有 NPC 想借：回傳（名稱、評等）或 null；金額與規則由呼叫端用 lendBlock 檢查 */
export function npcOffer(key: string, day: number, seq: number): { name: string; grade: Grade; amount: number } | null {
  if (hash01(`${key}|off|${day}`) >= LEND.npcP) return null;
  const g = hash01(`${key}|grade|${day}`);
  const grade: Grade = g < 0.2 ? "A" : g < 0.55 ? "B" : g < 0.85 ? "C" : "D";
  const name = NPC_NAMES[Math.floor(hash01(`${key}|name|${seq}`) * NPC_NAMES.length)]!;
  const amount = Math.round((LEND.npcLoan * (0.5 + hash01(`${key}|amt|${day}`))) / 10_000) * 10_000;
  return { name, grade, amount };
}

/**
 * NPC 借款今天是否違約（決定性）。daysLeft＝距到期的遊戲日。
 * 會不會違約依評等抽一次；會的話，倒在期間中的任一期（不是固定最後一期）。
 */
export function npcDefaultsNow(key: string, loan: Pick<LendRec, "id" | "grade">, daysLeft: number): boolean {
  if (!loan.grade) return daysLeft <= 1 && hash01(`${key}|def|${loan.id}`) < LEND.npcLegacyDefaultP;
  if (hash01(`${key}|def|${loan.id}`) >= LEND.npcDefaultP[loan.grade]) return false;
  return daysLeft <= 1 + Math.floor(hash01(`${key}|defday|${loan.id}`) * (LEND.termDays - 1));
}
