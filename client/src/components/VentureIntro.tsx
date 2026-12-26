import type { VentureDef, VentureKind } from "@coidle/shared";
import { money } from "../format";
import { ask } from "./ConfirmHost";
import { Btn, Sheet } from "./ui";

/** 開辦前給玩家看的簡介（玩法、要顧什麼、風險） */
export const VENTURE_INTRO: Record<VentureKind, string[]> = {
  staffing: [
    "手上養一批派遣人力，再開幾班補習課，賺人和知識的錢。",
    "四月新年度和年末補人最忙，補習班在新學期最旺。人力與班級要跟著季節增減。",
    "注意：閒著的人和空著的教室照樣要付錢。",
  ],
  logistics: [
    "組車隊接貨運和宅配，蓋倉庫出租，也留一部分給自己的商場用。",
    "做得好，商場的進貨運費和囤貨損耗會降一些。之後能開營業所、申請更高的許可、簽長約。",
    "注意：車和倉庫閒置照樣花錢，颱風和油價是日常風險。",
  ],
  ads: [
    "把公共空間做成電子看板租給品牌，收入跟著人潮和景氣走。",
    "版位、定價、客戶都由你決定，內容製作室能接高單價的形象廣告。",
    "注意：看板太多會讓在地客嫌吵，景氣一差，高價廣告最先被砍。",
  ],
  hotel: [
    "蓋旅館接商務客，挑溫泉地做度假客。住客多了，商場的觀光客也會多一點。",
    "擴建客房、設計餐食方案、蓋浴場，是成長的路。",
    "注意：起步的小旅館很難回本，淡季房間空著也要付清潔和人事。",
  ],
  energy: [
    "蓋太陽能電廠賣電，用蓄電池把電留到高價時段，也能簽長期購電契約鎖價。",
    "自家用電會便宜一些。",
    "注意：回收期是各事業裡最長的一類，發電量看天氣。",
  ],
  rail: [
    "鋪軌道、設車站、買列車，經營一條屬於自己的私鐵。",
    "通勤時段和連假、櫻花紅葉季最忙。和商場簽導流契約，商場客流也會多一點。",
    "注意：線拉得太長會虧，颱風會停駛。",
  ],
  estate: [
    "買地、蓋住宅或商辦大樓，收租或等地價上漲。",
    "站前租金高、郊外便宜；搬家旺季住宅最搶手。",
    "注意：新大樓要時間招租，空地和空屋也得繳稅，租金訂太高會租不出去。",
  ],
  talent: [
    "在徵選會找出有潛力的新人，上課磨實力、排檔期接案子，陪他們走上大舞台。",
    "歌手、聲優、偶像、樂團、搞笑藝人、模特兒、舞台劇演員、主持人，先選一條路。",
    "注意：硬衝會倒下，忠誠低會離開，紅了之後對手會來挖角。",
  ],
  pharma: [
    "開連鎖藥妝店，之後申請開診所，還能自己研發藥品和醫材。",
    "流感和花粉季節是賺錢時機，備貨天數、價格、醫師人數要自己拿捏。",
    "注意：缺貨和看診塞車會傷口碑，囤太多會過期，研發可能整筆失敗。",
  ],
  tech: [
    "經營線上商城和自家支付，會員網購、取貨櫃取件、店家刷你的支付。",
    "之後可以做基地台、客流分析、元件貿易。",
    "注意：點數還元是欠客人的負債，資安沒做好會一次賠掉好幾天的利潤。",
  ],
  food: [
    "在研發室開發自有品牌，工廠量產賣給超市百貨，再開外食分店。",
    "取名字、選業態、改良配方，打造自己的招牌商品。",
    "注意：量產越多品牌越不稀罕，展店太快會缺貨，食安事故代價很高。",
  ],
  keiba: [
    "選一個府縣蓋競馬場，取自己的場名。主辦和馬券是政府的事，你經營設施、廄舍、牧場，也受託場外發售。",
    "開催日靠看台和餐飲賺，平常靠場外發售、寄養馬和幼駒。自己場地的比賽，場內看到的和轉播是同一場。",
    "注意：府縣有座數和年間開催天數的上限；開催日越多，成本也越高。你不是馬主，影響不了賽果。",
  ],
  finance: [
    "開分行辦匯款、帳戶和理財，之後做信用卡、保險、證券和放款。",
    "門檻最高：要先鎖一大筆準備金，而且近期沒有逾期、重整和重大違規。",
    "注意：準備金鎖在事業帳上，撤退前拿不回來。",
  ],
};

/** 要開的簡介視窗。視窗放在卡片外層，避免被卡片疊住 */
export type Intro = Omit<Parameters<typeof VentureIntroSheet>[0], "onClose">;

/** 簡介視窗：看完按「開辦」，再跳一次確認才送出 */
export function VentureIntroSheet(props: {
  def: VentureDef;
  cost: number;
  /** 實際要從帳上拿出的金額說明（例如含準備金、由誰出資） */
  payNote?: string;
  /** 目前不能開辦的原因 */
  why?: string | null;
  name?: string;
  onFound: () => unknown;
  onClose: () => void;
}) {
  const { def, cost, why } = props;
  const title = props.name ?? def.name;
  const found = async () => {
    const note = props.payNote ? `（${props.payNote}）` : "";
    if (!(await ask(`確定開辦「${title}」？\n會付出 ${money(cost)}${note}。開辦費不會退還。`, { ok: "確定開辦" }))) return;
    props.onClose();
    await props.onFound();
  };
  return (
    <Sheet title={`${def.icon} ${def.name}`} onClose={props.onClose}>
      <div class="stack">
        {VENTURE_INTRO[def.kind].map((p) => (
          <p key={p}>{p}</p>
        ))}
        <p class="small dim">
          開辦費 {money(cost)}
          {props.payNote ? `・${props.payNote}` : ""}・需要 Lv.{def.minLevel}
        </p>
        {why && <p class="small">{why}。只有掌權者可以開辦。</p>}
        <div class="row end">
          <Btn kind="ghost" onClick={props.onClose}>
            再想想
          </Btn>
          <Btn kind="primary" disabled={!!why} onClick={() => void found()}>
            開辦（{money(cost)}）
          </Btn>
        </div>
      </div>
    </Sheet>
  );
}
