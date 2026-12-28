// 下單中（還沒到貨）的數量與剩餘遊戲日；沒有就什麼都不顯示
import { ordersOf } from "@coidle/shared";
import { Chip } from "./ui";

export function Coming({ v, slot, day, word = "施工中" }: { v: unknown; slot: string; day: number; word?: string }) {
  const list = ordersOf(v).filter((o) => o.slot === slot);
  if (list.length === 0) return null;
  const n = list.reduce((a, o) => a + o.n, 0);
  const left = Math.max(1, Math.min(...list.map((o) => o.due)) - day);
  return <Chip tone="amber">{`🚧 ${word} ${n}・${list.length > 1 ? "最快" : ""}剩 ${left} 天`}</Chip>;
}
