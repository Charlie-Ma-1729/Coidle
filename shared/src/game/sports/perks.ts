// 職業球隊帶給集團的好處：隨球隊人氣成長，球隊本身不賺錢也值得養。純函式。
import type { Sport } from "./data";

export interface ClubPerk {
  until: number;
  /** 0～1：人氣 × 級別 */
  power: number;
  name: string;
  /** 累計替集團其他事業多賺的錢 */
  gain?: number;
}
export type ClubPerks = Partial<Record<Sport, ClubPerk>>;

/** 吃得到球隊名氣的事業 */
export const PERK_KINDS = ["rail", "hotel", "food", "ads", "pharma", "tech"];
export const PERK = { mall: 0.06, mallCap: 0.09, venture: 0.05, ventureCap: 0.08, card: 0.02, talentPop: 0.15, talentCap: 70 } as const;

export const perkPower = (sport: Sport, tier: number, fame: number): number => Math.round((Math.max(0, Math.min(100, fame)) / 100) * (sport === "baseball" ? 1 : [0, 1, 0.85, 0.7, 0.55][tier]!) * 100) / 100;

const live = (p: ClubPerks | undefined, day: number): ClubPerk[] => Object.values(p ?? {}).filter((x): x is ClubPerk => !!x && x.until >= day);
/** 目前生效的合計人氣力道（兩支球隊相加） */
export const perkTotal = (p: ClubPerks | undefined, day: number): number => live(p, day).reduce((n, x) => n + x.power, 0);
export const perkMall = (p: ClubPerks | undefined, day: number, card: boolean): number => {
  const t = perkTotal(p, day);
  return Math.min(PERK.mallCap, PERK.mall * t + (card && t > 0 ? PERK.card / 2 : 0));
};
export const perkVenture = (p: ClubPerks | undefined, day: number, kind: string, card: boolean): number => {
  const t = perkTotal(p, day);
  if (!t || !PERK_KINDS.includes(kind)) return 0;
  return Math.min(PERK.ventureCap, PERK.venture * t + (card && (kind === "food" || kind === "pharma") ? PERK.card : 0));
};
