// 合資事業（JV）的純規則（見 docs/venture-jv.md）：兩個玩家集團出資、一個集團經營、利潤依比例分配、可解散。
// 零和：系統不出資不補貼；分配與清算只扣 5% 手續費（回收進系統）。這裡只有算式，沒有任何狀態或 I/O。
import type { GAsset } from "./ventureKit";

export const JV = {
  /** 夥伴出資比例範圍（%）：夥伴不能過半，經營者永遠掌權 */
  minSharePct: 20,
  maxSharePct: 50,
  /** 利潤分配週期（遊戲日）；真實約 5 天 */
  payoutDays: 30,
  /** 分配與清算的手續費（系統回收）：防止拿合資當匯款管道 */
  fee: 0.05,
  /** 每個集團（經營者或夥伴）最多同時幾個合資（含邀請中） */
  maxPerGroup: 2,
  /** 總出資下限：事業開辦費的幾倍（避免小額合資洗錢） */
  minCapitalMult: 2,
  /** 邀請有效時間（真實毫秒） */
  inviteMs: 72 * 3_600_000,
  /** 提出解散後，對方沒回應視為同意的等待時間：7 個遊戲日（真實 28 小時） */
  endGraceMs: 28 * 3_600_000,
  /** 發起冷卻（真實毫秒）：約 30 個遊戲日 */
  cooldownMs: 5 * 86_400_000,
  /** 可以合資的事業種類：深度事業（人力派遣不行）；rail 的合資事業要先領路線許可 */
  kinds: ["logistics", "ads", "hotel", "energy", "rail", "pharma", "tech", "food", "estate", "talent"] as readonly string[],
  /** 合資投標的信用小加成上限（關係值給的，只加在合資事業的標案信用） */
  tenderCreditBonus: 0.03,
};

/** 經營者事業（GState.jv）裡記的合資資料 */
export interface JvInfo {
  dealId: number;
  /** 夥伴的商場編號與名稱 */
  partner: number;
  partnerName: string;
  /** 夥伴出資比例 0–1 */
  share: number;
  /** 夥伴出資額、總出資額 */
  capital: number;
  total: number;
  /** 分配用的累計淨損益高水位：只有超過它的新利潤才會分 */
  hwm: number;
  /** 上次結算分配的遊戲日 */
  lastPay: number;
  /** 累計已分配給夥伴的金額（毛額） */
  paidOut: number;
  /** 待伺服器寄給夥伴的分配（事業現金已經扣掉；寄出後清空） */
  outbox: { gross: number; day: number }[];
  /** 簽約當下的雙方關係值（只用來算標案信用小加成） */
  rel: number;
}

/** 夥伴那邊（GroupState.jvStakes[dealId]）記的持分 */
export interface JvStake {
  dealId: number;
  operator: number;
  operatorName: string;
  kind: string;
  ventureName: string;
  share: number;
  contributed: number;
  since: number;
  /** 累計收到的（淨額） */
  received: number;
}

export const jvNet = (gross: number): number => Math.round(gross * (1 - JV.fee));
export const jvMinCapital = (openCost: number): number => Math.round(openCost * JV.minCapitalMult);

/** 總出資依比例拆成夥伴與經營者兩份（加起來剛好等於總額） */
export function jvCapitalSplit(total: number, sharePct: number): { partner: number; operator: number } {
  const partner = Math.round((total * sharePct) / 100);
  return { partner, operator: total - partner };
}

/**
 * 到期的利潤分配：累計淨損益超過高水位的「新利潤」× 夥伴比例，最多只能分到事業現金有的錢（不夠的留到下次）。
 * 沒到分配日回傳 null；到了但沒有新利潤，只更新結算日。
 */
export function jvPayout(v: { profit: number; cash?: number }, jv: Pick<JvInfo, "hwm" | "share" | "lastPay">, day: number): { gross: number; hwm: number; lastPay: number } | null {
  if (day - jv.lastPay < JV.payoutDays) return null;
  const delta = v.profit - jv.hwm;
  if (delta <= 0) return { gross: 0, hwm: jv.hwm, lastPay: day };
  const gross = Math.max(0, Math.min(Math.floor(delta * jv.share), Math.floor(Math.max(0, v.cash ?? 0))));
  // 現金不夠全分時，高水位只前進「已經分掉的那一份對應的利潤」，剩下的下次再分
  const hwm = gross >= Math.floor(delta * jv.share) ? v.profit : jv.hwm + gross / jv.share;
  return { gross, hwm, lastPay: day };
}

/** 資產的清算價值：賣掉能拿回的錢（單位成本 × 回收比例），避免經營者把現金換成資產再解散來少付夥伴 */
export function jvAssetValue(assets: GAsset[], owned: Record<string, number>): number {
  return Math.round(assets.reduce((n, a) => n + a.cost * a.refund * (owned[a.id] ?? 0), 0));
}

/**
 * 解散時夥伴應得（毛額）。夥伴對「事業總權益」（現金＋資產清算價值＋已經分出去的錢）有 share 的權利，
 * 已經分配的利潤是預支，所以應得 ＝ share × (現金＋資產) − (1−share) × 已分配。不扣掉的話，夥伴的利潤會被分兩次。負現金當 0，不倒扣。
 */
export const jvLiquidation = (cash: number, assetValue: number, share: number, paidOut = 0): number =>
  Math.max(0, Math.round((Math.max(0, cash) + assetValue) * share - (1 - share) * Math.max(0, paidOut)));

/** 合資事業的標案信用：關係值 60 以上才有加成，滿 100 時 +3%（上限）；一般事業原值 */
export function jvTenderCredit(credit: number, rel: number | undefined): number {
  if (rel === undefined) return credit;
  const f = Math.max(0, Math.min(1, (rel - 60) / 40));
  return Math.min(100, Math.round(credit * (1 + JV.tenderCreditBonus * f) * 100) / 100);
}

/** 給畫面的合資一筆 */
export interface JvView {
  id: number;
  /** 我在這筆合資的角色 */
  role: "operator" | "partner";
  status: "pending" | "active" | "ending" | "ended" | "declined" | "cancelled" | "expired";
  kind: string;
  kindName: string;
  ventureKey: string | null;
  /** 對方的商場名稱 */
  otherName: string;
  /** 夥伴出資比例（%）、夥伴出資額、總出資額 */
  sharePct: number;
  capital: number;
  total: number;
  createdAt: number;
  expiresAt: number;
  endBy: "me" | "other" | null;
  endDeadline: number | null;
  /** 唯讀報表（生效後）：事業現金、累計淨損益、近 7 日營收與成本、累計分配（毛額）、夥伴累計收到（淨額） */
  report?: { cash: number; profit: number; revenue7: number; cost7: number; paidOut: number; received: number };
}
