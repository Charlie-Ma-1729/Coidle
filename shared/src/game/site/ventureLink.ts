// 階段 7.5h：事業連動（第一版）。商場所在站（站型、分級、氣候區）微幅影響集團事業的每日營收。
// 強連動的地圖類事業：飯店（觀光站型＋當地觀光季）、私鐵（站的分級＝導流規模）、能源（日照／風力看氣候區）、廣告（看板曝光看站的分級）。
// 其他事業（物流見 7.5f；藝人、標案、不動產…）暫時 1。全部以「容量加權平均＝1」正規化；沒有位置＝1。
// 事業內部的細部係數仍由各事業 session 之後再深化（讀 siteOf／這裡的函式即可）。
import { BASE_STATIONS, type Station, stationById } from "./stations";
import { stationCapacity } from "./site";
import { GEO_PREFECTURES } from "../geo/prefectures";
import { ZONE_OF_PREF, zoneOfStation, zoneTouristSeason, type SiteZoneId } from "./zones";

type Raw = (st: Station, month: number) => number;

const TYPE_HOTEL: Record<Station["type"], number> = { tour: 1.25, air: 1.15, biz: 1.1, shop: 1.0, retro: 1.1, res: 0.8, campus: 0.75 };
const TIER_FLOW: Record<Station["tier"], number> = { xl: 1.2, l: 1.05, m: 0.95, s: 0.8, xs: 0.55 };
const ZONE_SUN: Record<SiteZoneId, number> = { ky: 1.08, cs: 1.06, tk: 1.04, ks: 1.03, kt: 1.0, th: 0.92, hs: 0.9, hk: 0.9, ok: 1.1, kf: 0.8, tn: 0.95, ts: 1.12, ny: 1.15 };

/** 站型對各事業的需求偏好（7.5 補完）：不動產看住宅與商辦、藝人場地看人潮型站、廣告看商圈 */
const TYPE_ESTATE: Record<Station["type"], number> = { res: 1.08, biz: 1.08, shop: 1.0, tour: 0.96, air: 0.94, retro: 0.98, campus: 1.02 };
const TIER_LAND: Record<Station["tier"], number> = { xl: 1.1, l: 1.05, m: 1.0, s: 0.92, xs: 0.85 };
const TYPE_VENUE: Record<Station["type"], number> = { shop: 1.1, tour: 1.08, retro: 1.1, campus: 1.05, biz: 1.0, air: 0.95, res: 0.92 };
/** 藥妝：住宅區與商圈、車站型最好賣，觀光型偏弱（外地人少買日用品） */
const TYPE_PHARMA: Record<Station["type"], number> = { res: 1.1, shop: 1.08, biz: 1.0, campus: 1.0, retro: 1.0, tour: 0.92, air: 0.9 };
/** 電商與支付：商辦與商圈的人網購、刷卡多；觀光站偏弱 */
const TYPE_TECH: Record<Station["type"], number> = { biz: 1.08, shop: 1.06, res: 1.04, campus: 1.02, retro: 0.98, air: 1.0, tour: 0.94 };
/** 外食・食品：繁華、老街、觀光站人潮最適合吃喝；住宅與學園偏弱 */
const TYPE_FOOD: Record<Station["type"], number> = { shop: 1.1, retro: 1.1, tour: 1.08, biz: 1.04, air: 1.0, res: 0.96, campus: 0.95 };
const TYPE_AD: Record<Station["type"], number> = { shop: 1.1, biz: 1.1, tour: 1.05, retro: 1.0, campus: 1.0, air: 1.0, res: 0.92 };

const zoneOf = (st: Station): SiteZoneId | undefined => zoneOfStation(st);

const RAW: Record<string, Raw> = {
  hotel: (st, m) => TYPE_HOTEL[st.type] * zoneTouristSeason(zoneOf(st), m),
  rail: (st) => TIER_FLOW[st.tier],
  ads: (st) => TIER_FLOW[st.tier] * TYPE_AD[st.type],
  estate: (st) => TIER_LAND[st.tier] * TYPE_ESTATE[st.type],
  talent: (st) => TIER_FLOW[st.tier] * TYPE_VENUE[st.type],
  pharma: (st) => TIER_FLOW[st.tier] * TYPE_PHARMA[st.type],
  tech: (st) => TIER_FLOW[st.tier] * TYPE_TECH[st.type],
  food: (st) => TIER_FLOW[st.tier] * TYPE_FOOD[st.type],
  energy: (st) => ZONE_SUN[zoneOf(st) ?? "kt"],
};

/** 容量加權平均（月份取 1 月以外的平均不重要，這裡用 12 個月平均來正規化） */
const MEAN: Record<string, number> = {};
for (const [kind, f] of Object.entries(RAW)) {
  let sum = 0;
  let w = 0;
  for (const st of BASE_STATIONS) {
    const cap = stationCapacity(st);
    for (let m = 1; m <= 12; m++) {
      sum += f(st, m) * cap;
      w += cap;
    }
  }
  MEAN[kind] = sum / w;
}

/** 基地台（7.3b）：站越大、越是商辦／商圈，每座基地台能服務的訂閱戶越多；海邊站鹽害，維護費較高 */
const TOWER_TIER: Record<Station["tier"], number> = { xl: 1.15, l: 1.05, m: 0.95, s: 0.85, xs: 0.7 };
const TOWER_TYPE: Record<Station["type"], number> = { biz: 1.1, shop: 1.08, res: 1.05, campus: 1.0, retro: 0.98, air: 0.95, tour: 0.92 };
const TOWER_UPKEEP_COAST = 1.15;
let TOWER_MEAN = 0;
{
  let sum = 0;
  let w = 0;
  for (const st of BASE_STATIONS) {
    const cap = stationCapacity(st);
    sum += TOWER_TIER[st.tier] * TOWER_TYPE[st.type] * cap;
    w += cap;
  }
  TOWER_MEAN = sum / w;
}
/** 所在站對基地台的影響：subMult＝每座訂閱戶上限倍率（容量加權平均 1）、upkeepMult＝每座維護費倍率；沒有位置＝中性 */
export function towerSiteOf(site: { station: string } | undefined): { subMult: number; upkeepMult: number } {
  const st = stationById(site?.station);
  if (!st) return { subMult: 1, upkeepMult: 1 };
  return { subMult: (TOWER_TIER[st.tier] * TOWER_TYPE[st.type]) / TOWER_MEAN, upkeepMult: st.coastal ? TOWER_UPKEEP_COAST : 1 };
}

/** 外食・食品（7.4）：原料產地近＝便宜。依氣候區的原料倍率（沒有位置＝1）；北海道、九州產地近，首都圈與近畿靠進口與長途運輸偏貴 */
const ZONE_ING: Record<SiteZoneId, number> = { hk: 0.95, th: 0.97, kt: 1.04, hs: 1.0, tk: 1.02, ks: 1.02, cs: 0.99, ky: 0.96, ok: 0.95, kf: 0.9, tn: 1.0, ts: 0.98, ny: 0.9 };
export function foodIngOf(site: { station: string } | undefined): number {
  const st = stationById(site?.station);
  const z = st ? zoneOf(st) : undefined;
  return z ? ZONE_ING[z] : 1;
}

/** 事業每日營收的所在站係數（沒有位置或沒有連動的事業＝1） */
export function siteVentureMult(kind: string, site: { station: string } | undefined, month: number): number {
  const f = RAW[kind];
  const st = stationById(site?.station);
  return f && st ? f(st, month) / MEAN[kind]! : 1;
}

const PREF_ZH_ID = new Map<string, string>(GEO_PREFECTURES.map((p) => [p.zh, p.id]));

/**
 * 旅館選址「靠近所在站」：旅館目的地（縣名）和商場所在站同縣 +6%（商場客流導給旅館）、同氣候區 +3%；
 * 沒有位置或查不到縣＝1。
 */
export function hotelNearMult(site: { station: string } | undefined, destPrefZh: string | undefined): number {
  const st = stationById(site?.station);
  const destId = destPrefZh ? PREF_ZH_ID.get(destPrefZh) : undefined;
  if (!st || !destId) return 1;
  if (destId === st.pref) return 1.06;
  const z = zoneOfStation(st);
  return z && z === ZONE_OF_PREF[destId as keyof typeof ZONE_OF_PREF] ? 1.03 : 1;
}

/** 標案「在地加成」：發標機關和商場同縣，信用分 +8；同氣候區 +4；沒位置＝0 */
export function tenderLocalBonus(site: { station: string } | undefined, issuerPref: string | undefined): number {
  const st = stationById(site?.station);
  if (!st || !issuerPref) return 0;
  if (issuerPref === st.pref) return 8;
  const z = zoneOfStation(st);
  return z && z === ZONE_OF_PREF[issuerPref as keyof typeof ZONE_OF_PREF] ? 4 : 0;
}
