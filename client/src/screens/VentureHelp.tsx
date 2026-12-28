// 各事業的「❓ 說明」頁（比照藝人事務所）：新手任務與三句重點。
import { NEW_SPECS, type GState } from "@coidle/shared";
import { stepsOf } from "./ventureGuide";

/** 每個事業三句重點；細節在各畫面上 */
const SHORT: Record<string, string[]> = {
  logistics: ["車隊接貨運宅配，倉庫可出租。", "車比需求多就是空燒錢。", "順便讓商場進貨運費和損耗降一點。"],
  ads: ["在商場做電子看板，租給品牌。", "看板太多會空轉，超過 6 面在地客嫌吵。", "景氣差時形象廣告最先被砍。"],
  hotel: ["蓋房間接商務客，加溫泉接度假客。", "房間比需求多就是空燒錢。", "住房率高，商場觀光客也多一點。"],
  energy: ["太陽能、風力發電賣電，蓄電池留到尖峰賣。", "PPA 長約鎖價，收入穩但略低。", "回收期很長，適合放後期的大錢。"],
  rail: ["蓋區間、車站、買編成，三樣要配套。", "車站和班次太多會空車燒錢。", "和商場簽導流契約，客流多一點。"],
  estate: ["買地蓋住宅或商辦收租，也可等地價漲。", "蓋太多一起完工會空屋。", "租金訂太高，入住率掉很快。"],
  talent: ["簽藝人、上課、排檔接案賺錢。", "累垮、士氣低、分成太少，藝人會走。", "不想排檔就開自動排檔。"],
  pharma: ["開藥妝店和診所，也能研發新藥。", "流行波只看得到昨天以前的數字，備貨別太少或太多。", "研發是賭局，每一關都可能失敗。"],
  tech: ["線上商城＋自家支付，從物流中心出貨。", "點數還元是負債，2 級最划算。", "資安太低，外洩和盜刷很傷。"],
  food: ["研發自有品牌，工廠量產，賣通路、開分店。", "量產越久稀有度越低，要回研發室改良。", "品管太鬆會食安召回。"],
  finance: ["開分行收匯款、帳戶、理財手續費。", "要鎖一大筆準備金，不能挪用。"],
  staffing: ["派人到客戶那裡工作、開補習班收學費。", "人和班越多，收入和固定薪水都越高。"],
};

export function VentureHelp({ kind, v }: { kind: string; v: GState }) {
  const about = SHORT[kind] ?? [NEW_SPECS.find((x) => x.kind === kind)?.blurb ?? ""];
  const steps = stepsOf(kind, v);
  return (
    <div class="stack vg-help">
      {steps.length > 0 && (
        <>
          <p class="small">
            <b>新手任務</b>
          </p>
          {steps.map((q, i) => (
            <p key={q.label} class="small">
              {q.done ? "✅" : "⬜"} {i + 1}. {q.label}
            </p>
          ))}
        </>
      )}
      <p class="small">
        <b>重點</b>
      </p>
      {about.map((t) => (
        <p key={t} class="small">
          ・{t}
        </p>
      ))}
      <p class="small dim">場景上冒出紅色驚嘆號，當天結算前點掉。</p>
    </div>
  );
}
