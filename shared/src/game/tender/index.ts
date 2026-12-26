// 標案框架（T1，見 docs/group-interaction.md「二、標案」）：公告 → 投標 → 開標 → 履約。純函式、決定性：
// 同一天、同一個標案編號，所有人看到的公告與 NPC 對手都一樣（種子是全域常數，不是商場的種子）。
// 第一版：發案方是政府（虛構部局）；對手是 NPC 集團（不標示是 NPC）；玩家集團之間不互搶（之後再做）。
// 事業出面投標、集團背書（保證金從事業自己的現金出）；標案收入是系統發放的獲利，有上限。
import { entitiesOfKind } from "../world/entities";
import { govQuarterOf } from "../gov/licenses";
import type { FiscalBand } from "../gov/policy";
import { vScale } from "../economy";
import { noticedOn, type Election } from "../election";

export type TenderGrade = "A" | "B" | "C" | "D";
export type TenderSize = "S" | "M" | "L";

/** 可調常數（機器人掃描後寫進 balance-report.md） */
export const TENDER = {
  /** 公告日起到截止日（含）的天數 */
  window: 5,
  /** 每個事業每天最多新公告幾件 */
  maxPerKindPerDay: 3,
  /** 一份標案最多報到預算上限的幾成才不會被「低價調查」質疑（低於這條線不收） */
  floorRatio: 0.7,
  /** 合約每日金額加總 ≤ 事業近 7 日平均日營收 × 這個比例（docs：每集團每日得標金額 ≤ 事業日營收 30%） */
  capShare: 0.3,
  /** 政府案毛利 ≤ 事業日常毛利 × 這個倍數（以參考報價計） */
  marginMult: 1.15,
  /** 參考報價（占預算上限的比例，約等於 NPC 對手的平均報價）：履約成本照它定，報得比它高才賺得更多，壓得比它低就虧 */
  refPrice: 0.88,
  /** 保證金：合約總額的幾成（得標後履約完成才退） */
  depositShare: 0.03,
  /** 同一事業同時最多幾件投標中 */
  maxOpenBids: 3,
  /** 履約出狀況的每日機率（%） */
  slipPct: 4,
  /** 出狀況時罰款：當日合約金額的幾成（進系統，不是別人的收入） */
  slipFine: 0.1,
  /** 談合（圍標）：付給對手的「調整費」（合約總額的幾成，不退） */
  collusionFee: 0.03,
  /** 開標時被稽查的機率（%）＝基本值＋每次談合紀錄加的，上限 */
  auditBase: 3,
  auditPerPast: 1,
  auditCap: 15,
  /** 被查到：罰款（合約總額的幾成）與指名停止天數 */
  auditFine: 0.1,
  banDays: 10,
  /** 投標、撤標時商場時間最多能落後伺服器多少 tick（玩家互搶要看得到彼此的投標） */
  maxLagTicks: 288,
};

export const GRADE_ORDER: TenderGrade[] = ["D", "C", "B", "A"];
const GRADE_RANK = (g: TenderGrade): number => GRADE_ORDER.indexOf(g);
export const gradeAtLeast = (have: TenderGrade, need: TenderGrade): boolean => GRADE_RANK(have) >= GRADE_RANK(need);

export interface Issuer {
  id: string;
  name: string;
  /** 所在都道府縣代碼 */
  pref: string;
}

/** 虛構部局（府縣市名稱是真的，部局名稱是編的）。第一版只有近畿；事業擴張到其他地方後再加 */
export const ISSUERS: Issuer[] = [
  { id: "iss:osaka-urban", name: "大阪府 都市再生整備部", pref: "osaka" },
  { id: "iss:osaka-city-econ", name: "大阪市 経済振興局", pref: "osaka" },
  { id: "iss:osaka-bosai", name: "大阪府 危機管理室", pref: "osaka" },
  { id: "iss:hyogo-kobe", name: "神戸市 みなと振興局", pref: "hyogo" },
  { id: "iss:hyogo-pref", name: "兵庫県 産業労働部", pref: "hyogo" },
  { id: "iss:kyoto-city", name: "京都市 観光文化局", pref: "kyoto" },
  { id: "iss:kyoto-pref", name: "京都府 商工労働観光部", pref: "kyoto" },
  { id: "iss:nara-pref", name: "奈良県 くらし創造部", pref: "nara" },
  { id: "iss:wakayama-pref", name: "和歌山県 商工観光労働部", pref: "wakayama" },
  { id: "iss:kinki-bureau", name: "近畿産業振興局", pref: "osaka" },
];

/**
 * 地方發案方（2026-12-02）：近畿以外各地方的虛構部局（府縣市名稱是真的）。
 * 不放進 ISSUERS——ISSUERS 的長度決定既有標案的發案方抽選，動它會讓已公告的標案換發案方；
 * 地方案是另外加碼的公告（編號 T日-事業-r0），舊標案一件都不變。
 */
export const REGIONAL_ISSUERS: Record<string, Issuer[]> = {
  hokkaido: [
    { id: "iss:hokkaido-pref", name: "北海道 経済部", pref: "hokkaido" },
    { id: "iss:sapporo-city", name: "札幌市 観光文化局", pref: "hokkaido" },
    { id: "iss:hokkaido-bosai", name: "北海道 危機対策局", pref: "hokkaido" },
  ],
  tohoku: [
    { id: "iss:miyagi-pref", name: "宮城県 産業経済部", pref: "miyagi" },
    { id: "iss:sendai-city", name: "仙台市 まちづくり政策局", pref: "miyagi" },
    { id: "iss:fukushima-pref", name: "福島県 復興・産業部", pref: "fukushima" },
    { id: "iss:aomori-pref", name: "青森県 商工労働部", pref: "aomori" },
  ],
  kanto: [
    { id: "iss:tokyo-metro", name: "東京都 産業労働局", pref: "tokyo" },
    { id: "iss:tokyo-bosai", name: "東京都 防災管理室", pref: "tokyo" },
    { id: "iss:yokohama-city", name: "横浜市 都市整備局", pref: "kanagawa" },
    { id: "iss:saitama-pref", name: "埼玉県 企業局", pref: "saitama" },
    { id: "iss:chiba-pref", name: "千葉県 商工労働部", pref: "chiba" },
  ],
  chubu: [
    { id: "iss:aichi-pref", name: "愛知県 経済産業局", pref: "aichi" },
    { id: "iss:nagoya-city", name: "名古屋市 観光文化部", pref: "aichi" },
    { id: "iss:shizuoka-pref", name: "静岡県 交通基盤部", pref: "shizuoka" },
    { id: "iss:niigata-pref", name: "新潟県 産業労働部", pref: "niigata" },
    { id: "iss:nagano-pref", name: "長野県 観光部", pref: "nagano" },
  ],
  chugoku: [
    { id: "iss:hiroshima-pref", name: "広島県 商工労働局", pref: "hiroshima" },
    { id: "iss:okayama-pref", name: "岡山県 産業労働部", pref: "okayama" },
  ],
  shikoku: [
    { id: "iss:kagawa-pref", name: "香川県 交流推進部", pref: "kagawa" },
    { id: "iss:ehime-pref", name: "愛媛県 経済労働部", pref: "ehime" },
  ],
  kyushu: [
    { id: "iss:fukuoka-pref", name: "福岡県 商工部", pref: "fukuoka" },
    { id: "iss:fukuoka-city", name: "福岡市 経済観光文化局", pref: "fukuoka" },
    { id: "iss:kumamoto-pref", name: "熊本県 商工観光労働部", pref: "kumamoto" },
    { id: "iss:kagoshima-pref", name: "鹿児島県 観光・文化スポーツ部", pref: "kagoshima" },
    { id: "iss:oita-pref", name: "大分県 商工観光労働部", pref: "oita" },
  ],
};
export const REGIONAL_KEYS = Object.keys(REGIONAL_ISSUERS);
/** 每個事業每天另外出一件地方案的機率（%）；地方（不含近畿）平均分配，所以每個地方每個事業約每 16 天一件 */
export const REGIONAL_TENDER_PCT = 60;

export interface TenderType {
  id: string;
  /** 事業種類（baseKind） */
  kind: string;
  title: string;
  size: TenderSize;
  /** 每日預算上限的範圍（¥） */
  daily: [number, number];
  /** 履約天數範圍 */
  period: [number, number];
  minGrade: TenderGrade;
  /** 可以出現的發案方（id）；沒寫＝全部 */
  issuers?: string[];
}

const SIZE_DAILY: Record<TenderSize, [number, number]> = { S: [vScale(20_000), vScale(60_000)], M: [vScale(60_000), vScale(180_000)], L: [vScale(180_000), vScale(500_000)] };
const t = (kind: string, id: string, title: string, size: TenderSize, period: [number, number], minGrade: TenderGrade, issuers?: string[]): TenderType => ({
  id: `${kind}:${id}`,
  kind,
  title,
  size,
  daily: SIZE_DAILY[size],
  period,
  minGrade,
  issuers,
});

/** 各事業的標案類型（第一版四個深度事業各 3 種；人力派遣的帳另有一套，之後再接） */
export const TENDER_TYPES: TenderType[] = [
  t("logistics", "disaster-supply", "災後物資輸送", "M", [10, 25], "C", ["iss:osaka-bosai", "iss:hyogo-pref", "iss:kinki-bureau"]),
  t("logistics", "shotengai", "市營商店街配送", "S", [14, 30], "D"),
  t("logistics", "pharma-cold", "藥品冷鏈配送", "L", [20, 40], "B", ["iss:osaka-city-econ", "iss:hyogo-kobe", "iss:kyoto-city"]),
  t("ads", "station-board", "車站與市營設施看板位", "S", [14, 30], "D"),
  t("ads", "tourism", "觀光宣傳案", "M", [10, 25], "C", ["iss:kyoto-city", "iss:nara-pref", "iss:wakayama-pref", "iss:osaka-city-econ"]),
  t("ads", "public-campaign", "公共宣導案（防災與節能）", "M", [10, 20], "C", ["iss:osaka-bosai", "iss:kinki-bureau", "iss:hyogo-pref"]),
  t("hotel", "municipal-onsen", "市營溫泉設施營運委託", "L", [20, 45], "B", ["iss:hyogo-pref", "iss:nara-pref", "iss:wakayama-pref"]),
  t("hotel", "event-lodging", "活動接待案", "S", [7, 14], "D"),
  t("hotel", "group-stay", "公務與研修住宿", "M", [10, 25], "C"),
  t("energy", "public-ppa", "市營設施電力採購（PPA）", "M", [20, 40], "C", ["iss:osaka-urban", "iss:hyogo-kobe", "iss:kyoto-city"]),
  t("energy", "shelter-backup", "避難所備援電力", "S", [14, 30], "D", ["iss:osaka-bosai", "iss:nara-pref", "iss:wakayama-pref"]),
  t("energy", "island-supply", "離島與山間供電", "L", [25, 45], "B", ["iss:wakayama-pref", "iss:hyogo-pref"]),
  // 2026-12-02：後來加的事業也要有政府標案（私鐵、不動產、藝人、藥妝・醫療、科技）；放在陣列尾端，既有種類的抽選不受影響
  t("rail", "commuter-line", "通勤輸送補助路線營運", "M", [20, 40], "C", ["iss:osaka-urban", "iss:hyogo-kobe", "iss:kyoto-city"]),
  t("rail", "event-shuttle", "活動與觀光接駁列車", "S", [7, 14], "D"),
  t("rail", "barrier-free", "車站無障礙整備與營運", "L", [25, 45], "B", ["iss:osaka-urban", "iss:kinki-bureau", "iss:kyoto-pref"]),
  t("estate", "public-housing", "公營住宅管理委託", "M", [20, 40], "C", ["iss:osaka-urban", "iss:hyogo-pref", "iss:nara-pref"]),
  t("estate", "plaza-ops", "站前廣場營運委託", "S", [14, 30], "D"),
  t("estate", "urban-renewal", "公用地再開發", "L", [25, 45], "B", ["iss:osaka-urban", "iss:hyogo-kobe", "iss:kyoto-city"]),
  t("talent", "city-concert", "市民音樂會與節慶演出", "S", [7, 14], "D"),
  t("talent", "tourism-pr", "觀光大使與宣傳活動", "M", [10, 25], "C", ["iss:kyoto-city", "iss:nara-pref", "iss:wakayama-pref", "iss:osaka-city-econ"]),
  t("talent", "expo-stage", "博覽會舞台製作", "L", [20, 40], "B", ["iss:osaka-city-econ", "iss:kinki-bureau"]),
  t("pharma", "health-check", "特定健診事業", "S", [14, 30], "D"),
  t("pharma", "vaccine-drive", "地方防疫與疫苗接種輔助", "M", [10, 25], "C", ["iss:osaka-bosai", "iss:hyogo-pref", "iss:kinki-bureau"]),
  t("pharma", "public-clinic", "公立診所營運受託", "L", [25, 45], "B", ["iss:osaka-city-econ", "iss:hyogo-kobe", "iss:kyoto-city"]),
  t("tech", "public-ec", "地方特產電商平台營運", "S", [14, 30], "D"),
  t("tech", "cashless-voucher", "自治體數位商品券與支付整備", "M", [10, 25], "C", ["iss:osaka-city-econ", "iss:kyoto-city", "iss:nara-pref", "iss:wakayama-pref"]),
  t("tech", "resident-portal", "住民服務入口與繳費平台", "L", [20, 45], "B", ["iss:osaka-urban", "iss:hyogo-kobe", "iss:kyoto-city"]),
  // 7.3b 通信：公共 Wi-Fi 與防災通信（後加，接在最後）
  t("tech", "public-wifi", "公共場所免費 Wi-Fi 整備營運", "S", [10, 25], "D"),
  t("tech", "bosai-comms", "防災行政無線與避難所通信整備", "M", [15, 35], "C", ["iss:osaka-bosai", "iss:hyogo-pref", "iss:kinki-bureau", "iss:wakayama-pref"]),

  // 7.4 外食・食品（接在最後）
  t("food", "school-lunch", "學校營養午餐委託供應", "S", [14, 30], "D"),
  t("food", "bosai-stock", "自治體防災儲備食品與避難所供餐", "M", [10, 25], "C", ["iss:osaka-bosai", "iss:hyogo-pref", "iss:kinki-bureau", "iss:wakayama-pref"]),
  t("food", "expo-catering", "大型活動園區餐飲營運", "L", [20, 45], "B", ["iss:osaka-city-econ", "iss:kinki-bureau", "iss:kyoto-city"]),
];
/** 國家更新新增的案型：另外抽，不動上面舊案的抽選 */
export const NEW_TENDER_TYPES: TenderType[] = [
  t("logistics", "n-s", "學校教材與公文配送", "S", [14, 30], "D"),
  t("logistics", "n-m", "大型活動物資運輸", "M", [10, 25], "C"),
  t("logistics", "n-l", "廣域防災物流據點營運", "L", [25, 45], "B"),
  t("ads", "n-s", "市政刊物版面編製", "S", [14, 30], "D"),
  t("ads", "n-m", "移住定住宣傳案", "M", [10, 25], "C"),
  t("ads", "n-l", "觀光跨年度整合行銷", "L", [25, 45], "B"),
  t("hotel", "n-s", "合宿與修學旅行接待", "S", [14, 30], "D"),
  t("hotel", "n-m", "災害二次避難住宿", "M", [10, 25], "C"),
  t("hotel", "n-l", "國際會議指定住宿", "L", [25, 45], "B"),
  t("energy", "n-s", "路燈 LED 化與維護", "S", [14, 30], "D"),
  t("energy", "n-m", "廢棄物焚化發電收購", "M", [10, 25], "C"),
  t("energy", "n-l", "地域新電力共同營運", "L", [25, 45], "B"),
  t("rail", "n-s", "高齡者乘車優惠代辦", "S", [14, 30], "D"),
  t("rail", "n-m", "廢線代替巴士營運", "M", [10, 25], "C"),
  t("rail", "n-l", "平交道改良工程受託", "L", [25, 45], "B"),
  t("estate", "n-s", "空屋活用媒合", "S", [14, 30], "D"),
  t("estate", "n-m", "舊校舍再利用", "M", [10, 25], "C"),
  t("estate", "n-l", "市役所新廳舍 PFI", "L", [25, 45], "B"),
  t("talent", "n-s", "交通安全宣導大使", "S", [14, 30], "D"),
  t("talent", "n-m", "地方台冠名節目", "M", [10, 25], "C"),
  t("talent", "n-l", "大型藝術祭總製作", "L", [25, 45], "B"),
  t("pharma", "n-s", "高齡者送藥服務", "S", [14, 30], "D"),
  t("pharma", "n-m", "介護預防教室", "M", [10, 25], "C"),
  t("pharma", "n-l", "夜間假日急病中心營運", "L", [25, 45], "B"),
  t("tech", "n-m", "學校平板與網路維護", "M", [10, 25], "C"),
  t("tech", "n-l", "智慧城市資料平台", "L", [25, 45], "B"),
  t("food", "n-s", "高齡者配食服務", "S", [14, 30], "D"),
  t("food", "n-m", "市役所食堂營運", "M", [10, 25], "C"),
  t("food", "n-l", "給食中心整建營運", "L", [25, 45], "B"),
  t("finance", "n-s", "制度融資代辦與稅款代收", "S", [14, 30], "D"),
  t("finance", "n-m", "中小企業振興基金管理與公共債券代銷", "M", [10, 25], "C"),
  t("finance", "n-l", "公營事業融資聯貸與指定代理金融機關", "L", [25, 45], "B"),
];
/** 大幅剩餘才出現的公共工程大案 */
export const WORKS_TYPES: TenderType[] = [
  t("estate", "w-underpass", "站前地下通道整備", "L", [30, 45], "B"),
  t("logistics", "w-hub", "防災物流據點建置", "L", [25, 40], "B"),
  t("energy", "w-solar", "公共建築太陽能改修", "L", [25, 45], "B"),
  t("ads", "w-signage", "城市導覽數位看板", "M", [15, 30], "C"),
  t("tech", "w-cloud", "行政雲端移轉", "L", [30, 45], "B"),
];

/** 每季的財政狀況（伺服器公告、client 從商場狀態帶入）；沒登記的季＝持平，出案和以前一樣 */
const BANDS = new Map<number, FiscalBand>();
export function registerFiscalBands(bands: Record<string, FiscalBand> | undefined): void {
  for (const [q, b] of Object.entries(bands ?? {})) BANDS.set(Number(q), b);
}
export function clearFiscalBands(): void {
  BANDS.clear();
}
const BUDGET_MULT: Record<FiscalBand, number> = { surplus: 1.1, rich: 1.05, normal: 1, tight: 0.95, deficit: 0.9 };

const TYPES_BY_KIND = (kind: string): TenderType[] => TENDER_TYPES.filter((x) => x.kind === kind);
export const TENDER_KINDS = [...new Set(TENDER_TYPES.map((x) => x.kind))];
/** 有新案型的事業（多了金融） */
const NEW_KINDS = [...new Set(NEW_TENDER_TYPES.map((x) => x.kind))];

export interface Rival {
  name: string;
  /** 品質分 0–100 */
  quality: number;
  /** 報價占預算上限的比例 */
  priceRatio: number;
  credit: number;
}

export interface Tender {
  id: string;
  kind: string;
  typeId: string;
  title: string;
  issuer: Issuer;
  size: TenderSize;
  /** 公告日、截止日（遊戲日序；截止日當天開標） */
  announced: number;
  closes: number;
  /** 履約天數 */
  period: number;
  /** 每日預算上限（¥） */
  budget: number;
  minGrade: TenderGrade;
  /** 總合評価權重（和 = 1） */
  weights: { price: number; quality: number; credit: number };
  rivals: Rival[];
  /** 選舉案（D2）：對應的選舉 id（`E<投票日>`）；一般標案沒有 */
  election?: string;
}

export const WORLD_SEED = 0x7e4d3b1;
/** 與 server/src/sim/rng.ts 的 hash32 相同（shared 不能依賴 server） */
export function h32(a: number, b: number): number {
  let h = (a ^ 0x9e3779b9) >>> 0;
  h = Math.imul(h ^ (b >>> 0), 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
export const hs = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h >>> 0;
};
export const rnd = (seed: number, k: number): number => h32(seed, k) / 4294967296;
export const roundTo = (n: number, step: number): number => Math.max(step, Math.round(n / step) * step);

export function rivalPool(): string[] {
  return entitiesOfKind("group").map((e) => e.name);
}

/** 各事業的標案，哪些主業的 NPC 集團是「本行」（出場機率高、品質略好）；D1：NPC 集團有自己的專長 */
export const KIND_SECTORS: Record<string, string[]> = {
  logistics: ["物流宅配", "倉儲", "造船海運", "綜合商社", "汽車"],
  ads: ["廣告媒體", "動漫出版", "電信", "娛樂", "電商支付"],
  hotel: ["飯店", "旅行", "航空", "百貨零售", "外食連鎖"],
  energy: ["電力瓦斯", "再生能源", "水務", "建設", "化學"],
  rail: ["私鐵", "建設", "不動產"],
  estate: ["不動產", "建設", "REIT", "百貨零售"],
  talent: ["娛樂", "動漫出版", "遊戲", "廣告媒體", "旅行"],
  pharma: ["製藥", "藥妝", "醫療器材", "保險"],
  tech: ["資訊科技", "電信", "電商支付", "半導體", "機械機器人"],
  food: ["食品", "飲料", "外食連鎖", "超市便利店", "百貨零售"],
  finance: ["銀行", "保險", "證券"],
};
/** 這個主業的集團對該事業的標案是不是本行 */
export const isSpecialist = (sector: string, kind: string): boolean => (KIND_SECTORS[kind] ?? []).includes(sector);
/** 旗下事業組合（D1 補完 P0）：主業之外，集團旗下還有哪些事業類型的標案也算本行（key＝登記簿 id） */
export const PORTFOLIO: Record<string, string[]> = {
  "g:hokurei_rail": ["ads", "hotel"],
  "g:minato_rail": ["ads", "logistics"],
  "g:yamato_travel": ["hotel", "ads"],
  "g:sorakoh_air": ["hotel", "logistics"],
  "g:momiji_hotels": ["energy"],
  "g:mitsuhashi_trading": ["logistics", "energy"],
  "g:aoba_estate": ["hotel", "energy"],
  "g:takanosu_const": ["energy"],
  "g:hinata_retail": ["logistics", "ads"],
  "g:hakuen_dept": ["ads", "hotel"],
  "g:hoshino_ent": ["ads", "hotel"],
  "g:hikari_renewable": ["energy"],
  "g:kagayaki_ad": ["hotel"],
  "g:hayate_logi": ["energy"],
};
/** 這家集團對該事業的標案是不是本行：主業對口，或旗下事業組合有這一類 */
export const isHome = (groupName: string, kind: string): boolean => {
  const e = entitiesOfKind("group").find((x) => x.name === groupName);
  return !!e && (isSpecialist(e.sector ?? "", kind) || (PORTFOLIO[e.id] ?? []).includes(kind));
};
/** 本行對手的出場機率（%）與品質加成 */
export const SPECIALIST = { pickPct: 60, qualityBonus: 6 } as const;
export const sectorOfGroup = (name: string): string => entitiesOfKind("group").find((e) => e.name === name)?.sector ?? "";

/** 挑這份標案的 NPC 對手（2–4 家；本行的集團六成機率優先）。決定性：只看標案種子與事業種類 */
function pickRivals(sd: number, kind: string): Rival[] {
  const names = rivalPool();
  const specialists = entitiesOfKind("group").filter((e) => isHome(e.name, kind)).map((e) => e.name);
  const nr = 2 + (h32(sd, 6) % 3); // 2–4 家
  const rivals: Rival[] = [];
  const used = new Set<string>();
  for (let r = 0; r < nr && names.length > 0; r++) {
    const pool = specialists.length > 0 && h32(sd, 50 + r) % 100 < SPECIALIST.pickPct ? specialists : names; // 六成機率從本行的集團挑
    let name = pool[h32(sd, 10 + r) % pool.length]!;
    for (let k = 1; used.has(name) && k < 8; k++) name = pool[h32(sd, 10 + r + k * 37) % pool.length]!;
    for (let k = 1; used.has(name) && k < 8; k++) name = names[h32(sd, 10 + r + k * 53) % names.length]!;
    used.add(name);
    rivals.push({
      name,
      quality: Math.min(100, Math.round(38 + rnd(sd, 20 + r) * 40) + (isHome(name, kind) ? SPECIALIST.qualityBonus : 0)),
      priceRatio: round2(0.8 + rnd(sd, 30 + r) * 0.17),
      credit: Math.round(45 + rnd(sd, 40 + r) * 25),
    });
  }
  return rivals;
}

/** 選舉管理委員會（D2 選舉案的發案方；不放進 ISSUERS，免得動到一般標案的發案方抽選） */
export const ELECTION_ISSUERS: Issuer[] = [
  { id: "iss:ec-osaka", name: "大阪府選挙管理委員会", pref: "osaka" },
  { id: "iss:ec-hyogo", name: "兵庫県選挙管理委員会", pref: "hyogo" },
  { id: "iss:ec-kyoto", name: "京都府選挙管理委員会", pref: "kyoto" },
  { id: "iss:ec-nara", name: "奈良県選挙管理委員会", pref: "nara" },
  { id: "iss:ec-wakayama", name: "和歌山県選挙管理委員会", pref: "wakayama" },
];
/** 地方的選舉管理委員會（2026-12-02）：選舉案除了近畿的一件，每個事業另有一件落在隨機一個地方（府縣名稱是真的） */
export const REGIONAL_ELECTION_ISSUERS: Record<string, Issuer> = {
  hokkaido: { id: "iss:ec-hokkaido", name: "北海道選挙管理委員会", pref: "hokkaido" },
  tohoku: { id: "iss:ec-miyagi", name: "宮城県選挙管理委員会", pref: "miyagi" },
  kanto: { id: "iss:ec-tokyo", name: "東京都選挙管理委員会", pref: "tokyo" },
  chubu: { id: "iss:ec-aichi", name: "愛知県選挙管理委員会", pref: "aichi" },
  chugoku: { id: "iss:ec-hiroshima", name: "広島県選挙管理委員会", pref: "hiroshima" },
  shikoku: { id: "iss:ec-kagawa", name: "香川県選挙管理委員会", pref: "kagawa" },
  kyushu: { id: "iss:ec-fukuoka", name: "福岡県選挙管理委員会", pref: "fukuoka" },
};
/** 選舉案：每場選舉公示當天，每個事業各出一件（預算小、毛利薄，但得標的集團品牌 +1） */
export const ELECTION_TENDER = { brandBonus: 1 } as const;
const ELECTION_TYPES: { kind: string; id: string; title: string; size: TenderSize; minGrade: TenderGrade }[] = [
  { kind: "ads", id: "vote-campaign", title: "投票宣導（請去投票）", size: "M", minGrade: "C" },
  { kind: "logistics", id: "ballot-transport", title: "投開票所器材與票匭輸送", size: "M", minGrade: "C" },
  { kind: "hotel", id: "election-lodging", title: "選舉事務人員與開票待機住宿", size: "S", minGrade: "D" },
  { kind: "energy", id: "polling-backup", title: "投開票所備援電力", size: "S", minGrade: "D" },
  { kind: "rail", id: "polling-shuttle", title: "投開票日增班與接駁", size: "S", minGrade: "D" },
  { kind: "pharma", id: "polling-hygiene", title: "投開票所衛生與防疫用品", size: "S", minGrade: "D" },
  { kind: "tech", id: "count-system", title: "開票與選舉人名簿系統營運", size: "M", minGrade: "C" },
  { kind: "food", id: "polling-meals", title: "投開票所工作人員餐飲供應", size: "S", minGrade: "D" },
  { kind: "estate", id: "polling-venue", title: "投開票所會場與用地調度", size: "S", minGrade: "D" },
  { kind: "talent", id: "vote-stage", title: "投票宣導演出與活動", size: "S", minGrade: "D" },
];
export function electionTenders(day: number, e: Election): Tender[] {
  const out: Tender[] = [];
  for (const [i, ty] of ELECTION_TYPES.entries()) {
    const sd = h32(h32(WORLD_SEED, e.vote), hs(ty.kind) + 7);
    const issuer = ELECTION_ISSUERS[h32(sd, 1) % ELECTION_ISSUERS.length]!;
    const range = SIZE_DAILY[ty.size];
    const budget = roundTo((range[0] + rnd(sd, 2) * (range[1] - range[0])) * e.scale, 1000);
    const closes = Math.min(day + TENDER.window, e.vote - 1);
    const period = Math.max(3, e.vote - closes + 2); // 履約要涵蓋投票日與隔天的開票
    const pw = 0.35;
    const cw = 0.2;
    out.push({
      id: `T${day}-${ty.kind}-9`,
      kind: ty.kind,
      typeId: `${ty.kind}:${ty.id}`,
      title: `${e.short}・${ty.title}`,
      issuer,
      size: ty.size,
      announced: day,
      closes,
      period,
      budget,
      minGrade: ty.minGrade,
      weights: { price: pw, credit: cw, quality: round2(1 - pw - cw) },
      rivals: pickRivals(sd, ty.kind).slice(0, 3),
      election: e.id,
    });
    void i;
    // 地方案：另一道骰子，不影響上面近畿案的任何抽選
    const region = REGIONAL_KEYS[h32(sd, 0x7e62) % REGIONAL_KEYS.length]!;
    const rsd = h32(sd, 0x7e63);
    const rIssuer = REGIONAL_ELECTION_ISSUERS[region]!;
    const rBudget = roundTo((range[0] + rnd(rsd, 2) * (range[1] - range[0])) * e.scale, 1000);
    out.push({
      id: `T${day}-${ty.kind}-r9`,
      kind: ty.kind,
      typeId: `${ty.kind}:${ty.id}`,
      title: `${e.short}・${ty.title}`,
      issuer: rIssuer,
      size: ty.size,
      announced: day,
      closes,
      period,
      budget: rBudget,
      minGrade: ty.minGrade,
      weights: { price: pw, credit: cw, quality: round2(1 - pw - cw) },
      rivals: pickRivals(rsd, ty.kind).slice(0, 3),
      election: e.id,
    });
  }
  return out;
}

function makeTender(day: number, kind: string, label: string, sd: number, type: TenderType, issuer: Issuer): Tender {
  const budget = roundTo(type.daily[0] + rnd(sd, 2) * (type.daily[1] - type.daily[0]), 1000);
  const period = type.period[0] + (h32(sd, 3) % (type.period[1] - type.period[0] + 1));
  const pw = 0.45 + rnd(sd, 4) * 0.2; // 價格 45–65%
  const cw = 0.1 + rnd(sd, 5) * 0.1; // 信用 10–20%
  const weights = { price: round2(pw), credit: round2(cw), quality: round2(1 - round2(pw) - round2(cw)) };
  return {
    id: `T${day}-${kind}-${label}`,
    kind,
    typeId: type.id,
    title: type.title,
    issuer,
    size: type.size,
    announced: day,
    closes: day + TENDER.window,
    period,
    budget,
    minGrade: type.minGrade,
    weights,
    rivals: pickRivals(sd, kind),
  };
}

/** 某一天新公告的標案（決定性；每個事業最多 TENDER.maxPerKindPerDay 件近畿案，另加地方案與當天公示的選舉案） */
export function announcedOn(day: number): Tender[] {
  const out: Tender[] = [];
  const band = BANDS.get(govQuarterOf(day)) ?? "normal";
  for (const kind of TENDER_KINDS) {
    const types = TYPES_BY_KIND(kind);
    const base = h32(h32(WORLD_SEED, day), hs(kind));
    const roll = base % 100;
    const n = roll < 40 ? 1 : roll < 55 ? 2 : 0;
    for (let i = 0; i < Math.min(n, TENDER.maxPerKindPerDay); i++) {
      const sd = h32(base, 101 + i);
      const type = types[sd % types.length]!;
      const pool = type.issuers ? ISSUERS.filter((x) => type.issuers!.includes(x.id)) : ISSUERS;
      const issuer = pool[h32(sd, 1) % pool.length]!;
      out.push(makeTender(day, kind, String(i), sd, type, issuer));
    }
    // 地方案：另外一道骰子，不影響上面近畿案的任何抽選
    const rb = h32(base, 0x7e61);
    if (rb % 100 < REGIONAL_TENDER_PCT) {
      const region = REGIONAL_KEYS[h32(rb, 1) % REGIONAL_KEYS.length]!;
      const pool = REGIONAL_ISSUERS[region]!;
      const type = types[h32(rb, 2) % types.length]!;
      out.push(makeTender(day, kind, "r0", h32(rb, 3), type, pool[h32(rb, 4) % pool.length]!));
    }
  }
  // 新案型與財政加開：各用各的骰子
  const near = (label: string, sd: number, type: TenderType): void => {
    const pool = type.issuers ? ISSUERS.filter((x) => type.issuers!.includes(x.id)) : ISSUERS;
    out.push(makeTender(day, type.kind, label, sd, type, pool[h32(sd, 1) % pool.length]!));
  };
  for (const kind of NEW_KINDS) {
    const base = h32(h32(WORLD_SEED, day), hs(kind) ^ 0x4e57);
    const fresh = NEW_TENDER_TYPES.filter((x) => x.kind === kind);
    if (fresh.length && base % 100 < 50) near("n0", h32(base, 1), fresh[h32(base, 2) % fresh.length]!);
    // 寬裕：半數事業多一件；大幅剩餘：每個事業多一件
    const all = [...TYPES_BY_KIND(kind), ...fresh];
    if (band === "surplus" || (band === "rich" && h32(base, 3) % 2 === 0)) near("f0", h32(base, 4), all[h32(base, 5) % all.length]!);
  }
  if (band === "surplus") {
    const sd = h32(h32(WORLD_SEED, day), 0x3075);
    if (sd % 100 < 30) near("w0", h32(sd, 1), WORKS_TYPES[h32(sd, 2) % WORKS_TYPES.length]!);
  }
  if (band === "deficit") {
    const sd = h32(h32(WORLD_SEED, day), 0x5e1);
    const small = NEW_TENDER_TYPES.filter((x) => x.size === "S");
    if (sd % 100 < 30) {
      const type = small[h32(sd, 2) % small.length]!;
      near("e0", h32(sd, 1), { ...type, title: `緊急撙節案：${type.title}` });
    }
  }
  // 吃緊 L 級減半、赤字不出 L 級
  const kept = out.filter((x) => x.size !== "L" || (band === "tight" ? hs(x.id) % 2 === 0 : band !== "deficit"));
  for (const x of kept) x.budget = Math.round(x.budget * BUDGET_MULT[band]);
  for (const e of noticedOn(day)) kept.push(...electionTenders(day, e));
  return kept;
}
export const round2 = (n: number): number => Math.round(n * 100) / 100;

/** 這一天還能投標的案子（已公告、截止日還沒過；今天截止的算最後一天，當天開標前還能投） */
export function openOn(day: number, kind?: string): Tender[] {
  const out: Tender[] = [];
  for (let d = day - TENDER.window; d <= day; d++) for (const x of announcedOn(d)) if ((!kind || x.kind === kind) && x.closes >= day) out.push(x);
  return out;
}

/** 依編號找標案（編號是 `T<公告日>-<種類>-<序>`，直接重算公告日） */
export function tenderById(id: string): Tender | undefined {
  const m = /^T(\d+)-([a-z]+)-([a-z]?\d+)$/.exec(id);
  if (!m) return undefined;
  return announcedOn(Number(m[1])).find((x) => x.id === id);
}

// ───────── 事業的標案帳（存在 GState.tn；沒有就是空的） ─────────
export interface TenderBid {
  tenderId: string;
  /** 報的每日金額（¥） */
  price: number;
  /** 已付的保證金 */
  deposit: number;
  /** 投標當下凍結的品質分與信用分（開標用，避免開標前後自己動手腳） */
  quality: number;
  credit: number;
  at: number;
  /** 談合：最強的對手配合不認真投標（違法，開標時有機率被稽查） */
  collude?: boolean;
  /** 已付的談合費 */
  fee?: number;
  /** 玩家集團互搶（D3）：投標當下的識別碼（同分時大的贏，兩邊算出同樣的結果）與是否在截止當天才投（晚到） */
  nonce?: number;
}
/** 其他玩家集團對同一份標案的投標通知（伺服器寄信，商場自己的時鐘到那刻才收下；開標時一起比分） */
export interface PlayerRival {
  name: string;
  score: number;
  nonce: number;
}
/** 要寄給其他玩家集團的投標通知（模擬端產生，伺服器取走後寄出；withdraw＝撤標） */
export interface RivalNote {
  tenderId: string;
  score: number;
  nonce: number;
  withdraw?: boolean;
}
/** 這份投標的識別碼：商場種子與標案編號的雜湊（同一座商場對同一份標案永遠一樣） */
export const bidNonce = (seed: number, tenderId: string): number => h32(seed >>> 0, hs(tenderId));
export interface TenderContract {
  tenderId: string;
  title: string;
  issuer: string;
  pref: string;
  start: number;
  end: number;
  price: number;
  /** 成本占「預算上限」的比例（簽約當下依事業日常毛利決定） */
  costRatio: number;
  /** 每日履約成本（¥）＝預算上限 × costRatio：工作量由案子決定，不隨報價變，所以壓價會壓縮甚至吃掉毛利 */
  cost: number;
  deposit: number;
  slips: number;
}
export interface TenderResult {
  tenderId: string;
  title: string;
  day: number;
  won: boolean;
  /** 得標的對手（沒得標時） */
  winner?: string;
}
export interface TenderBook {
  bids: Record<string, TenderBid>;
  contracts: TenderContract[];
  /** 履約完成件數（依府縣） */
  done: Record<string, number>;
  /** 違約件數（累計） */
  breach: number;
  recent: TenderResult[];
  /** 指名停止：到這個遊戲日（含）都不能投標 */
  ban?: number;
  /** 談合紀錄（累計次數；越多越容易被稽查） */
  cartel?: number;
  /** 被查獲的次數 */
  caught?: number;
  /** 待寄給其他玩家集團的投標通知（伺服器取走後清空） */
  outbox?: RivalNote[];
}
export const emptyBook = (): TenderBook => ({ bids: {}, contracts: [], done: {}, breach: 0, recent: [] });

/** 入札參加資格：各府縣各自有等級；實績多、沒違約就升。起步是 D */
export function gradeFor(book: TenderBook | undefined, pref: string): TenderGrade {
  const n = (book?.done[pref] ?? 0) - 4 * (book?.breach ?? 0);
  return n >= 12 ? "A" : n >= 6 ? "B" : n >= 2 ? "C" : "D";
}

/** 集團信用分 0–100（起步 50） */
export function creditOf(book: TenderBook | undefined): number {
  const done = Object.values(book?.done ?? {}).reduce((a, b) => a + b, 0);
  return clamp(50 + done * 1.5 - (book?.breach ?? 0) * 10, 0, 100);
}
/** 事業的品質分 0–100：營運紀錄越長、履約越多越高（第一版通用公式，之後各事業可提供自己的） */
export function qualityOf(histDays: number, book: TenderBook | undefined): number {
  const done = Object.values(book?.done ?? {}).reduce((a, b) => a + b, 0);
  return clamp(35 + Math.min(25, histDays * 0.8) + Math.min(25, done * 3) - (book?.breach ?? 0) * 8, 0, 100);
}
const clamp = (n: number, a: number, b: number): number => Math.max(a, Math.min(b, n));

/** 價格分：報價越接近「低價調查基準」越高，報滿預算上限是 0 */
export function priceScore(price: number, budget: number): number {
  const floor = budget * TENDER.floorRatio;
  return clamp(100 * (1 - (price - floor) / (budget - floor)), 0, 100);
}
export function scoreOf(w: Tender["weights"], price: number, budget: number, quality: number, credit: number): number {
  return Math.round((w.price * priceScore(price, budget) + w.quality * quality + w.credit * credit) * 100) / 100;
}

export interface Opening {
  /** 玩家得標（沒投標＝沒有玩家參與） */
  playerWon: boolean;
  playerScore: number;
  winner: string;
  ranking: { name: string; score: number; player?: boolean; other?: boolean; nonce?: number }[];
}
/** 開標：總合評価最高者得標；同分時 NPC 對手優先，玩家之間同分看識別碼（決定性，兩邊算出一樣的結果）。
 *  others＝其他玩家集團的投標通知（D3 互搶）：每座商場拿同一份名單、同一個排序規則，所以兩邊算出同一個得標者 */
export function openBid(tender: Tender, bid: TenderBid, others: PlayerRival[] = []): Opening {
  let ranking: Opening["ranking"] = tender.rivals.map((r) => ({
    name: r.name,
    score: scoreOf(tender.weights, Math.round(tender.budget * r.priceRatio), tender.budget, r.quality, r.credit),
  }));
  // 談合：評分最高的對手配合「不認真投標」（退出競爭）
  if (bid.collude && ranking.length > 0) {
    const top = ranking.reduce((a, b) => (b.score > a.score ? b : a));
    ranking = ranking.filter((x) => x !== top);
  }
  const ps = scoreOf(tender.weights, bid.price, tender.budget, bid.quality, bid.credit);
  for (const o of others) ranking.push({ name: o.name, score: o.score, other: true, nonce: o.nonce });
  ranking.push({ name: "你的事業", score: ps, player: true, nonce: bid.nonce ?? 0 });
  const isP = (x: { player?: boolean; other?: boolean }): boolean => !!x.player || !!x.other;
  ranking.sort((a, b) => {
    return b.score - a.score || (isP(a) && isP(b) ? (b.nonce ?? 0) - (a.nonce ?? 0) : (isP(a) ? 1 : 0) - (isP(b) ? 1 : 0));
  });
  const top = ranking[0]!;
  return { playerWon: !!top.player, playerScore: ps, winner: top.name, ranking };
}

export interface BidCheckCtx {
  day: number;
  /** 事業近 7 日平均日營收（沒營運紀錄＝0） */
  avgRevenue: number;
  /** 事業自己的現金（分配制才有；舊事業用商場現金） */
  cash: number;
  /** 同集團其他事業已經對這份標案投標了 */
  groupAlreadyBid: boolean;
  /** 事業自己的入札等級（物流等）；有值就取代通用的 gradeFor */
  gradeOf?: (pref: string) => TenderGrade | undefined;
}
/** 談合費：合約總額的 5%（不退） */
export const collusionFeeFor = (price: number, period: number): number => Math.round(price * period * TENDER.collusionFee);
/** 這次談合開標時被稽查的機率（%） */
export const auditChance = (book: TenderBook | undefined): number => Math.min(TENDER.auditCap, TENDER.auditBase + TENDER.auditPerPast * (book?.cartel ?? 0));
/** 談合時配合的對手（評分最高的那家） */
export function colluder(tender: Tender): Rival | undefined {
  let best: Rival | undefined;
  let bs = -1;
  for (const r of tender.rivals) {
    const sc = scoreOf(tender.weights, Math.round(tender.budget * r.priceRatio), tender.budget, r.quality, r.credit);
    if (sc > bs) {
      bs = sc;
      best = r;
    }
  }
  return best;
}
export const depositFor = (price: number, period: number): number => Math.round(price * period * TENDER.depositShare);

/** 投標前檢查；回傳錯誤訊息，通過回傳 null */
export function checkBid(book: TenderBook | undefined, tender: Tender, price: number, ctx: BidCheckCtx): string | null {
  if (ctx.day > tender.closes) return "這份標案已經截止";
  if (ctx.day < tender.announced) return "這份標案還沒公告";
  if (book?.bids[tender.id]) return "這份標案已經投過標了";
  if ((book?.ban ?? 0) >= ctx.day) return `指名停止中：到 ${book!.ban} 日為止都不能投標（談合被查獲）`;
  if (ctx.groupAlreadyBid) return "集團裡另一個事業已經對這份標案投標了（同一份標案同集團只能一個事業投標）";
  if (!Number.isFinite(price) || !Number.isInteger(price)) return "報價無效";
  if (price > tender.budget) return `報價不能超過預算上限 ¥${tender.budget.toLocaleString("en-US")}`;
  if (price < Math.ceil(tender.budget * TENDER.floorRatio)) return `報價低於低價調查基準 ¥${Math.ceil(tender.budget * TENDER.floorRatio).toLocaleString("en-US")}，會被判定不適當`;
  const pref = tender.issuer.pref;
  const grade = ctx.gradeOf?.(pref) ?? gradeFor(book, pref);
  if (!gradeAtLeast(grade, tender.minGrade)) return `入札資格不足：這個案子要 ${tender.minGrade} 級以上，你在這個府縣目前是 ${grade} 級`;
  if (Object.keys(book?.bids ?? {}).length >= TENDER.maxOpenBids) return `同時最多投 ${TENDER.maxOpenBids} 件`;
  const active = (book?.contracts ?? []).reduce((a, c) => a + c.price, 0);
  if (ctx.avgRevenue <= 0) return "事業還沒有營運紀錄，無法投標";
  if (active + price > ctx.avgRevenue * TENDER.capShare) return `合約金額會超過事業日營收的 ${Math.round(TENDER.capShare * 100)}%（現有合約 ¥${Math.round(active).toLocaleString("en-US")}/日，上限 ¥${Math.round(ctx.avgRevenue * TENDER.capShare).toLocaleString("en-US")}/日）`;
  const dep = depositFor(price, tender.period);
  if (ctx.cash < dep) return `保證金不足：要 ¥${dep.toLocaleString("en-US")}，事業現金只有 ¥${Math.round(ctx.cash).toLocaleString("en-US")}`;
  return null;
}

/** 事業近 14 日的日常毛利率（沒營運紀錄＝0；不低於 0） */
export function normalMarginOf(hist: { revenue: number; cost: number }[]): number {
  const last = hist.slice(-14);
  const rev = last.reduce((a, r) => a + r.revenue, 0);
  if (rev <= 0) return 0;
  return Math.max(0, last.reduce((a, r) => a + r.revenue - r.cost, 0) / rev);
}

/** 政府案的履約成本占預算上限的比例：照「參考報價」定——報在參考報價時毛利＝日常毛利×1.15（夾在 3%–18%，公共案件薄利穩定）。
 *  工作量由案子決定：報得比參考價高毛利更多（但更容易輸），壓得比它低毛利變負（這就是「低價調查基準」的意義） */
export function contractCostRatio(normalMargin: number): number {
  const m = clamp(normalMargin * TENDER.marginMult, 0.03, 0.18);
  return Math.round(TENDER.refPrice * (1 - m) * 1000) / 1000;
}

/** 報價下的日毛利（¥）與毛利率 */
export function contractMargin(price: number, budget: number, costRatio: number): { perDay: number; rate: number } {
  const cost = Math.round(budget * costRatio);
  return { perDay: price - cost, rate: price > 0 ? (price - cost) / price : 0 };
}
