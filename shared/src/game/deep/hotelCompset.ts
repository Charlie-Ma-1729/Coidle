// 同地區競爭旅館（compset）的每日行情：登記簿裡的競爭旅館（SITE_RIVALS）用決定性雜湊產出住房率與 ADR，
// 玩家用 RGI／MPI／ARI 對照自己。不是真的模擬那些旅館，只是「市場行情」；它們也不會被玩家的操作改變，
// 只有「同地區降價搶客」事件會臨時分走需求。
import { calendarDay } from "../calendar";
import type { SiteId } from "./hotelData";
import { SITE_RIVALS, unit } from "./hotelGeo";
import { leisureSeason, refPrice } from "./hotelRules";
import { worldEntity } from "../world/entities";

export interface RivalDay {
  id: string;
  name: string;
  occ: number;
  adr: number;
  revpar: number;
}
export interface CompDay {
  occ: number;
  adr: number;
  revpar: number;
  rivals: RivalDay[];
}
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));
const idNo = (id: string): number => {
  let x = 17;
  for (let i = 0; i < id.length; i++) x = (Math.imul(x, 31) + id.charCodeAt(i)) >>> 0;
  return x;
};

export function compsetDay(site: SiteId, day: number): CompDay {
  const season = leisureSeason(site, day);
  const off = calendarDay(day).offDay;
  const ref = refPrice(site, "twin", day);
  const rivals: RivalDay[] = SITE_RIVALS[site].map((id) => {
    const n = idNo(id);
    const strength = (unit(n, 1) - 0.5) * 0.14;
    const occ = clamp(0.5 + 0.24 * (season - 1) + (off ? 0.06 : -0.02) + strength + (unit(n, day) - 0.5) * 0.1, 0.2, 0.96);
    const adr = Math.round((ref * (1.02 + 0.28 * unit(n, 2)) * (0.9 + 0.22 * occ)) / 100) * 100;
    return { id, name: worldEntity(id)?.name ?? id, occ, adr, revpar: adr * occ };
  });
  const k = Math.max(1, rivals.length);
  const occ = rivals.reduce((a, r) => a + r.occ, 0) / k;
  const revpar = rivals.reduce((a, r) => a + r.revpar, 0) / k;
  return { occ, adr: occ > 0 ? revpar / occ : 0, revpar, rivals };
}
