// 旅館科技（12 項，venture-hotel.md B10）：花錢＋等建置天數，一次一項；效果小而明確。
import { vScale } from "../economy";

export interface HotelTech {
  id: string;
  name: string;
  icon: string;
  cost: number;
  days: number;
  desc: string;
}
const t = (id: string, icon: string, name: string, cost: number, days: number, desc: string): HotelTech => ({ id, icon, name, cost: vScale(cost), days, desc });
export const HOTEL_TECH: HotelTech[] = [
  t("pms", "🗂️", "PMS 客房管理系統", 1_200_000, 5, "櫃台與房務需要的人手 −5%"),
  t("rms", "📈", "收益管理系統 RMS", 1_500_000, 7, "需求調價的系統日費減半，也不再誤判"),
  t("selfin", "🏧", "自助入住機", 1_000_000, 5, "櫃台需要的人手再 −20%"),
  t("multi", "🈯", "多言語對應", 700_000, 5, "訪日客滿意度 +5"),
  t("web", "🌐", "官網直客預約", 900_000, 6, "線上旅行社（OTA）抽成 −10%"),
  t("eco", "♻️", "省エネ給湯", 2_000_000, 10, "每房夜水電燃料 −15%"),
  t("iot", "🌡️", "源泉管理 IoT", 1_300_000, 7, "溫泉滿意度 +4"),
  t("barrier", "♿", "無障礙改修", 1_600_000, 10, "銀髮與家族滿意度 +4"),
  t("haccp", "🧼", "HACCP 衛生管理", 800_000, 6, "食材成本 −3%（少報廢）"),
  t("solar", "☀️", "太陽熱給湯", 2_200_000, 10, "每房夜水電燃料再 −10%"),
  t("roomiot", "🛏️", "客室 IoT", 1_400_000, 7, "客房滿意度 +4"),
  t("app", "📱", "會員 App", 900_000, 6, "休閒客訂房需求 +3%"),
];
export const HOTEL_TECH_BY_ID: Record<string, HotelTech> = Object.fromEntries(HOTEL_TECH.map((x) => [x.id, x]));
export const hasHotelTech = (h: { tech?: string[] }, id: string): boolean => !!h.tech?.includes(id);
/** 每房夜水電燃料倍率 */
export const utilTechMult = (h: { tech?: string[] }): number => (hasHotelTech(h, "eco") ? 0.85 : 1) * (hasHotelTech(h, "solar") ? 0.9 : 1);
/** 櫃台／房務的需要人手倍率 */
export const staffTechMult = (h: { tech?: string[] }, role: "front" | "house"): number => (hasHotelTech(h, "pms") ? 0.95 : 1) * (role === "front" && hasHotelTech(h, "selfin") ? 0.8 : 1);
