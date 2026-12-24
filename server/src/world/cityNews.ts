import { OBSERVANCES, SITE_ZONES, TICKS_PER_HOUR, dayWeather, holidayOf, worldEventsOnDay, ymdOfDay, type SiteZoneId } from "@coidle/shared";

// 週刊町角的生活新聞：跟著遊戲世界的日期、時段、天氣、節慶走，和商場無關的事也報。
// 由（遊戲日, 時刻, 地區）決定，同樣的輸入寫出同樣的新聞，停機或剛上線時可以照時間補回去。

/** 每個遊戲日出刊的時刻；MAIN 是補舊聞時只出的那幾班 */
export const NEWS_HOURS = [6, 8, 10, 12, 14, 16, 18, 20, 22];
export const MAIN_HOURS = [6, 10, 14, 20];

export interface CityItem {
  text: string;
  /** 軟性題材：可以請 AI 換個寫法、加點細節 */
  story: boolean;
}

const MONTHLY: Record<number, readonly string[]> = {
  1: ["神社前的初詣隊伍排到了轉角，甜酒攤生意很好。", "站前商店街掛出福袋，一早就有人抱著兩大袋回家。", "街坊在空地搗麻糬，路過的人都分到一小塊。"],
  2: ["節分將近，超商門口堆起了炒豆子和惠方卷的預購單。", "手作巧克力教室場場額滿，老師說今年男學生特別多。", "河堤的梅花開了幾枝，已經有人帶相機去守著。"],
  3: ["畢業季到了，車站前常看到抱著花束的學生。", "搬家卡車在住宅區排隊，紙箱店說這週最忙。", "女兒節的人偶擺進了老街櫥窗，吸引不少人停下來看。"],
  4: ["河岸的櫻花滿開，藍色野餐墊一早就鋪滿了。", "穿著新制服的新鮮人擠進早班電車，看起來還有點緊張。", "賞花便當熱賣，熟食店臨時多請了兩個人。"],
  5: ["住宅區掛起鯉魚旗，風一大整排游得很起勁。", "連假收心不易，站前咖啡店的早班客人都在打哈欠。", "市民農園開放認領，小番茄苗一下子就被領光。"],
  6: ["神社旁的紫陽花開了，下過雨顏色更漂亮。", "梅雨季雨傘熱銷，車站的愛心傘架幾乎空了。", "梅子上市，街坊阿嬤們又開始比誰的梅酒好喝。"],
  7: ["老街掛起風鈴，走過去叮叮噹噹的。", "夏祭的燈籠架起來了，町內會正在徵抬神轎的人手。", "刨冰店掛出旗子，第一天就排了人。"],
  8: ["河岸煙火大會的好位置，下午就有人去占了。", "暑假的圖書館自習室一位難求。", "盆舞的練習聲從公園傳來，路過的人忍不住跟著拍手。"],
  9: ["賞月糰子上架，和菓子店說今年想吃栗子口味的人很多。", "暑氣漸退，傍晚散步的人明顯變多了。", "防災日前後，不少住戶在清點避難包。"],
  10: ["小學運動會登場，家長天沒亮就去排觀賽位置。", "秋祭的太鼓聲響了一整天，屋台的炒麵香到隔壁街。", "烤地瓜的叫賣車回來了。"],
  11: ["公園的銀杏黃了，拍照的人排成一列。", "紅葉名所的臨時公車班班客滿。", "鍋物食材熱賣，白菜價格成了街坊話題。"],
  12: ["站前的聖誕燈飾點亮，下班的人都放慢了腳步。", "忘年會旺季，末班電車比平常擠。", "大掃除用品賣得好，清潔劑貨架補了又空。"],
};

const STORIES = [
  "商店街走失的三花貓找到了，原來躲在米店的米袋後面。",
  "站前新裝的自動販賣機會說「辛苦了」，有人為此多買了一罐。",
  "町內會的抽獎頭獎開出一整年份的醬油，得主表示要分鄰居。",
  "老澡堂換了新的富士山壁畫，常客說雲的位置比以前好。",
  "車站的電梯整修完工，推嬰兒車的住戶鬆了一口氣。",
  "街角麵包店的老闆放假一週，門口貼滿客人的「快回來」字條。",
  "圖書館的逾期書籍回來了一本，距離借出已經十二年。",
  "公園的將棋老人組招收新成員，條件是輸了不翻桌。",
  "郵局前的圓筒郵筒重新上漆，小學生圍著看了很久。",
  "有人把手套忘在長椅上，三天後手套旁多了一頂毛線帽，失主都還沒出現。",
  "夜市攤販聯合更換招牌字體，路人表示終於看得懂菜單了。",
  "高中輕音社在車站前快閃演出，唱到第二首被末班公車的喇叭蓋過。",
  "豆腐店的第三代接班，第一週的豆漿多到送人。",
  "平交道旁的地藏被套上了手織圍兜，沒有人承認是自己織的。",
  "站務員撿到一袋忘在月台的高麗菜，已公告招領。",
  "二手書市集週末開張，有攤主說自己買回了去年賣掉的書。",
];

const MORNING = ["早班電車略有延誤，月台上的人都盯著看板。", "通學路上的志工隊出勤，提醒大家走斑馬線。", "站前的立食蕎麥麵一早就坐滿了趕時間的人。", "資源回收日，各町的分類箱前排起小隊。"];
const HOLIDAY_MORNING = ["假日的早班車很空，有人抱著野餐籃上車。", "公園一早就有家庭占好了樹蔭。", "假日市集開始擺攤，手作攤位比上次多。"];
const NOON = ["午間限定定食引來排隊，老闆說只做到賣完。", "車站便當推出當季口味，中午前就缺了一角。", "公園長椅在午休時間一位難求。"];
const EVENING = ["下班尖峰，站前的熟食攤開始喊特價。", "傍晚的商店街飄著炸物香，不少人忍不住停下來。", "澡堂開始上客，毛巾租借櫃很快就空了。"];
const NIGHT = ["末班車前的站前拉麵攤還亮著燈。", "町內巡守隊夜巡，提醒住戶鎖好腳踏車。", "深夜的超商前，貓咪準時出現等人打招呼。"];

function mix(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ b;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
const at = <T>(list: readonly T[], n: number): T => list[n % list.length]!;

function forecast(day: number, zone: SiteZoneId | undefined): string {
  const w = dayWeather(day, zone);
  const where = zone ? SITE_ZONES[zone].name : "各地";
  const temp = `氣溫約 ${w.temp} 度`;
  if (w.typhoon) return `【氣象】${where}受颱風影響，${temp}，外出請留意強風豪雨。`;
  if (w.snow) return `【氣象】${where}今天會下雪，${temp}，路面容易結冰。`;
  if (w.kind === "rain" || w.kind === "storm") return `【氣象】${where}今天有雨，${temp}，出門記得帶傘。`;
  const tip = w.temp >= 30 ? "記得多喝水。" : w.temp <= 8 ? "記得多加一件衣服。" : "是適合出門走走的天氣。";
  return `【氣象】${where}今天${w.kind === "clear" ? "放晴" : "多雲"}，${temp}，${tip}`;
}

/** 這個時刻的生活新聞 */
export function cityNews(day: number, hour: number, zone: SiteZoneId | undefined): CityItem {
  const c = ymdOfDay(day);
  const holiday = holidayOf(c)?.name ?? null;
  const off = !!holiday || c.dow === 0 || c.dow === 6;
  const n = mix(day, hour);
  const plain = (text: string): CityItem => ({ text, story: false });
  const story = (text: string): CityItem => ({ text, story: true });
  switch (hour) {
    case 6:
      return plain(forecast(day, zone));
    case 8:
      if (holiday) return plain(`今天是${holiday}，不少店家掛出休假或特別營業的告示。`);
      return plain(at(off ? HOLIDAY_MORNING : MORNING, n));
    case 10: {
      const hit = OBSERVANCES.filter((o) => o.test(c, holiday));
      if (hit.length && n % 2 === 0) {
        const o = at(hit, n >>> 3);
        return story(`${o.name}：${o.note}`);
      }
      return story(at(MONTHLY[c.m]!, n));
    }
    case 12:
      return plain(at(NOON, n));
    case 16:
      return story(at(MONTHLY[c.m]!, n + 1));
    case 18:
      return plain(at(EVENING, n));
    case 22:
      return plain(at(NIGHT, n));
    default:
      return story(at(STORIES, n));
  }
}

/** 那一天已經發生的全國／區域事件（補舊聞用；當天的由 newsDesk 即時報） */
export function pastEvents(day: number, serverTick: number): { tick: number; text: string }[] {
  return worldEventsOnDay(day)
    .filter((h) => h.def.scope !== "supplier" && h.tick <= serverTick - 6 * TICKS_PER_HOUR && (h.def.scope !== "region" || h.zone))
    .map((h) => ({ tick: h.tick, text: eventText(h) }));
}

export function eventText(h: { zone?: SiteZoneId; def: { title: string; text: string } }): string {
  return `${h.zone ? `【${SITE_ZONES[h.zone].name}】` : ""}${h.def.title}。${h.def.text.replace(/[^。！？]*？/g, "")}`;
}
