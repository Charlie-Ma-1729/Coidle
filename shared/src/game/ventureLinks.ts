// 事業連動（docs/reality-overhaul-plan.md §12）：旗下事業互相撐場，讓營收多一點。純資料與函式。
export interface VentureLink {
  id: string;
  from: string;
  to: string[];
  bonus: number;
  text: string;
  /** 除了「兩邊都有」以外的條件 */
  need?: "star" | "workers" | "groupCard";
}

export const LINK_CAP = 0.06;
export const VENTURE_LINKS: VentureLink[] = [
  { id: "endorse", from: "talent", to: ["food", "pharma"], bonus: 0.03, need: "star", text: "自家藝人代言" },
  { id: "trainad", from: "rail", to: ["ads"], bonus: 0.04, text: "車廂與站內廣告" },
  { id: "ownad", from: "ads", to: ["food", "hotel", "tech"], bonus: 0.01, text: "自家看板打廣告" },
  { id: "dispatch", from: "staffing", to: ["hotel", "food", "logistics"], bonus: 0.02, need: "workers", text: "自家派遣支援旺季人手" },
  { id: "app", from: "tech", to: ["food", "pharma", "finance"], bonus: 0.02, text: "集團會員 App" },
  { id: "tenant", from: "estate", to: ["finance", "pharma"], bonus: 0.02, text: "分行與門市進駐自家物件" },
  { id: "deliver", from: "logistics", to: ["food", "tech"], bonus: 0.02, text: "自家配送" },
  { id: "points", from: "mall", to: ["pharma"], bonus: 0.03, need: "groupCard", text: "藥妝點數併入集團共用會員" },
];

export interface LinkCtx {
  /** 開著的事業種類 */
  kinds: ReadonlySet<string>;
  star: boolean;
  workers: boolean;
  groupCard: boolean;
}

const ok = (l: VentureLink, c: LinkCtx): boolean =>
  (l.from === "mall" || c.kinds.has(l.from)) && (l.need !== "star" || c.star) && (l.need !== "workers" || c.workers) && (l.need !== "groupCard" || c.groupCard);

/** 這個事業現在生效中的連動 */
export const linksFor = (kind: string, c: LinkCtx): VentureLink[] => VENTURE_LINKS.filter((l) => l.to.includes(kind) && ok(l, c));
export const linkBonus = (kind: string, c: LinkCtx): number => Math.min(LINK_CAP, linksFor(kind, c).reduce((n, l) => n + l.bonus, 0));

type Raw = Record<string, unknown>;
/** 從旗下事業狀態看出條件（client 與 server 共用） */
export function linkCtx(ventures: Raw | undefined, groupCard: boolean): LinkCtx {
  const kinds = new Set(Object.keys(ventures ?? {}).map((k) => k.split("#")[0]!));
  const all = Object.entries(ventures ?? {}) as [string, { workers?: number; deep?: { talent?: { artists?: { pop: number }[] } } } | undefined][];
  return {
    kinds,
    star: all.some(([, v]) => (v?.deep?.talent?.artists ?? []).some((a) => a.pop >= 40)),
    workers: all.some(([k, v]) => k === "staffing" && (v?.workers ?? 0) > 0),
    groupCard,
  };
}
