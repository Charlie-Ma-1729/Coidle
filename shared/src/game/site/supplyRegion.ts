// 階段 7.5f：供應商產地與距離成本。
// 供應商都是虛構企業，這裡只記「總部在哪個氣候區」；商場與供應商不同區時，進貨價與到貨天數會上升。
// 沒有位置的商場（或沒登錄產地的供應商）＝距離 0，與 7.5 之前逐位元相同。
import { SITE_ZONE_IDS, zoneOfSite, type SiteZoneId } from "./zones";

export const SUPPLIER_ZONE: Record<string, SiteZoneId> = {
  meat_maru: "ks", meat_yama: "ky", meat_kuro: "ks", meat_import: "kt", meat_ranch: "hk", meat_wholesale: "kt",
  sea_naniwa: "ks", sea_minato: "tk", sea_asaichi: "kt", sea_farm: "cs", sea_fishcoop: "hk", sea_frozen: "kt",
  grain_yoneda: "hs", grain_yamato: "kt", grain_roho: "tk", grain_organic: "th", grain_coop: "th", grain_flour: "kt",
  prod_yaoshou: "kt", prod_farm: "th", prod_market: "ks", prod_green: "kt", prod_north: "hk", prod_oroshi: "kt",
  sweet_kanmi: "ks", sweet_mame: "kt", sweet_dairy: "hk", sweet_craft: "tk", sweet_choco: "kt", sweet_sugar: "ky",
  goods_tonya: "ks", goods_trade: "kt", goods_agent: "kt", goods_indie: "tk", goods_online: "kt", goods_select: "ks",
  drink_nada: "ks", drink_import: "kt", drink_jizake: "hs", drink_oroshi: "kt", drink_craft: "tk", drink_vintage: "kt",
  app_tonya: "ks", app_brand: "kt", app_fast: "kt", app_mill: "tk", app_import: "kt", app_atelier: "kt",
  bea_pharma: "ks", bea_cosme: "kt", bea_salon: "kt", bea_daily: "ks", bea_direct: "kt", bea_natural: "cs",
  tec_denki: "kt", tec_agent: "kt", tec_direct: "kt", tec_repair: "tk", tec_game: "ks", tec_proto: "tk",
  cul_toriji: "kt", cul_bun: "kt", cul_record: "kt", cul_toy: "kt", cul_art: "ks", cul_indie: "ks",
  med_supply: "ks", med_dental: "kt", med_sport: "tk", med_care: "kt", med_group: "cs", med_import: "kt",
  ven_film: "kt", ven_amuse: "ks", ven_sound: "kt", ven_event: "kt", ven_license: "kt", ven_vr: "ks",
  hos_linen: "ks", hos_amenity: "kt", hos_office: "kt", hos_clean: "tk", hos_furniture: "hs", hos_luxury: "kt",
};

/** 各區中心（緯度、經度），只用來算距離 */
const CENTER: Record<SiteZoneId, [number, number]> = {
  hk: [43.06, 141.35], th: [38.27, 140.87], kt: [35.7, 139.7], hs: [37.0, 138.5],
  tk: [35.0, 137.0], ks: [34.7, 135.5], cs: [34.4, 133.0], ky: [33.2, 130.9],
  ok: [26.3, 127.8],
  kf: [47, 142.7],
  tn: [24.9, 121.3],
  ts: [22.8, 120.4],
  ny: [15, 145.7],
};

/** 兩區中心的直線距離（km） */
export function zoneKm(a: SiteZoneId, b: SiteZoneId): number {
  if (a === b) return 0;
  const [la, oa] = CENTER[a];
  const [lb, ob] = CENTER[b];
  return Math.hypot((oa - ob) * 91, (la - lb) * 111);
}

export const SUPPLY_REACH = {
  /** 每 1000 km 進貨價 +6%（最多算 1500 km） */
  pricePerKkm: 0.06,
  /** 每 1000 km 到貨天數 +35% */
  leadPerKkm: 0.35,
  maxKkm: 1.5,
};

/** 區域衝擊：每天發生的機率與涵蓋種類（只在位置功能開啟時才排程） */
export const ZONE_SHOCK = { perDay: 0.06 };

export interface SupplyReach {
  price: number;
  lead: number;
}
const NEUTRAL: SupplyReach = { price: 1, lead: 1 };

/** 商場（所在站）到某家供應商的距離成本；任一邊沒有位置＝中性 */
export function supplyReach(site: { station: string } | undefined, supplierId: string): SupplyReach {
  const mz = zoneOfSite(site);
  const sz = SUPPLIER_ZONE[supplierId];
  if (!mz || !sz) return NEUTRAL;
  const k = Math.min(SUPPLY_REACH.maxKkm, zoneKm(mz, sz) / 1000);
  return k === 0 ? NEUTRAL : { price: 1 + SUPPLY_REACH.pricePerKkm * k, lead: 1 + SUPPLY_REACH.leadPerKkm * k };
}

export const SITE_ZONE_LIST = SITE_ZONE_IDS;
