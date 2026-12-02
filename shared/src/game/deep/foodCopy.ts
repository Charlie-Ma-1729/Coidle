// 外食・食品的「街頭消息」文案池：依當天訊號（年末禮盒、夏季高溫、假日、發薪日、品牌稀有度、原料行情）挑一句。
// 企業名一律從登記簿（world/entities.ts）取；內容為離線撰寫並經人工審過（沒有真實企業、人物與品牌）。
import { calendarDay } from "../calendar";
import { SIGNALS } from "../market/signals";
import { worldEntity } from "../world/entities";
import { ingIndex } from "./foodRules";

const n = (id: string): string => worldEntity(id)?.name ?? id;

export type FoodNewsTopic = "gift" | "heat" | "holiday" | "payday" | "rare" | "ingredient" | "calm";

export const FOOD_NEWS: Record<FoodNewsTopic, string[]> = {
  gift: [
    `${n("co:shirabe_gift")}的禮盒包裝線全開，${n("g:hakuen_dept")}的年末專櫃從早排到晚。`,
    `${n("co:uzushio_reito")}說冷凍炸物禮盒的訂單集中在這一週，產線不敢停。`,
    `年末拜訪長輩的伴手禮大賣，${n("g:asagiri_foods")}的禮盒櫃位被掃光。`,
    `百貨地下街的試吃隊伍繞了兩圈，自有品牌的禮盒賣得特別快。`,
  ],
  heat: [
    `天氣一熱，${n("g:seiryu_beverage")}的運動飲料賣到缺貨，${n("co:minamo_water")}的卡車一天跑三趟。`,
    `高溫警報，冰涼的涼麵與冷飲成了午餐主角。`,
    `超市飲料櫃補貨補不及，${n("g:hinata_retail")}把冷藏櫃加了一排。`,
    `夏天的外食分店流行冷麵，熱湯品的客人明顯變少。`,
  ],
  holiday: [
    `連假家庭聚餐多，${n("g:shokutakutei")}的定食店從中午就大排長龍。`,
    `${n("co:kuriya_central")}說連假前一天的半成品出貨量是平常的 1.6 倍。`,
    `車站前的外食分店人潮爆滿，供貨不足就會掛出售完牌。`,
    `${n("g:asagiri_foods")}的冷凍食品適合連假囤貨，超市特價區一下子空了。`,
  ],
  payday: [
    `發薪日一到，上班族的晚餐從便當變成了定食。`,
    `${n("co:tsukimi_bento")}在發薪日祭出便當加量，和${n("g:shokutakutei")}搶通勤客。`,
    `月底超市的生鮮區特別熱鬧，${n("g:hinata_retail")}的集點活動排滿了人。`,
    `車站前的居酒屋在發薪日當晚一位難求。`,
  ],
  rare: [
    `老饕說這個品牌最近的味道沒有以前那麼特別，也許該回工坊再精進一次。`,
    `稀有度高的品牌價格撐得住，量產太多反而讓人覺得不稀奇。`,
    `限定款一上架就被搶購，大家都在問下一批什麼時候出。`,
    `食品業界的老話：量產越多，稀有度掉得越快，最好的配方也要輪著用。`,
  ],
  ingredient: [
    `${n("co:nagomi_farm")}說今年產地雨水不穩，原料行情偏貴，採購部門都在觀望。`,
    `原料價格走低，中央廚房的成本壓力小了一些。`,
    `${n("co:kuriya_central")}提醒：原料行情會小幅波動，不要在高點一次囤太多。`,
    `農產收成好，超市的蔬菜特價連開三天。`,
  ],
  calm: [
    `${n("co:tsukimi_bento")}推出新口味便當，同業都在看銷量。`,
    `${n("g:shokutakutei")}說分店越開越多，每間的客流也會被分走一些。`,
    `食品工廠的夜班少了兩個人，成品還是照樣準時出貨。`,
    `品管等級調高之後，召回通知再也沒收過；省不得的就別省。`,
  ],
};

/** 當天挑哪個主題與哪一句：年末禮盒 → 高溫 → 連假 → 發薪日 → 稀有度偏低 → 原料行情偏離 → 平常；同一天固定 */
export function foodNews(day: number, opts: { lowRarity?: boolean } = {}): { topic: FoodNewsTopic; text: string } {
  const c = calendarDay(day);
  const ing = ingIndex(day);
  const topic: FoodNewsTopic =
    SIGNALS.yearend.fn(day) >= 0.6
      ? "gift"
      : SIGNALS.heat.fn(day) >= 0.7
        ? "heat"
        : SIGNALS.holiday.fn(day) >= 0.6
          ? "holiday"
          : c.tags.includes("payday")
            ? "payday"
            : opts.lowRarity && day % 2 === 0
              ? "rare"
              : Math.abs(ing - 1) >= 0.07
                ? "ingredient"
                : "calm";
  const pool = FOOD_NEWS[topic];
  return { topic, text: pool[Math.abs(Math.imul(day, 2654435761) >>> 7) % pool.length]! };
}
