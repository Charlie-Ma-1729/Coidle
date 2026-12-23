// 町聲的居民：每個人固定住在一座商場附近，有身分（作息）、興趣，偶爾出遠門。
// 他發什麼文由「這個時候在過什麼生活」決定，而不是隨機抽一句。全部由代號推算，不用存資料。
import { calendarDay } from "./calendar";

export type JobId = "office" | "sales" | "student" | "shop" | "parent" | "retiree" | "night" | "rich";
export type HobbyId = "ramen" | "dog" | "plants" | "drama" | "photo" | "cafe" | "cook" | "run" | "books" | "games";

/** 一天裡的一段：這段時間在做什麼、有沒有空（能逛商場、聊興趣）、這時候會說的話。沒被任何一段涵蓋的時間在睡覺 */
export interface Block {
  from: number;
  to: number;
  doing: string;
  free: boolean;
  lines: readonly string[];
}
const b = (from: number, to: number, doing: string, free: boolean, ...lines: string[]): Block => ({ from, to, doing, free, lines });

interface TripHabit {
  /** 每幾個遊戲日最多一趟、機率、幾天 */
  every: number;
  chance: number;
  days: number;
  /** 只能在休假日出發／只在上班日出發 */
  start: "off" | "work" | "any";
  style: "leisure" | "business" | "luxury";
}
interface JobDef {
  label: string;
  titles: [string, string];
  work: readonly Block[];
  off: readonly Block[];
  trip: TripHabit;
}

export const RESIDENT_JOBS: Record<JobId, JobDef> = {
  office: {
    label: "固定上下班的上班族",
    titles: ["加班的", "通勤族"],
    trip: { every: 14, chance: 0.12, days: 3, start: "off", style: "leisure" },
    work: [
      b(7, 9, "通勤", false, "通勤的電車一如往常地擠。", "早上差點坐過站。", "一大早的鬧鐘是世界上最殘忍的聲音。"),
      b(9, 12, "上班", false, "早上的會開到懷疑人生。", "信箱一打開就不想關心世界了。"),
      b(12, 13, "午休", true, "午餐想不到要吃什麼。", "午休趴十分鐘，整個人活過來。", "中午的便當店排好長。"),
      b(13, 18, "上班", false, "下午好睏，需要咖啡。", "下午三點，意志力歸零。"),
      b(18, 23, "下班後", true, "終於下班了。", "下班路上的風很舒服。", "晚餐隨便解決，累到不想動。", "車站前的燈亮起來的時候最有下班感。"),
    ],
    off: [
      b(9, 12, "假日早上", true, "假日睡到自然醒，賺到。", "早上洗衣服，順便大掃除。"),
      b(12, 18, "假日出門", true, "假日就是要出門晃晃。", "午餐吃得很慢，這才叫假日。"),
      b(18, 24, "假日晚上", true, "假日怎麼一下就晚上了。", "晚餐自己煮，結果鹽放太多。"),
    ],
  },
  sales: {
    label: "常跑外地出差的業務",
    titles: ["跑業務的", "拖行李箱的"],
    trip: { every: 5, chance: 0.7, days: 2, start: "work", style: "business" },
    work: [
      b(6, 9, "趕車", false, "一大早趕電車，早餐只能用吞的。", "公事包裡又塞了三份資料。"),
      b(9, 12, "拜訪客戶", false, "早上跑了兩家客戶，鞋底在抗議。"),
      b(12, 14, "外食午餐", true, "午餐在客戶公司附近隨便吃，意外好吃。"),
      b(14, 19, "拜訪客戶", false, "下午的提案過了！", "客戶說再考慮看看，也就是沒下文。"),
      b(19, 24, "收工", true, "今天走了兩萬步，全是工作。", "下班只想癱在沙發上。"),
    ],
    off: [b(10, 14, "補眠", true, "假日補眠補到中午。"), b(14, 23, "休息", true, "難得不用提行李的一天。", "在家附近走走就很滿足。")],
  },
  student: {
    label: "學生",
    titles: ["高校生", "大學生"],
    trip: { every: 20, chance: 0.15, days: 3, start: "off", style: "leisure" },
    work: [
      b(7, 8, "上學路上", false, "上學路上邊走邊背單字。"),
      b(8, 12, "上課", false, "第一堂課的意識還在床上。"),
      b(12, 13, "午休", false, "午休被同學拉去合作社搶麵包。", "便當裡有炸雞，今天贏了。"),
      b(13, 16, "上課", false, "下午的數學課，時間是靜止的。"),
      b(16, 20, "放學後", true, "放學了，跟同學去晃晃。", "社團練完腿快不是自己的。"),
      b(20, 24, "讀書", false, "作業寫不完，先滑一下手機。", "明天要小考，現在才開始看。"),
    ],
    off: [b(10, 13, "睡晚", true, "假日的早上是不存在的。"), b(13, 21, "出去玩", true, "跟同學約出來，結果大家都遲到。", "零用錢又見底了。"), b(21, 24, "耍廢", true, "作業明天再說。")],
  },
  shop: {
    label: "排班的店員",
    titles: ["排班的", "打工的"],
    trip: { every: 14, chance: 0.1, days: 2, start: "off", style: "leisure" },
    work: [
      b(8, 10, "上班前", false, "早班前先灌一杯咖啡。"),
      b(10, 15, "顧店", false, "站了一早上，小腿很硬。"),
      b(15, 16, "休息時間", true, "休息時間躲起來吃點心。"),
      b(16, 20, "顧店", false, "今天遇到很客氣的客人，被治癒了。"),
      b(20, 24, "下班後", true, "下班了，腳不是自己的。", "晚飯拖到現在才吃。"),
    ],
    off: [b(10, 18, "排休", true, "平日排休的好處：哪裡都不擠。", "難得排休，睡到飽。"), b(18, 23, "排休", true, "明天又要上班了。")],
  },
  parent: {
    label: "帶小孩的家長",
    titles: ["育兒中的", "忙碌的"],
    trip: { every: 20, chance: 0.12, days: 3, start: "off", style: "leisure" },
    work: [
      b(6, 9, "送小孩", false, "早上叫小孩起床，比上班還累。", "終於把小孩送出門。"),
      b(10, 12, "採買", true, "趁小孩不在趕快去採買。"),
      b(12, 15, "空檔", true, "一個人吃午餐，安靜得有點不習慣。"),
      b(15, 18, "接小孩", false, "接小孩放學，路上問了一百個為什麼。"),
      b(18, 22, "晚餐洗澡", false, "晚餐又被嫌青菜太多。", "洗澡大戰結束。"),
      b(22, 24, "自己的時間", true, "小孩睡了，現在才是我的時間。"),
    ],
    off: [b(8, 12, "陪小孩", false, "假日一大早就被小孩跳醒。"), b(12, 19, "全家出門", true, "全家出門，推車跟大包小包。", "小孩玩到不肯回家。"), b(19, 23, "收尾", false, "小孩秒睡，我也快了。")],
  },
  retiree: {
    label: "退休的長輩",
    titles: ["退休的", "悠哉的"],
    trip: { every: 14, chance: 0.15, days: 4, start: "any", style: "leisure" },
    work: [
      b(5, 8, "早起散步", true, "早上公園的體操又多了新面孔。", "一大早的空氣最好。"),
      b(8, 12, "市場", true, "市場的菜今天很漂亮。", "跟鄰居聊到忘了時間。"),
      b(12, 14, "午休", false, "午餐後瞇一下。"),
      b(14, 18, "下午閒晃", true, "下午泡壺茶，看看報紙。", "膝蓋今天很爭氣。"),
      b(18, 21, "晚上", false, "晚飯吃得清淡一點。", "孫子打電話來，心情很好。"),
    ],
    off: [b(5, 8, "早起散步", true, "假日早上路上很安靜。"), b(8, 18, "閒晃", true, "假日到處都是人，慢慢走就好。"), b(18, 21, "晚上", false, "晚飯後早早休息。")],
  },
  night: {
    label: "上夜班的人",
    titles: ["夜貓", "夜班的"],
    trip: { every: 14, chance: 0.1, days: 3, start: "off", style: "leisure" },
    work: [
      b(0, 6, "值班", false, "半夜的值班室只剩冰箱的聲音。", "深夜的自動販賣機是我的同事。"),
      b(6, 9, "收工回家", false, "收工，跟趕著出門的人反方向走。", "天亮了，我要去睡了。"),
      b(16, 19, "剛起床", true, "傍晚才起床，感覺賺到又虧到。", "鬧鐘響的時候，太陽都快下山了。"),
      b(19, 22, "出門前", true, "出勤前先吃飽。"),
      b(22, 24, "值班", false, "深夜班開始，咖啡第一杯。"),
    ],
    off: [b(14, 19, "放假", true, "放假也改不回正常作息。"), b(19, 24, "放假", true, "深夜才是精神最好的時候。"), b(0, 4, "放假熬夜", true, "半夜肚子餓，宵夜要不要吃呢。", "睡不著，開始整理手機相簿。")],
  },
  rich: {
    label: "手頭寬裕、常出遊的人",
    titles: ["愛旅行的", "享受生活的"],
    trip: { every: 7, chance: 0.65, days: 4, start: "any", style: "luxury" },
    work: [
      b(9, 12, "慢慢起床", true, "早餐在陽台慢慢吃。", "早上去做了按摩。"),
      b(12, 18, "下午行程", true, "午餐訂到了想很久的那家。", "下午看了個展覽，很值得。"),
      b(18, 24, "晚上", true, "晚餐開了一瓶好酒。", "又在看下一趟的機票了。"),
    ],
    off: [b(9, 18, "假日", true, "假日人多，在家喝茶就好。"), b(18, 24, "假日晚上", true, "朋友聚餐，聊到很晚。")],
  },
};

/** 興趣：有空的時候會聊；dry＝只有沒下雨才說得出口 */
export const HOBBIES: Record<HobbyId, { label: string; lines: readonly string[]; dry?: readonly string[] }> = {
  ramen: { label: "吃拉麵", lines: ["最近在收集各家醬油拉麵的心得。", "湯頭喝到見底，罪惡但幸福。"] },
  dog: { label: "養狗", lines: ["我家狗看到牽繩就原地轉圈。", "狗狗今天把拖鞋藏起來了。"], dry: ["帶狗去河堤跑了一圈。"] },
  plants: { label: "種植物", lines: ["陽台的番茄終於紅了一顆。", "多肉又被我澆太多水了。"] },
  drama: { label: "追劇", lines: ["追的劇完結了，有點空虛。", "說好只看一集。"] },
  photo: { label: "拍照", lines: ["整理照片整理到忘了時間。", "想換鏡頭，錢包說不行。"], dry: ["路邊的貓願意讓我拍，感恩。"] },
  cafe: { label: "跑咖啡店", lines: ["又發現一家座位很舒服的咖啡店。", "手沖的酸味我終於喝得懂了。"] },
  cook: { label: "做菜", lines: ["最近在練高湯，廚房像戰場。", "滷了一鍋，三天不用煩惱吃什麼。"] },
  run: { label: "慢跑", lines: ["新跑鞋到了，還捨不得弄髒。"], dry: ["今天跑了五公里，舒服。"] },
  books: { label: "看書", lines: ["書堆得比看得快。", "一本小說看到捨不得看完。"] },
  games: { label: "打電動", lines: ["那一關卡了三天，今天終於過了。", "說好只打一場。"] },
};

const JOB_IDS = Object.keys(RESIDENT_JOBS) as JobId[];
const HOBBY_IDS = Object.keys(HOBBIES) as HobbyId[];
const NICK_NAME: [string, string][] = [
  ["阿桂", "keiko"], ["小林", "koba"], ["みお", "mio"], ["阿哲", "tetsu"], ["はるか", "haruka"], ["莉亞", "lia"], ["淑芬", "shufen"],
  ["阿翔", "sho"], ["小雪", "yuki"], ["美咲", "misaki"], ["健太", "kenta"], ["阿明", "ming"], ["佳佳", "jia"], ["大輔", "daisuke"],
  ["由美", "yumi"], ["志豪", "hao"], ["雅婷", "tina"], ["蓮", "ren"], ["さくら", "sakura"], ["阿宏", "hong"], ["怡君", "yijun"],
  ["翔太", "shota"], ["凜", "rin"], ["小菜", "nana"], ["阿福", "fuku"], ["千尋", "chihiro"], ["柏翰", "han"], ["阿澤", "taku"],
];

export interface Resident {
  key: string;
  name: string;
  handle: string;
  job: JobId;
  hobby: HobbyId;
  /** 話多程度（0–1）：有人什麼都發，有人一個月冒一次泡 */
  talk: number;
}
const TALK = [0.1, 0.2, 0.35, 0.6, 1] as const;
/** 跟當下在忙什麼無關、誰都可能突然冒出來的一句 */
export const MUSINGS: readonly string[] = [
  "突然好想吃鹹的。", "手機相簿清了半天，一張都捨不得刪。", "有些歌一聽就回到十年前。", "最近物價是不是偷偷漲了。",
  "又忘記帶環保袋。", "想換個髮型，想了三個月。", "今天沒什麼事，就是想說一下。", "好久沒跟老朋友聯絡了。",
  "冰箱裡到底為什麼有三罐美乃滋。", "存錢好難。", "有推薦的枕頭嗎？", "想養貓，但房東不想。",
];
export const LOCALS_PER_MALL = 5;
/** 這座商場（名錄代號 m:<id>／n:<id>）附近的常客；同一個代號永遠是同一批人，身分彼此不同 */
export function localsOf(mallKey: string): Resident[] {
  const n = Number(mallKey.slice(2)) * 2 + (mallKey.startsWith("n:") ? 1 : 0);
  return Array.from({ length: LOCALS_PER_MALL }, (_, i) => {
    const x = n * LOCALS_PER_MALL + i;
    const [nick, roman] = NICK_NAME[(x * 11) % NICK_NAME.length]!; // 11 與人數互質：打散又不重複
    const job = JOB_IDS[x % JOB_IDS.length]!;
    const round = Math.floor(x / NICK_NAME.length) % 3; // 第一輪直接叫名字，之後才加稱呼區分
    const title = round === 0 ? "" : RESIDENT_JOBS[job].titles[round - 1]!;
    return { key: `r:${mallKey}:${i}`, name: `${title}${nick}`, handle: `${roman}_${n}${i}`, job, hobby: HOBBY_IDS[(x * 3 + n) % HOBBY_IDS.length]!, talk: TALK[hashOf(`talk:${mallKey}:${i}`) % TALK.length]! };
  });
}
/** 由帳號代號找回居民 */
export function residentByKey(key: string): Resident | undefined {
  const cut = key.lastIndexOf(":");
  return key.startsWith("r:") ? localsOf(key.slice(2, cut))[Number(key.slice(cut + 1))] : undefined;
}

/** 這個人在第 day 天、hour 點在做什麼；null＝在睡覺 */
export function blockAt(r: Resident, day: number, hour: number): Block | null {
  const job = RESIDENT_JOBS[r.job];
  return (calendarDay(day).offDay ? job.off : job.work).find((x) => hour >= x.from && hour < x.to) ?? null;
}

// ── 出遠門：去程 → 停留 → 回家，期間不會出現在家附近
export interface Trip {
  start: number;
  end: number;
  style: TripHabit["style"];
  /** 挑目的地用的固定亂數 */
  pick: number;
}
const hashOf = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
};
export function tripOf(residentKey: string, day: number): Trip | null {
  const r = residentByKey(residentKey);
  if (!r) return null;
  const t = RESIDENT_JOBS[r.job].trip;
  const block = Math.floor(day / t.every);
  const h = hashOf(`${residentKey}#${block}`);
  if (h % 100 >= t.chance * 100) return null;
  // 出發日只挑合理的那幾天（學生不會平日翹課去玩、出差在上班日出發）
  const starts: number[] = [];
  for (let d = block * t.every; d + t.days < (block + 1) * t.every; d++) if (t.start === "any" || calendarDay(d).offDay === (t.start === "off")) starts.push(d);
  if (starts.length === 0) return null;
  const start = starts[(h >>> 8) % starts.length]!;
  const end = start + t.days - 1;
  return day >= start && day <= end ? { start, end, style: t.style, pick: h >>> 16 } : null;
}
export type TripPhase = "depart" | "stay" | "back";
/** 旅程的這個時刻該講哪一種話；在路上或在睡覺回 null */
export function tripPhase(trip: Trip, day: number, hour: number): TripPhase | null {
  if (day === trip.start) return hour >= 7 && hour < 12 ? "depart" : hour >= 15 ? "stay" : null;
  if (day === trip.end) return hour >= 8 && hour < 15 ? "stay" : hour >= 19 ? "back" : null;
  return hour >= 8 ? "stay" : null;
}
export const TRAVEL_LINES: Record<Trip["style"], Record<TripPhase, readonly string[]>> = {
  leisure: {
    depart: ["出發！去{to}玩幾天。 #旅行", "行李收好了，{to}我來了。"],
    stay: ["到{to}了，空氣聞起來就不一樣。 #旅行", "在{to}迷了一下路，但也不錯。", "{to}的小吃停不下來。 #旅行", "在{to}走了一整天，腳好痠。", "{to}的{mall}比想像中好逛。 #旅行"],
    back: ["回到家了，果然自己的床最好睡。", "從{to}回來，行李還懶得拆。"],
  },
  business: {
    depart: ["又要出差了，這次跑{to}。 #出差", "拖著行李箱往{to}出發。"],
    stay: ["{to}的客戶比想像中好聊。 #出差", "商務旅館的床，熟悉的硬度。", "出差的樂趣只剩找{to}的好吃的。", "趁空檔去{mall}買伴手禮。 #出差"],
    back: ["{to}出差結束，終於回家。 #出差", "回到家第一件事是脫皮鞋。"],
  },
  luxury: {
    depart: ["這次去{to}住幾晚，放空。 #旅行", "臨時想吃{to}的料理，就出發了。"],
    stay: ["{to}的溫泉旅館太舒服，不想回去。 #旅行", "在{to}吃了一頓很奢侈的晚餐。", "{to}的{mall}逛一圈，行李箱又要滿了。 #旅行", "睡到自然醒，窗外是{to}。"],
    back: ["從{to}回來了，下一趟去哪好呢。 #旅行", "玩回來最大的敵人是洗衣服。"],
  },
};
