// 商場位置的指派規則（階段 7.5c）：NPC 固定站、自動分配、公告期。純函式。
import { BASE_STATIONS, stationById, type Station } from "./stations";
import { stationCapacity } from "./site";

/** 公告期：上線後 7 真實日內，舊玩家商場免費選一次；期限到沒選的自動分配 */
/**
 * 商場位置功能總開關：階段 7.5（位置影響天氣／客群／地租）做完之前關閉。
 * 關閉時：不能選站／搬遷、不自動分配、介面不出現；排程會把已選的站清掉（地租帳單一併作廢）。
 * 資料表與規則都保留，打開後 siteTick 會恢復「沒選站的商場自動分配」。測試要用位置時暫時設成 true。
 */
export const SITE_FEATURE = { enabled: true };
export const SITE_ANNOUNCE_MS = 7 * 86_400_000;
/** 沙盒商場的試用站（不佔容量） */
export const SITE_TRIAL_STATION = "tokyo";

/** NPC 商場固定站（依各 NPC 的設定主題，偏大站；NPC 不搬遷、佔容量）。 */
export const NPC_STATION: Record<string, string> = {
  harbor: "yokohama",
  airport: "kansai-airport",
  skyline: "shinjuku",
  gourmet: "shin-imamiya",
  umeda_hill: "osaka",
  kita_gate: "sapporo",
  bayside: "kobe",
  old_arcade: "kita-senju",
};

/** 各站被 NPC 佔掉的名額 */
export function npcOccupancy(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, st] of Object.entries(NPC_STATION)) if (!NPC_CONVERTED.has(id)) out[st] = (out[st] ?? 0) + 1;
  return out;
}

/**
 * 已經轉成虛擬玩家（真正的商場，自己佔 mall_sites）的舊 NPC：不再用固定表佔名額，免得重複計算。
 * 由伺服器的虛擬玩家服務在啟動與轉換時填入（docs/virtual-players.md §2.4）。
 */
export const NPC_CONVERTED = new Set<string>();

/** 站還有名額嗎（used 已含 NPC 與真人商場） */
export const stationHasRoom = (st: Station, used: Record<string, number>): boolean => (used[st.id] ?? 0) < stationCapacity(st);

const AUTO_TIER_ORDER = ["m", "s", "l", "xl"] as const;

/**
 * 自動分配：先看中型站、再小、大、特大，同級中依商場 id 決定（同樣的輸入永遠同樣的結果）。
 * used＝各站目前使用數（含 NPC）。沒有任何名額回傳 undefined。
 */
export function autoPickStation(mallId: number, used: Record<string, number>): string | undefined {
  for (const tier of AUTO_TIER_ORDER) {
    const open = BASE_STATIONS.filter((s) => s.tier === tier && stationHasRoom(s, used));
    if (open.length > 0) return open[Math.abs(Math.imul(mallId | 0, 0x9e3779b1)) % open.length]!.id;
  }
  return undefined;
}

export const isStationId = (id: unknown): id is string => typeof id === "string" && stationById(id) !== undefined;
