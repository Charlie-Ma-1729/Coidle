import { NPC_STATION, SITE_DIST, SITE_FEATURE, siteDistance, stationById, type SiteDistance, type Station } from "@coidle/shared";
import type { Repo } from "../db/repo";

// 階段 7.5e：商戰、聯名、貿易的距離係數。
// 任何一邊沒有位置（功能關閉、舊商場、沙盒沒站）＝一律當「沒距離」，行為與 7.5 之前完全相同。

/** 名錄 key（"m:<id>"／"n:<id>"）所在的車站；功能關閉或沒有位置就是 undefined */
export function stationOfKey(repo: Pick<Repo, "siteOf">, key: string): Station | undefined {
  if (!SITE_FEATURE.enabled) return undefined;
  if (key.startsWith("n:")) return stationById(NPC_STATION[key.slice(2)]);
  if (!/^m:\d+$/.test(key)) return undefined;
  return stationById(repo.siteOf(Number(key.slice(2)))?.station);
}

/** 兩座商場的距離級別；任一邊沒有位置回 null（呼叫端用中性值） */
export function distanceOfKeys(repo: Pick<Repo, "siteOf">, a: string, b: string): SiteDistance | null {
  const sa = stationOfKey(repo, a);
  const sb = stationOfKey(repo, b);
  return sa && sb ? siteDistance(sa, sb) : null;
}

/** 搶客強度倍率（1＝同站或沒位置） */
export function competeCoef(repo: Pick<Repo, "siteOf">, a: string, b: string): number {
  const d = distanceOfKeys(repo, a, b);
  return d ? SITE_DIST.compete[d] : 1;
}

/** 聯名協議的距離加成倍率（1＝沒加成） */
export function allianceBoost(repo: Pick<Repo, "siteOf">, a: string, b: string): number {
  const d = distanceOfKeys(repo, a, b);
  return 1 + (d ? SITE_DIST.allianceBonus[d] : 0);
}

/** 貿易手續費倍率（1＝基準手續費；沒位置＝1） */
export function freightCoef(repo: Pick<Repo, "siteOf">, a: string, b: string): number {
  const d = distanceOfKeys(repo, a, b);
  return d ? SITE_DIST.tradeFreight[d] : 1;
}
