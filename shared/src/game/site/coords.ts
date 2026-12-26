// 車站座標（緯度、經度，約 1 公里精度）與實際距離；給「附近的對手」取最近的商場。
// 只用站 id 查表；沒有登錄的站距離回 undefined。
import { stationById } from "./stations";
import { EXTRA_STATIONS } from "./stationsExtra";

const ROWS = `
tokyo 35.681 139.767|shinjuku 35.690 139.700|shibuya 35.658 139.702|ikebukuro 35.730 139.711|yokohama 35.466 139.622|nagoya 35.171 136.882|osaka 34.702 135.496|hakata 33.590 130.421
shinagawa 35.628 139.739|ueno 35.714 139.777|akihabara 35.698 139.773|tachikawa 35.698 139.414|kawasaki 35.531 139.697|omiya 35.906 139.624|chiba 35.613 140.113|sapporo 43.069 141.351
sendai 38.260 140.882|niigata 37.912 139.061|kanazawa 36.578 136.648|shizuoka 34.972 138.389|kyoto 34.986 135.759|shin-osaka 34.733 135.500|tennoji 34.646 135.514|sannomiya 34.694 135.195
hiroshima 34.397 132.475|okayama 34.666 133.918|kokura 33.887 130.883|kumamoto 32.790 130.689|shin-yokohama 35.507 139.617|machida 35.542 139.445|funabashi 35.702 139.985|urawa 35.858 139.657
new-chitose-airport 42.775 141.692|hakodate 41.773 140.726|asahikawa 43.763 142.358|morioka 39.702 141.136|aomori 40.828 140.736|akita 39.717 140.129|fukushima 37.754 140.459|shimbashi 35.666 139.758
kita-senju 35.749 139.805|kichijoji 35.703 139.580|kamakura 35.319 139.550|odawara 35.256 139.155|narita-airport 35.773 140.386|utsunomiya 36.559 139.899|mito 36.371 140.476|nagano 36.643 138.189
toyama 36.701 137.213|matsumoto 36.230 137.964|hamamatsu 34.704 137.735|gifu 35.410 136.756|atami 35.104 139.078|kobe 34.679 135.178|kyobashi 34.697 135.534|nara 34.681 135.819
himeji 34.827 134.691|kansai-airport 34.435 135.244|kurashiki 34.601 133.772|takamatsu 34.350 134.047|matsuyama 33.834 132.762|nagasaki 32.752 129.870|oita 33.233 131.607|kagoshima-chuo 31.584 130.542
kashiwa 35.862 139.971|matsudo 35.784 139.903|tsudanuma 35.691 140.021|kamata 35.562 139.716|ebisu 35.647 139.710|meguro 35.634 139.716|takadanobaba 35.713 139.704|nakano 35.706 139.666
kokubunji 35.700 139.481|hachioji 35.656 139.338|fujisawa 35.338 139.487|kawagoe 35.916 139.482|takasaki 36.322 139.013|kofu 35.667 138.568|koriyama 37.398 140.388|hachinohe 40.512 141.488
nagaoka 37.447 138.854|karuizawa 36.343 138.635|toyohashi 34.763 137.382|okazaki 34.969 137.159|kanayama 35.143 136.901|yokkaichi 34.966 136.625|kusatsu 35.016 135.960|nishinomiya 34.737 135.341
amagasaki 34.723 135.417|akashi 34.649 134.992|saga-arashiyama 35.016 135.678|fukuyama 34.489 133.363|shimonoseki 33.951 130.925|tokushima 34.074 134.551|miyazaki 31.915 131.431|kurume 33.317 130.507
otaru 43.198 140.994|kushiro 42.991 144.381|yamagata 38.248 140.328|uguisudani 35.721 139.779|akabane 35.778 139.721|nikko 36.754 139.600|maebashi 36.389 139.073|fukui 36.062 136.223
takayama 36.140 137.252|echigo-yuzawa 36.937 138.810|tsu 34.717 136.508|ise-shi 34.491 136.710|shin-imamiya 34.649 135.501|tsuruhashi 34.665 135.531|wakayama 34.233 135.191|tottori 35.494 134.226
matsue 35.468 133.062|kochi 33.567 133.544|shin-yamaguchi 34.094 131.399|saga 33.265 130.299|tomakomai 42.634 141.605|obihiro 42.920 143.205|kitami 43.801 143.896|wakkanai 45.416 141.680
abashiri 44.016 144.272|furano 43.343 142.384|noboribetsu 42.457 141.186|ichinoseki 38.934 141.127|matsushima-kaigan 38.371 141.062|hirosaki 40.598 140.470|aizu-wakamatsu 37.497 139.930|sakata 38.915 139.836
tsuchiura 36.079 140.205|oyama 36.314 139.800|tateyama 34.997 139.870|joetsu-myoko 37.092 138.255|tsuruga 35.646 136.060|kami-suwa 36.049 138.114|nanao 37.042 136.969|mishima 35.127 138.911
numazu 35.100 138.862|tajimi 35.331 137.131|ogaki 35.361 136.613|owari-ichinomiya 35.304 136.803|otsu 35.004 135.868|nagahama 35.380 136.268|uji 34.889 135.806|fukuchiyama 35.296 135.126
shingu 33.726 135.995|shirahama 33.683 135.349|miyajimaguchi 34.314 132.318|kure 34.246 132.566|yonago 35.433 133.336|imabari 34.066 132.998|iwakuni 34.167 132.220|tsuyama 35.069 134.004
moji-ko 33.945 130.962|sasebo 33.169 129.724|beppu 33.279 131.501|yufuin 33.265 131.358|karatsu 33.450 129.968|takeo-onsen 33.194 130.019|ibusuki 31.253 130.633|miyazaki-airport 31.877 131.449
`;

export const STATION_COORD: Record<string, [number, number]> = Object.fromEntries([
  ...ROWS.split(/[|\n]/)
    .map((r) => r.trim().split(/\s+/))
    .filter((p) => p.length === 3)
    .map(([id, lat, lon]) => [id!, [Number(lat), Number(lon)] as [number, number]] as const),
  ...EXTRA_STATIONS.map((st) => [st.id, [st.lat!, st.lon!] as [number, number]] as const),
]);

/**
 * 地圖圖釘位置（經度、緯度）。沒登錄的站退回 undefined。
 * `k`＝同一站上的第幾座商場（0 起算）：第 0 座就在站上，之後繞站點一圈錯開（約 1.5–4 公里），
 * 讓同站多座商場在地圖上點得到、又不會離車站太遠。
 */
export function stationLonLat(id: string | undefined, k = 0): { lon: number; lat: number } | undefined {
  const c = id ? STATION_COORD[id] : undefined;
  if (!c) return undefined;
  if (k <= 0) return { lon: c[1], lat: c[0] };
  const r = 0.012 + 0.006 * Math.sqrt(k);
  const ang = k * 2.4;
  return { lon: c[1] + Math.cos(ang) * r * 1.2, lat: c[0] + Math.sin(ang) * r };
}

/** 兩站的直線距離（km，大圓）；同站 0；任一邊沒登錄回 undefined */
export function stationKm(a: string | undefined, b: string | undefined): number | undefined {
  if (!a || !b) return undefined;
  if (a === b) return 0;
  const pa = STATION_COORD[a];
  const pb = STATION_COORD[b];
  if (!pa || !pb) return undefined;
  const rad = Math.PI / 180;
  const dLat = (pb[0] - pa[0]) * rad;
  const dLon = (pb[1] - pa[1]) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(pa[0] * rad) * Math.cos(pb[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export interface NearbyCandidate {
  key: string;
  station?: string;
}
export interface NearbyHit<T extends NearbyCandidate> {
  entry: T;
  km: number;
}

/** 距離最近的 n 間（排除自己與沒有位置的；同距離依 key 排序，結果穩定） */
export function nearestMalls<T extends NearbyCandidate>(mineKey: string | undefined, myStation: string | undefined, all: readonly T[], n = 5): NearbyHit<T>[] {
  if (!myStation || !stationById(myStation)) return [];
  const out: NearbyHit<T>[] = [];
  for (const e of all) {
    if (e.key === mineKey) continue;
    const km = stationKm(myStation, e.station);
    if (km !== undefined) out.push({ entry: e, km });
  }
  out.sort((a, b) => a.km - b.km || (a.entry.key < b.entry.key ? -1 : 1));
  return out.slice(0, n);
}

/** 兩站客群組成的重疊度（0–1，餘弦相似度）：越高越是搶同一批客人 */
export function mixOverlap(mixA: Record<string, number>, mixB: Record<string, number>): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const k of Object.keys(mixA)) {
    const x = mixA[k]!;
    const y = mixB[k] ?? 0;
    dot += x * y;
    na += x * x;
    nb += y * y;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
