import type { PersonaId } from "./types";

// 附近商場辦活動（2026-12-02）：取代已移除的四家固定連鎖對手。
// NPC 商場偶爾辦活動、真人商場開促銷時，距離近的商場（同站／同都市圈／同地區）會被吸走一部分客人，暫時的、幅度有界。
// 對外看不出誰是 NPC。效果以信件（`nearby_event`）送達，商場用自己的時鐘套用。

export type NearbyEventKind = "price_war" | "grand_opening" | "tourist_blitz" | "luxury_event" | "food_fest";

export const NEARBY_EVENTS: Record<NearbyEventKind, { name: string; icon: string; ticks: number; weight: Partial<Record<PersonaId, number>> }> = {
  price_war: { name: "價格戰", icon: "💥", ticks: 216, weight: { local: 1, student: 0.9, commuter: 0.6, family: 0.6 } },
  grand_opening: { name: "盛大開幕慶", icon: "🎆", ticks: 288, weight: { tourist: 0.6, local: 0.6, commuter: 0.6, family: 0.6, student: 0.6, couple: 0.6 } },
  tourist_blitz: { name: "旅客攻勢", icon: "✈️", ticks: 288, weight: { tourist: 1, couple: 0.4, student: 0.3 } },
  luxury_event: { name: "名牌快閃", icon: "💎", ticks: 216, weight: { couple: 1, tourist: 0.6, commuter: 0.3 } },
  food_fest: { name: "美食祭", icon: "🍢", ticks: 288, weight: { local: 0.6, couple: 0.6, family: 0.5, tourist: 0.6 } },
};

export const NEARBY_EVENT = {
  /** 同站、客群完全吻合時，該客群客流最多少這麼多（×距離係數） */
  maxCut: 0.05,
  /** 每座 NPC 每個真實小時辦活動的機率（約每 60 小時一次） */
  npcP: 1 / 60,
  /** 真人商場開促銷後，同一座商場在這段時間內只會觸發一次對外影響（真實毫秒） */
  playerCooldownMs: 3_600_000,
  /** 同一座商場受影響期間不疊加：此門檻以下的距離係數不送（遠距離不受影響） */
  minCoef: 0.2,
};

/** 某客群的客流倍率（c＝距離係數 0–1） */
export function nearbyEventMult(kind: NearbyEventKind, persona: PersonaId, c: number): number {
  const w = NEARBY_EVENTS[kind].weight[persona] ?? 0;
  return 1 - NEARBY_EVENT.maxCut * w * Math.min(1, Math.max(0, c));
}

/** 真人商場開的促銷 → 對外看起來是哪一種活動 */
export const PROMO_EVENT_KIND: Record<string, NearbyEventKind> = { discount_day: "price_war", tasting: "food_fest", collab: "luxury_event" };
export const promoEventKind = (defId: string): NearbyEventKind => PROMO_EVENT_KIND[defId] ?? "grand_opening";
