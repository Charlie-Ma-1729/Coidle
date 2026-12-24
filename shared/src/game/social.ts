// 虛擬社群「町聲」：貼文的型別、限制、虛構居民與手寫範本（AI 不能用時的備援）。
// 原則：貼文是遊戲事實的呈現；數值效果一律由引擎依「類型」決定，不看文字內容。見 docs/frontend-community-plan.md

export const SOCIAL = {
  name: "町聲",
  maxLength: 140,
  /** 每座商場的官方帳號多久能發一則（1 遊戲日） */
  postCooldownMs: 2 * 3_600_000,
  /** 回覆客訴有口碑加成的次數上限（每座商場每 24 小時） */
  rewardedRepliesPerDay: 3,
  /** 個人帳號（發文不限時間）：暱稱長度、改名間隔 */
  personNameMax: 12,
  personRenameMs: 7 * 86_400_000,
  /** 公開自介字數；AI 對每個真人的長期記憶：幾條、每條幾字 */
  bioMax: 100,
  memoryFacts: 12,
  memoryChars: 40,
  /** 個人貼文對生意的影響比官方帳號小：當天每則累加，伺服器換日時結算一次；客流最多 ±1%、口碑最多 ±0.5 */
  personTraffic: 0.01,
  personRep: 0.5,
  /** 居民貼文的批次間隔 */
  batchMs: 4 * 3_600_000,
  /** 貼文保留天數（真實時間） */
  keepDays: 14,
  /** 抱怨貼文多久內可以當成做文章的把柄來源 */
  evidenceMs: 24 * 3_600_000,
  /** 和居民聊起來帶的客：每次客流加多少、每座商場每 24 小時幾次 */
  chatTraffic: 1.005,
  chatBoostsPerDay: 4,
  /** 同一座商場每 24 小時最多幾則貼文會得到居民接話 */
  answersPerDay: 12,
  /** 別家幫忙推（引用、回覆）、同盟同天都發宣傳：雙方各加這麼多，同一對每天一次 */
  pairTraffic: 1.005,
  /** 貼文得到幾位不同玩家按讚或轉發算熱門，以及熱門的加成 */
  hotUsers: 2,
  hotTraffic: 1.01,
  /** 吵架：話題帶來的人潮，和街坊站哪邊造成的口碑增減（一座商場每天最多一次） */
  /** 風向持續天數；有利／不利／兩邊都不討好時的客流倍率與每日評價星等增減 */
  feudDays: 2,
  feudTraffic: { won: 1.03, lost: 0.97, both: 1.01 },
  feudStars: { won: 0.5, lost: -0.8, both: -0.3 },
  feudRepWin: 0.5,
  feudRepLose: -0.8,
  feudRepBoth: -0.4,
  /** 事業帳號發宣傳：該事業一個遊戲日的營收倍率；集團帳號發宣傳：旗下商場一個遊戲日的客流倍率 */
  venturePromo: 1.02,
  groupPromoTraffic: 1.01,
  /** 集團／事業帳號發文累積的集團品牌分數（同一帳號的發文冷卻即是上限） */
  brandPoints: { promo: 0.2, notice: 0.3, apology: 0.2, talk: 0.1 },
} as const;

export type PostType = "promo" | "notice" | "apology" | "talk";
export const POST_TYPES: readonly { id: PostType; name: string; hint: string; traffic: number; rep: number }[] = [
  { id: "promo", name: "宣傳", hint: "店裡沒狀況時客流 +2%（假日再 +1%）；缺貨、髒亂還宣傳會掉口碑", traffic: 1.02, rep: 0 },
  { id: "notice", name: "公告", hint: "口碑微升；下雨或假日前發，客流再 +1%", traffic: 1.01, rep: 0.3 },
  { id: "apology", name: "道歉", hint: "最近被抱怨且已改善：口碑 +1.5；沒事道歉沒效果", traffic: 1, rep: 1 },
  { id: "talk", name: "閒聊", hint: "口碑 +0.5", traffic: 1, rep: 0.5 },
];
export const REPLY_REWARD_REP = 0.5;
export const isPostType = (v: unknown): v is PostType => POST_TYPES.some((t) => t.id === v);

export type AuthorKind = "resident" | "mall" | "media" | "anon" | "person";
export type PostKind = PostType | "chatter" | "complaint" | "praise" | "news" | "troll" | "smear" | "reply";

export interface SocialPostView {
  id: number;
  ts: number;
  /** owns：個人帳號公開的身分（哪個集團或商場） */
  author: { key: string; name: string; handle: string; kind: AuthorKind; owns?: string };
  text: string;
  kind: PostKind;
  about?: { key: string; name: string };
  replyTo?: number;
  quote?: { id: number; name: string; text: string };
  likes: number;
  reposts: number;
  replies: number;
  /** 串文：時間軸上直接接在貼文下面的回覆 */
  thread?: SocialPostView[];
  liked?: boolean;
  reposted?: boolean;
  mine?: boolean;
  /** 已經追蹤這個帳號 */
  followed?: boolean;
  /** 只有自己看得到的審核狀態 */
  pending?: boolean;
}

/** 虛構居民：固定帳號，會一直出現 */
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

export type FactTopic = "dirty" | "stockout" | "service" | "equipment" | "rowdy" | "good" | "busy" | "weather" | "daily";
export const COMPLAINT_TOPICS: readonly FactTopic[] = ["dirty", "stockout", "service", "equipment", "rowdy"];

/** 手寫範本。{mall} 換成商場名 */
/** 生活話題（daily）不在這裡：由居民自己的作息與興趣決定，見 residents.ts */
export const TEMPLATES: Record<Exclude<FactTopic, "daily">, readonly string[]> = {
  dirty: [
    "今天去{mall}，地板黏黏的，走過去有聲音⋯⋯",
    "{mall}的桌子好像很久沒擦了，坐下去又站起來。 #打掃一下",
    "{mall}的洗手間今天讓人有點卻步。",
    "在{mall}的走道踩到不知道什麼，鞋底黏到現在。",
    "{mall}的垃圾桶滿出來了，旁邊還疊了三個杯子。",
    "想在{mall}坐一下，椅子上有別人的飯粒。",
    "{mall}今天有股說不上來的味道。",
    "扶了一下{mall}的欄杆，立刻想找地方洗手。",
    "{mall}的玻璃上全是手印，看不清楚裡面賣什麼。",
  ],
  stockout: [
    "特地跑去{mall}結果想買的賣完了，白走一趟。",
    "{mall}架上空空的，是在大掃除嗎？ #缺貨",
    "在{mall}問店員，回我「那個剛好沒了」。剛好啊。",
    "想買的東西在{mall}只剩一張價格牌。",
    "{mall}的招牌口味又掛上「本日完售」。",
    "清單上三樣，{mall}只湊到一樣。",
    "本來想請朋友吃，{mall}說賣完了，只好改喝白開水。",
    "在{mall}的櫃子前站了很久，還是沒有等到它長出來。",
    "{mall}今天的選擇好少，拿了第二想要的回家。",
    "衝著那一味去{mall}，結果跟空盤子對看。",
    "{mall}是不是進貨量抓太少了？熱門的都沒有。",
  ],
  service: [
    "最近對{mall}的印象不太好，講不上來哪裡怪。",
    "鄰居都在說{mall}變了，我也這麼覺得。",
    "{mall}的口碑好像一直往下掉。 #有點失望",
    "以前約人都約{mall}，現在會猶豫一下。",
    "朋友問我{mall}值不值得去，我停頓了好幾秒。",
    "{mall}給人的感覺，跟剛開的時候不太一樣了。",
    "不是哪一件事，就是越來越不想繞去{mall}。",
    "{mall}要加油啊，老客人都看在眼裡。",
  ],
  equipment: [
    "{mall}的手扶梯又停了，走樓梯當運動。",
    "{mall}燈管一直閃，眼睛好累。 #該修了",
    "{mall}的冷氣聲音大到像要起飛。",
    "{mall}的自動門要揮兩次手才肯開。",
    "在{mall}等電梯等到可以背完菜單。",
    "{mall}天花板在滴水，下面擺了個水桶。",
    "{mall}的廣播音響破音，聽起來像外星通訊。",
    "{mall}洗手台的水龍頭，不是不出水就是噴一身。",
  ],
  rowdy: [
    "剛剛{mall}裡有一群人大吵大鬧，嚇得我趕快走開。",
    "{mall}走道被一票人佔住，過都過不去。 #傻眼",
    "有人在{mall}拍桌大罵，整層樓都在看。",
    "帶著東西經過{mall}，聽到吼聲就繞道了。",
    "{mall}今天氣氛好差，有人亂丟垃圾還嗆路人。",
    "在{mall}遇到鬧事的，店員一臉快哭出來。",
    "{mall}是不是惹到誰了？一群人賴著不走。",
  ],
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
};

export const hashtagsOf = (text: string): string[] => [...new Set([...text.matchAll(/#([^\s#，。！？、]{1,20})/g)].map((m) => m[1]!))];
