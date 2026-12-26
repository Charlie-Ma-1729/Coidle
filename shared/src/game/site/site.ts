// 商場位置（階段 7.5）純函式。沒有位置（station 為 undefined）時一律回傳中性值（×1），舊存檔與公告期間照舊。
import { PERSONAS } from "../data";
import { landIndex, prefLand } from "../estate";
import type { PersonaId } from "../types";
import { BASE_STATIONS, STATIONS, stationById, type MetroId, type Station, type StationTier, type StationType } from "./stations";
import { zoneOfStation, type SiteZoneId } from "./zones";

export interface MallSite {
  /** 站 id（stations.ts） */
  station: string;
  /** 開始在此站的伺服器 tick */
  since: number;
  /** 已搬遷次數 */
  moves?: number;
  /** 同站其他商場數（含 NPC；伺服器排程更新，用於地租的擁擠係數） */
  crowd?: number;
  /** 自建軌道通車後的站分級（沒有＝車站原本的分級） */
  tier?: StationTier;
  /** 自有地：地租免收（不動產事業買下，見 siteLandPrice） */
  owned?: boolean;
  /** 轉讓時賣方留下土地：地租改付給這個集團（本部商場 id） */
  landlord?: number;
  /** 地租收入上次入帳的遊戲月 */
  rentMonth?: number;
  /** 買地價款（賣回時退 SITE.landSellPct） */
  landPrice?: number;
  /** 上線後的免費重選是否已用 */
  freeMoveUsed?: boolean;
}

/** 分級：容量（名額）、客流基數、地租係數、地價基準倍率。起始值，7.5k 用 sitesweep 調 */
export const SITE_TIER: Record<StationTier, { capacity: number; traffic: number; rent: number }> = {
  xl: { capacity: 5, traffic: 1.25, rent: 1.9 },
  l: { capacity: 4, traffic: 1.05, rent: 1.3 },
  m: { capacity: 2, traffic: 0.9, rent: 1.0 },
  s: { capacity: 1, traffic: 0.7, rent: 0.75 },
  xs: { capacity: 1, traffic: 0.22, rent: 0.3 },
};

/** 站型 × 客群的需求權重（尚未正規化）；順序見 PERSONA 鍵 */
export const SITE_MIX: Record<StationType, Record<PersonaId, number>> = {
  biz: { tourist: 0.9, local: 0.8, commuter: 1.5, family: 0.6, student: 0.8, couple: 1.0 },
  shop: { tourist: 1.2, local: 1.0, commuter: 1.0, family: 1.2, student: 1.2, couple: 1.3 },
  tour: { tourist: 2.0, local: 0.7, commuter: 0.5, family: 1.2, student: 0.8, couple: 1.4 },
  res: { tourist: 0.4, local: 1.5, commuter: 1.0, family: 1.5, student: 0.8, couple: 0.9 },
  air: { tourist: 2.2, local: 0.4, commuter: 0.8, family: 0.9, student: 0.4, couple: 0.8 },
  retro: { tourist: 1.3, local: 1.4, commuter: 0.9, family: 0.8, student: 1.0, couple: 1.2 },
  campus: { tourist: 0.5, local: 1.0, commuter: 0.9, family: 0.5, student: 2.2, couple: 1.2 },
};

/** 被搶客時的曝險倍率（乘在 poach_hit 的損失幅度上）：大站人多嘴雜、對手環伺，被針對時損失更大；小站相對安全 */
export const SITE_COMPETE_EXPOSURE: Record<StationTier, number> = { xl: 1.5, l: 1.25, m: 1, s: 0.85, xs: 0.7 };
/** 無位置＝1 */
export const siteCompeteExposure = (st?: Station): number => (st ? SITE_COMPETE_EXPOSURE[st.tier] : 1);

/** 站間距離四級 */
export type SiteDistance = "same" | "metro" | "zone" | "far";
/** 搶客／聯名加成／貿易運費 的距離係數（見 docs/mall-site.md §8） */
export const SITE_DIST = {
  compete: { same: 1, metro: 0.5, zone: 0.25, far: 0.1 } as Record<SiteDistance, number>,
  allianceBonus: { same: 0, metro: 0.1, zone: 0.05, far: 0 } as Record<SiteDistance, number>,
  /** 乘在貿易手續費（TRADE_FEE）上；同站取 0.5 而非 0，避免同站互轉變成免費通道（7.5e 調整） */
  tradeFreight: { same: 0.5, metro: 1, zone: 1.3, far: 1.8 } as Record<SiteDistance, number>,
};

/** 搬遷與地租起始值 */
export const SITE = {
  /** 同站擁擠：每多一座同站商場，地租 +8% */
  crowdRent: 0.12,
  /** 搬遷：估值 15% 與近期 100 日利潤取大者（7.5k：避免搬到最佳站的回收期 < 100 日；最差搬最好的回收期約 110–170 日）＋停業 3 遊戲日＋口碑 ×0.5＋冷卻 30 遊戲日 */
  move: { valuePct: 0.15, profitDays: 100, closedDays: 3, goodwillKeep: 0.5, cooldownDays: 30 },
  /** 自有地買價＝24 個月租金（以 Lv5 規模計，避免低等級時買到便宜貨）；賣回退 70%，其餘離開遊戲 */
  landBuyMonths: 24,
  landPriceLevel: 5,
  landSellPct: 0.7,
  /** 月租規模基數：商場等級 L 的基數 ＝ rentBase × L^rentExp（目標：中型站約占月利潤 10%、大站 15–25%、小站 5–10%；7.5k 用 sitesweep 調） */
  rentBase: 1_800_000,
  rentExp: 1.8,
} as const;

/** 月租規模基數（依商場等級） */
export const siteRentScale = (level: number): number => Math.round(SITE.rentBase * Math.max(1, level) ** SITE.rentExp);

export const stationZone = (st?: Station): SiteZoneId | undefined => (st ? zoneOfStation(st) : undefined);
export const siteOf = (site?: Pick<MallSite, "station" | "tier">): Station | undefined => {
  const st = stationById(site?.station);
  return st && site?.tier ? { ...st, tier: site.tier } : st;
};
export const stationCapacity = (st: Station): number => SITE_TIER[st.tier].capacity;
export const STATION_CAPACITY_TOTAL = STATIONS.reduce((a, s) => a + stationCapacity(s), 0);
const BASE_CAPACITY_TOTAL = BASE_STATIONS.reduce((a, s) => a + stationCapacity(s), 0);

/** 以容量加權的平均客流基數（用來正規化，讓全服平均＝1） */
const TRAFFIC_MEAN = BASE_STATIONS.reduce((a, s) => a + SITE_TIER[s.tier].traffic * stationCapacity(s), 0) / BASE_CAPACITY_TOTAL;
/** 客流總量乘數（無位置＝1） */
export const siteTraffic = (st?: Station): number => (st ? SITE_TIER[st.tier].traffic / TRAFFIC_MEAN : 1);

/**
 * 各客群的相對需求（無位置＝全 1）。以各客群 dailyBase 加權正規化：改的是組成，總客流（Σ dailyBase×mix）不變。
 */
const MIX_CACHE = new Map<string, Record<PersonaId, number>>();
const NEUTRAL_MIX = Object.fromEntries(PERSONAS.map((p) => [p.id, 1])) as Record<PersonaId, number>;
export function siteMix(st?: Station): Record<PersonaId, number> {
  if (!st) return NEUTRAL_MIX;
  const hit = MIX_CACHE.get(st.id);
  if (hit) return hit;
  const out = {} as Record<PersonaId, number>;
  const w = SITE_MIX[st.type];
  const total = PERSONAS.reduce((a, p) => a + p.dailyBase, 0);
  const weighted = PERSONAS.reduce((a, p) => a + p.dailyBase * w[p.id], 0);
  for (const p of PERSONAS) out[p.id] = (w[p.id] * total) / weighted;
  MIX_CACHE.set(st.id, out);
  return out;
}

export function siteDistance(a?: Station, b?: Station): SiteDistance {
  if (!a || !b) return "far";
  if (a.id === b.id) return "same";
  if (a.metro !== "none" && a.metro === b.metro) return "metro";
  return stationZone(a) && stationZone(a) === stationZone(b) ? "zone" : "far";
}
export const siteDistanceCoef = (kind: keyof typeof SITE_DIST, a?: Station, b?: Station): number => SITE_DIST[kind][siteDistance(a, b)];

/** 站的地價基準＝縣地價的平方根（同 estate 的租金行情）× 分級地租係數；無位置＝1 */
export const stationLand = (st?: Station): number => (st ? Math.sqrt(prefLand(st.pref)) * SITE_TIER[st.tier].rent : 1);

/**
 * 月租＝規模基數 × 縣地價水準 × 站分級係數 × 地價指數 × 同站擁擠。
 * @param scale 規模基數（商場等級與店數換算，呼叫端用 vScale 之類給）
 * @param day 遊戲日（地價指數）
 * @param sameStationOthers 同站其他商場數
 */
export function siteMonthlyRent(scale: number, st: Station | undefined, day: number, sameStationOthers = 0): number {
  if (!st) return 0;
  const crowd = 1 + SITE.crowdRent * Math.max(0, sameStationOthers);
  return Math.round(scale * stationLand(st) * landIndex(day, st.pref) * crowd);
}

/** 自有地買價（離開遊戲的現金）：24 個月租金，以固定規模（Lv5）計 */
export function siteLandPrice(st: Station | undefined, day: number, sameStationOthers = 0): number {
  return siteMonthlyRent(siteRentScale(SITE.landPriceLevel), st, day, sameStationOthers) * SITE.landBuyMonths;
}

/** 搬遷費用（離開遊戲的現金）＝估值 × 比例 */
export const siteMoveCost = (valuation: number, avgDailyProfit = 0): number => Math.round(Math.max(Math.max(0, valuation) * SITE.move.valuePct, Math.max(0, avgDailyProfit) * SITE.move.profitDays));

/** 近 7 日的平均日利潤（沒有紀錄＝0） */
export const recentDailyProfit = (reports: readonly { profit: number }[] | undefined): number => {
  const r = (reports ?? []).slice(-7);
  return r.length ? r.reduce((a, x) => a + x.profit, 0) / r.length : 0;
};

/** 各站目前使用數：給容量檢查（`occupied` 為 station→商場數） */
export const siteHasRoom = (st: Station, occupied: Record<string, number> | undefined): boolean => (occupied?.[st.id] ?? 0) < stationCapacity(st);

export type { MetroId };
