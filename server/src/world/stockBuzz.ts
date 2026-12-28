// 町聲聊上市公司：居民的熱門話題讓股價在貼文出現的同一刻跳動（看到貼文才買已經來不及）；
// 玩家發文提到公司名並帶好惡，下一個交易日小推一把。影響值落庫在 market_buzz，價格引擎照著算（決定性）。
import { STOCK_GROUPS, type StockGroup } from "@coidle/shared";

/** 居民話題的跳動幅度（%） */
export const RESIDENT_PCT: [number, number] = [1.5, 4];
/** 玩家一則貼文的幅度（%）與每家公司每個交易日的合計上限；平均低於來回手續費 1%，洗文賺不到 */
export const PLAYER_PCT: [number, number] = [0.4, 1.3];
export const PLAYER_CAP = 1.5;

export interface StockSlot {
  day: number;
  /** 交易日裡的第幾個價格步（0..109） */
  step: number;
  /** 那一步的真實時間 */
  at: number;
}

export interface StockBoard {
  /** 下一個交易日裡的一個時間點（那天的價格還沒算） */
  nextSlot(r: number): StockSlot;
  add(company: string, slot: StockSlot, pct: number, source: "resident" | "player"): void;
  playerTotal(company: string, day: number): number;
}

const LEAD: Record<"good" | "bad", string[]> = {
  good: [
    "{n} 最近真的有在做事，身邊好幾個人都改用他們家了。",
    "剛聽到朋友說 {n} 這季訂單接到手軟，加班加不完。",
    "{n} 的服務比去年好太多，難得想幫一家公司講話。",
    "通勤路上看到 {n} 又在徵人，擴得很快耶。",
    "本來不看好 {n}，實際用過以後收回前言。",
    "{n} 這次的新企劃很有誠意，感覺會紅。",
    "我阿姨在跟 {n} 做生意，說付款準時、人也客氣。",
    "{n} 的門口今天排到轉角，上次看到這種陣仗是好幾年前。",
  ],
  bad: [
    "{n} 最近怎麼回事，打電話去沒人接。",
    "聽說 {n} 內部在大搬風，認識的人上週離職了。",
    "{n} 的東西品質掉得有點明顯，不是只有我這樣覺得吧？",
    "今天被 {n} 的服務氣到，下次不會再找他們。",
    "有人在傳 {n} 的大客戶要換廠商了。",
    "{n} 漲價漲得理直氣壯，內容卻縮水。",
    "路過 {n} 的營業所，晚上燈全暗，以前都加班到很晚的。",
    "{n} 這次的公告寫得含含糊糊，越看越不放心。",
  ],
};
const REPLY: Record<"good" | "bad", string[]> = {
  good: ["我也有感覺，最近口碑很穩。", "難怪這幾天一直有人提。", "先觀察一下，不過聽起來不錯。", "他們家現場的人真的很認真。", "早知道年初就注意了。", "希望不是曇花一現。"],
  bad: ["我也遇到一樣的狀況。", "難怪最近風向不太對。", "再看看吧，希望只是一時的。", "客服那邊真的很卡。", "有持股的朋友臉很臭。", "之前就覺得怪怪的。"],
};
export const BUZZ_TEXT = { LEAD, REPLY };

const GOOD = /(好棒|很棒|不錯|推薦|大推|超推|喜歡|看好|讚|厲害|成長|大賺|會漲|要漲|用心|滿意|支持)/;
const BAD = /(很爛|超爛|爛|很差|太差|不好|不推|別買|地雷|看壞|會跌|要跌|失望|生氣|黑心|踩雷|倒閉|出事|虧)/;

/** 這段話在講哪家上市公司、是好話還是壞話；沒提到或看不出好惡回 null */
export function readOpinion(text: string): { company: StockGroup; good: boolean } | null {
  const company = STOCK_GROUPS.find((g) => text.includes(g.name) || text.includes(g.name.replace(/グループ$|ホールディングス$/, "")));
  if (!company) return null;
  if (BAD.test(text)) return { company, good: false };
  return GOOD.test(text) ? { company, good: true } : null;
}
