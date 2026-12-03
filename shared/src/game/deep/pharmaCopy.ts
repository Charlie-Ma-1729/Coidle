// 藥妝・醫療的「街頭消息」文案池：只依已發生的訊號（流感、花粉、召回、發薪日）挑一句。
// 企業名一律從登記簿（world/entities.ts）取；內容為手寫並審過（沒有真實企業、人物與品牌）。
import { calendarDay } from "../calendar";
import { worldEntity } from "../world/entities";

const n = (id: string): string => worldEntity(id)?.name ?? id;

export type PharmaNewsTopic = "flu" | "pollen" | "recall" | "payday" | "calm";

export const PHARMA_NEWS: Record<PharmaNewsTopic, string[]> = {
  flu: [
    `${n("co:kusunoki_oroshi")}說感冒藥的追加訂單排到後天，清晨就開始分貨。`,
    `學校傳出停課，家長下班前先繞到藥妝店買退燒藥和口罩。`,
    `${n("g:shirasagi_pharma")}的感冒藥產線加開夜班。`,
    `診所候診室坐滿了人，掛號的隊伍排到門外。`,
  ],
  pollen: [
    `花粉大量飛散，過敏藥和眼藥水的貨架一個下午就見底。`,
    `${n("co:hoshigusa_drug")}把花粉專區擺到店門口，和對面搶客。`,
    `通勤的人清一色戴著口罩，洗鼻器突然成了熱門商品。`,
    `氣象節目說這週風大，花粉症藥的詢問明顯變多。`,
  ],
  recall: [
    `${n("co:shiroha_seizai")}正在配合回收批號，品管部門整夜清點。`,
    `回收公告貼上各家藥局，客人拿著空盒來問要不要退。`,
    `受影響的產品下架中，${n("co:kusunoki_oroshi")}的回程車載滿退貨。`,
    `記者在研究所門口等說明，這陣子宣傳要低調一點。`,
  ],
  payday: [
    `發薪日的藥妝店，化粧品櫃位前比平常多了一倍的人。`,
    `${n("g:midori_drug")}推出發薪日集點加倍，站前人手一袋。`,
    `上班族順手把保健食品一次買足一個月份。`,
    `日用品大包裝熱賣，配送倉的補貨車多跑了一趟。`,
  ],
  calm: [
    `平靜的一週，藥師有空慢慢替熟客做用藥說明。`,
    `${n("co:toumei_medical")}的業務來推銷新的檢查儀器，說可以先試用。`,
    `客人多半只買日用品，是整理貨架的好時機。`,
    `診所的老病人固定回診，聊天的時間比看診還長。`,
  ],
};

export function pharmaNews(day: number, sig: { flu: number; pollen: number; recalling: boolean }): { topic: PharmaNewsTopic; text: string } {
  const topic: PharmaNewsTopic = sig.recalling ? "recall" : sig.flu >= 1.3 ? "flu" : sig.pollen >= 0.3 ? "pollen" : calendarDay(day).d === 25 ? "payday" : "calm";
  const pool = PHARMA_NEWS[topic];
  return { topic, text: pool[((day % pool.length) + pool.length) % pool.length]! };
}
