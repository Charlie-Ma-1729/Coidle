import { INTEL_DEPTS, TAX_MIN_LEVEL, TIES_MIN_LEVEL, UNDERCURRENT, rowdyActive, specialKindOf, type Command, type MallState, type VirtualPersona } from "@coidle/shared";

/** 虛擬玩家對「暗潮」的經營取向：依人格固定，和現況不同才下指令（解鎖等級不到的指令會被引擎拒絕，略過即可） */
type Style = { guard: 0 | 1 | 2; pr: 0 | 1; intel: 0 | 1; legal: 0 | 1; smuggle: 0 | 1 | 2; evade: 0 | 1 | 2; tie?: "guild" | "gang" | "official" };
export const STYLE: Record<VirtualPersona["policy"], Style> = {
  diligent: { guard: 2, pr: 1, intel: 1, legal: 1, smuggle: 0, evade: 0, tie: "guild" },
  periodic: { guard: 1, pr: 0, intel: 0, legal: 0, smuggle: 0, evade: 1 },
  chaotic: { guard: 1, pr: 0, intel: 0, legal: 0, smuggle: 2, evade: 2, tie: "gang" },
  lazy: { guard: 0, pr: 0, intel: 0, legal: 0, smuggle: 0, evade: 0 },
};
const GEARED = ["finance", "logistics", "food", "staffing", "hotel", "energy", "tech"];
/** 現金低於這個數就不花在部門上 */
const COMFORT = 20_000_000;

export function shadowPlan(policy: VirtualPersona["policy"], s: MallState): Command[] {
  if (!UNDERCURRENT.enabled) return [];
  // 有人在鬧：勤快的、定期看店的會自己報警（不看手頭寬不寬）
  const riot: Command[] = (policy === "diligent" || policy === "periodic") && rowdyActive(s) && !s.rowdy!.police ? [{ type: "rowdyPolice" }] : [];
  if (s.funds < COMFORT) return riot;
  const st = STYLE[policy];
  const out: Command[] = [...riot];
  if ((s.guard ?? 0) !== st.guard) out.push({ type: "setGuard", level: st.guard });
  if ((s.pr ?? 0) !== st.pr) out.push({ type: "setPr", level: st.pr });
  if ((s.intel ?? 0) !== st.intel && INTEL_DEPTS[st.intel]) out.push({ type: "setIntel", level: st.intel });
  if ((s.legalDept ?? 0) !== st.legal) out.push({ type: "setLegal", level: st.legal });
  if ((s.shady?.smuggle ?? 0) !== st.smuggle) out.push({ type: "setShady", what: "smuggle", level: st.smuggle });
  if (s.level >= TAX_MIN_LEVEL && (s.shady?.evade ?? 0) !== st.evade) out.push({ type: "setShady", what: "evade", level: st.evade });
  if (st.tie && s.level >= TIES_MIN_LEVEL && !(st.tie === "gang" ? s.ties?.gang !== undefined : s.ties?.[st.tie])) out.push({ type: "joinTie", kind: st.tie });
  // 事業招式：投機型把能開的檔位開一檔
  if (policy === "chaotic") {
    for (const vkey of Object.keys(s.ventures ?? {})) {
      const kind = specialKindOf(vkey);
      if (kind && GEARED.includes(kind) && !s.special?.[vkey]?.mode) out.push({ type: "ventureSpecial", vkey, action: "mode", arg: 1 });
    }
  }
  return out;
}
