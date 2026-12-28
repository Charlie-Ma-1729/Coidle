// 場景裡建築標籤上的「施工中・剩 N 天」：下單了還沒到貨時，不能再標成「＋建置」。
import { ordersOf } from "@coidle/shared";

/** 這些 slot 下單中最快還要幾天；沒有下單回 null。slot 以「:」結尾＝比對前綴 */
export function daysLeft(v: unknown, slots: string[] | undefined, day: number): number | null {
  const dues = ordersOf(v).filter((o) => slots?.some((s) => (s.endsWith(":") ? o.slot.startsWith(s) : o.slot === s))).map((o) => o.due);
  return dues.length ? Math.max(1, Math.min(...dues) - day) : null;
}

/** 手機上一間房很窄：只在「・」後換行，兩段各自不拆開 */
export function RoomWork({ left, word = "施工中" }: { left: number; word?: string }) {
  return (
    <span class="tg-room-work">
      <span class="tg-room-add">{word}・</span>
      <wbr />
      <span class="tg-room-add">剩 {left} 天</span>
    </span>
  );
}
