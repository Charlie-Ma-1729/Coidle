// 命名權、設施營運、再開發、事業特許、活動贊助、公募、商場委託（docs/government-tenders.md B–I）。
import { h32 } from "../tender";
import { vScale } from "../economy";
import type { MallState } from "../types";
import type { VentureKind } from "../ventures";
import type { BidTier } from "./licenses";

export type CaseCat = "naming" | "facility" | "redev" | "venture" | "sponsor" | "public" | "commission" | "cert";
export const CASE_LABEL: Record<CaseCat, string> = { naming: "站前命名權", facility: "設施營運（指定管理）", redev: "再開發公募", venture: "事業特許", sponsor: "活動官方贊助", public: "集團公募", commission: "政府委託與協定", cert: "認定" };

export interface CaseDef {
  id: string;
  cat: CaseCat;
  name: string;
  tier: BidTier;
  /** 效期（遊戲日） */
  days: number;
  /** 需要其中一種事業 */
  needs?: VentureKind[];
  /** 需要商場有這類店 */
  shop?: string;
  traffic?: number;
  /** 每日營收與成本（設施、委託） */
  revenue?: number;
  cost?: number;
  /** 再開發：建設費（決標後一次付）與施工天數 */
  invest?: number;
  buildDays?: number;
  /** 事業特許：持有者該事業每日利潤加成 */
  bonus?: number;
  months?: number[];
  /** 得標時集團品牌加分 */
  brand?: number;
  /** 只有集團本部能投 */
  hqOnly?: boolean;
  /** 固定底價（沒有來客或收入、估不出金額的案子） */
  reserve?: number;
  /** 承接時一次付的金額（捐款） */
  fee?: number;
}

const Q = 91;
const TIERS: BidTier[] = ["large", "medium", "new"];

const naming: CaseDef[] = [
  ["站前廣場", "市民展演廳", "站前通道"],
  ["車站副名稱", "文化會館", "公車站副名稱"],
  ["市民球場", "市立體育館", "人行天橋"],
  ["市立美術館", "市民游泳池", "公共廁所"],
  ["港灣碼頭廣場", "市民公園", "圖書館雜誌贊助"],
].flatMap((row, i) => row.map((name, t) => ({ id: `nm${i}_${t}`, cat: "naming" as const, name: `${name}命名權`, tier: TIERS[t]!, days: 4 * Q, traffic: [1.04, 1.02, 1.005][t]! })));

const fac = (i: number, name: string, tier: BidTier, needs: VentureKind[], revenue: number, costRate: number): CaseDef => ({ id: `fc${i}`, cat: "facility", name, tier, days: 4 * Q, needs, revenue: vScale(revenue), cost: Math.round(vScale(revenue) * costRate) });
const facility: CaseDef[] = [
  fac(0, "市立展覽館", "large", ["estate"], 300_000, 0.72),
  fac(1, "市民會館・展演廳", "large", ["talent"], 250_000, 0.74),
  fac(2, "港灣遊艇碼頭", "large", ["estate"], 220_000, 0.7),
  fac(3, "國民宿舍", "large", ["hotel"], 240_000, 0.72),
  fac(4, "公營溫泉館", "medium", ["hotel"], 180_000, 0.7),
  fac(5, "市民體育館", "medium", ["estate", "pharma"], 150_000, 0.68),
  fac(6, "市民游泳池", "medium", ["estate"], 130_000, 0.72),
  fac(7, "公園與露營場", "medium", ["food", "estate"], 140_000, 0.65),
  fac(8, "市營停車場群", "new", ["estate", "logistics"], 80_000, 0.6),
  fac(9, "自行車停車場", "new", ["rail", "logistics"], 40_000, 0.55),
  fac(10, "青少年自然之家", "new", ["hotel"], 60_000, 0.68),
  fac(11, "圖書館營運", "new", ["staffing", "tech"], 50_000, 0.7),
];

/** 新銳組每季抽籤的案數：付底價當報名費，不比價錢 */
export const LOTTERY_PER_QUARTER = 3;
export function lotteryCases(quarter: number, ids: readonly string[]): Set<string> {
  const rank = (id: string): number => [...id].reduce((a, ch) => Math.imul(a ^ ch.charCodeAt(0), 16777619) >>> 0, (quarter * 2654435761) >>> 0);
  return new Set(ids.filter((id) => CASE_BY_ID[id]?.tier === "new").sort((a, b) => rank(a) - rank(b)).slice(0, LOTTERY_PER_QUARTER));
}

const INVEST: Record<BidTier, number> = { large: 2_000_000, medium: 1_000_000, new: 400_000 };
const rd = (i: number, name: string, tier: BidTier, needs: VentureKind[], quarters: number): CaseDef => {
  const invest = vScale(INVEST[tier]);
  // 收益期 4 季的總毛利 ≈ 投入 × 1.4
  return { id: `rd${i}`, cat: "redev", name, tier, needs, invest, buildDays: quarters * Q, days: (quarters + 4) * Q, revenue: Math.round((invest * 1.4) / (4 * Q)), cost: 0 };
};
const redev: CaseDef[] = [
  rd(0, "轉運站共構", "large", ["estate", "logistics"], 2),
  rd(1, "市街地再開發", "large", ["estate"], 2),
  rd(2, "再生能源園區", "large", ["energy"], 2),
  rd(3, "站前廣場再生", "medium", ["estate"], 1),
  rd(4, "舊市役所用地活用", "medium", ["estate"], 2),
  rd(5, "公園公募設置管理", "medium", ["food", "estate"], 1),
  rd(6, "道之驛整建營運", "medium", ["food", "logistics"], 1),
  rd(7, "舊校舍活用", "new", ["hotel", "tech"], 1),
  rd(8, "高架下空間活用", "new", ["rail", "estate"], 1),
  rd(9, "公營住宅團地活化", "new", ["estate", "pharma"], 1),
];

/** 每種事業：大型 2、中型 2、新銳 2 */
const VENTURE_ITEMS: [VentureKind, string][] = [
  ["staffing", "大型活動人力總承包|給付金受理事務受託|公共職業訓練受託|圖書館窗口受託|市役所窗口業務委託|學童保育人力受託"],
  ["logistics", "機場貨運上屋使用|災害支援物資據點營運|港灣倉庫使用許可|中央批發市場場內運輸|商店街共同配送|公文遞送受託"],
  ["ads", "航廈廣告總代理|觀光宣傳年度總受託|市有設施廣告刊登|站前數位看板設置|公車車體廣告|市政刊物廣告版"],
  ["hotel", "公營住宿指定管理|國際會議指定住宿|歷史建物活用住宿|避難住宿協定|農泊推動事業|修學旅行指定宿舍"],
  ["energy", "洋上風力海域占用|地域新電力出資夥伴|市營水力再生|清掃工廠電力收購|公共屋頂太陽能|EV 充電設備設置"],
  ["rail", "第三部門路線營運|新交通系統運行|上下分離路線營運|觀光渡輪航線|社區巴士運行|預約制共乘運行"],
  ["estate", "PFI 市營住宅整建|公有地出售競標|公有地定期借地|公共設施集約化受託|空屋銀行受託|公有店鋪出租公募"],
  ["talent", "博覽會開幕式製作|市立藝術祭總監|公共展演廳主辦公演|地方台節目製作|觀光大使|商店街活動演出"],
  ["pharma", "公立醫院院區藥局|夜間急病中心指定管理|感染症備蓄供應|預防接種會場營運|健診巡迴車|在宅醫療藥局認定"],
  ["tech", "自治體系統標準化|政府雲端移行受託|數位商品券平台|開放資料平台|公共 Wi-Fi 營運|市民通報 App"],
  ["food", "高速休息區餐飲營運|大型活動餐飲區營運|道之驛營運|市役所食堂公募|學校給食特約|農產直賣所出店"],
  ["finance", "府縣指定金融機關|公營企業債承銷|市債承銷團|制度融資指定機構|公款收納代理|稅款電子收納"],
  ["keiba", "地方賽馬場指定管理|賽馬場接駁改善|賽馬場場內出店統括|馬票發售業務受託|開賽日警備受託|引退馬牧場指定"],
];
const venture: CaseDef[] = VENTURE_ITEMS.flatMap(([kind, names]) =>
  names.split("|").map((name, i) => ({ id: `ve_${kind}_${i}`, cat: "venture" as const, name, tier: TIERS[Math.floor(i / 2)]!, days: 2 * Q, needs: [kind], bonus: 0.15 })),
);

const SEASONS: [number[], string, string, string][] = [
  [[4, 5, 6], "地方博覽會|城市馬拉松", "櫻花祭|黃金週親子活動", "朝市|兒童職業體驗"],
  [[7, 8, 9], "大型藝術祭|港灣祭", "花火大會|夏祭典|音樂祭", "盆舞大會|清涼祭|暑期抽獎"],
  [[10, 11, 12], "國民スポーツ大會|冬季燈飾祭", "美食大賽|爵士音樂節|產業博覽展", "市民運動會|防災訓練展|歲末大抽獎"],
  [[1, 2, 3], "雪祭|冬季城市馬拉松", "梅花祭|物產展", "二十歲慶祝會|節分活動"],
];
const sponsor: CaseDef[] = SEASONS.flatMap(([months, ...rows], s) =>
  rows.flatMap((row, t) => row.split("|").map((name, i) => ({ id: `sp${s}_${t}_${i}`, cat: "sponsor" as const, name: `${name}官方贊助`, tier: TIERS[t]!, days: 21, months, traffic: [1.15, 1.2, 1.08][t]!, ...(t < 2 ? { brand: t === 0 ? 3 : 2 } : {}) }))),
);
const titleSponsor: CaseDef[] = SEASONS.map(([months], s) => ({ id: `spg${s}`, cat: "sponsor" as const, name: ["春季", "夏季", "秋季", "冬季"][s] + "重賞冠名協贊（集團限定）", tier: "large" as const, days: 21, months, brand: 5, hqOnly: true, reserve: 10_000_000 }));

const PUBLIC_ITEMS = [
  "國家戰略特區事業者|職業球隊主場命名|公共設施官民合作優先提案|大型博覽會官方夥伴|脱炭素先行地域共同提案",
  "地方創生包括連携協定|產學共同研究指定|地方銀行共同基金出資夥伴|觀光地域法人合作企業",
  "創業支援補助採擇|商店街活性化事業採擇|實證實驗場域公募",
];
const publics: CaseDef[] = PUBLIC_ITEMS.flatMap((row, t) => row.split("|").map((name, i) => ({ id: `pb${t}_${i}`, cat: "public" as const, name, tier: TIERS[t]!, days: 4 * Q, traffic: [1.03, 1.02, 1.01][t]! })));

/** 商場政府委託（不競拍、申請即接）：有收入的按日收款，協定換熱度 */
const com = (i: number, name: string, tier: BidTier, revenue: number, shop?: string): CaseDef => ({ id: `cm${i}`, cat: "commission", name, tier, days: Q, ...(revenue ? { revenue: vScale(revenue), cost: Math.round(vScale(revenue) * 0.6) } : { traffic: 1.008 }), ...(shop ? { shop } : {}) });
export const COMMISSIONS: CaseDef[] = [
  com(0, "行政服務窗口", "large", 12_000),
  com(1, "護照受理窗口", "large", 10_000),
  com(2, "個人番號卡出張申請會場", "large", 8_000),
  com(3, "期日前投票所", "large", 9_000),
  com(4, "大型災害一時滯在協定", "large", 0),
  com(5, "地區商品券指定店", "medium", 5_000),
  com(6, "臨時托育", "medium", 6_000, "daycare"),
  com(7, "圖書館分館進駐", "medium", 5_000, "bookstore"),
  com(8, "育兒支援據點", "medium", 5_000),
  com(9, "觀光案內所", "medium", 4_000, "travel_agency"),
  com(10, "獻血會場提供", "medium", 0),
  com(11, "消費生活講座會場", "medium", 0),
  com(12, "健康檢查會場", "new", 2_500, "clinic"),
  com(13, "資源回收據點", "new", 2_000),
  com(14, "選舉看板與公告場地", "new", 1_500),
  com(15, "兒童緊急避難店", "new", 0),
  com(16, "清涼避暑所", "new", 0),
  com(17, "高齡者守望協定", "new", 0),
  com(18, "AED 設置協力", "new", 0),
  { ...com(19, "企業版故鄉納稅（捐款）", "new", 0), fee: vScale(100_000) },
];

/** 認定：條件達成就有，不競爭 */
export const CERTS = [
  { id: "health", name: "健康經營優良法人", note: "清潔與設備都在 80 以上" },
  { id: "eruboshi", name: "女性活躍推進（えるぼし）", note: "自營店 5 家以上且都在 3 級以上" },
  { id: "kurumin", name: "育兒支援（くるみん）", note: "有托育中心或藥妝事業" },
  { id: "fire", name: "消防團協力事業所", note: "清掃與保養都開到最高班表" },
  { id: "furusato", name: "企業版故鄉納稅表彰", note: "本季有做企業版故鄉納稅" },
  { id: "sdgs", name: "SDGs 合作夥伴", note: "有資源回收據點或能源事業" },
] as const;
export const CERT_TRAFFIC = 1.003;
export function certsOf(s: MallState, day: number): string[] {
  if (s.hq) return [];
  const has = (k: string) => Object.keys(s.ventures ?? {}).some((x) => x.split("#")[0] === k);
  const held = (id: string) => (s.govCases ?? []).some((h) => h.id === id && day >= h.from && day <= h.until);
  const direct = s.shops.filter((x) => x.mode === "direct");
  const ok: Record<string, boolean> = {
    health: s.cleanliness >= 80 && s.equipment >= 80,
    eruboshi: direct.length >= 5 && direct.every((x) => x.level >= 3),
    kurumin: s.shops.some((x) => x.category === "daycare") || has("pharma"),
    fire: s.cleaningLevel === 2 && s.maintenanceLevel === 2,
    furusato: held("cm19"),
    sdgs: held("cm13") || has("energy"),
  };
  return CERTS.filter((c) => ok[c.id]).map((c) => c.id);
}

export const GOV_CASES: CaseDef[] = [...naming, ...facility, ...redev, ...venture, ...sponsor, ...titleSponsor, ...publics];
export const CASE_BY_ID: Record<string, CaseDef> = Object.fromEntries([...GOV_CASES, ...COMMISSIONS].map((c) => [c.id, c]));

/** 每組每季抽幾案 */
export const CASE_QUOTA: Partial<Record<CaseCat, number>> = { naming: 1, facility: 1, redev: 1, venture: 4, sponsor: 2, public: 1 };
/** 同時可持有的上限 */
export const CASE_LIMIT: Record<CaseCat, number> = { naming: 1, facility: 1, redev: 1, venture: 3, sponsor: 2, public: 1, commission: 5, cert: 6 };

/** 本季抽出的案件：需要事業的只從有玩家經營的裡面抽；活動只抽當季的 */
export function quarterCases(quarter: number, month: number, running: ReadonlySet<string>): string[] {
  const out: string[] = [];
  for (const [cat, n] of Object.entries(CASE_QUOTA) as [CaseCat, number][]) {
    TIERS.forEach((tier, t) => {
      const pool = GOV_CASES.filter((c) => c.cat === cat && c.tier === tier && (!c.needs || c.needs.some((k) => running.has(k))) && (!c.months || c.months.includes(month)));
      for (let i = 0; i < n && pool.length > 0; i++) out.push(pool.splice(h32(h32(quarter, t), 31 * i + cat.length * 7 + cat.charCodeAt(0)) % pool.length, 1)[0]!.id);
    });
  }
  return out;
}

export interface HeldCase {
  id: string;
  from: number;
  until: number;
  /** 累計淨收入（含加成） */
  earned?: number;
}

export const caseTraffic = (held: HeldCase[] | undefined, day: number): number =>
  (held ?? []).reduce((a, h) => (day >= h.from && day <= h.until ? a * (CASE_BY_ID[h.id]?.traffic ?? 1) : a), 1);
