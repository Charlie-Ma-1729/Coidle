// 私鐵路線目錄的「程式產生」部分：每個都道府縣（北海道、沖繩有多個據點）以一個樞紐為中心，往不同方向放射出幾條虛構路線。
// 決定性：同樣的表永遠產生同樣的結果（只用雜湊，不用亂數）。站名與線名全虛構，只用府縣名；座標只決定畫在地圖的哪裡。
// 手寫的路線（含上市私鐵占用的 4 條）在 railLines.ts；這裡只產生「開放給玩家」的路線。
import type { RailRegionId } from "./railLines";
import { vScale } from "./economy";

export interface GenNode {
  id: string;
  name: string;
  lon: number;
  lat: number;
  pref: string;
}
export interface GenLine {
  id: string;
  name: string;
  blurb: string;
  demand: number;
  license: number;
  region: RailRegionId;
  nodes: GenNode[];
}

/** [代號, 顯示名, 區域, 經度, 緯度, 規模 1–3, 路線數] */
type Hub = [key: string, pref: string, region: RailRegionId, lon: number, lat: number, tier: 1 | 2 | 3, lines: number];
const HUBS: Hub[] = [
  // 北海道（多個據點）
  ["sapporo", "北海道", "hokkaido", 141.35, 43.05, 3, 4], ["asahikawa", "北海道", "hokkaido", 142.4, 43.75, 2, 3], ["hakodate", "北海道", "hokkaido", 140.75, 41.85, 1, 3],
  ["kushiro", "北海道", "hokkaido", 144.2, 43.0, 1, 3], ["obihiro", "北海道", "hokkaido", 143.2, 42.95, 1, 3], ["kitami", "北海道", "hokkaido", 143.9, 43.8, 1, 3],
  ["muroran", "北海道", "hokkaido", 141.0, 42.45, 1, 3], ["wakkanai", "北海道", "hokkaido", 141.9, 44.8, 1, 3],
  // 東北
  ["aomori", "青森縣", "tohoku", 140.6, 40.7, 1, 4], ["iwate", "岩手縣", "tohoku", 141.1, 39.6, 1, 4], ["miyagi", "宮城縣", "tohoku", 140.9, 38.4, 2, 4],
  ["akita", "秋田縣", "tohoku", 140.3, 39.7, 1, 4], ["yamagata", "山形縣", "tohoku", 140.3, 38.3, 1, 4], ["fukushima", "福島縣", "tohoku", 140.2, 37.5, 2, 4],
  // 關東
  ["ibaraki", "茨城縣", "kanto", 140.3, 36.3, 2, 4], ["tochigi", "栃木縣", "kanto", 139.9, 36.5, 2, 4], ["gunma", "群馬縣", "kanto", 139.1, 36.4, 2, 4],
  ["saitama", "埼玉縣", "kanto", 139.6, 35.95, 3, 4], ["chiba", "千葉縣", "kanto", 140.2, 35.55, 3, 4], ["tokyo", "東京都", "kanto", 139.55, 35.7, 3, 5],
  ["kanagawa", "神奈川縣", "kanto", 139.45, 35.45, 3, 4],
  // 北陸・新潟
  ["niigata", "新潟縣", "hokuriku", 138.9, 37.5, 2, 4], ["toyama", "富山縣", "hokuriku", 137.2, 36.65, 2, 3], ["ishikawa", "石川縣", "hokuriku", 136.7, 36.5, 2, 3],
  ["fukui", "福井縣", "hokuriku", 136.2, 35.95, 1, 3],
  // 中部
  ["yamanashi", "山梨縣", "chubu", 138.6, 35.65, 1, 3], ["nagano", "長野縣", "chubu", 138.0, 36.2, 2, 4], ["gifu", "岐阜縣", "chubu", 136.8, 35.5, 2, 4],
  ["shizuoka", "靜岡縣", "chubu", 138.2, 35.0, 2, 4], ["aichi", "愛知縣", "chubu", 137.2, 35.0, 3, 4],
  // 近畿
  ["mie", "三重縣", "kinki", 136.4, 34.6, 2, 3], ["shiga", "滋賀縣", "kinki", 136.05, 35.2, 2, 3], ["kyoto", "京都府", "kinki", 135.6, 35.1, 3, 3],
  ["osaka", "大阪府", "kinki", 135.55, 34.65, 3, 4], ["hyogo", "兵庫縣", "kinki", 134.9, 35.1, 3, 4], ["nara", "奈良縣", "kinki", 135.8, 34.55, 2, 3],
  ["wakayama", "和歌山縣", "kinki", 135.5, 34.0, 1, 3],
  // 中國・四國
  ["tottori", "鳥取縣", "chushikoku", 133.9, 35.4, 1, 3], ["shimane", "島根縣", "chushikoku", 132.8, 35.2, 1, 3], ["okayama", "岡山縣", "chushikoku", 133.8, 34.9, 2, 3],
  ["hiroshima", "廣島縣", "chushikoku", 132.8, 34.6, 2, 4], ["yamaguchi", "山口縣", "chushikoku", 131.6, 34.2, 1, 3], ["tokushima", "徳島縣", "chushikoku", 134.3, 33.95, 1, 3],
  ["kagawa", "香川縣", "chushikoku", 133.95, 34.25, 1, 3], ["ehime", "愛媛縣", "chushikoku", 132.9, 33.7, 1, 3], ["kochi", "高知縣", "chushikoku", 133.4, 33.5, 1, 3],
  // 九州
  ["fukuoka", "福岡縣", "kyushu", 130.6, 33.5, 3, 4], ["saga", "佐賀縣", "kyushu", 130.15, 33.3, 1, 3], ["nagasaki", "長崎縣", "kyushu", 129.95, 32.95, 1, 3],
  ["kumamoto", "熊本縣", "kyushu", 130.8, 32.7, 2, 4], ["oita", "大分縣", "kyushu", 131.4, 33.15, 1, 3], ["miyazaki", "宮崎縣", "kyushu", 131.3, 32.1, 1, 3],
  ["kagoshima", "鹿兒島縣", "kyushu", 130.6, 31.7, 1, 4],
  // 沖繩
  ["naha", "沖繩縣", "okinawa", 127.72, 26.28, 1, 3], ["miyakojima", "沖繩縣", "okinawa", 125.3, 24.8, 1, 2],
];

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
};

const THEMES: [name: string, blurb: string][] = [
  ["中央", "縣內的主要幹線，連接中心都市與近郊住宅區。"],
  ["海岸", "沿著海岸的路線，夏天的行楽客是主力。"],
  ["山麓", "往山麓溫泉與登山口的路線，週末與連休最忙。"],
  ["高原", "通往高原的路線，避暑與滑雪季各有一波客人。"],
  ["臨港", "連接港口與工業區的路線，貨運與通勤並重。"],
  ["湖畔", "沿湖或河谷的路線，風景好、運量中等。"],
  ["丘陵", "穿過丘陵新市鎮的郊外線，家庭客穩定。"],
  ["新都", "連接新開發區的路線，沿線人口快速增加。"],
  ["街道", "沿著舊街道的路線，老街與神社帶來觀光客。"],
  ["田園", "穿過田園與農村的路線，運量小但很穩。"],
];
const HEAD = ["北", "南", "東", "西", "中", "桜", "緑", "朝日", "若葉", "青葉", "湊", "丘", "浜", "松", "梅", "竹", "星", "月", "白", "赤", "大", "小", "新", "古", "高", "水", "石", "森", "花", "雪", "日", "光", "風", "雲", "鶴", "亀", "柳", "楠", "楓", "桃"];
const TAIL = ["町", "野", "原", "台", "口", "橋", "里", "浜", "ヶ丘", "坂", "川", "崎", "山", "沢", "谷", "峠", "宮", "寺", "島", "田"];

const round = (x: number, d: number): number => Math.round(x * 10 ** d) / 10 ** d;
const STEP = 0.085; // 約 9 公里

function build(h: Hub, idx: number, nLines: number): GenLine {
  const [key, pref, region, lon0, lat0, tier] = h;
  const letter = String.fromCharCode(97 + idx);
  const id = `g_${key}_${letter}`;
  const themeIdx = Math.floor(hash(`${key}.t.${idx}`) * THEMES.length);
  // 同一據點的主題不重複：從雜湊起點往後找沒用過的
  const used = new Set<number>();
  for (let j = 0; j < idx; j++) {
    let t = Math.floor(hash(`${key}.t.${j}`) * THEMES.length);
    while (used.has(t)) t = (t + 1) % THEMES.length;
    used.add(t);
  }
  let ti = themeIdx;
  while (used.has(ti)) ti = (ti + 1) % THEMES.length;
  const theme = THEMES[ti]!;
  const base = hash(`${key}.a`) * 360;
  const ang = ((base + (idx * 360) / nLines + (hash(`${key}.j.${idx}`) - 0.5) * 24) * Math.PI) / 180;
  const count = 5 + Math.floor(hash(`${id}.n`) * 2); // 5–6 個節點
  const nodes: GenNode[] = [];
  const taken = new Set<string>();
  const hub = CITY[key] ? `${CITY[key]}口` : `${key === "tokyo" ? "東京" : pref.replace(/[縣府都]$/, "")}中央`;
  for (let i = 0; i < count; i++) {
    const wob = (hash(`${id}.w.${i}`) - 0.5) * 0.05;
    const d = i === 0 ? 0.015 * (idx + 1) : STEP * i;
    const lat = lat0 + Math.sin(ang) * d + Math.cos(ang) * wob;
    const lon = lon0 + (Math.cos(ang) * d - Math.sin(ang) * wob) / Math.cos((lat0 * Math.PI) / 180);
    let name = i === 0 ? hub : "";
    if (!name) {
      for (let k = 0; ; k++) {
        const hd = HEAD[Math.floor(hash(`${id}.h.${i}.${k}`) * HEAD.length)]!;
        const tl = TAIL[Math.floor(hash(`${id}.l.${i}.${k}`) * TAIL.length)]!;
        name = `${hd}${tl}`;
        if (!taken.has(name)) break;
      }
    }
    taken.add(name);
    nodes.push({ id: `${id}.${i}`, name, lon: round(lon, 3), lat: round(lat, 3), pref });
  }
  const tag = key === "tokyo" ? "東京" : pref.replace(/[縣府都]$/, "");
  const place = HUBS.filter((x) => x[1] === pref).length > 1 ? `${CITY[key] ?? ""}` : "";
  const demand = round(({ 1: 0.78, 2: 0.95, 3: 1.08 } as const)[tier] + (hash(`${id}.d`) - 0.5) * 0.1, 2);
  const perSeg = ({ 1: 800_000, 2: 900_000, 3: 1_000_000 } as const)[tier];
  return {
    id,
    name: `${tag}${place}${theme[0]}線`,
    blurb: `${pref}${place ? `（${place}一帶）` : ""}的${theme[1]}`,
    demand,
    license: vScale(perSeg) * (count - 1),
    region,
    nodes,
  };
}

/** 北海道、沖繩的據點用的地區名（避免多條線同名） */
const CITY: Record<string, string> = {
  sapporo: "道央", asahikawa: "道北", hakodate: "道南", kushiro: "釧路", obihiro: "十勝", kitami: "北見", muroran: "室蘭", wakkanai: "宗谷",
  naha: "本島", miyakojima: "宮古",
};

export const GEN_LINES: GenLine[] = HUBS.flatMap((h) => Array.from({ length: h[6] }, (_, i) => build(h, i, h[6])));
