// 事業協同的付款（server 端）：把付款方記的成本分到同集團的私鐵事業（rail.inbox，鐵路下次結算記營收）。
// 沒有適合的私鐵就不付、也回 0（付款方不用扣）。依車站數比例分配，捨入的零頭給排序第一的那條線，總額守恆。
import { GEO_PREFECTURES, RAIL_NODE_BY_ID, railNetOf, type GState, type MallState, type PrefId } from "@coidle/shared";

const PREF_BY_ZH: Record<string, PrefId> = Object.fromEntries(GEO_PREFECTURES.map((p) => [p.zh, p.id]));

/** 付給同集團私鐵；pref 有給就只付給在那一縣有車站的線。回傳實際付出的金額（四捨五入的整數） */
export function payRail(s: MallState, kind: "ads" | "pkg", amount: number, pref?: PrefId): number {
  const total = Math.round(amount);
  if (total <= 0) return 0;
  const vs = (s.ventures ?? {}) as Record<string, GState | undefined>;
  const shares: { v: GState; w: number }[] = [];
  for (const key of Object.keys(vs).sort()) {
    const v = vs[key];
    if (!v || key.split("#")[0] !== "rail") continue;
    const nodes = railNetOf(v).stations;
    const w = pref ? nodes.filter((id) => PREF_BY_ZH[RAIL_NODE_BY_ID[id]?.pref ?? ""] === pref).length : nodes.length;
    if (w > 0) shares.push({ v, w });
  }
  if (shares.length === 0) return 0;
  const wSum = shares.reduce((a, x) => a + x.w, 0);
  let left = total;
  shares.forEach((x, i) => {
    const part = i === shares.length - 1 ? left : Math.floor((total * x.w) / wSum);
    left -= part;
    const rail = ((x.v.deep ??= {}).rail ??= {}) as { inbox?: { ads?: number; pkg?: number } };
    rail.inbox = { ...rail.inbox, [kind]: (rail.inbox?.[kind] ?? 0) + part };
  });
  return total;
}
