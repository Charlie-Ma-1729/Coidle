import type { MallState } from "@coidle/shared";

// 事業的錢包：分配制（有 cash）的事業用自己的現金，舊事業（沒有 cash）直接用商場現金。
// 集團內的撥款只在口袋之間搬錢，總量不變（資金守恆；錢進出商場的封閉清單不變）。

type Cashy = { cash?: number };

export const walletOf = (s: MallState, v: Cashy): number => v.cash ?? s.funds;

/** 付錢（n 可以是負的＝收錢） */
export function pay(s: MallState, v: Cashy, n: number): void {
  if (v.cash !== undefined) v.cash -= n;
  else s.funds -= n;
}
export const credit = (s: MallState, v: Cashy, n: number): void => pay(s, v, -n);

/** 集團內的口袋：mall＝商場現金、treasury＝集團庫、其餘是事業的實例鍵 */
export function balanceOf(s: MallState, node: string): number | null {
  if (node === "mall") return s.funds;
  if (node === "treasury") return s.group?.treasury ?? null;
  const v = (s.ventures as Record<string, Cashy | undefined> | undefined)?.[node];
  return v && v.cash !== undefined ? v.cash : null;
}

export function addTo(s: MallState, node: string, delta: number): void {
  if (node === "mall") s.funds += delta;
  else if (node === "treasury") s.group!.treasury = (s.group!.treasury ?? 0) + delta;
  else (s.ventures as Record<string, Cashy>)[node]!.cash = ((s.ventures as Record<string, Cashy>)[node]!.cash ?? 0) + delta;
}
