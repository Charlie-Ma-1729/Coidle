import POOL from "./virtual.names.json";
// 虛擬玩家（docs/virtual-players.md）：純函式與旋鈕。伺服器的控制器（server/src/virtual/）使用；
// 畫面上完全不會出現「虛擬」「NPC」字樣，只有管理室看得到。

export type VirtualPolicy = "diligent" | "periodic" | "lazy" | "chaotic";

/** 人格：建立時抽籤，之後少變 */
export interface VirtualPersona {
  policy: VirtualPolicy;
  /** 最常上線的小時（日本時間 0–23） */
  peakHour: number;
  /** 上線時間的離散程度（小時） */
  spread: number;
  /** 平均一天上線幾次（真實日） */
  visitsPerDay: number;
  /** 犯錯率：每個指令被漏掉的機率 */
  mistake: number;
  /** 擴張野心 0–1：想開幾座商場、想不想成立集團 */
  ambition: number;
  /** 最多想開幾座商場 */
  maxMalls: number;
  /** 想成立集團 */
  wantsGroup: boolean;
  /** 棄坑日（真實天；0＝不棄坑） */
  lifespanDays: number;
  /** 離線處理偏好：客訴態度與星數回覆（沿用 GuestPrefs） */
  stance: "soft" | "balanced" | "firm";
  autoReply: boolean;
}

/** 預設值；上限與每日加入量可由管理室覆寫（存資料庫，熱更新） */
export const VIRTUAL = {
  /** 總開關：關閉＝完全是舊的 NPC 行為 */
  enabled: true,
  /** 起始人數（含 8 位舊 NPC 轉換） */
  startCount: 10,
  /** 人數上限（管理室可改） */
  maxPlayers: 30,
  /** 管理室最多能把上限調到多少 */
  hardMax: 100,
  /** 每真實日最多自動加入幾位（管理室可改；0＝關閉自動加入） */
  joinPerDay: 3,
  joinPerDayMax: 20,
  /** 平均每真實日自動加入幾位（上限內抽籤） */
  joinMeanPerDay: 1,
  /** 每次排程最多處理幾位虛擬玩家（效能預算） */
  maxPerTick: 6,
  /** 每位虛擬玩家最多同時有幾座商場（硬上限） */
  maxMallsHard: 6,
  /** 每個車站虛擬商場最多占容量的比例，且至少留幾個名額給真人 */
  stationShare: 0.4,
  stationKeepFree: 2,
  /** 虛擬玩家對真人的單日買入上限（占錢包現金的比例） */
  buyCapShare: 0.1,
} as const;

/** 小型確定性亂數（mulberry32）；控制器自己的決定用，不碰引擎 */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rnd: () => number, xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length) % xs.length]!;

/** 抽一個人格：強度分層約 10% 全勤強敵、30% 週期型、40% 偷懶型、20% 混亂 */
export function makePersona(rnd: () => number, opts: { policy?: VirtualPolicy; strong?: boolean; lifespanPool?: number[] } = {}): VirtualPersona {
  const r = rnd();
  const policy: VirtualPolicy = opts.policy ?? (opts.strong ? "diligent" : r < 0.1 ? "diligent" : r < 0.4 ? "periodic" : r < 0.8 ? "lazy" : "chaotic");
  const ambition = Math.round(rnd() * 100) / 100;
  const maxMalls = policy === "chaotic" ? 1 : Math.min(6, 1 + Math.floor(ambition * 4.4 + (policy === "diligent" ? 1 : 0)));
  const visits = policy === "diligent" ? 2.2 + rnd() * 1.6 : policy === "periodic" ? 1 + rnd() * 1.2 : policy === "lazy" ? 0.35 + rnd() * 0.5 : 0.5 + rnd() * 1.2;
  return {
    policy,
    peakHour: pick(rnd, [8, 12, 13, 19, 21, 22, 23, 0, 1]),
    spread: 1 + rnd() * 3,
    visitsPerDay: Math.round(visits * 100) / 100,
    mistake: policy === "diligent" ? 0.02 + rnd() * 0.05 : policy === "periodic" ? 0.05 + rnd() * 0.1 : policy === "lazy" ? 0.1 + rnd() * 0.2 : 0.2 + rnd() * 0.2,
    ambition,
    maxMalls,
    wantsGroup: policy !== "chaotic" && ambition > 0.55 && rnd() < 0.7,
    // 約 1/3 兩週內棄坑、1/3 兩個月內、其餘長期（正式資料校正前的預設，見 docs/virtual-players.md §5.3）
    lifespanDays: (() => {
      // 真人資料夠多時，從真人的實際「玩多久」抽（0＝長期不棄坑）
      if (opts.lifespanPool && opts.lifespanPool.length >= 20) return opts.lifespanPool[Math.floor(rnd() * opts.lifespanPool.length) % opts.lifespanPool.length]!;
      const q = rnd();
      return q < 0.33 ? 4 + Math.floor(rnd() * 10) : q < 0.66 ? 14 + Math.floor(rnd() * 46) : 0;
    })(),
    stance: pick(rnd, ["soft", "balanced", "balanced", "firm"] as const),
    autoReply: rnd() < 0.6,
  };
}

/** 下一次上線的真實時間（毫秒）：照人格的尖峰時段與頻率抽 */
export function nextVisitAt(p: VirtualPersona, nowMs: number, rnd: () => number): number {
  const gapMs = (24 / Math.max(0.2, p.visitsPerDay)) * 3_600_000 * (0.5 + rnd());
  const base = nowMs + gapMs;
  // 對齊到「那天的尖峰時段附近」（日本時間 = UTC+9）
  const jstDayStart = Math.floor((base + 9 * 3_600_000) / 86_400_000) * 86_400_000 - 9 * 3_600_000;
  const offsetH = p.peakHour + (rnd() + rnd() + rnd() - 1.5) * p.spread * 1.6;
  const at = jstDayStart + offsetH * 3_600_000;
  return Math.max(nowMs + 10 * 60_000, at < nowMs + 10 * 60_000 ? at + 86_400_000 : at);
}

// ───────── 名字 ─────────
const GIVEN = ["ゆうき", "はると", "あおい", "みなと", "さくら", "れん", "ひなた", "そうた", "ことは", "りく", "なぎ", "めい", "かいと", "ゆず", "しおり", "たくみ", "のぞみ", "こうた", "あかね", "ようへい", "はるか", "だいき", "ちひろ", "まこと", "かれん", "しょうた", "みお", "けいた", "ゆま", "つばさ", "りな", "ひろと", "あやの", "そら", "ゆいと", "まなみ", "たいが", "ふうか", "けんじ", "なつき", "りょう", "みさき", "しゅん", "ももか", "だいすけ", "いずみ", "りゅう", "あんず", "とおる", "ふみや", "かなで", "せいじ", "みく", "はやて", "ゆきの", "おとは", "こはる", "じん", "なおき", "ほのか", "れいな", "ゆりか", "いっせい", "まひろ", "きょうこ", "たかし", "さち"];
const KANJI = ["悠樹", "陽翔", "葵", "湊", "咲良", "蓮", "陽向", "颯太", "琴葉", "陸", "凪", "芽依", "海斗", "柚", "栞", "匠", "望", "航太", "茜", "洋平", "遥", "大輝", "千尋", "誠", "花恋", "翔太", "澪", "圭太", "由真", "翼", "莉奈", "大翔", "彩乃", "空", "結斗", "愛美", "大雅", "楓花", "健二", "夏樹", "涼", "岬", "隼", "桃香", "大介", "泉", "竜", "通", "文也", "奏", "誠司", "美久", "颯", "直樹", "穂花", "玲奈", "由梨香", "一誠", "真央", "京子", "孝", "幸"];
const HANDLE_A = ["Kita", "Mori", "Aoba", "Hoshi", "Nami", "Tori", "Yuki", "Sora", "Kawa", "Hana", "Tsuki", "Nagi", "Riku", "Ume", "Shio", "Take", "Fuji", "Kumo", "Ame", "Kaze", "Mizu", "Hikari", "Ao", "Aka", "Kuro", "Shiro", "Tomo", "Ryo", "Ken", "Mai", "Rin", "Nao", "Yu", "Ten", "Kai", "Natsu", "Fuyu", "Haru", "Aki"];
const HANDLE_B = ["shop", "mall", "san", "kun", "chan", "market", "_t", "77", "01", "dev", "go", "run", "plus", "2", "_jp", "88", "_x", "tan", "ya", "store", "life", "123", "_o"];
const TW = ["小雨", "阿哲", "晴天", "大熊", "米粒", "夜貓", "阿宏", "海豚", "冬瓜", "小綠", "老陳", "泡芙", "阿豪", "月見", "鯨魚", "阿凱", "小魚", "布丁", "柚子", "阿德", "咖啡", "小橘", "阿翔", "雲朵", "拿鐵", "阿傑", "麻糬", "小白", "阿嘉", "星星", "阿福", "芒果", "奶茶", "小黑", "阿哲哥", "蘋果", "豆花", "阿龍", "彩虹", "小花", "阿志", "蝸牛", "阿偉", "企鵝", "小太陽", "薯條", "阿忠", "小夏", "鹽酥雞", "阿明", "檸檬", "小山", "阿隆", "抹茶", "阿銘", "小熊", "波波", "阿杰", "年糕", "小安", "肉圓", "蛋餅", "阿森", "小玉", "貓咪", "阿成", "起司"];

/** 虛擬玩家的暱稱（風格與真人暱稱的混合，長度 2–10 字） */
export type NameScript = "latin" | "kana" | "han";
/** 暱稱的主要字種（有假名算日文、有漢字算漢字、其餘算拉丁） */
export function scriptOf(s: string): NameScript {
  if (/[\u3040-\u30ff]/.test(s)) return "kana";
  if (/[\u3400-\u9fff]/.test(s)) return "han";
  return "latin";
}
/** 真人暱稱的字種分布（由伺服器統計後傳入；沒有就用預設的混合風格） */
export interface NameStyle {
  latin: number;
  kana: number;
  han: number;
}
export function makeDisplayName(rnd: () => number, style?: NameStyle): string {
  // 有真人分布就照分布挑字種，再從（名字庫＋詞庫組合）裡抽該字種的名字
  if (style) {
    const total = style.latin + style.kana + style.han;
    if (total > 0) {
      const q = rnd() * total;
      const want: NameScript = q < style.latin ? "latin" : q < style.latin + style.kana ? "kana" : "han";
      for (let i = 0; i < 12; i++) {
        const c = makeDisplayName(rnd);
        if (scriptOf(c) === want) return c;
      }
    }
  }
  // 一半來自 AI 生成（Claude 審過）的名字庫，其餘由詞庫組合
  if (POOL.nick.length > 0 && rnd() < 0.5) return pick(rnd, POOL.nick);
  const r = rnd();
  if (r < 0.28) return pick(rnd, GIVEN);
  if (r < 0.5) {
    const k = pick(rnd, KANJI);
    return k + (k.length < 2 || rnd() < 0.4 ? "さん" : "");
  }
  if (r < 0.75) return pick(rnd, HANDLE_A) + pick(rnd, HANDLE_B);
  return pick(rnd, TW) + (rnd() < 0.3 ? String(Math.floor(rnd() * 99)) : "");
}

const PLACE = ["潮見", "丘上", "北門", "灣岸", "青葉", "若草", "朝霧", "星見", "白川", "緑丘", "夕凪", "銀杏", "櫻坂", "風町", "錦糸", "千歲", "海風", "高砂", "日向", "雲雀", "松風", "蒼井", "梅林", "月島", "常盤", "八幡", "朝日", "三日月", "神樂", "柳橋", "靑山", "岬", "霞", "明石", "鶴見", "緑町", "港南", "東雲", "花園", "若松", "汐留", "鷹野", "桃山", "白砂", "清水", "瀧野", "羽衣", "浜風", "小町", "福壽", "瑞穗", "紅葉", "南風", "大橋", "夢見", "光ヶ丘", "北斗", "岩井", "朱雀", "玉川", "三宝", "杜之", "水無月", "天神橋", "野分", "磯子", "楠木", "桔梗", "雪見", "緑風", "錦町", "志摩", "薰風"];
const MALL_SUFFIX = ["廣場", "購物城", "商店街", "大樓", "百貨", "之森", "市集", "通", "Mall", "Plaza", "Terrace", "Walk", "站前街", "中心", "本館", "ARCADE", "橫丁", "銀座", "城", "Square", "Court", "Place", "ビル", "館", "Hills", "Park", "小徑", "街區"];
const GROUP_A = ["晨星", "北辰", "蒼穹", "朝日", "雲雀", "千代", "松葉", "明和", "大和", "豐穗", "久遠", "若葉", "瑞穗", "天城", "青嵐", "紫苑", "白鷺", "常磐", "八雲", "碧海", "紅梅", "光洋", "銀河", "清和", "星海", "東光", "日輪", "三葉", "翠嵐", "錦繡", "滄浪", "朝霧", "豐國", "瑞光", "玉響", "鳳翔"];
const GROUP_B = ["控股", "集團", "商事", "企業", "開發", "實業", "Holdings", "Group", "興業", "產業", "商會", "ホールディングス", "総合"];

export function makeMallName(rnd: () => number): string {
  if (POOL.mall.length > 0 && rnd() < 0.5) return pick(rnd, POOL.mall);
  return pick(rnd, PLACE) + pick(rnd, MALL_SUFFIX);
}
export function makeGroupName(rnd: () => number): string {
  if (POOL.group.length > 0 && rnd() < 0.5) return pick(rnd, POOL.group);
  return pick(rnd, GROUP_A) + pick(rnd, GROUP_B);
}
