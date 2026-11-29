// 飯店「收益」分頁的 14 天預約日曆：純函式（可測），畫面在 HotelScene.tsx。
import { calendarDay } from "@coidle/shared";
import { ROOM_IDS, ROOM_TYPES, type HotelDeep, type RoomId } from "../../../../shared/src/game/deep/hotelData";
import { bookedByDay, ratePrice, refPrice } from "../../../../shared/src/game/deep/hotelRules";

export type Advice = "cheap" | "ok" | "pricey";

export interface CalCell {
  room: RoomId;
  cap: number;
  booked: number;
  /** 已訂比例（0–1，可超過 1＝超賣） */
  share: number;
  price: number;
  ref: number;
  /** 價格相對參考價 */
  ratio: number;
  /** cheap：可以漲；ok：合理；pricey：太貴客人會跑 */
  advice: Advice;
}

export interface CalDay {
  day: number;
  label: string;
  off: boolean;
  cells: CalCell[];
  /** 全館已訂比例 */
  share: number;
}

export function buildCalendar(h: HotelDeep, from: number, days = 14): CalDay[] {
  const booked = bookedByDay(h, from, days);
  const types = ROOM_IDS.filter((r) => (h.rooms[r] ?? 0) > 0);
  const out: CalDay[] = [];
  for (let i = 0; i < days; i++) {
    const day = from + i;
    const cal = calendarDay(day);
    const cells: CalCell[] = types.map((room) => {
      const cap = h.rooms[room] ?? 0;
      const price = ratePrice(h, room, day);
      const ref = Math.round(refPrice(h.site, room, day));
      const ratio = price / ref;
      const b = booked[i]![room];
      const advice: Advice = ratio > 1.2 ? "pricey" : ratio < 0.95 && b / cap > 0.6 ? "cheap" : "ok";
      return { room, cap, booked: b, share: b / cap, price, ref, ratio, advice };
    });
    const cap = cells.reduce((a, c) => a + c.cap, 0);
    out.push({ day, label: `${cal.m}/${cal.d}`, off: cal.offDay, cells, share: cap > 0 ? cells.reduce((a, c) => a + c.booked, 0) / cap : 0 });
  }
  return out;
}

export const roomName = (r: RoomId): string => ROOM_TYPES[r].name.split("（")[0]!;
