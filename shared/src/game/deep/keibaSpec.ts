// 競馬事業（通用事業框架的規格）。事業只經營設施、受託營運、生產育成與廄舍；不當馬主、不辦賽、不賣馬券。
import { vScale } from "../economy";
import { isHostDay, type KeibaSite } from "../keiba/venue";
import type { GState, GDay, VentureSpec } from "../ventureKit";

export const keibaSiteOf = (v: { deep?: Record<string, unknown> }): KeibaSite | undefined => (v.deep?.keiba as { site?: KeibaSite } | undefined)?.site;

/** 只能蓋一套（上限會乘 VENTURE.capMult，先除回去） */
const ONE = 1 / 3;
// 開辦費與資產價格寫原始值，registerSpec 會放大；每日收支在 day 裡自己用 vScale
const have = (v: GState, id: string): number => v.assets[id] ?? 0;
const asset = (id: string, name: string, icon: string, unit: string, cost: number, max: number, hint: string) => ({ id, name, icon, unit, cost, refund: 0.3, max: () => max, hint });

/** 開催日多的府縣，每場分到的觀眾比較少：超過 78 日的部分遞減，免得年間額度高的府縣回收快太多 */
const crowding = (days: number): number => Math.min(1, (78 / days) ** 0.75);

const IDLE_COST = 0.4;
const RACE_DAY_COST = 2.6;

export const KEIBA_SPEC: VentureSpec = {
  kind: "keiba",
  name: "競馬事業",
  icon: "🏇",
  blurb: "經營競馬場設施、受託營運、生產育成與廄舍。主辦和馬券是政府的事。",
  cost: 1_500_000,
  minLevel: 6,
  assets: [
    asset("course", "跑道與場地", "🏟️", "座", 2_500_000, ONE, "有跑道才能出租給主辦方開催；要先選定用地"),
    asset("stand", "看台與大螢幕", "🪑", "區", 600_000, 5, "開催日的入場費與租金"),
    asset("night", "夜間照明", "💡", "套", 500_000, ONE, "開催日收入 +15%"),
    asset("food", "場內餐飲與停車場", "🍱", "處", 250_000, 6, "開催日的附帶收入"),
    asset("offtrack", "場外發售所", "🎫", "處", 350_000, 8, "每天受託發售他場馬券的委託費"),
    asset("stable", "廄舍", "🐴", "棟", 150_000, 12, "NPC 馬主寄養的預託費；馬多比賽熱鬧"),
    asset("farm", "繁殖母馬", "🌾", "匹", 120_000, 20, "幼駒拍賣與育成費"),
  ],
  prices: [{ id: "admission", label: "入場費與場地租金", hint: "調高收入變多，但超過 1.2 倍觀眾明顯減少" }],
  lines: [
    { id: "facility", name: "競馬場設施" },
    { id: "breeding", name: "生產育成與廄舍" },
  ],
  metrics: [
    { id: "raceDay", label: "今天開催", fmt: "int" },
    { id: "crowd", label: "入場人數", fmt: "int" },
    { id: "horses", label: "寄養馬匹", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "turf", icon: "🌧️", title: "跑道積水", text: "連日降雨，跑道需要整理。", defaultOption: "wait",
      options: [
        { id: "fix", label: "緊急整備", hint: "花 0.3 天成本，照常開催", costDays: 0.3 },
        { id: "wait", label: "等天氣放晴", hint: "不花錢，60% 機率接下來 3 天營收 85 折", costDays: 0, risk: { p: 0.6, effect: "slump", value: 0.85, days: 3 } },
      ],
    },
    {
      id: "star", icon: "🌟", title: "寄養馬成了人氣馬", text: "記者想採訪廄舍。", defaultOption: "no",
      options: [
        { id: "open", label: "開放採訪與參觀", hint: "花 0.2 天成本，80% 機率接下來 5 天營收 +15%", costDays: 0.2, risk: { p: 0.8, effect: "boost", value: 1.15, days: 5 } },
        { id: "no", label: "婉拒", hint: "不花錢，不變", costDays: 0 },
      ],
    },
  ],
  activeLines: (v) => [have(v, "course") + have(v, "offtrack") > 0 ? "facility" : "", have(v, "stable") + have(v, "farm") > 0 ? "breeding" : ""].filter(Boolean),
  day: (v, c): GDay => {
    const site = keibaSiteOf(v);
    const host = !!site && have(v, "course") > 0 && isHostDay(site.days, c.day);
    const price = Math.min(1.5, Math.max(0.7, v.prices.admission ?? 1));
    const demand = price > 1.2 ? Math.max(0.3, 1 - (price - 1.2) * 3) : 1.1 - (price - 1) * 0.5;
    const draw = (1 + Math.min(0.5, have(v, "stable") * 0.04)) * (have(v, "night") ? 1.15 : 1);
    const raceDay = host ? (vScale(20_000) * have(v, "stand") + vScale(6_000) * have(v, "food") + vScale(180_000)) * draw * price * demand * crowding(site!.days) : 0;
    const daily = vScale(3_500) * have(v, "offtrack") + vScale(1_600) * have(v, "stable") + vScale(1_200) * have(v, "farm");
    // 場地相關：平常只付基本維護，開催日另付人事、警備、清潔與電費；開催日越多成本越高
    const venue = vScale(2_500) * have(v, "course") + vScale(1_200) * have(v, "stand") + vScale(800) * have(v, "food") + vScale(500) * have(v, "night");
    const cost = venue * (host ? IDLE_COST + RACE_DAY_COST : IDLE_COST) + vScale(800) * have(v, "stable") + vScale(700) * have(v, "offtrack") + vScale(500) * have(v, "farm");
    const crowd = host ? Math.round((1500 + 2500 * have(v, "stand")) * draw * demand) : 0;
    return { day: c.day, revenue: Math.round(raceDay + daily), cost: Math.round(cost), m: { raceDay: host ? 1 : 0, crowd, horses: have(v, "stable") * 10 } };
  },
  season: (day) => ([4, 5, 10, 11].includes(new Date(day * 86_400_000).getUTCMonth() + 1) ? "大賽季節：觀眾熱度高" : "平常月份"),
  tips: ["開催日依府縣的年間額度排在平日；沒開催的日子靠場外發售、廄舍與牧場。", "自己場地的比賽和轉播是同一場，事業主對賽果沒有任何影響力。"],
};
