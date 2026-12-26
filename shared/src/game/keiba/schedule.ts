// 主辦方賽程（docs/horse-racing.md 第三節）。時間用伺服器時間；一場一場的發走時刻用「遊戲日內第幾分鐘」表示。
import { calendarDay } from "../calendar";
import { isHostDay } from "./venue";
import { rnd01, strHash, type Surface } from "./race";

export interface Venue {
  id: string;
  name: string;
  pref: string;
  kind: "central" | "local";
  /** 一圈長度（公尺） */
  lap: number;
  straight: number;
  turn: "right" | "left";
  night?: boolean;
  /** 玩家競馬事業經營的場：年間開催天數 */
  hostDays?: number;
}

export const SYSTEM_VENUES: Venue[] = [
  { id: "tamano", name: "多摩野競馬場", pref: "東京都", kind: "central", lap: 2100, straight: 525, turn: "left" },
  { id: "rokko", name: "六甲原競馬場", pref: "兵庫県", kind: "central", lap: 1800, straight: 425, turn: "right" },
  { id: "kitano", name: "北野原競馬場", pref: "北海道", kind: "central", lap: 1650, straight: 265, turn: "right" },
  { id: "owari", name: "尾張野競馬場", pref: "愛知県", kind: "central", lap: 1700, straight: 410, turn: "left" },
  { id: "ishikari", name: "石狩浜競馬場", pref: "北海道", kind: "local", lap: 1600, straight: 330, turn: "right", night: true },
  { id: "minato", name: "港川競馬場", pref: "神奈川県", kind: "local", lap: 1200, straight: 300, turn: "left", night: true },
  { id: "hama", name: "浪花埠頭競馬場", pref: "兵庫県", kind: "local", lap: 1100, straight: 230, turn: "right" },
  { id: "nanbu", name: "南部高原競馬場", pref: "岩手県", kind: "local", lap: 1600, straight: 300, turn: "left" },
];

export interface RaceMeta {
  id: string;
  day: number;
  venue: Venue;
  no: number;
  name: string;
  grade: string;
  distance: number;
  surface: Surface;
  /** 0 良、1 稍重、2 重、3 不良 */
  going: number;
  runners: number;
  /** 發走：遊戲日 00:00 起算的遊戲分鐘 */
  minute: number;
}

export const GOING_LABEL = ["良", "稍重", "重", "不良"] as const;
export const RACE_GAP_MINUTES = 90;

const STAKES = ["若駒ステークス", "梅見特別", "桜川記念", "青葉賞", "皐月野大賞典", "紫陽花ステークス", "夏空記念", "港まつり杯", "紅葉特別", "菊野大賞典", "霜月記念", "歳末グランプリ"];

function monthOf(day: number): number {
  return new Date(day * 86_400_000).getUTCMonth() + 1;
}

/** 某一天開催的場（週末與假日中央兩場；平日地方兩場） */
export function venuesOn(day: number, extra: Venue[] = []): Venue[] {
  const dow = (day + 4) % 7;
  const central = SYSTEM_VENUES.filter((v) => v.kind === "central");
  if (dow === 0 || dow === 6 || calendarDay(day).holiday) {
    const week = Math.floor(day / 7);
    // 平日假日中央照辦，輪到開催的玩家場也照辦
    return [central[week % central.length]!, central[(week + 2) % central.length]!, ...extra.filter((v) => isHostDay(v.hostDays ?? 0, day))];
  }
  const local = SYSTEM_VENUES.filter((v) => v.kind === "local");
  // 玩家的場照自己的開催日加開
  return [local[day % local.length]!, local[(day + 3) % local.length]!, ...extra.filter((v) => isHostDay(v.hostDays ?? 0, day))];
}

export function racesOn(day: number, extra: Venue[] = []): RaceMeta[] {
  const month = monthOf(day);
  return venuesOn(day, extra).flatMap((venue, vi) => {
    const count = venue.kind === "central" ? 6 : 4;
    const start = venue.night ? 17 * 60 : 10 * 60;
    const weather = rnd01(strHash(`${day}:${venue.pref}`), 1);
    const going = weather > 0.93 ? 3 : weather > 0.85 ? 2 : weather > 0.72 ? 1 : 0;
    return Array.from({ length: count }, (_, i) => {
      const id = `${day}-${venue.id}-${i + 1}`;
      const h = strHash(id);
      const main = i === count - 1;
      const surface: Surface = venue.kind === "local" ? "dirt" : rnd01(h, 2) < 0.6 ? "turf" : "dirt";
      const options = venue.kind === "local" ? [1200, 1400, 1600] : [1200, 1400, 1600, 1800, 2000];
      const grade = !main ? (i === 0 ? ((day + vi) % 4 === 0 ? "新馬" : "未勝利") : i === 1 ? "未勝利" : "条件戦") : venue.kind === "local" ? "重賞" : month % 4 === 0 ? "G1" : month % 2 === 0 ? "G2" : "G3";
      return {
        id, day, venue, no: i + 1, grade, surface, going,
        name: main ? STAKES[month - 1]! : grade === "新馬" ? "メイクデビュー" : grade === "未勝利" ? "未勝利戦" : `${["3歳以上", "1勝クラス", "2勝クラス", "3勝クラス"][h % 4]}`,
        distance: options[(h >>> 4) % options.length]!,
        runners: 8 + ((h >>> 9) % 5),
        // 同時開催的場錯開 30 遊戲分鐘（5 真實分鐘）
        minute: start + i * RACE_GAP_MINUTES + vi * 30,
      } satisfies RaceMeta;
    });
  });
}

export function raceById(id: string, extra: Venue[] = []): RaceMeta | null {
  const day = Number(id.split("-")[0]);
  return Number.isInteger(day) ? (racesOn(day, extra).find((r) => r.id === id) ?? null) : null;
}
