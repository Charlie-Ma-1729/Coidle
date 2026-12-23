// 虛擬社群「町聲」：貼文的型別、限制、虛構居民與手寫範本（AI 不能用時的備援）。
// 原則：貼文是遊戲事實的呈現；數值效果一律由引擎依「類型」決定，不看文字內容。見 docs/frontend-community-plan.md

export const SOCIAL = {
  name: "町聲",
  maxLength: 140,
  /** 每座商場的官方帳號多久能發一則（1 遊戲日） */
  postCooldownMs: 4 * 3_600_000,
  /** 每人每 24 小時可回覆／引用幾則 */
  repliesPerDay: 20,
  /** 回覆客訴有口碑加成的次數上限（每座商場每 24 小時） */
  rewardedRepliesPerDay: 3,
  /** 居民貼文的批次間隔 */
  batchMs: 4 * 3_600_000,
  /** 貼文保留天數（真實時間） */
  keepDays: 14,
  /** 抱怨貼文多久內可以當成做文章的把柄來源 */
  evidenceMs: 24 * 3_600_000,
} as const;

export type PostType = "promo" | "notice" | "apology" | "talk";
export const POST_TYPES: readonly { id: PostType; name: string; hint: string; traffic: number; rep: number }[] = [
  { id: "promo", name: "宣傳", hint: "1 遊戲日內客流 +2%", traffic: 1.02, rep: 0 },
  { id: "notice", name: "公告", hint: "1 遊戲日內客流 +1%、口碑微升", traffic: 1.01, rep: 0.3 },
  { id: "apology", name: "道歉", hint: "口碑 +1", traffic: 1, rep: 1 },
  { id: "talk", name: "閒聊", hint: "口碑 +0.5", traffic: 1, rep: 0.5 },
];
export const REPLY_REWARD_REP = 0.5;
export const isPostType = (v: unknown): v is PostType => POST_TYPES.some((t) => t.id === v);

export type AuthorKind = "resident" | "mall" | "media" | "anon";
export type PostKind = PostType | "chatter" | "complaint" | "praise" | "news" | "troll" | "smear" | "reply";

export interface SocialPostView {
  id: number;
  ts: number;
  author: { key: string; name: string; handle: string; kind: AuthorKind };
  text: string;
  kind: PostKind;
  about?: { key: string; name: string };
  replyTo?: number;
  quote?: { id: number; name: string; text: string };
  likes: number;
  reposts: number;
  replies: number;
  liked?: boolean;
  reposted?: boolean;
  mine?: boolean;
  /** 已經追蹤這個帳號 */
  followed?: boolean;
  /** 只有自己看得到的審核狀態 */
  pending?: boolean;
}

/** 虛構居民：固定帳號，會一直出現 */
// ── 居民：每座商場附近有固定的 5 位常客，只講自己那一帶的事（不會今天在關東、下一刻在關西）
export const LOCALS_PER_MALL = 5;
const NICK_TITLE = ["", "愛吃的", "散步中的", "加班的", "早起的", "愛逛的", "悠哉的", "忙碌的", "怕熱的", "存錢中的", "夜貓", "育兒中的"];
const NICK_NAME: [string, string][] = [
  ["阿桂", "keiko"], ["小林", "koba"], ["鰻魚伯", "unagi"], ["みお", "mio"], ["阿哲", "tetsu"], ["はるか", "haruka"], ["老王", "wang"], ["莉亞", "lia"], ["淑芬", "shufen"], ["ゆうと", "yuto"],
  ["阿翔", "sho"], ["小雪", "yuki"], ["美咲", "misaki"], ["健太", "kenta"], ["阿明", "ming"], ["佳佳", "jia"], ["大輔", "daisuke"], ["由美", "yumi"], ["志豪", "hao"], ["雅婷", "tina"],
  ["蓮", "ren"], ["さくら", "sakura"], ["阿宏", "hong"], ["怡君", "yijun"], ["翔太", "shota"], ["凜", "rin"], ["小菜", "nana"], ["阿福", "fuku"], ["千尋", "chihiro"], ["柏翰", "han"],
];
export interface Resident {
  key: string;
  name: string;
  handle: string;
}
/** 這座商場（名錄代號 m:<id>／n:<id>）附近的常客；同一個代號永遠是同一批人 */
export function localsOf(mallKey: string): Resident[] {
  const n = Number(mallKey.slice(2)) * 2 + (mallKey.startsWith("n:") ? 1 : 0);
  const total = NICK_TITLE.length * NICK_NAME.length;
  return Array.from({ length: LOCALS_PER_MALL }, (_, i) => {
    const x = ((n * LOCALS_PER_MALL + i) * 97) % total; // 97 與總數互質：相鄰商場的名字打散又不重複
    const [name, roman] = NICK_NAME[x % NICK_NAME.length]!;
    return { key: `r:${mallKey}:${i}`, name: `${NICK_TITLE[Math.floor(x / NICK_NAME.length)]}${name}`, handle: `${roman}_${n}${i}` };
  });
}

// ── 偶爾出遠門：去程 → 停留幾天 → 回家，期間不會出現在家附近
/** 每位居民每 10 遊戲日最多一趟，一趟 3 天 */
const TRIP_BLOCK = 10;
const TRIP_DAYS = 3;
const TRIP_CHANCE = 0.2;
export interface Trip {
  start: number;
  end: number;
  /** 挑目的地用的固定亂數 */
  pick: number;
}
const hashOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
/** 這位居民在第 day 個遊戲日是否在旅途中 */
export function tripOf(residentKey: string, day: number): Trip | null {
  const block = Math.floor(day / TRIP_BLOCK);
  const h = hashOf(`${residentKey}#${block}`);
  if (h % 100 >= TRIP_CHANCE * 100) return null;
  const start = block * TRIP_BLOCK + 1 + ((h >>> 8) % (TRIP_BLOCK - TRIP_DAYS - 1));
  const end = start + TRIP_DAYS - 1;
  return day >= start && day <= end ? { start, end, pick: h >>> 16 } : null;
}
export type TripPhase = "depart" | "stay" | "back";
/** 旅程的這個時刻該講哪一種話；在路上（還沒到、還沒進家門）回 null */
export function tripPhase(trip: Trip, day: number, hour: number): TripPhase | null {
  if (day === trip.start) return hour >= 7 && hour < 12 ? "depart" : hour >= 15 ? "stay" : null;
  if (day === trip.end) return hour >= 8 && hour < 15 ? "stay" : hour >= 19 ? "back" : null;
  return hour >= 8 ? "stay" : null;
}
export const TRAVEL_LINES: Record<TripPhase, readonly string[]> = {
  depart: ["出發！去{to}玩幾天。 #旅行", "行李收好了，{to}我來了。", "請了假，要去{to}走走。 #旅行"],
  stay: ["到{to}了，空氣聞起來就不一樣。 #旅行", "在{to}迷了一下路，但也不錯。", "{to}的小吃停不下來。 #旅行", "在{to}走了一整天，腳好痠。", "{to}的{mall}比想像中好逛。 #旅行"],
  back: ["回到家了，果然自己的床最好睡。", "從{to}回來，行李還懶得拆。 #旅行"],
};

// ── 講的話要對得上當下：時間與天氣
const WHEN: [RegExp, (h: number) => boolean][] = [
  [/早餐|早安|一大早|早上|早晨/, (h) => h >= 6 && h < 11],
  [/通勤|上班路上|趕電車/, (h) => h >= 7 && h < 10],
  [/午餐|午飯|中午|午休/, (h) => h >= 11 && h < 15],
  [/下午/, (h) => h >= 13 && h < 18],
  [/下班|晚餐|晚飯|傍晚/, (h) => h >= 17 && h < 22],
  [/宵夜|半夜|深夜|睡不著|睡前/, (h) => h >= 22 || h < 4],
  // 講「剛去了店裡」的話只能出現在營業時間
  [/今天去|今天.{0,8}人|繞去|特地跑去|剛(去|在|從)|排隊/, (h) => h >= 10 && h < 22],
];
const RAINY = /下雨|雨天|雨聲|這場雨|雨好|淋濕|帶傘|撐傘/;
const SUNNY = /大太陽|好曬|天氣真好|好天氣|放晴|曬衣服/;
/** 這句話在這個小時、這種天氣下說得通嗎（wet＝正在下雨或下雪） */
export function fitsMoment(text: string, hour: number, wet: boolean): boolean {
  if (RAINY.test(text) && !wet) return false;
  if (SUNNY.test(text) && (wet || hour < 7 || hour >= 17)) return false;
  return WHEN.every(([re, ok]) => !re.test(text) || ok(hour));
}

export const MEDIA_ACCOUNT = { key: "w:weekly", name: "週刊町角", handle: "machikado_weekly" } as const;

export type FactTopic = "dirty" | "stockout" | "service" | "equipment" | "good" | "busy" | "weather" | "daily";
export const COMPLAINT_TOPICS: readonly FactTopic[] = ["dirty", "stockout", "service", "equipment"];

/** 手寫範本。{mall} 換成商場名 */
export const TEMPLATES: Record<FactTopic, readonly string[]> = {
  dirty: ["今天去{mall}，地板黏黏的，走過去有聲音⋯⋯", "{mall}的桌子好像很久沒擦了，坐下去又站起來。 #打掃一下", "{mall}的洗手間今天讓人有點卻步。"],
  stockout: ["特地跑去{mall}結果想買的賣完了，白走一趟。", "{mall}架上空空的，是在大掃除嗎？ #缺貨", "又沒貨。{mall}是不是忘了叫貨啊？"],
  service: ["最近對{mall}的印象不太好，講不上來哪裡怪。", "鄰居都在說{mall}變了，我也這麼覺得。", "{mall}的口碑好像一直往下掉。 #有點失望"],
  equipment: ["{mall}的手扶梯又停了，走樓梯當運動。", "{mall}燈管一直閃，眼睛好累。 #該修了", "{mall}的冷氣聲音大到像要起飛。"],
  good: ["{mall}最近好舒服，乾淨又好逛。 #推薦", "帶家人去{mall}，每個人都找到喜歡的東西。", "下班繞去{mall}，心情整個好起來。"],
  busy: ["今天{mall}人超多，排隊排到懷疑人生，但值得。", "{mall}熱鬧得像祭典。 #人潮"],
  weather: [
    "這場雨下不停，還是躲進室內好了。",
    "出門忘了帶傘，只好再多逛一圈。",
    "下雨天就想喝點熱的。 #雨天",
    "天氣真好，想出去走走。",
    "大太陽好曬，沿著騎樓走。",
    "今天的風吹起來很舒服。",
  ],
  daily: [
    "早安，今天也要加油。",
    "早上的電車一如往常地擠。通勤辛苦了。",
    "早餐吃了飯糰，滿足。 #日常",
    "一大早就被鄰居家的狗叫醒。",
    "午餐想不到要吃什麼。",
    "午休趴十分鐘，整個人活過來。",
    "中午的便當店排好長。",
    "下午好睏，需要咖啡。 #日常",
    "下午的陽台曬衣服，順便發呆。",
    "終於下班了。",
    "晚餐自己煮，結果鹽放太多。",
    "傍晚的天空顏色好漂亮。",
    "車站前的燈亮起來的時候最有下班感。 #日常",
    "半夜肚子餓，宵夜要不要吃呢。",
    "睡不著，開始整理手機相簿。",
    "深夜的便利商店總是讓人安心。",
    "存錢計畫第三天，已經破功。",
    "追的劇終於完結了，有點空虛。",
    "想去泡個溫泉。",
    "最近開始學做菜，廚房像戰場。",
    "陽台的番茄終於紅了一顆。 #日常",
    "手機電量剩 3%，心跳加速。",
    "下雨聲聽起來很好睡。",
  ],
};

export const hashtagsOf = (text: string): string[] => [...new Set([...text.matchAll(/#([^\s#，。！？、]{1,20})/g)].map((m) => m[1]!))];
