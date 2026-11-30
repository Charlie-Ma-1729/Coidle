// 私鐵路線目錄（階段 5 ① 第三版）：全服共用的預設路線。每條路線只能有一家（或一組合資）營運；
// 有些路線已經被股市上市的私鐵占用（唯讀，玩家不能取得）。玩家的鐵道事業取得一條空路線的營業許可後，只能在這條線上蓋區間與車站。
// 站名全部虛構（只有府縣名是真的）；座標只決定畫在地圖的哪裡。
// 狀態是可選欄位：舊存檔（沒有 line）視為「還沒取得路線」，既有資產照常營運，但要蓋新東西得先取得許可。
import type { GState } from "./ventureKit";
import { assetOf } from "./ventureKit";

export type RailLineId = string;

export interface RailNode {
  /** 節點代號 `${線代號}.${序號}`，例如 "kotou.3" */
  id: string;
  name: string;
  lon: number;
  lat: number;
  /** 所在府縣（顯示用） */
  pref: string;
}

export interface RailLineDef {
  id: RailLineId;
  name: string;
  blurb: string;
  /** 需求倍率（沿線人口與市況）：通勤客與行楽客都乘上它 */
  demand: number;
  /** 營業許可費（事業現金付，系統回收；占用路線的代價） */
  license: number;
  /** 被上市私鐵占用：公司名與股市代號（群組 id）；沒有＝開放給玩家 */
  listed?: { company: string; stock: string };
  /** 節點 idx 0..n-1；最多 n-1 段區間 */
  nodes: RailNode[];
}

type Raw = [name: string, lon: number, lat: number, pref: string];
const line = (id: RailLineId, name: string, blurb: string, demand: number, perSeg: number, raws: Raw[], listed?: RailLineDef["listed"]): RailLineDef => ({
  id,
  name,
  blurb,
  demand,
  license: perSeg * (raws.length - 1),
  ...(listed ? { listed } : {}),
  nodes: raws.map(([n, lon, lat, pref], i) => ({ id: `${id}.${i}`, name: n, lon, lat, pref })),
});

export const RAIL_LINES: readonly RailLineDef[] = [
  // ── 開放給玩家的 8 條 ──
  line("kotou", "湖東線", "從灣岸直通內陸湖畔的幹線，沿線新市鎮多，是最長也最熱門的一條。", 1.0, 1_000_000, [
    ["湊町", 135.3, 34.55, "大阪府"], ["昭和橋", 135.43, 34.63, "大阪府"], ["北梅", 135.5, 34.74, "大阪府"], ["星見台", 135.58, 34.86, "大阪府"],
    ["南丘", 135.7, 34.97, "京都府"], ["東丘", 135.82, 35.06, "京都府"], ["湖畔", 135.92, 35.17, "滋賀縣"], ["北湖平", 136.02, 35.28, "滋賀縣"], ["湖の北", 136.12, 35.4, "滋賀縣"],
  ]),
  line("ikoma", "東駒線", "翻過山丘通往古都的短線，週末行楽客多。", 1.05, 1_000_000, [
    ["東口", 135.45, 34.64, "大阪府"], ["河原野", 135.56, 34.6, "大阪府"], ["駒口", 135.68, 34.62, "大阪府"], ["學苑前", 135.77, 34.66, "奈良縣"], ["苑北", 135.85, 34.7, "奈良縣"], ["平苑", 135.93, 34.66, "奈良縣"],
  ]),
  line("umikaze", "海風線", "沿著海岸往西的通勤線，早晚尖峰擠滿上班族。", 1.12, 1_000_000, [
    ["北口", 135.5, 34.72, "大阪府"], ["北坂", 135.4, 34.77, "大阪府"], ["浜崎", 135.3, 34.76, "兵庫縣"], ["風見口", 135.2, 34.75, "兵庫縣"], ["港町", 135.1, 34.71, "兵庫縣"], ["磯台", 135.0, 34.68, "兵庫縣"],
  ]),
  line("tanrei", "丹嶺線", "往山間盆地的支線，沿線人口少、運量小，但許可費便宜。", 0.82, 800_000, [
    ["西口", 135.7, 35.02, "京都府"], ["桂原", 135.58, 35.05, "京都府"], ["亀見", 135.45, 35.08, "京都府"], ["篠原", 135.33, 35.1, "兵庫縣"], ["柏野", 135.2, 35.15, "兵庫縣"], ["丹口", 135.1, 35.2, "兵庫縣"],
  ]),
  line("nanki", "南紀線", "往南通向海岸溫泉鄉的觀光線，夏天與連休最忙。", 0.9, 900_000, [
    ["南中央", 135.48, 34.58, "大阪府"], ["泉口", 135.4, 34.48, "大阪府"], ["岬の町", 135.3, 34.37, "和歌山縣"], ["紀口", 135.2, 34.28, "和歌山縣"], ["浦町", 135.15, 34.2, "和歌山縣"], ["南端", 135.1, 34.05, "和歌山縣"],
  ]),
  line("yamabe", "山辺線", "沿著盆地南下的路線，沿線有寺社與老街。", 0.88, 900_000, [
    ["天東", 135.52, 34.65, "大阪府"], ["柏の原", 135.63, 34.58, "大阪府"], ["丘寺", 135.7, 34.58, "奈良縣"], ["樫原", 135.8, 34.5, "奈良縣"], ["桜丘", 135.85, 34.45, "奈良縣"], ["吉口", 135.8, 34.38, "奈良縣"],
  ]),
  line("seiban", "西播線", "往西延伸的長線，沿途工業區多、貨運需求穩。", 0.95, 900_000, [
    ["東港", 135.19, 34.69, "兵庫縣"], ["明浜", 135.0, 34.65, "兵庫縣"], ["古川", 134.85, 34.76, "兵庫縣"], ["姫東", 134.75, 34.82, "兵庫縣"], ["網浜", 134.65, 34.8, "兵庫縣"], ["相口", 134.47, 34.8, "兵庫縣"],
  ]),
  line("izan", "伊山線", "穿過山區往東的路線，車少人少，適合慢慢經營。", 0.8, 800_000, [
    ["南口", 135.83, 34.62, "奈良縣"], ["山辺", 135.97, 34.64, "奈良縣"], ["上野原", 136.1, 34.68, "三重縣"], ["柘口", 136.22, 34.72, "三重縣"], ["亀東", 136.35, 34.75, "三重縣"], ["鈴口", 136.5, 34.73, "三重縣"],
  ]),
  // ── 已被上市私鐵占用的 4 條（唯讀）──
  line("hokurei_main", "北嶺本線", "北嶺鉄道グループ的本線，從市區一路開到北方的山麓，沿線有住宅與百貨。", 1.1, 1_000_000, [
    ["北嶺口", 135.5, 34.8, "大阪府"], ["嶺南", 135.47, 34.92, "京都府"], ["嶺中", 135.45, 35.05, "京都府"], ["嶺北", 135.42, 35.18, "京都府"], ["高原", 135.38, 35.3, "京都府"], ["峠", 135.35, 35.42, "京都府"], ["奧嶺", 135.3, 35.52, "京都府"],
  ], { company: "北嶺鉄道グループ", stock: "hokurei_rail" }),
  line("hokurei_park", "北嶺遊園線", "北嶺鉄道グループ通往遊園地的支線，假日親子客多。", 1.0, 1_000_000, [
    ["嶺ヶ丘", 135.45, 35.05, "京都府"], ["遊園前", 135.58, 35.1, "京都府"], ["花見台", 135.68, 35.15, "京都府"], ["湖遊園", 135.78, 35.22, "滋賀縣"],
  ], { company: "北嶺鉄道グループ", stock: "hokurei_rail" }),
  line("minato_harbor", "湊港線", "湊電鉄グループ的灣岸線，觀光客多，沿著港灣一路向西。", 1.1, 1_000_000, [
    ["浜口", 135.43, 34.57, "大阪府"], ["港東", 135.42, 34.64, "大阪府"], ["港中央", 135.38, 34.69, "大阪府"], ["港西", 135.3, 34.7, "兵庫縣"], ["灣岸", 135.22, 34.69, "兵庫縣"], ["埠頭", 135.16, 34.66, "兵庫縣"], ["沖浜", 135.08, 34.64, "兵庫縣"],
  ], { company: "湊電鉄グループ", stock: "minato_rail" }),
  line("minato_air", "湊空港線", "湊電鉄グループ通往空港的短線，行李多、班次密。", 1.05, 1_000_000, [
    ["港前", 135.45, 34.62, "大阪府"], ["臨空町", 135.4, 34.55, "大阪府"], ["空港口", 135.32, 34.45, "大阪府"], ["空港", 135.25, 34.43, "大阪府"],
  ], { company: "湊電鉄グループ", stock: "minato_rail" }),
];

export const RAIL_LINE_BY_ID: Record<RailLineId, RailLineDef> = Object.fromEntries(RAIL_LINES.map((l) => [l.id, l]));
export const RAIL_NODE_BY_ID: Record<string, RailNode> = Object.fromEntries(RAIL_LINES.flatMap((l) => l.nodes.map((n) => [n.id, n] as const)));
/** 玩家能取得的路線 */
export const RAIL_OPEN_LINES: readonly RailLineDef[] = RAIL_LINES.filter((l) => !l.listed);

/** 這條線最多幾段區間 */
export const lineMaxSegs = (id: RailLineId): number => (RAIL_LINE_BY_ID[id]?.nodes.length ?? 1) - 1;

export const parseRailNode = (id: string): { line: RailLineId; idx: number } | null => {
  const m = /^([a-z_]+)\.(\d+)$/.exec(id);
  if (!m) return null;
  const def = RAIL_LINE_BY_ID[m[1]!];
  const idx = Number(m[2]);
  return def && idx < def.nodes.length ? { line: def.id, idx } : null;
};

/** 區間 k（從 1 起）連接的兩端節點 id */
export const railSegEnds = (line: RailLineId, k: number): [string, string] => [`${line}.${k - 1}`, `${line}.${k}`];

export interface RailQueueItem {
  id: string;
  asset: "tracks" | "stations" | "trains";
  start: number;
  due: number;
  /** 車站：設在哪個節點（舊存檔沒有＝完工時自動挑） */
  node?: string;
}
export interface RailNetState {
  /** 取得營業許可的路線（沒有＝還沒取得；舊存檔也是） */
  line?: RailLineId;
  /** 已通車的區間數（從路線起點依序往下蓋） */
  segs?: number;
  /** 營運中的車站所在節點 */
  nodes?: string[];
}

/** 舊式的車站分布：把 stations 座均勻散在 0..tracks 的邊界（第一座在起點、最後一座在終點） */
export function legacyStationIdx(tracks: number, stations: number): number[] {
  if (stations <= 0) return [];
  if (stations === 1) return [0];
  const k = Math.min(stations, tracks + 1);
  return Array.from({ length: k }, (_, i) => Math.round((i * tracks) / (k - 1)));
}

export interface RailNet {
  /** 取得的路線；null＝還沒取得 */
  line: RailLineId | null;
  segs: number;
  /** 營運車站的節點 id（照出現順序） */
  stations: string[];
}

type Deep = RailNetState & { queue?: RailQueueItem[] };
const deepOf = (v: { deep?: Record<string, unknown> }): Deep => (v.deep?.rail as Deep | undefined) ?? {};
const LEGACY_LINE = "kotou";

/**
 * 路網現況。沒有 line 的舊存檔：區間數＝tracks、車站均勻分布，借用湖東線的節點來畫（只是顯示；要蓋新東西得先取得許可）。
 * 更舊的「樹狀三線」存檔（segs 是物件）只取 a 線，換算成湖東線。
 */
export function railNetOf(v: GState): RailNet {
  const d = deepOf(v);
  const tracks = assetOf(v, "tracks");
  const stations = assetOf(v, "stations");
  const raw = d.segs as unknown;
  const treeSegs = typeof raw === "object" && raw !== null ? (raw as { a?: number }) : null;
  if (d.line && RAIL_LINE_BY_ID[d.line]) {
    const max = lineMaxSegs(d.line);
    const segs = Math.min(max, typeof raw === "number" ? raw : tracks);
    const nodes = d.nodes ?? legacyStationIdx(segs, Math.min(stations, segs + 1)).map((i) => `${d.line}.${i}`);
    return { line: d.line, segs, stations: nodes.filter((id) => parseRailNode(id)?.line === d.line) };
  }
  const segs = Math.min(lineMaxSegs(LEGACY_LINE), treeSegs ? treeSegs.a ?? 0 : tracks);
  const old = Array.isArray(d.nodes) ? d.nodes.filter((x) => typeof x === "string" && x.startsWith("a")).map((x) => `${LEGACY_LINE}.${x.slice(1)}`) : null;
  return { line: null, segs, stations: (old ?? legacyStationIdx(segs, Math.min(stations, segs + 1)).map((i) => `${LEGACY_LINE}.${i}`)).filter((id) => !!parseRailNode(id)) };
}

/** 含施工中的區間數 */
export function railPlannedSegs(v: GState): number {
  return railNetOf(v).segs + (deepOf(v).queue ?? []).filter((q) => q.asset === "tracks").length;
}

/** 這個節點目前（含施工中的區間）接得到嗎：線上第 idx 個節點，要有 idx 段區間 */
export const railNodeReachable = (id: string, line: RailLineId | null, plannedSegs: number): boolean => {
  const p = parseRailNode(id);
  return !!p && p.line === line && p.idx <= plannedSegs;
};

/** 下一段區間能不能蓋：回傳不能的理由 */
export function railCanExtend(line: RailLineId | null, plannedSegs: number): string | null {
  if (!line) return "還沒取得路線的營業許可";
  if (plannedSegs >= lineMaxSegs(line)) return `${RAIL_LINE_BY_ID[line]!.name}已經蓋到終點`;
  return null;
}

/** 設站候選：接得到、還沒有車站的第一個節點（自動選址用） */
export function railFirstFreeNode(line: RailLineId, plannedSegs: number, taken: string[]): string | null {
  for (let i = 0; i <= Math.min(plannedSegs, lineMaxSegs(line)); i++) {
    const id = `${line}.${i}`;
    if (!taken.includes(id)) return id;
  }
  return null;
}

/** 伺服器給客戶端的路線現況（誰在經營） */
export interface RailLineView {
  id: RailLineId;
  /** 經營者：上市私鐵、玩家集團（可能是合資）；沒有＝空線，可以領許可 */
  owner?: { kind: "listed" | "group"; name: string; /** 合資夥伴的集團名 */ partner?: string; mine?: boolean; vkey?: string };
  /** 目前通了幾段（玩家經營的線才有；上市私鐵視為全線通車） */
  segs: number;
}

/** 路線需求倍率（沒有許可的舊存檔 ＝ 1） */
export const railLineDemand = (v: GState): number => RAIL_LINE_BY_ID[deepOf(v).line ?? ""]?.demand ?? 1;
