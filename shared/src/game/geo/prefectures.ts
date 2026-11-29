/**
 * 日本 47 都道府縣、八大地方、電力管內分區（純資料）。
 * id 沿用 world/entities.ts 的風格（osaka、hyogo、kyoto、nara、wakayama…）並擴充到全日本。
 * 縣廳所在地是真實經緯度；沖繩的座標是真實位置（畫面插圖的平移在 project.ts 處理）。
 */

export const PREF_IDS = [
  "hokkaido", "aomori", "iwate", "miyagi", "akita", "yamagata", "fukushima",
  "ibaraki", "tochigi", "gunma", "saitama", "chiba", "tokyo", "kanagawa",
  "niigata", "toyama", "ishikawa", "fukui", "yamanashi", "nagano", "gifu", "shizuoka", "aichi",
  "mie", "shiga", "kyoto", "osaka", "hyogo", "nara", "wakayama",
  "tottori", "shimane", "okayama", "hiroshima", "yamaguchi",
  "tokushima", "kagawa", "ehime", "kochi",
  "fukuoka", "saga", "nagasaki", "kumamoto", "oita", "miyazaki", "kagoshima", "okinawa",
] as const;
export type PrefId = (typeof PREF_IDS)[number];

export const REGION_IDS = ["hokkaido", "tohoku", "kanto", "chubu", "kinki", "chugoku", "shikoku", "kyushu"] as const;
export type RegionId = (typeof REGION_IDS)[number];

export const POWER_AREA_IDS = ["hokkaido", "tohoku", "tokyo", "chubu", "hokuriku", "kansai", "chugoku", "shikoku", "kyushu", "okinawa"] as const;
export type PowerAreaId = (typeof POWER_AREA_IDS)[number];

/** 區塊的分組方式：縣／八大地方／電力管內 */
export type GeoGroup = "prefecture" | "region" | "power";

export interface GeoPrefecture {
  id: PrefId;
  /** JIS X 0401 都道府縣碼（1–47） */
  code: number;
  /** 繁中全名（大阪府、兵庫縣…） */
  zh: string;
  /** 繁中短名（大阪、兵庫…，地圖標籤用） */
  short: string;
  ja: string;
  region: RegionId;
  power: PowerAreaId;
  /** 縣廳所在地（真實經緯度） */
  lon: number;
  lat: number;
}

// [id, 碼, 繁中全名, 短名, 日文, 地方, 電力管內, 經度, 緯度]
type Row = [PrefId, number, string, string, string, RegionId, PowerAreaId, number, number];
const ROWS: Row[] = [
  ["hokkaido", 1, "北海道", "北海道", "北海道", "hokkaido", "hokkaido", 141.347, 43.064],
  ["aomori", 2, "青森縣", "青森", "青森県", "tohoku", "tohoku", 140.74, 40.822],
  ["iwate", 3, "岩手縣", "岩手", "岩手県", "tohoku", "tohoku", 141.153, 39.704],
  ["miyagi", 4, "宮城縣", "宮城", "宮城県", "tohoku", "tohoku", 140.872, 38.269],
  ["akita", 5, "秋田縣", "秋田", "秋田県", "tohoku", "tohoku", 140.102, 39.719],
  ["yamagata", 6, "山形縣", "山形", "山形県", "tohoku", "tohoku", 140.364, 38.24],
  ["fukushima", 7, "福島縣", "福島", "福島県", "tohoku", "tohoku", 140.468, 37.75],
  ["ibaraki", 8, "茨城縣", "茨城", "茨城県", "kanto", "tokyo", 140.447, 36.342],
  ["tochigi", 9, "栃木縣", "栃木", "栃木県", "kanto", "tokyo", 139.884, 36.566],
  ["gunma", 10, "群馬縣", "群馬", "群馬県", "kanto", "tokyo", 139.061, 36.391],
  ["saitama", 11, "埼玉縣", "埼玉", "埼玉県", "kanto", "tokyo", 139.649, 35.857],
  ["chiba", 12, "千葉縣", "千葉", "千葉県", "kanto", "tokyo", 140.123, 35.605],
  ["tokyo", 13, "東京都", "東京", "東京都", "kanto", "tokyo", 139.692, 35.69],
  ["kanagawa", 14, "神奈川縣", "神奈川", "神奈川県", "kanto", "tokyo", 139.638, 35.448],
  ["niigata", 15, "新潟縣", "新潟", "新潟県", "chubu", "tohoku", 139.024, 37.902],
  ["toyama", 16, "富山縣", "富山", "富山県", "chubu", "hokuriku", 137.211, 36.695],
  ["ishikawa", 17, "石川縣", "石川", "石川県", "chubu", "hokuriku", 136.626, 36.595],
  ["fukui", 18, "福井縣", "福井", "福井県", "chubu", "hokuriku", 136.222, 36.065],
  ["yamanashi", 19, "山梨縣", "山梨", "山梨県", "chubu", "tokyo", 138.568, 35.664],
  ["nagano", 20, "長野縣", "長野", "長野県", "chubu", "chubu", 138.181, 36.651],
  ["gifu", 21, "岐阜縣", "岐阜", "岐阜県", "chubu", "chubu", 136.722, 35.391],
  ["shizuoka", 22, "靜岡縣", "靜岡", "静岡県", "chubu", "tokyo", 138.383, 34.977],
  ["aichi", 23, "愛知縣", "愛知", "愛知県", "chubu", "chubu", 136.907, 35.18],
  ["mie", 24, "三重縣", "三重", "三重県", "kinki", "chubu", 136.509, 34.73],
  ["shiga", 25, "滋賀縣", "滋賀", "滋賀県", "kinki", "kansai", 135.869, 35.004],
  ["kyoto", 26, "京都府", "京都", "京都府", "kinki", "kansai", 135.756, 35.021],
  ["osaka", 27, "大阪府", "大阪", "大阪府", "kinki", "kansai", 135.52, 34.686],
  ["hyogo", 28, "兵庫縣", "兵庫", "兵庫県", "kinki", "kansai", 135.183, 34.691],
  ["nara", 29, "奈良縣", "奈良", "奈良県", "kinki", "kansai", 135.833, 34.685],
  ["wakayama", 30, "和歌山縣", "和歌山", "和歌山県", "kinki", "kansai", 135.168, 34.226],
  ["tottori", 31, "鳥取縣", "鳥取", "鳥取県", "chugoku", "chugoku", 134.238, 35.504],
  ["shimane", 32, "島根縣", "島根", "島根県", "chugoku", "chugoku", 133.051, 35.472],
  ["okayama", 33, "岡山縣", "岡山", "岡山県", "chugoku", "chugoku", 133.935, 34.662],
  ["hiroshima", 34, "廣島縣", "廣島", "広島県", "chugoku", "chugoku", 132.46, 34.396],
  ["yamaguchi", 35, "山口縣", "山口", "山口県", "chugoku", "chugoku", 131.471, 34.186],
  ["tokushima", 36, "德島縣", "德島", "徳島県", "shikoku", "shikoku", 134.559, 34.066],
  ["kagawa", 37, "香川縣", "香川", "香川県", "shikoku", "shikoku", 134.043, 34.34],
  ["ehime", 38, "愛媛縣", "愛媛", "愛媛県", "shikoku", "shikoku", 132.766, 33.842],
  ["kochi", 39, "高知縣", "高知", "高知県", "shikoku", "shikoku", 133.531, 33.56],
  ["fukuoka", 40, "福岡縣", "福岡", "福岡県", "kyushu", "kyushu", 130.402, 33.606],
  ["saga", 41, "佐賀縣", "佐賀", "佐賀県", "kyushu", "kyushu", 130.299, 33.249],
  ["nagasaki", 42, "長崎縣", "長崎", "長崎県", "kyushu", "kyushu", 129.874, 32.745],
  ["kumamoto", 43, "熊本縣", "熊本", "熊本県", "kyushu", "kyushu", 130.742, 32.79],
  ["oita", 44, "大分縣", "大分", "大分県", "kyushu", "kyushu", 131.613, 33.238],
  ["miyazaki", 45, "宮崎縣", "宮崎", "宮崎県", "kyushu", "kyushu", 131.424, 31.911],
  ["kagoshima", 46, "鹿兒島縣", "鹿兒島", "鹿児島県", "kyushu", "kyushu", 130.5, 31.58],
  ["okinawa", 47, "沖繩縣", "沖繩", "沖縄県", "kyushu", "okinawa", 127.681, 26.212],
];

export const GEO_PREFECTURES: readonly GeoPrefecture[] = ROWS.map(([id, code, zh, short, ja, region, power, lon, lat]) => ({ id, code, zh, short, ja, region, power, lon, lat }));
export const GEO_PREF_BY_ID: Readonly<Record<PrefId, GeoPrefecture>> = Object.fromEntries(GEO_PREFECTURES.map((p) => [p.id, p])) as Record<PrefId, GeoPrefecture>;
export const isPrefId = (s: string | undefined): s is PrefId => !!s && s in GEO_PREF_BY_ID;

export interface GeoRegionInfo {
  id: string;
  zh: string;
  ja: string;
  /** 縣的 id 清單 */
  prefs: PrefId[];
}
export interface GeoPowerArea extends GeoRegionInfo {
  /** 商用頻率（Hz）：東日本 50、西日本 60（靜岡、長野、新潟的實際分界在縣內，這裡簡化到縣） */
  hz: 50 | 60;
  utility: string;
}

const prefsBy = (key: "region" | "power", id: string): PrefId[] => GEO_PREFECTURES.filter((p) => p[key] === id).map((p) => p.id);

const REGION_TEXT: Record<RegionId, [string, string]> = {
  hokkaido: ["北海道", "北海道"],
  tohoku: ["東北", "東北"],
  kanto: ["關東", "関東"],
  chubu: ["中部", "中部"],
  kinki: ["近畿", "近畿"],
  chugoku: ["中國", "中国"],
  shikoku: ["四國", "四国"],
  kyushu: ["九州沖繩", "九州・沖縄"],
};
export const GEO_REGIONS: readonly GeoRegionInfo[] = REGION_IDS.map((id) => ({ id, zh: REGION_TEXT[id][0], ja: REGION_TEXT[id][1], prefs: prefsBy("region", id) }));

const POWER_TEXT: Record<PowerAreaId, [string, string, 50 | 60]> = {
  hokkaido: ["北海道電力管內", "北海道電力", 50],
  tohoku: ["東北電力管內（含新潟）", "東北電力", 50],
  tokyo: ["東京電力管內", "東京電力", 50],
  chubu: ["中部電力管內", "中部電力", 60],
  hokuriku: ["北陸電力管內", "北陸電力", 60],
  kansai: ["關西電力管內", "関西電力", 60],
  chugoku: ["中國電力管內", "中国電力", 60],
  shikoku: ["四國電力管內", "四国電力", 60],
  kyushu: ["九州電力管內", "九州電力", 60],
  okinawa: ["沖繩電力管內", "沖縄電力", 60],
};
export const GEO_POWER_AREAS: readonly GeoPowerArea[] = POWER_AREA_IDS.map((id) => ({ id, zh: POWER_TEXT[id][0], ja: POWER_TEXT[id][1], hz: POWER_TEXT[id][2], utility: POWER_TEXT[id][1], prefs: prefsBy("power", id) }));

export const GEO_REGION_BY_ID: Readonly<Record<string, GeoRegionInfo>> = Object.fromEntries(GEO_REGIONS.map((r) => [r.id, r]));
export const GEO_POWER_BY_ID: Readonly<Record<string, GeoPowerArea>> = Object.fromEntries(GEO_POWER_AREAS.map((r) => [r.id, r]));

/** 把縣歸到某種分組的 id */
export function groupIdOf(group: GeoGroup, pref: PrefId): string {
  const p = GEO_PREF_BY_ID[pref];
  return group === "prefecture" ? p.id : group === "region" ? p.region : p.power;
}
/** 某分組底下有哪些縣 */
export function prefsInGroup(group: GeoGroup, id: string): PrefId[] {
  if (group === "prefecture") return isPrefId(id) ? [id] : [];
  return (group === "region" ? GEO_REGION_BY_ID[id] : GEO_POWER_BY_ID[id])?.prefs ?? [];
}
export function groupName(group: GeoGroup, id: string): string {
  if (group === "prefecture") return GEO_PREF_BY_ID[id as PrefId]?.zh ?? id;
  return (group === "region" ? GEO_REGION_BY_ID[id] : GEO_POWER_BY_ID[id])?.zh ?? id;
}
export function groupIds(group: GeoGroup): string[] {
  return group === "prefecture" ? [...PREF_IDS] : group === "region" ? [...REGION_IDS] : [...POWER_AREA_IDS];
}

/** 近畿七縣（官方「近畿」含三重、滋賀；遊戲內 KANSAI_PREFECTURES 只有五縣，是它的子集） */
export const KINKI_PREFECTURES: readonly PrefId[] = prefsBy("region", "kinki");

/** 50Hz／60Hz 分界的示意折線（糸魚川–靜岡構造線一帶，[經度, 緯度]；手繪近似） */
export const FREQ_BORDER: readonly (readonly [number, number])[] = [
  [137.86, 37.06], [137.98, 36.62], [138.05, 36.2], [138.3, 35.75], [138.45, 35.45], [138.47, 35.1], [138.5, 34.62],
];
