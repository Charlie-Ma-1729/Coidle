import { CATEGORY_BY_ID, PROMO_BY_ID, legalOf, type MallState, type MoleReport } from "@coidle/shared";

// 收買內線看得到的對方內部情報（只給潛伏中的那一方）
const CREW = ["精簡", "標準", "加強"];

export function insiderReport(s: MallState): Omit<MoleReport, "topics" | "guard" | "pr" | "intel"> {
  const out = s.shops.filter((x) => x.mode === "direct" && !x.tenant && x.stock <= 0 && ["food", "retail"].includes(CATEGORY_BY_ID[x.category]?.group ?? ""));
  const details = [`清潔 ${Math.round(s.cleanliness)}`, `設備 ${Math.round(s.equipment)}`, `口碑 ${Math.round(s.localRep)}`, ...(out.length ? [`缺貨：${out.slice(0, 4).map((x) => x.name).join("、")}`] : [])];
  const promos = [...(s.promos.active ?? []), ...(s.promos.scheduled ?? [])];
  const plans = promos.slice(0, 4).map((p) => PROMO_BY_ID[p.defId]?.name ?? "促銷活動");
  const crews = [`清潔班${CREW[s.cleaningLevel] ?? ""}`, `維修班${CREW[s.maintenanceLevel] ?? ""}`];
  const shady = [
    ...(s.ties?.official ? ["和公部門的人走得很近"] : []),
    ...(s.ties?.gang !== undefined ? ["定期有人來收錢"] : []),
    (s.shady?.hiddenTier ?? 0) > 0 ? "帳目可疑" : "帳目看起來正常",
    ...((s.shady?.smuggle ?? 0) > 0 ? ["有些貨來路不明"] : []),
  ];
  return { legal: legalOf(s), details, plans, crews, shady };
}
