// 階段 6.2／6.3 的純規則：股東會議案、玩家集團股票的證券所得稅（成本與賣出課稅）、撤資的鎖定與折數、贈與稅、解散清算。
// 沒有 I/O；伺服器（world/resolutions.ts、MallService）呼叫它。規格見 docs/group-ma.md §11。
import { MARKET_TAX_RATE } from "./market";
import { DIVIDEND_TAX_RATE, BUYBACK_DISCOUNT } from "./equity";

// ───────── 6.3 證券所得稅：玩家集團股票（二級市場）賣出 ─────────
/** 沒有紀錄成本的股份（創辦、注資、舊持股）用發行價當成本（みなし取得費），創辦人賣股不會被當成全額獲利課稅 */
export interface BasisRow {
  shares: number;
  cost: number;
}

/** 賣 n 股的成本：有紀錄的部分用平均成本，不夠的部分用 fallbackPrice（最近一次 IPO 發行價） */
export function basisFor(row: BasisRow | null, held: number, n: number, fallbackPrice: number): number {
  const tracked = Math.min(row?.shares ?? 0, held);
  const fromTracked = Math.min(n, tracked);
  const avg = row && row.shares > 0 ? row.cost / row.shares : 0;
  const rest = Math.max(0, n - fromTracked);
  return Math.round(avg * fromTracked + fallbackPrice * rest);
}

export interface BookSaleTax {
  gain: number;
  tax: number;
}

/** 賣出已實現損益（扣手續費後）與稅；虧損不退稅、不相抵（與 40 檔股市同） */
export function bookSaleTax(amount: number, sellFee: number, basis: number): BookSaleTax {
  const gain = amount - sellFee - basis;
  return { gain, tax: gain > 0 ? Math.floor(gain * MARKET_TAX_RATE) : 0 };
}

// ───────── 6.3 撤資（賣回商場）：鎖定、冷卻、折數 ─────────
export const WITHDRAW = {
  /** 剛買進／認購的股份不能馬上賣回商場：7 遊戲日（真實 28 小時） */
  lockMs: 28 * 3_600_000,
  /** 同一座商場兩次撤資要隔 1 遊戲日（真實 4 小時） */
  cooldownMs: 4 * 3_600_000,
  /** 持有未滿 28 遊戲日折數 8.5 折；滿了維持 9 折（`BUYBACK_DISCOUNT`） */
  shortMs: 112 * 3_600_000,
  shortDiscount: 0.85,
} as const;

/** 最近一次取得股份的時間 → 撤資折數。null（沒有紀錄，例如創辦人）＝一律 9 折、沒有鎖定 */
export function withdrawDiscount(acquiredAt: number | null, now: number): number {
  if (acquiredAt === null) return BUYBACK_DISCOUNT;
  return now - acquiredAt < WITHDRAW.shortMs ? WITHDRAW.shortDiscount : BUYBACK_DISCOUNT;
}

/** 回傳不能撤資的理由；null＝可以 */
export function withdrawBlocker(acquiredAt: number | null, lastWithdrawAt: number | null, now: number): string | null {
  if (acquiredAt !== null && now - acquiredAt < WITHDRAW.lockMs) return "剛買進的股份有 7 遊戲日（約 28 小時）鎖定期，還不能賣回商場";
  if (lastWithdrawAt !== null && now - lastWithdrawAt < WITHDRAW.cooldownMs) return "撤資之間要隔 1 遊戲日（約 4 小時）";
  return null;
}

// ───────── 6.3 贈與稅 ─────────
export const GIFT = {
  /** 每次轉讓的免稅額（估值計） */
  exempt: 10_000_000,
  /** 超過免稅額的部分課稅；受贈人付（錢包），離開遊戲 */
  rate: 0.1,
} as const;

/** 無償轉讓股份的贈與稅（以轉讓當下的股權估值計）；取得成本與取得時間隨股份一起轉移，所以贈與不能用來躲證券所得稅 */
export function giftTax(value: number): number {
  return Math.max(0, Math.floor((value - GIFT.exempt) * GIFT.rate));
}

// ───────── 6.2 股東會議案 ─────────
export type ResolutionKind = "rename" | "dividend" | "appoint" | "dissolve" | "exit";
export type ResolutionStatus = "open" | "passed" | "rejected" | "expired" | "withdrawn" | "failed";

export const RESOLUTION_KIND: Record<ResolutionKind, { name: string; icon: string; special: boolean; blurb: string }> = {
  rename: { name: "集團改名", icon: "🏷️", special: false, blurb: "換一個集團名（套用命名限制）" },
  dividend: { name: "發放股利", icon: "💴", special: false, blurb: "從可分配現金（商場現金＋集團庫）發股利，受 30% 上限與冷卻限制" },
  appoint: { name: "選任管事者", icon: "🧑‍💼", special: false, blurb: "沒有人持股過半時，由股東指定現任成員管事（取代創辦人）；有人持股過半就是他管事、這項決議無效" },
  exit: { name: "出讓或撤店", icon: "🚪", special: true, blurb: "特別決議：把商場的營業權掛牌出讓，或撤店退租" },
  dissolve: { name: "解散集團", icon: "🏚️", special: true, blurb: "特別決議：撤退全部事業、集團庫按持股分給股東、下市；商場照舊營運" },
};

export const RESOLUTION = {
  /** 提案權：持股 ≥ 5%（整數比較），不一定是成員 */
  proposePct: 5,
  /** 投票期：1 真實日（6 遊戲日） */
  voteMs: 24 * 3_600_000,
  /** 同類型議案被否決或失效後的冷卻 */
  cooldownMs: 8 * 3_600_000,
  /** 同一座商場同時最多 1 件進行中的議案（避免洗版） */
  maxOpen: 1,
  /** 普通決議：投票股數要有 1/3 以上；特別決議：1/2 以上且贊成 ≥ 2/3 */
  quorumOrdinaryDen: 3,
  quorumSpecialNum: 1,
  quorumSpecialDen: 2,
  nameMax: 16,
} as const;

/** 持股比例 ≥ 提案門檻（整數運算，避免浮點） */
export const canPropose = (shares: number, eligible: number): boolean => eligible > 0 && shares * 100 >= eligible * RESOLUTION.proposePct;

export interface TallyInput {
  kind: ResolutionKind;
  yes: number;
  no: number;
  /** 有投票權的股數＝流通股 − 公司（商場）持有的部分；庫藏股不計 */
  eligible: number;
  /** 投票期已經結束 */
  ended: boolean;
}

export interface Tally {
  /** open＝還在進行（投票期內且還沒定局）；其他是結果 */
  status: "open" | "passed" | "rejected";
  quorum: boolean;
  /** 為什麼這個結果（畫面用） */
  why: string;
}

/**
 * 計票。**提前定局**：贊成已經超過全部有投票權股數的一半（特別決議是 2/3）就通過；
 * 反對已經讓贊成不可能達標就否決。這樣掌權者（持股過半）提的議案立刻通過，少數股東沒辦法拖。
 * 投票期結束：要有法定出席（普通 1/3、特別 1/2），普通決議贊成 > 反對，特別決議贊成 ≥ 2/3 投票股數。
 */
export function tally(t: TallyInput): Tally {
  const { kind, yes, no, eligible } = t;
  const special = RESOLUTION_KIND[kind].special;
  const cast = yes + no;
  const quorum = special ? cast * RESOLUTION.quorumSpecialDen >= eligible * RESOLUTION.quorumSpecialNum : cast * RESOLUTION.quorumOrdinaryDen >= eligible;
  const yesWins = (y: number, n: number): boolean => (special ? y * 3 >= (y + n) * 2 && y > 0 : y > n);
  // 提前通過：贊成佔全部有投票權股數的過半（特別：2/3）
  if (special ? yes * 3 >= eligible * 2 : yes * 2 > eligible) return { status: "passed", quorum: true, why: special ? "贊成達全體 2/3，特別決議通過" : "贊成過半，決議通過" };
  // 提前否決：即使所有沒投的人都贊成也過不了
  const maxYes = eligible - no;
  if (special ? maxYes * 3 < eligible * 2 : maxYes * 2 <= eligible) return { status: "rejected", quorum, why: "反對已經讓贊成不可能達標，決議否決" };
  if (!t.ended) return { status: "open", quorum, why: "投票中" };
  if (!quorum) return { status: "rejected", quorum, why: special ? "出席股數不到全體的 1/2，決議不成立" : "出席股數不到全體的 1/3，決議不成立" };
  return yesWins(yes, no) ? { status: "passed", quorum, why: "投票期結束，贊成達標" } : { status: "rejected", quorum, why: "投票期結束，贊成沒有達標" };
}

/** 議案內容的簡單驗證（伺服器再做商場層的檢查）；回傳錯誤訊息或 null */
export function resolutionPayloadError(kind: ResolutionKind, p: { name?: unknown; amount?: unknown; userId?: unknown; op?: unknown; price?: unknown }): string | null {
  if (kind === "exit") return p.op === "close" || (p.op === "list" && Number.isInteger(p.price) && (p.price as number) > 0) ? null : "要選出讓（附開價）或撤店";
  if (kind === "rename") {
    const n = typeof p.name === "string" ? p.name.trim() : "";
    if (n.length < 1 || [...n].length > RESOLUTION.nameMax) return `集團名要 1–${RESOLUTION.nameMax} 個字`;
    return null;
  }
  if (kind === "dividend") return typeof p.amount === "number" && Number.isInteger(p.amount) && p.amount > 0 ? null : "股利金額要是正整數";
  if (kind === "appoint") return typeof p.userId === "number" && Number.isInteger(p.userId) && p.userId > 0 ? null : "要指定一位成員";
  return null;
}

/** 給畫面的議案（伺服器 world/resolutions.ts 組出來） */
export interface ResolutionView {
  id: number;
  mallId: number;
  kind: ResolutionKind;
  kindName: string;
  icon: string;
  special: boolean;
  payload: { name?: string; amount?: number; userId?: number; userName?: string; op?: string; price?: number };
  proposer: number;
  proposerName: string;
  createdAt: number;
  closesAt: number;
  status: string;
  closedAt: number | null;
  note: string | null;
  yes: number;
  no: number;
  eligible: number;
  /** 我的投票（沒投＝null）與我現在的表決權 */
  mine: boolean | null;
  myShares: number;
  /** 這件議案是我提的（可以撤回） */
  mineProposal: boolean;
}

export interface ResolutionsView {
  mallId: number;
  canPropose: boolean;
  /** 不能提案的原因（沒有集團、持股不到 5%…）；canPropose 時為 null */
  proposeBlocked: string | null;
  eligible: number;
  list: ResolutionView[];
  /** 沒有集團、沒人持股過半的商場：股東會只能選任管事者 */
  appointOnly?: boolean;
}

export const RESOLUTION_STATUS_TEXT: Record<string, string> = { open: "投票中", passed: "通過", rejected: "否決", expired: "失效（出席不足）", withdrawn: "已撤回", failed: "通過但無法執行" };

// ───────── 6.3 解散清算 ─────────
export interface LiquidationInput {
  /** 集團庫＋各事業撤退後併回的錢（撤退本身的回收比例是 groupReview 的規則） */
  pool: number;
  /** 流通股（含公司持股）與個人持股 */
  outstanding: number;
  holders: { userId: number; shares: number }[];
  /** 公司股東（別的商場用公司資金持有） */
  corps: { mallId: number; shares: number }[];
}

export interface LiquidationLine {
  userId: number;
  gross: number;
  tax: number;
  net: number;
}

export interface LiquidationPlan {
  persons: LiquidationLine[];
  corps: { mallId: number; gross: number }[];
  /** 實際發出的稅前總額（取整數餘數留在庫裡，由呼叫端併回商場現金）與個人股東共扣稅 */
  paid: number;
  tax: number;
  /** 發不完的零頭（無條件捨去造成），併回商場現金 */
  remainder: number;
}

/**
 * 清算分配：按流通股比例；個人股東扣所得稅（同股利 20%）、公司股東全額進公司現金（益金不算入在決算處理）。
 * 總額守恆：pool = paid + remainder；錢包與公司現金的增加 = paid − tax（稅離開遊戲）。
 */
export function liquidate(i: LiquidationInput): LiquidationPlan {
  const pool = Math.max(0, Math.floor(i.pool));
  const persons: LiquidationLine[] = [];
  let paid = 0;
  let tax = 0;
  for (const h of i.holders) {
    const gross = Math.floor((pool * h.shares) / i.outstanding);
    if (gross <= 0) continue;
    const t = Math.floor(gross * DIVIDEND_TAX_RATE);
    persons.push({ userId: h.userId, gross, tax: t, net: gross - t });
    paid += gross;
    tax += t;
  }
  const corps: { mallId: number; gross: number }[] = [];
  for (const c of i.corps) {
    const gross = Math.floor((pool * c.shares) / i.outstanding);
    if (gross <= 0) continue;
    corps.push({ mallId: c.mallId, gross });
    paid += gross;
  }
  return { persons, corps, paid, tax, remainder: pool - paid };
}
