// 賽馬事業（通用事業框架的規格）。事業只經營設施、受託營運、生產育成與廄舍；不當馬主、不辦賽、不賣馬票。
import type { KeibaSite } from "../keiba/venue";
import type { VentureSpec } from "../ventureKit";
import { keibaDay } from "./keibaRules";

export const keibaSiteOf = (v: { deep?: Record<string, unknown> }): KeibaSite | undefined => (v.deep?.keiba as { site?: KeibaSite } | undefined)?.site;

/** 上限會乘 VENTURE.capMult，先除回去：n＝實際最多幾個 */
const upTo = (n: number) => n / 3;
// 開辦費與資產價格寫原始值，registerSpec 會放大；每日收支在 keibaDay 裡自己用 vScale
const asset = (id: string, name: string, icon: string, unit: string, cost: number, max: number, hint: string) => ({ id, name, icon, unit, cost, refund: 0.3, max: () => upTo(max), hint });

export const KEIBA_SPEC: VentureSpec = {
  kind: "keiba",
  name: "賽馬事業",
  icon: "🏇",
  blurb: "經營看台、美食攤位、停車接駁、廄舍與繁殖牧場。主辦和馬票是政府的事。",
  // 開辦費固定 ¥3 億（×scale 12 × openMult 2.5 × VENTURE_CAPEX.keiba 3）
  cost: 10_000_000 / 3,
  minLevel: 6,
  assets: [
    asset("course", "跑道與場地", "🏟️", "座", 2_500_000, 1, "有跑道才能出租給主辦方開賽；要先選定用地"),
    asset("stand", "一般看台", "🪑", "區", 600_000, 15, "開賽日的入場費與租金"),
    asset("reserved", "指定席", "💺", "區", 900_000, 6, "票價較高、人數較少"),
    asset("vip", "貴賓室", "🥂", "間", 1_600_000, 3, "單價最高"),
    asset("screen", "大螢幕", "📺", "面", 500_000, 3, "每面入場 +4%"),
    asset("ads", "廣告看板", "📣", "面", 60_000, 12, "開賽日的廣告收入"),
    asset("night", "夜間照明", "💡", "套", 500_000, 1, "開賽日收入 +15%"),
    asset("parking", "停車場", "🅿️", "區", 200_000, 12, "收停車費；不夠的話想來的人進不來"),
    asset("shuttle", "接駁車", "🚌", "輛", 60_000, 15, "從車站接人；不收費，只有開賽日出車才花錢"),
    asset("stable", "廄舍", "🐴", "棟", 150_000, 36, "每棟最多寄養 10 匹"),
    asset("hands", "廄務員", "🧑‍🌾", "名", 20_000, 30, "照顧得好，馬主比較願意寄養"),
    asset("slope", "坡道訓練場", "⛰️", "座", 500_000, 1, "寄養意願與自產馬素質提高"),
    asset("pool", "馬用泳池", "🏊", "座", 400_000, 1, "寄養意願與自產馬素質提高"),
    asset("farm", "繁殖母馬", "🐎", "匹", 250_000, 12, "可配種生幼駒；平常替外面的馬主育成"),
  ],
  prices: [
    { id: "admission", label: "一般票價與場地租金", hint: "超過 1.2 倍觀眾明顯減少" },
    { id: "reserved", label: "指定席票價", hint: "超過 1.2 倍觀眾明顯減少" },
    { id: "vip", label: "貴賓室價格", hint: "超過 1.2 倍觀眾明顯減少" },
    { id: "parking", label: "停車費", hint: "超過 1.2 倍停的人減少" },
    { id: "boarding", label: "寄養預託費", hint: "超過 1.2 倍馬主轉到別家" },
  ],
  lines: [
    { id: "facility", name: "賽馬場設施" },
    { id: "breeding", name: "生產育成與廄舍" },
  ],
  metrics: [
    { id: "crowd", label: "入場人數", fmt: "int" },
    { id: "horses", label: "寄養馬匹", fmt: "int" },
  ],
  eventPct: 6,
  events: [
    {
      id: "turf", icon: "🌧️", title: "跑道積水", text: "連日降雨，跑道需要整理。", defaultOption: "wait",
      options: [
        { id: "fix", label: "緊急整備", hint: "花 0.3 天成本，照常開賽", costDays: 0.3 },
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
  activeLines: (v) => [(v.assets.course ?? 0) > 0 ? "facility" : "", (v.assets.stable ?? 0) + (v.assets.farm ?? 0) > 0 ? "breeding" : ""].filter(Boolean),
  day: (v, c) => keibaDay(v, c.day),
  season: (day) => ([4, 5, 10, 11].includes(new Date(day * 86_400_000).getUTCMonth() + 1) ? "大賽季節：觀眾熱度高" : "平常月份"),
  tips: ["開賽日依府縣的全年額度排在平日；沒開賽的日子靠廄舍和牧場，攤位只在開賽日營業。", "自己場地的比賽和轉播是同一場，事業主對賽果沒有任何影響力。"],
};
