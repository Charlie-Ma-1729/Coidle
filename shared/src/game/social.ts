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
  author: { key: string; name: string; handle: string; kind: AuthorKind; isNew?: boolean };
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
  /** 看起來像水軍（情報室才看得出來） */
  suspicious?: boolean;
}

/** 虛構居民：固定帳號，會一直出現 */
export const RESIDENTS: readonly { name: string; handle: string }[] = [
  { name: "阿桂", handle: "keiko_sanpo" },
  { name: "通勤族小林", handle: "kobayashi_830" },
  { name: "鰻魚伯", handle: "unagi_ojisan" },
  { name: "みお", handle: "mio_cafe" },
  { name: "育兒中的阿哲", handle: "tetsu_papa" },
  { name: "深夜食客", handle: "midnight_don" },
  { name: "はるか", handle: "haruka_log" },
  { name: "退休老王", handle: "wang_retired" },
  { name: "背包客莉亞", handle: "lia_onroad" },
  { name: "社區媽媽淑芬", handle: "shufen_note" },
  { name: "高校生ゆうと", handle: "yuto_2nen" },
  { name: "上班族阿翔", handle: "sho_work" },
  { name: "收據收藏家", handle: "receipt_box" },
  { name: "散步的柴犬家", handle: "shiba_walk" },
  { name: "便當研究生", handle: "bento_lab" },
  { name: "古著控小雪", handle: "yuki_furugi" },
  { name: "街角觀察員", handle: "machikado_k" },
  { name: "章魚燒同好會", handle: "tako_club" },
  { name: "加班的工程師", handle: "nightbuild_t" },
  { name: "愛逛的阿嬤", handle: "obaa_stroll" },
];
export const MEDIA_ACCOUNT = { key: "w:weekly", name: "週刊町角", handle: "machikado_weekly" } as const;

export type FactTopic = "dirty" | "stockout" | "service" | "equipment" | "good" | "busy" | "weather" | "daily";
export const COMPLAINT_TOPICS: readonly FactTopic[] = ["dirty", "stockout", "service", "equipment"];

/** 手寫範本。{mall} 換成商場名 */
export const TEMPLATES: Record<FactTopic, readonly string[]> = {
  dirty: ["今天去{mall}，地板黏黏的，走過去有聲音⋯⋯", "{mall}的桌子好像很久沒擦了，坐下去又站起來。 #打掃一下", "{mall}的洗手間今天讓人有點卻步。"],
  stockout: ["特地跑去{mall}結果想買的賣完了，白走一趟。", "{mall}架上空空的，是在大掃除嗎？ #缺貨", "又沒貨。{mall}的補貨是不是忘了按？"],
  service: ["最近對{mall}的印象不太好，講不上來哪裡怪。", "鄰居都在說{mall}變了，我也這麼覺得。", "{mall}的口碑好像一直往下掉。 #有點失望"],
  equipment: ["{mall}的手扶梯又停了，走樓梯當運動。", "{mall}燈管一直閃，眼睛好累。 #該修了", "{mall}的冷氣聲音大到像要起飛。"],
  good: ["{mall}最近好舒服，乾淨又好逛。 #推薦", "帶家人去{mall}，每個人都找到喜歡的東西。", "下班繞去{mall}，心情整個好起來。"],
  busy: ["今天{mall}人超多，排隊排到懷疑人生，但值得。", "{mall}熱鬧得像祭典。 #人潮"],
  weather: ["這種天氣就是要躲進商場裡。", "出門忘了帶傘，只好再多逛一圈。"],
  daily: ["今天晚餐想不到要吃什麼。", "車站前的燈亮起來的時候最有下班感。 #日常", "存錢計畫第三天，已經破功。"],
};

export const hashtagsOf = (text: string): string[] => [...new Set([...text.matchAll(/#([^\s#，。！？、]{1,20})/g)].map((m) => m[1]!))];
