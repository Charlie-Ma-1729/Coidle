// 事業協同的付款（server 端）：把付款方記的成本分到同集團的私鐵事業（rail.inbox，鐵路下次結算記營收）。
// 沒有適合的私鐵就不付、也回 0（付款方不用扣）。依車站數比例分配，捨入的零頭給排序第一的那條線，總額守恆。
import { GEO_PREFECTURES, RAIL_NODE_BY_ID, cardOfRail, railCardPartnersFrom, railNetOf, type CardPartners, type GState, type MallState, type PrefId } from "@coidle/shared";

const PREF_BY_ZH: Record<string, PrefId> = Object.fromEntries(GEO_PREFECTURES.map((p) => [p.zh, p.id]));

/** 付給同集團私鐵；pref 有給就只付給在那一縣有車站的線。回傳實際付出的金額（四捨五入的整數） */
export function payRail(s: MallState, kind: "ads" | "pkg" | "card", amount: number, pref?: PrefId, accept?: (v: GState) => boolean): number {
  const total = Math.round(amount);
  if (total <= 0) return 0;
  const vs = (s.ventures ?? {}) as Record<string, GState | undefined>;
  const shares: { v: GState; w: number }[] = [];
  for (const key of Object.keys(vs).sort()) {
    const v = vs[key];
    if (!v || key.split("#")[0] !== "rail" || (accept && !accept(v))) continue;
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
    const rail = ((x.v.deep ??= {}).rail ??= {}) as { inbox?: { ads?: number; pkg?: number; card?: number } };
    rail.inbox = { ...rail.inbox, [kind]: (rail.inbox?.[kind] ?? 0) + part };
  });
  return total;
}

const kindOf = (key: string): string => key.split("#")[0]!;

/** 這座私鐵的交通卡有開互通、而且有發卡櫃台 */
export const railCardOpen = (v: GState): boolean => cardOfRail(v)?.interop === 1 && (v.assets.counter ?? 0) > 0;

/** 同集團有開互通的私鐵交通卡中，最高的持卡比例（金融／科技互通用；沒有＝0） */
export function interopRailShare(s: MallState): number {
  let best = 0;
  for (const [k, v] of Object.entries((s.ventures ?? {}) as Record<string, GState | undefined>)) {
    if (v && kindOf(k) === "rail" && railCardOpen(v)) best = Math.max(best, Math.min(1, cardOfRail(v)?.share ?? 0));
  }
  return best;
}

/** 這座私鐵接得上的互通夥伴（規則共用：shared/railCard.ts） */
export const railCardPartnersOf = (s: MallState): CardPartners => railCardPartnersFrom(s.ventures as Record<string, GState | undefined>);
