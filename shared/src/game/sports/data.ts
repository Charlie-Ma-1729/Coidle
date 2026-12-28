// 職業運動：聯盟、球隊、收購條件與金額。球隊、聯盟、人名全虛構；本據地用真實都道府縣名。
import { ymdOfDay } from "../calendar";
import { vScale } from "../economy";

export type Sport = "baseball" | "soccer";
export const SPORTS: Sport[] = ["baseball", "soccer"];
export const SPORT_NAME: Record<Sport, string> = { baseball: "職業棒球隊", soccer: "職業足球俱樂部" };

/** 級別：棒球 0＝陽海聯盟、1＝蒼濤聯盟；足球 1＝甲級、2＝乙級、3＝丙級、4＝全國聯賽 */
export const BB_LEAGUE_NAME = ["陽海聯盟", "蒼濤聯盟"] as const;
export const SC_TIER_NAME: Record<number, string> = { 1: "甲級聯賽", 2: "乙級聯賽", 3: "丙級聯賽", 4: "全國聯賽" };
export const SC_TIER_SIZE: Record<number, number> = { 1: 20, 2: 20, 3: 20, 4: 16 };

export const yenText = (n: number): string => (n >= 100_000_000 ? `${(n / 100_000_000).toFixed(2)} 億` : n >= 10_000 ? `${Math.round(n / 10_000).toLocaleString("zh-TW")} 萬` : n.toLocaleString("zh-TW"));

export const PREFS_SPORT = [
  "北海道", "宮城縣", "埼玉縣", "千葉縣", "東京都", "神奈川縣", "愛知縣", "大阪府", "兵庫縣", "廣島縣", "福岡縣", "新潟縣",
  "靜岡縣", "京都府", "長野縣", "石川縣", "岡山縣", "香川縣", "愛媛縣", "熊本縣", "鹿兒島縣", "沖繩縣", "岩手縣", "秋田縣",
  "山形縣", "福島縣", "茨城縣", "栃木縣", "群馬縣", "富山縣", "福井縣", "山梨縣", "岐阜縣", "三重縣", "滋賀縣", "奈良縣",
  "和歌山縣", "鳥取縣", "島根縣", "山口縣", "德島縣", "高知縣", "佐賀縣", "長崎縣", "大分縣", "宮崎縣", "青森縣",
] as const;

const BB_NICK = ["海燕", "雷鳥", "蒼龍", "赤鹿", "白鯨", "金獅", "嵐鷹", "鐵犀", "疾風", "星狼", "黑潮", "朝陽"];
const SC_HEAD = ["蒼風", "紅嶺", "碧波", "銀河", "黎明", "翠丘", "雷霆", "白峰", "琥珀", "紫電", "若葉", "潮騷"];
const SC_TAIL = ["FC", "SC", "聯", "競技", "俱樂部", "足球團"];
export const bbClubName = (pref: string, i: number): string => `${pref.replace(/[都府縣]$/, "")}${BB_NICK[i % BB_NICK.length]}`;
export const scClubName = (pref: string, i: number): string => `${pref.replace(/[都府縣]$/, "")}${SC_HEAD[(i * 5) % SC_HEAD.length]}${SC_TAIL[i % SC_TAIL.length]}`;

export const SEI = "佐藤 鈴木 高橋 田中 渡邊 伊藤 山本 中村 小林 加藤 吉田 山田 佐佐木 山口 松本 井上 木村 林 齋藤 清水 山崎 森 池田 橋本 阿部 石川 前田 藤田 小川 後藤 岡田 長谷川 村上 近藤 石井 坂本 遠藤 青木 藤井 西村 福田 太田 三浦 岡本 松田 中川 中野 原田 小野 田村 竹內 金子 和田 中山 石田 上田 森田 柴田 酒井 工藤".split(" ");
export const MEI = "翔太 大輝 蓮 陽翔 悠真 湊 樹 大和 朝陽 蒼 律 颯太 陸 健太 拓海 翼 駿 隼人 直樹 和也 達也 雄大 亮 誠 剛 豪 光 匠 凌 奏 晴 新 岳 航 修 圭 慎 仁 涼 琉生".split(" ");
export const FOREIGN = "羅德里格斯 馬丁尼茲 史密斯 強森 奧利維拉 席爾瓦 克魯茲 米勒 瓊斯 加西亞 科斯塔 佩雷拉 布朗 泰勒 桑切斯 莫拉雷斯 安德森 費南德茲".split(" ");

export const BB_POS = ["投", "捕", "一", "二", "三", "游", "外"] as const;
export const SC_POS = ["門", "衛", "中", "鋒"] as const;

export const STYLES = {
  baseball: { balanced: "均衡", power: "重砲打線", small: "機動短打", pitching: "投手王國" },
  soccer: { balanced: "均衡", attack: "壓迫進攻", counter: "防守反擊", defend: "鐵桶防守" },
} as const;

/** 設施：每級效果在 world.ts 用，價格是升到下一級的費用基準 */
export const FACILITIES = {
  seats: { name: "看台", hint: "容納人數", max: 5, cost: vScale(30_000_000) },
  fanzone: { name: "周邊商店", hint: "每位觀眾多買一點周邊", max: 5, cost: vScale(15_000_000) },
  box: { name: "包廂席", hint: "企業包廂收入（指定管理或自有球場）", max: 3, cost: vScale(30_000_000) },
  pitch: { name: "草皮", hint: "受傷少", max: 3, cost: vScale(8_000_000) },
  roof: { name: "屋頂", hint: "下雨觀眾不跑掉（自有球場）", max: 1, cost: vScale(120_000_000) },
  academy: { name: "青訓學院", hint: "每年出青年選手；升甲級、乙級的執照要件（足球）", max: 5, cost: vScale(25_000_000) },
  screen: { name: "大螢幕與燈光", hint: "觀眾與贊助", max: 3, cost: vScale(12_000_000) },
  training: { name: "練習場與宿舍", hint: "選手成長、受傷少", max: 5, cost: vScale(20_000_000) },
  scout: { name: "球探網", hint: "選秀與外援的素質更好", max: 5, cost: vScale(10_000_000) },
  medical: { name: "防護團隊", hint: "傷病少、老將撐得久", max: 3, cost: vScale(8_000_000) },
} as const;
export type FacilityId = keyof typeof FACILITIES;
/** 設施價倍率（平衡用，見 docs/balance-report.md）；足球的場館規模小，便宜很多 */
export const facilityCost = (sport: Sport, id: FacilityId, level: number): number => Math.round(FACILITIES[id].cost * level * (sport === "soccer" ? 0.15 : 0.45));

export const SPORT_RULE = {
  /** 收購、創立要的商場等級 */
  level: { baseball: 8, soccer: 7 } as Record<Sport, number>,
  /** 棒球收購另外要集團至少有幾個其他事業 */
  otherVentures: 3,
  /** 棒球球團只在休賽期交易（月） */
  bbWindow: [11, 12, 1] as number[],
  /** 收購價基準（依戰力 ×0.8～1.3）、創立足球俱樂部的加盟與籌備費 */
  bbPrice: vScale(400_000_000),
  scFound: vScale(40_000_000),
  /** 足球升級要的看台等級（俱樂部執照的球場容量） */
  license: { 1: 3, 2: 2, 3: 1, 4: 0 } as Record<number, number>,
  /** 名單上限 */
  rosterMax: { baseball: 70, soccer: 35 } as Record<Sport, number>,
  rosterMin: { baseball: 25, soccer: 20 } as Record<Sport, number>,
  /** 外籍上場上限 */
  foreignMax: { baseball: 5, soccer: 5 } as Record<Sport, number>,
} as const;

/**
 * 一場比賽的開打與結束（遊戲時間的幾點）；所有人同步看到同一刻。
 * 照現實的排法：棒球平日夜場、週末有午場；足球週末分幾個時段開球、平日晚上。
 */
export function airHours(sport: Sport, day: number, home: number): [start: number, end: number] {
  const { dow } = ymdOfDay(day);
  const slots = dow === 0 || dow === 6 ? (sport === "baseball" ? [13, 14, 18] : [13, 15, 17, 19]) : [sport === "baseball" ? 18 : 19];
  // 每週輪換，同一隊不會老是同一時段
  const start = slots[(home + Math.floor(day / 7)) % slots.length]!;
  return [start, start + (sport === "baseball" ? 3.5 : 2)];
}
