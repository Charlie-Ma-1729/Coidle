import type { MallState } from "@coidle/shared";

// 事業的錢包：分配制（有 cash）的事業用自己的現金，舊事業（沒有 cash）直接用商場現金。
// 集團內的撥款只在口袋之間搬錢，總量不變（資金守恆；錢進出商場的封閉清單不變）。
// 金融業的「鎖定準備金」包含在事業現金裡，但不能撥出、不能拿去付款：可動用的現金＝現金 − 鎖定準備金（階段 8.0）。

type Cashy = { cash?: number; deep?: Record<string, unknown> };

/** 這個事業鎖定的準備金（沒有＝0；目前只有金融業） */
export const lockedOf = (v: Cashy | undefined): number => ((v?.deep?.finance as { reserve?: number } | undefined)?.reserve ?? 0);

/** 可動用的現金（舊事業＝商場現金；分配制事業＝自己的現金扣掉鎖定準備金） */
export const walletOf = (s: MallState, v: Cashy): number => (v.cash !== undefined ? v.cash - lockedOf(v) : s.funds);

/** 付錢（n 可以是負的＝收錢） */
export function pay(s: MallState, v: Cashy, n: number): void {
  if (v.cash !== undefined) v.cash -= n;
  else s.funds -= n;
}
export const credit = (s: MallState, v: Cashy, n: number): void => pay(s, v, -n);

/** 集團內的口袋：mall＝商場現金、treasury＝集團庫、其餘是事業的實例鍵。事業回傳「可動用的現金」（扣掉鎖定準備金） */
export function balanceOf(s: MallState, node: string): number | null {
  if (node === "mall") return s.funds;
  if (node === "treasury") return s.group?.treasury ?? null;
  const v = (s.ventures as Record<string, Cashy | undefined> | undefined)?.[node];
  return v && v.cash !== undefined ? v.cash - lockedOf(v) : null;
}

/** 集團本部只有集團庫一個母公司口袋：任何進出 funds 的錢（稅等）都掃進集團庫 */
export function sweepHqFunds(s: MallState): void {
  if (!s.hq || !s.group || s.funds === 0) return;
  s.group.treasury = (s.group.treasury ?? 0) + s.funds;
  s.funds = 0;
}

export function addTo(s: MallState, node: string, delta: number): void {
  if (node === "mall") s.funds += delta;
  else if (node === "treasury") s.group!.treasury = (s.group!.treasury ?? 0) + delta;
  else (s.ventures as Record<string, Cashy>)[node]!.cash = ((s.ventures as Record<string, Cashy>)[node]!.cash ?? 0) + delta;
}
