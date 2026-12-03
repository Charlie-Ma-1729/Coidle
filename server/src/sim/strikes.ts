import { BREACH_WINDOW_DAYS, TICKS_PER_DAY, type MallState, type Shop, type TenantStrikeKind } from "@coidle/shared";

/** 簽約租戶的店出了負面紀錄（客訴、差評、法律糾紛）；自營與自己轉出租的店不記 */
export function noteTenantStrike(s: MallState, shop: Shop | undefined, kind: TenantStrikeKind): void {
  const t = shop?.mode === "lease" ? shop.tenant : null;
  if (!t || t.own) return;
  const keep = (t.strikes ?? []).filter((x) => s.tick - x.tick < BREACH_WINDOW_DAYS * TICKS_PER_DAY);
  t.strikes = [...keep, { tick: s.tick, kind }].slice(-20);
}
