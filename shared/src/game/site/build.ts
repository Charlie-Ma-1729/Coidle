// 自建軌道（docs/map-expansion.md §4）：沒有軌道的地方，集團用不動產取地、私鐵施工，通車後才能開商場。
import { vScale } from "../economy";
import type { StationTier } from "./stations";
import type { BuildKind } from "./stationsExtra";

export const STATION_BUILD = {
  /** 造價（鐵道事業現金付）與工期（遊戲日） */
  rail: { cost: vScale(50_000_000), days: 30, name: "鐵路" },
  lrt: { cost: vScale(20_000_000), days: 15, name: "輕軌" },
  /** 沿線開發：站分級升一級（只能做一次） */
  develop: { cost: vScale(25_000_000) },
  /** 別的集團在自建站開商場：每月付建設者這個比例的地租當使用費 */
  feeRate: 0.3,
} as const;

const UP: Record<StationTier, StationTier> = { xs: "s", s: "m", m: "l", l: "l", xl: "xl" };

/** 通車後的站分級：鐵路比輕軌高一級，沿線開發再升一級 */
export function builtTier(base: StationTier, mode: BuildKind, developed: boolean): StationTier {
  const t = mode === "rail" ? UP[base] : base;
  return developed ? UP[t] : t;
}
