// 指令回來後多了訂單：提示要說「下單」而不是「已新增」（立即完工的商場不會有訂單，維持原文字）
import { dayOfTick, ordersOf, type PublicMallState } from "@coidle/shared";

type Orders = Pick<PublicMallState, "ventures" | "tick">;

export function orderNotice(before: Orders | null | undefined, after: Orders): string | null {
  const parts: string[] = [];
  for (const [key, v] of Object.entries((after.ventures ?? {}) as Record<string, unknown>)) {
    const old = ordersOf((before?.ventures as Record<string, unknown> | undefined)?.[key]);
    const count = (list: typeof old, slot: string): number => list.reduce((a, o) => (o.slot === slot ? a + o.n : a), 0);
    for (const slot of new Set(ordersOf(v).map((o) => o.slot))) {
      const now = ordersOf(v).filter((o) => o.slot === slot);
      const added = count(now, slot) - count(old, slot);
      if (added <= 0) continue;
      const last = now[now.length - 1]!;
      parts.push(`${last.label}${added > 1 ? ` ×${added}` : ""} ${Math.max(1, last.due - dayOfTick(after.tick))} 天後到貨`);
    }
  }
  return parts.length ? `已下單：${parts.join("、")}` : null;
}
