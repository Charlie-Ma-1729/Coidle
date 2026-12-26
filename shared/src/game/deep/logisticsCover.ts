// 階段 7.5f：物流事業的配送圈對「自己集團商場進貨」的好處。純函式。
// 商場所在氣候區在營業所（營運重心＋各營業所）所在地方＝全覆蓋、相鄰一站內＝半覆蓋，再乘車隊規模；
// 只讀商場自己的 `ventures`，所以只有自己集團的商場拿得到（服務別人的商場走既有「事業委託」）。
// 沒有位置、沒有物流事業＝全部中性。上限見 COVER_CAP（對應 docs/venture-logistics.md H1：cover ≤ 0.6）。
import type { MallState } from "../types";
import { zoneOfStation, type SiteZoneId } from "../site/zones";
import { stationById } from "../site/stations";
import { baseKind, type GState } from "../ventureKit";
import { zoneHops } from "./logisticsQual";
import type { LogisticsExt } from "./logisticsTypes";

/** 商場氣候區 → 物流地方（中國・四國取中國） */
export const LOGI_ZONE_OF_SITE: Record<SiteZoneId, string> = { hk: "hokkaido", th: "tohoku", kt: "kanto", hs: "chubu", tk: "chubu", ks: "kinki", cs: "chugoku", ky: "kyushu", ok: "kyushu", kf: "hokkaido", tn: "kyushu", ts: "kyushu", ny: "kyushu" };

export const COVER_CAP = 0.6;
export const LOGI_COVER = {
  /** 進貨單價最多再降 7.2%（cover 0.6 時） */
  price: 0.12,
  /** 到貨天數 ×(1−0.25×cover)，最低 0.85 */
  lead: 0.25,
  /** 供應衝擊時多拿的供貨比例 0.2×cover，最多 +0.12 */
  fill: 0.2,
};

export interface LogiCover {
  cover: number;
  price: number;
  lead: number;
  fill: number;
}
const NONE: LogiCover = { cover: 0, price: 1, lead: 1, fill: 0 };

export function logisticsCover(s: Pick<MallState, "ventures" | "groupVentures" | "site">): LogiCover {
  const st0 = stationById(s.site?.station);
  const zone = st0 ? zoneOfStation(st0) : undefined;
  const vs = (s.groupVentures ?? s.ventures) as Record<string, GState> | undefined;
  if (!zone || !vs) return NONE;
  const here = LOGI_ZONE_OF_SITE[zone];
  let total = 0;
  for (const [key, v] of Object.entries(vs)) {
    if (baseKind(key) !== "logistics" || !v) continue;
    const ext = v.deep?.logistics as LogisticsExt | undefined;
    if (!ext) continue;
    let near = Infinity;
    for (const z of [ext.region, ...ext.bases]) near = Math.min(near, zoneHops(here, z));
    const geo = near === 0 ? 1 : near <= 1 ? 0.5 : 0;
    const trucks = v.assets?.trucks ?? 0;
    total += geo * (1 - Math.exp(-trucks / 8));
  }
  const cover = Math.min(COVER_CAP, total);
  if (cover <= 0) return NONE;
  return { cover, price: 1 - LOGI_COVER.price * cover, lead: Math.max(0.85, 1 - LOGI_COVER.lead * cover), fill: Math.min(0.12, LOGI_COVER.fill * cover) };
}
