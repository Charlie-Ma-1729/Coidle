// 球團的進階經營：監督、球場所有權與冠名、場內攤商、年薪下限、FA 年資。純函式。
import { vScale } from "../economy";
import { stallDay, type KeibaShop } from "../deep/keibaRules";
import { MEI, SEI, STYLES, type Sport } from "./data";
import { mix, rng, salaryOf, type Player } from "./players";
import type { Club } from "./world";

export interface Manager {
  id: number;
  name: string;
  sport: Sport;
  style: string;
  /** 35–85 */
  skill: number;
  salary: number;
}
export function genManager(sport: Sport, id: number, seed: number): Manager {
  const r = rng(mix(seed, id, 41));
  const skill = 35 + Math.floor(r() * 51);
  const styles = Object.keys(STYLES[sport]);
  return { id, sport, name: `${SEI[Math.floor(r() * SEI.length)]} ${MEI[Math.floor(r() * MEI.length)]}`, style: styles[Math.floor(r() * styles.length)]!, skill, salary: Math.round(vScale(2_000_000) * Math.pow(1.045, skill - 50)) };
}
/** 監督給球隊的實力加成：能力＋方針合拍 */
export const managerBoost = (c: Pick<Club, "manager" | "style">): number => (c.manager ? (c.manager.skill - 50) / 10 + (c.manager.style === c.style ? 1.5 : 0) : 0);

export type Stadium = "public" | "designated" | "own";
export const STADIUM_NAME: Record<Stadium, string> = { public: "租用公營球場", designated: "指定管理者", own: "自有球場" };
/** 足球各級別的場館金額相對棒球的比例 */
const size = (c: Pick<Club, "sport" | "tier">): number => (c.sport === "baseball" ? 1 : [0, 0.25, 0.12, 0.06, 0.02][c.tier]!);
export const rentPerGame = (c: Pick<Club, "sport" | "tier" | "stadium">): number => ((c.stadium ?? "public") === "public" ? Math.round(vScale(600_000) * size(c)) : 0);
export const designatedPerDay = (c: Pick<Club, "sport" | "tier" | "stadium">): number => (c.stadium === "designated" ? Math.round((vScale(20_000_000) * size(c)) / 365) : 0);
export const stadiumCost = (sport: Sport, to: Stadium): number => Math.round((to === "own" ? vScale(1_000_000_000) : to === "designated" ? vScale(30_000_000) : 0) * (sport === "baseball" ? 1 : 0.2));
/** 門票收入倍率：自己管的球場可以做更多花樣 */
export const stadiumBonus = (s?: Stadium): number => (s === "own" ? 1.12 : s === "designated" ? 1.05 : 1);

/** 冠名權一年的行情 */
export const namingAnnual = (c: Pick<Club, "sport" | "tier" | "fame">): number => Math.round(vScale(40_000_000) * size({ sport: c.sport, tier: c.tier }) * (c.fame / 50));
export const SPONSOR_NAMES = ["曙光飲料", "北辰電機", "藍海保險", "青葉住宅", "星河通信", "鶴見製藥", "雷門物流", "千歲食品"];

/** 場內攤商：照賽馬美食層的算法，回傳這場的收入並記下各攤結果 */
export function stallIncome(shops: KeibaShop[], crowd: number): number {
  const results = shops.map((x) => stallDay(x, shops, crowd));
  shops.forEach((x, i) => (x.last = results[i]!));
  return results.reduce((n, r) => n + r.revenue, 0);
}

/** 足球各級的最低年薪（J1 約 480 萬、J2 360 萬、J3 240 萬） */
export const minSalary = (sport: Sport, tier: number): number => (sport === "soccer" ? vScale([0, 400_000, 300_000, 200_000, 0][tier]!) : 0);
export const salaryFor = (c: Pick<Club, "sport" | "tier"> & Partial<Pick<Club, "owner" | "fame" | "titles">>, ovr: number): number => Math.round(Math.max(minSalary(c.sport, c.tier), salaryOf(c.sport, ovr) * (c.sport === "soccer" ? SC_PAY[c.tier]! : 1)) * salaryPremium(c));
/** 足球級別越高，同樣實力的行情越貴 */
const SC_PAY = [0, 1.8, 1.4, 1.1, 1];
/** 強隊很貴：人氣高、拿過冠軍的玩家球隊，選手開價跟著漲（最多 ×2） */
export const salaryPremium = (c: Partial<Pick<Club, "owner" | "fame" | "titles">>): number => (c.owner ? 1 + Math.max(0, (c.fame ?? 0) - 40) / 90 + Math.min(0.3, (c.titles?.length ?? 0) * 0.08) : 1);
/** 新人首年基本報酬上限（約 1,200 萬） */
export const ROOKIE_CAP = vScale(1_000_000);
/** 國內 FA：高中出身 8 年、大學社會人出身 7 年；海外 9 年 */
export const faYears = (p: Pick<Player, "col">): number => (p.col ? 7 : 8);
export const FA_OVERSEAS = 9;
