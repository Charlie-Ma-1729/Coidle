// 科技・電商支付的「街頭消息」文案池：依當天的訊號（半導體景氣、電商檔期、長假、年度末、海邊站、口碑）挑一句。
// 企業名一律從登記簿（world/entities.ts）取，不自己再編名字；內容為離線撰寫並經人工審過（沒有真實企業、人物與品牌），
// 之後要擴充可走 server/src/ai 的批次流程（見 docs/fiction-world.md 第三節），輸出同樣要過登記簿檢查再進這個檔。
import { calendarDay } from "../calendar";
import { SIGNALS, chipCycle } from "../market/signals";
import { worldEntity } from "../world/entities";

const n = (id: string): string => worldEntity(id)?.name ?? id;

export type TechNewsTopic = "chips" | "ecpeak" | "travel" | "fiscal" | "coast" | "calm";

/** 每個主題一組句子（用日期挑，同一天固定） */
export const TECH_NEWS: Record<TechNewsTopic, string[]> = {
  chips: [
    `${n("co:hamanasu_fab")}的產線排到半年後，${n("g:tokai_semi")}說景氣短期內不會降溫。`,
    `機器人與感測器的元件交期拉長，${n("co:narumi_auto")}的案子開始排隊。`,
    `${n("g:kuroshio_robotics")}宣布擴產，供應商接單接到手軟。`,
    `半導體現貨價連漲，採購部門都在搶簽長約。`,
  ],
  ecpeak: [
    `${n("co:yoitsuki_ec")}又祭出全館免運，${n("g:kagaribi_pay")}的客服電話被打爆。`,
    `檔期開跑，物流中心的卷門一整天沒關過。`,
    `${n("g:kagaribi_pay")}的點數加碼活動，開跑十分鐘就被搶光。`,
    `雙 11 預購單破紀錄，倉庫裡的紙箱不夠用。`,
  ],
  travel: [
    `連假出遊，${n("g:tsubame_tel")}的基地台流量連續三天創新高。`,
    `${n("co:hiyori_mobile")}說連假前新辦門號量是平常的兩倍。`,
    `車站與商場的人潮大增，館內網路的連線數也跟著衝高。`,
    `旅客在站前直播，通訊品質成了熱門話題。`,
  ],
  fiscal: [
    `年度末企業趕著用完 IT 預算，${n("g:todai_soft")}的訂單排到下個月。`,
    `${n("co:aizome_secure")}說，個資外洩演練的預約已經額滿。`,
    `店家在做年度檢討，人流分析報告的詢問變多了。`,
    `新年度預算還沒下來，採購都在觀望。`,
  ],
  coast: [
    `海風與鹽霧讓海邊站的基地台零件提早老化，${n("co:minato_tower")}的維護班忙不過來。`,
    `颱風外圍環流掃過，沿海的鐵塔都加了固定索。`,
    `${n("co:minato_tower")}提醒：海邊站的基地台每年都要多一次防鏽檢查。`,
    `沿海站前的通訊品質一下大雨就掉，客服接到不少抱怨。`,
  ],
  calm: [
    `${n("co:shiranui_pos")}的新型讀卡機正在小範圍試用，店家反應不錯。`,
    `${n("g:tsubame_tel")}的光纖用戶穩定成長，配息政策不變。`,
    `資安業界提醒：點數餘額是負債，月底別忘了對帳。`,
    `物流中心的夜班少了兩個人，包裹還是照樣準時出貨。`,
  ],
};

/** 當天挑哪個主題與哪一句：優先順序＝半導體景氣熱 → 電商檔期 → 長假 → 年度末 → 海邊站 → 平常；同一天固定 */
export function techNews(day: number, opts: { buys?: number; coastal?: boolean } = {}): { topic: TechNewsTopic; text: string } {
  const m = calendarDay(day).m;
  const topic: TechNewsTopic =
    (opts.buys ?? 0) > 0 && chipCycle(day) > 0.35
      ? "chips"
      : SIGNALS.ecpeak.fn(day) >= 0.8
        ? "ecpeak"
        : SIGNALS.travel.fn(day) >= 0.6
          ? "travel"
          : m === 3 || m === 2
            ? "fiscal"
            : opts.coastal && day % 3 === 0
              ? "coast"
              : "calm";
  const pool = TECH_NEWS[topic];
  return { topic, text: pool[Math.abs(Math.imul(day, 2654435761) >>> 7) % pool.length]! };
}
