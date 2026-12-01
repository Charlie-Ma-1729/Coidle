// 階段 7.5h：事業連動（第一版）。商場所在站（站型、分級、氣候區）微幅影響集團事業的每日營收。
// 強連動的地圖類事業：飯店（觀光站型＋當地觀光季）、私鐵（站的分級＝導流規模）、能源（日照／風力看氣候區）、廣告（看板曝光看站的分級）。
// 其他事業（物流見 7.5f；藝人、標案、不動產…）暫時 1。全部以「容量加權平均＝1」正規化；沒有位置＝1。
// 事業內部的細部係數仍由各事業 session 之後再深化（讀 siteOf／這裡的函式即可）。
import { STATIONS, type Station, stationById } from "./stations";
import { stationCapacity } from "./site";
import { ZONE_OF_PREF, zoneTouristSeason, type SiteZoneId } from "./zones";

type Raw = (st: Station, month: number) => number;

const TYPE_HOTEL: Record<Station["type"], number> = { tour: 1.25, air: 1.15, biz: 1.1, shop: 1.0, retro: 1.1, res: 0.8, campus: 0.75 };
const TIER_FLOW: Record<Station["tier"], number> = { xl: 1.2, l: 1.05, m: 0.95, s: 0.8 };
const ZONE_SUN: Record<SiteZoneId, number> = { ky: 1.08, cs: 1.06, tk: 1.04, ks: 1.03, kt: 1.0, th: 0.92, hs: 0.9, hk: 0.9 };

const zoneOf = (st: Station): SiteZoneId | undefined => ZONE_OF_PREF[st.pref];

const RAW: Record<string, Raw> = {
  hotel: (st, m) => TYPE_HOTEL[st.type] * zoneTouristSeason(zoneOf(st), m),
  rail: (st) => TIER_FLOW[st.tier],
  ads: (st) => TIER_FLOW[st.tier],
  energy: (st) => ZONE_SUN[zoneOf(st) ?? "kt"],
};

/** 容量加權平均（月份取 1 月以外的平均不重要，這裡用 12 個月平均來正規化） */
const MEAN: Record<string, number> = {};
for (const [kind, f] of Object.entries(RAW)) {
  let sum = 0;
  let w = 0;
  for (const st of STATIONS) {
    const cap = stationCapacity(st);
    for (let m = 1; m <= 12; m++) {
      sum += f(st, m) * cap;
      w += cap;
    }
  }
  MEAN[kind] = sum / w;
}

/** 事業每日營收的所在站係數（沒有位置或沒有連動的事業＝1） */
export function siteVentureMult(kind: string, site: { station: string } | undefined, month: number): number {
  const f = RAW[kind];
  const st = stationById(site?.station);
  return f && st ? f(st, month) / MEAN[kind]! : 1;
}
