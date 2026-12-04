import { TICKS_PER_DAY } from "./data";
import { PERSONA_IDS } from "./data";
import { PROMO_BY_ID } from "./promotions";
import type { PersonaId } from "./types";

// 附近商場辦行銷活動：距離近的商場（同站／同都市圈／同地區）會被吸走一部分客人，暫時的、幅度有界。
// 效果直接照「實際辦的那個行銷活動」算：吸引哪些客群、吸多兇、辦多久、疲勞打多少折。
// NPC 商場辦的是同一套活動（同樣的冷卻與疲勞），對外看不出誰是 NPC。
// 效果以信件（`nearby_event`）送達，商場用自己的時鐘套用。

export const NEARBY_EVENT = {
  /** 同站、活動拉力滿格時，該客群客流最多少這麼多（×距離係數） */
  maxCut: 0.05,
  /** 活動讓某客群客流多這麼多（0.6＝+60%，週年慶）就算拉力滿格，依比例換算被吸走的量 */
  fullBoost: 0.6,
  /** 每座 NPC 每個真實小時辦活動的機率（約每 60 小時一次） */
  npcP: 1 / 60,
  /** 距離係數小於此值不送（遠距離不受影響） */
  minCoef: 0.2,
};

/** 不在行銷活動清單裡、但一樣會吸走附近客人的活動（藝人簽售會）；cut＝同站時最多少幾成 */
export const NEARBY_EXTRA: Record<string, { id: string; name: string; icon: string; traffic: Partial<Record<PersonaId | "all", number>>; durationTicks: number; cut: number }> = {
  media_signing: { id: "media_signing", name: "簽售會", icon: "✍️", traffic: { all: 1.6 }, durationTicks: TICKS_PER_DAY, cut: 0.03 },
  media_signing_big: { id: "media_signing_big", name: "大型簽售會", icon: "✍️", traffic: { all: 1.6 }, durationTicks: TICKS_PER_DAY, cut: 0.06 },
};
export const nearbyDef = (id: string) => (Object.hasOwn(PROMO_BY_ID, id) ? PROMO_BY_ID[id] : Object.hasOwn(NEARBY_EXTRA, id) ? NEARBY_EXTRA[id] : undefined);

/** 對手辦這個活動時，某客群的客流倍率（c＝距離係數 0–1；factor＝對方的疲勞打折） */
export function nearbyEventMult(defId: string, persona: PersonaId, c: number, factor = 1): number {
  const def = nearbyDef(defId);
  if (!def) return 1;
  const boost = (def.traffic[persona] ?? def.traffic.all ?? 1) - 1;
  const pull = Math.min(1, Math.max(0, boost / NEARBY_EVENT.fullBoost));
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return 1 - (NEARBY_EXTRA[defId]?.cut ?? NEARBY_EVENT.maxCut) * pull * clamp(factor) * clamp(c);
}

/** 這個活動會吸走哪些客群（拉力 > 0 的） */
export function nearbyEventPersonas(defId: string): PersonaId[] {
  return PERSONA_IDS.filter((p) => nearbyEventMult(defId, p, 1) < 1);
}
