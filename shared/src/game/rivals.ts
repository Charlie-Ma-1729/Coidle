import { PERSONA_BY_ID, PERSONA_IDS } from "./data";
import { ALLIANCE_BONUS, COOP_BONUS_CAP, affiliateBonus, allianceStrength } from "./coop";
import type { MallState, PersonaId } from "./types";

// 商場的綜合吸引力與聯名協議導客加成。
// （2026-12 移除了四家固定的 NPC 連鎖對手；競爭改看「附近的商場」NearbyMalls 與搶客、貿易等跨商場機制。）

type PlayerView = Pick<MallState, "localRep" | "touristHeat" | "shops" | "level">;

/** 玩家這座商場對某類客人的吸引力：口碑為底，業態越多元、等級越高越強 */
export function playerAppeal(s: PlayerView, persona: PersonaId): number {
  const p = PERSONA_BY_ID[persona];
  const base = p.index === "localRep" ? s.localRep : p.index === "touristHeat" ? s.touristHeat : (s.localRep + s.touristHeat) / 2;
  const diversity = new Set(s.shops.map((x) => x.category)).size;
  return Math.min(100, Math.max(0, base + Math.min(10, diversity * 1.2) + (s.level - 1) * 1.5));
}

export function playerScore(s: PlayerView): number {
  return PERSONA_IDS.reduce((a, p) => a + playerAppeal(s, p), 0) / PERSONA_IDS.length;
}

/** 跨商場聯名協議帶來的客流倍率（有上限）；沒有協議＝1 */
export function coopMult(s: Parameters<typeof allianceStrength>[0] & Parameters<typeof affiliateBonus>[0]): number {
  return 1 + Math.min(COOP_BONUS_CAP, allianceStrength(s) * ALLIANCE_BONUS) + affiliateBonus(s);
}
