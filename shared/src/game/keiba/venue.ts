// 玩家賽馬場：府縣上限、全年賽日、哪一天開賽（docs/horse-racing.md 第二、三節）。
export const PREFS = "北海道 青森県 岩手県 宮城県 秋田県 山形県 福島県 茨城県 栃木県 群馬県 埼玉県 千葉県 東京都 神奈川県 新潟県 富山県 石川県 福井県 山梨県 長野県 岐阜県 静岡県 愛知県 三重県 滋賀県 京都府 大阪府 兵庫県 奈良県 和歌山県 鳥取県 島根県 岡山県 広島県 山口県 徳島県 香川県 愛媛県 高知県 福岡県 佐賀県 長崎県 熊本県 大分県 宮崎県 鹿児島県 沖縄県".split(" ");

const QUOTA: Record<string, number> = { 北海道: 258, 兵庫県: 174, 愛知県: 168, 岩手県: 126, 東京都: 126, 石川県: 126, 岐阜県: 126, 佐賀県: 126, 高知県: 114, 神奈川県: 90, 埼玉県: 78, 千葉県: 78 };
/** 該府縣一年最多幾天（現實低於 63 的一律 63） */
export const prefQuota = (pref: string): number => QUOTA[pref] ?? 63;
/** 地方賽馬場數上限（賽馬法施行令第 19 條） */
export const prefVenueCap = (pref: string): number => (pref === "北海道" ? 6 : 2);

export interface KeibaSite {
  pref: string;
  name: string;
  turn: "left" | "right";
  /** 一年開賽幾天（和同府縣的另一座共用額度） */
  days: number;
}

/** 平日依全年日數平均分配；週末是中央的日子 */
export function isHostDay(days: number, day: number): boolean {
  const mon = (day + 3) % 7;
  if (mon > 4) return false;
  const w = Math.floor((day + 3) / 7) * 5 + mon;
  return Math.floor((w * days) / 261) !== Math.floor(((w - 1) * days) / 261);
}

const REAL_NAMES = ["東京", "中山", "阪神", "京都", "中京", "小倉", "新潟", "福島", "札幌", "函館", "大井", "川崎", "船橋", "浦和", "門別", "盛岡", "水沢", "金沢", "笠松", "名古屋", "園田", "姫路", "高知", "佐賀", "帯広"];
export function venueNameError(name: string): string | null {
  if (name.length < 2 || name.length > 12) return "場名請取 2–12 個字";
  if (!/^[\p{L}\p{N}・ー\s]+$/u.test(name)) return "場名不能有符號";
  if (REAL_NAMES.some((n) => name === n || name.replace(/(競|賽)馬場$/, "") === n) || /JRA|NAR|中央(競|賽)馬/i.test(name)) return "不能用現實的賽馬場或團體名稱";
  return null;
}
