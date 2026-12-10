import { TICKS_PER_DAY } from "./data";
import type { MemberState } from "./types";

// 會員制：商場自己發行的點數卡（日本常見的ポイントカード）。
// 原則：
//  - 點數是「負債」：發出去的點數日後會被兌換，兌換時才算成本（和現實的自家型前払式支付手段一樣）；沒用完的點數會慢慢失效。
//  - 會員越多，回頭客越多；但回饋率越高成本越高，邊際效益遞減，所以最高檔不是最優解。
//  - 會員資料是個資：人數越多，外洩的風險越高（見 legal.ts 的個資外洩糾紛）。
//  - 資金決済法：自家型的點數累計未使用餘額超過一定金額要辦理供託與申報（遊戲裡只用文字提示，不另收費）。

export const MEMBER_RATES = [0, 1, 2, 3, 5] as const;
export type MemberRate = (typeof MEMBER_RATES)[number];

export interface MemberTierDef {
  id: "general" | "silver" | "gold" | "platinum";
  name: string;
  icon: string;
  /** 會員數達到多少升級 */
  min: number;
  perk: string;
}
export const MEMBER_TIERS: MemberTierDef[] = [
  { id: "general", name: "一般會員", icon: "🪪", min: 0, perk: "基本的點數回饋。" },
  { id: "silver", name: "銀級", icon: "🥈", min: 300, perk: "客流小加成；熟客的關係成長更快。" },
  { id: "gold", name: "金級", icon: "🥇", min: 1_500, perk: "客流中加成；會員更願意帶朋友。" },
  { id: "platinum", name: "白金級", icon: "💎", min: 6_000, perk: "客流較大加成；人氣緩慢地自然成長。" },
];

export function newMemberState(): MemberState {
  return { rate: 0, count: 0, points: 0, totalIssued: 0, totalRedeemed: 0, totalExpired: 0, lastDayIssued: 0, lastDayRedeemed: 0 };
}

export function memberTier(count: number): MemberTierDef {
  let t = MEMBER_TIERS[0]!;
  for (const x of MEMBER_TIERS) if (count >= x.min) t = x;
  return t;
}
export function memberTierIndex(count: number): number {
  return MEMBER_TIERS.findIndex((t) => t.id === memberTier(count).id);
}

/** 會員占消費者的比例（0–0.6）：1,500 人時約一半 */
export function memberShare(count: number): number {
  return Math.min(0.6, count / (count + 1_500));
}

/** 每個遊戲日新入會人數占「今日來客組數」的比例（回饋率越高越吸引人，但遞減） */
export function signupRate(rate: number): number {
  return rate <= 0 ? 0 : 0.012 * Math.sqrt(rate);
}

/** 整體客流加成（乘上去）。沒發點數時，會員只剩一小部分慣性 */
export function memberTrafficMult(m: Pick<MemberState, "rate" | "count"> | undefined): number {
  if (!m || m.count <= 0) return 1;
  const share = memberShare(m.count);
  const active = m.rate > 0 ? Math.sqrt(m.rate / 3) : 0.3;
  const tierBonus = 0.007 * memberTierIndex(m.count);
  return 1 + 0.085 * share * active + (m.rate > 0 ? tierBonus : 0);
}

/** 熟客關係成長倍率（會員多、有發點數時，熟客更黏） */
export function memberAffinityMult(m: Pick<MemberState, "rate" | "count"> | undefined): number {
  if (!m || m.rate <= 0) return 1;
  return 1 + 0.35 * memberShare(m.count);
}

/** 每日兌換比例：欠客人的點數，每天有這麼多被用掉 */
export const POINT_REDEEM_PER_DAY = 0.06;
/** 每日失效比例（沒用完的點數慢慢過期） */
export const POINT_EXPIRE_PER_DAY = 0.004;
/** 基準日（3 月底、9 月底）未使用點數餘額達到這個金額，要把餘額的一半供託（資金決済法；自動處理） */
export const POINT_REPORT_LIMIT = 10_000_000;
/** 供託比例：餘額的一半（算整個餘額，不是只算超過門檻的部分） */
export const POINT_DEPOSIT_RATIO = 0.5;
/** 這個月日是不是基準日（3/31、9/30） */
export const isDepositBaseDate = (m: number, d: number): boolean => (m === 3 && d === 31) || (m === 9 && d === 30);
/** 某個基準日該供託多少 */
/**
 * 這座商場基準日該供託多少：共用會員的集團，門檻按「集團合計」的未使用點數判斷（現實裡按發行者合計；
 * 這裡集團共用一張卡就視為同一個發行者），應供託額再按各商場的點數比例分攤，各自從自己的資金鎖。
 */
export function depositShare(own: number, peerPoints = 0): number {
  const total = own + Math.max(0, peerPoints);
  if (own <= 0 || total <= 0) return 0;
  return Math.floor(depositRequired(total) * (own / total));
}
export const depositRequired = (points: number): number => (points >= POINT_REPORT_LIMIT ? Math.floor(points * POINT_DEPOSIT_RATIO) : 0);
/** 會員人數達到這個數，開始有個資外洩的風險 */
export const MEMBER_PRIVACY_MIN = 300;

// ───────── 集團共用會員（docs/group-membership.md） ─────────
// 集團持股過半的商場共用一張會員卡：回饋率由集團掌權者統一設定；點數仍記在「發點數的那座商場」身上（它的負債、它兌換時付錢）。
// 共用的好處：別座商場的會員有一部分也會來這裡消費（人數加成 → 等級、客流、新入會都看合計）；
// 在友店兌換的那一部分，由發點數的商場把錢清算給友店（一進一出，集團內零和）。

export const GROUP_CARD = {
  /** 友店會員中，有多少比例也算「這座商場的會員」（跨店消費） */
  crossShare: 0.4,
  /** 友店帶來的加成人數上限＝max(下限, 自己人數 × 倍數)，小店不能靠大店直接坐上白金 */
  poolCapMin: 150,
  poolCapMult: 2,
  /** 加入共用後，友店加成慢慢長滿的天數 */
  rampDays: 7,
  /** 每日兌換的點數中，最多多少比例花在友店 */
  maxCross: 0.5,
  /** 掌權者兩次調整回饋率至少間隔的遊戲日 */
  rateCooldownDays: 1,
} as const;

/** 這座商場的共用會員連結（伺服器依持股寫進來；模擬只讀） */
export interface GroupCardLink {
  groupId: number;
  /** 集團統一的回饋率（%） */
  rate: number;
  /** 友店加成人數（已套上限，還沒乘暖身比例） */
  pool: number;
  /** 加入共用的 tick */
  since: number;
  /** 同集團其他共用會員商場的未使用點數合計（供託金門檻按集團合計算） */
  peerPoints?: number;
}

/** 目前實際算進來的友店加成人數（暖身期內按比例） */
export function poolNow(link: Pick<GroupCardLink, "pool" | "since"> | undefined, tick: number, ticksPerDay: number): number {
  if (!link || link.pool <= 0) return 0;
  const ramp = Math.min(1, Math.max(0, (tick - link.since) / (GROUP_CARD.rampDays * ticksPerDay)));
  return Math.floor(link.pool * ramp);
}

/** 友店加成上限 */
export function poolCap(ownCount: number): number {
  return Math.max(GROUP_CARD.poolCapMin, Math.round(ownCount * GROUP_CARD.poolCapMult));
}

/** 友店的會員人數換算成這座商場的加成人數 */
export function poolOf(ownCount: number, peerCounts: number[]): number {
  const raw = peerCounts.reduce((a, b) => a + Math.max(0, b), 0) * GROUP_CARD.crossShare;
  return Math.floor(Math.min(raw, poolCap(ownCount)));
}

/** 跨店清算按權重（友店會員數）分給友店，整數、總和不變；權重全是 0 就平分。回傳和 weights 同長 */
export function splitClearing(amount: number, weights: number[]): number[] {
  const n = weights.length;
  const total = Math.max(0, Math.round(amount));
  if (n === 0 || total === 0) return weights.map(() => 0);
  const w = weights.map((x) => Math.max(0, x));
  const sum = w.reduce((a, b) => a + b, 0);
  const out = w.map((x) => (sum > 0 ? Math.floor((total * x) / sum) : Math.floor(total / n)));
  let rest = total - out.reduce((a, b) => a + b, 0);
  const order = w.map((x, i) => i).sort((a, b) => w[b]! - w[a]! || a - b);
  for (let k = 0; rest > 0; k = (k + 1) % n, rest--) out[order[k]!]! += 1;
  return out;
}

/** 實際生效的會員狀況：共用會員時用集團回饋率、人數加上友店加成（等級、客流、熟客加成都看這個） */
export function effMembers(m: MemberState | undefined, tick: number): { rate: number; count: number } | undefined {
  if (!m) return undefined;
  if (!m.link) return { rate: m.rate, count: m.count };
  return { rate: m.link.rate, count: m.count + poolNow(m.link, tick, TICKS_PER_DAY) };
}
