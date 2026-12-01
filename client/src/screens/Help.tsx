import { useState } from "preact/hooks";
import { STARTER_QUESTS } from "@coidle/shared";
import { Btn, Card, Chip, Meter } from "../components/ui";
import { money } from "../format";
import { questsHidden, resetHints, setQuestsHidden } from "../ui/hints";
import { mallId, state, toast, user } from "../store";

const FAQ: [string, string][] = [
  ["我不在線，商場會怎樣？", "照常營業、照常賺錢。自動補貨、預設的事件處理都會替你運作。只有「放著會吃大虧」的重要事件（供應商斷貨、稽查預告…）在沒人在線時會讓時間暫停。想收到手機通知，到「☰ 選單 → 設定 → 通知」允許這台裝置，並勾選要通知哪些事（預設全部關閉）。"],
  ["我太忙，怕商場一直在跑怎麼辦？", "按畫面右上角的 ⏸ 暫停，或到「☰ 選單 → 設定 → 遊戲時間」把速度調慢。暫停時一切靜止：不營業、不扣成本，什麼都不會流失。任何隊員都可以調整。"],
  ["客人為什麼不來／少了？", "看右上角鈴鐺（待辦中心）裡的警告：缺貨、太髒、設備老舊、店面太老氣、定價太高，都會讓口碑下滑。也可能是對手商場在辦活動（世界 → 商戰）或時段不對（營運 → 營業時間的客流曲線）。"],
  ["資金為負會怎樣？", "自動補貨會停止、帳單會逾期並加收延滯稅。先把價格調合理、降低成本，賺回來會自動補繳。待辦中心會提前警告「30 天內要繳多少錢」。"],
  ["稅金要我自己報嗎？", "不用。所有稅金與保險都依日本制度計算並自動扣款，你只需要保持帳上有現金。「財務 → 稅務與帳單」可以看帳單與規則。"],
  ["什麼是「新鮮感」與「招牌」？", "新鮮感：店面會慢慢退流行，在店面面板「辦新鮮活動」或研發新品可以補回來。招牌：在「開發 → 研發工坊」研發出的隱藏配方，上架後提高品質與客群吸引力。"],
  ["怎麼解鎖新區域？", "商場升級（累計營收與整體口碑都要夠）。Lv.2 開 1F、Lv.3 開娛樂區與招商…每一級都會開放新的業態與事件。"],
  ["招商和自己開店差在哪？", "自己開店賺全部營收，但要付人事、進貨並承擔風險；招商由租戶自己營運，你收租金加營業額抽成，比較輕鬆也比較少。租戶不滿意會撤櫃。"],
  ["怎麼和朋友一起玩？", "「世界 → 團隊」複製邀請碼，朋友註冊後用邀請碼加入。每個人都能操作；團隊事件需要不同的隊員各認領一項任務。"],
  ["名錄、聯名、貿易、商戰是什麼？", "「世界 → 名錄與榜單」列出全伺服器的商場，可以看排行榜與每季（28 個真實日）的結算。你可以邀請別的商場聯名（互相導客、一起辦活動）、送錢或調貨支援對方（有手續費與每日上限），或在等級相近、或比對方小的時候，辦一場搶客促銷。商戰有冷卻與保護期，不會讓人一直被壓著打。"],
  ["股市什麼時候開？休市怎麼辦？", "仿東京證券交易所，用遊戲內時間：平日（非國定假日）前場 9:00–11:30、後場 12:30–15:30 開市，約占真實時間的一小部分。休市時價格不動、消息照常累積，下次開盤用跳空反映。休市時可以下「預約單」：在下單後第一次開盤用開盤價成交，成交時才檢查錢包與上限；每人最多同時 10 張。"],
  ["買賣股票有哪些成本和上限？", "買、賣各收 0.5% 手續費；賣出的獲利課 20.315%（平均成本法，虧損不退稅也不相抵）。每個遊戲日最多買 ¥1,000,000，單一集團持股市值最多 ¥3,000,000。標的是 40 家虛構集團，沒有放空；扣掉手續費與稅，期望報酬略為負，把它當成有風險的存錢罐。"],
  ["股票的配息怎麼領？", "有配息的集團在除權息日（配息月的下一個月第一個交易日）入帳給持有人，每股＝年配息率×基準價÷2，扣 20.315%。除權息日開盤價會下跌同額，所以配息不等於白賺。入帳會出現在「個人 → 明細」的錢包流水。"],
  ["商場可以用公司資金買股票嗎？", "可以，叫「法人入股」，只有管事的人能在開市中下單（測試商場不行）。單一標的最多流通股的 10%、全部持股市值最多商場現金的 40%，手續費與賣出稅同個人，配息入公司資金。持股超過 5% 會公開一則「大量持有報告」（不影響價格）。在股市詳情頁把交易帳戶切到「〈商場〉（公司資金）」。"],
  ["忘記密碼怎麼辦？", "目前沒有信箱，請聯絡站長用管理指令重設臨時密碼。登入後記得到「☰ 選單 → 設定 → 商場與帳號」改掉。"],
];

const GLOSSARY: [string, string][] = [
  ["在地口碑／觀光熱度", "兩條人氣指標（0～100），直接決定客流：0 時客人只有基本量的 4 成、50 是 1 倍、100 是 1.6 倍。觀光客看熱度、在地常客看口碑，其餘客群看兩者平均；客人滿意度高於 50 就上升、低於 50 就下滑，也是升級條件之一。"],
  ["商場評鑑（星級）", "把等級、口碑、稽查合規、成就、規模與多樣性合成的 0～100 分總成績（每 20 分一顆星）。用在世界排名與賽季名次，不直接增加客人；想拉高就看「☰ 選單 → 成就 → 商場評鑑」裡各項的建議。"],
  ["客群", "六種客人：觀光客、在地常客、上班族、家庭、學生、情侶。各有偏好的店、價格敏感度與來店時段。"],
  ["尖峰／離峰", "每種客人在平日與假日各有客流高峰。「營運 → 營業時間」的曲線可以幫你決定營業時間。"],
  ["遇事暫停", "沒人在線時遇到重要事件，時鐘停住等人處理。可以在「☰ 選單 → 設定 → 遊戲時間」關掉。"],
  ["合規分數", "稽查的表現紀錄。太低稽查會更頻繁。保持清潔、維護設備、準時繳稅都會加分。"],
  ["制限值幅", "股價相對前一日收盤，單日最多漲跌 ±15%，碰到就不能再往那個方向走。"],
  ["大和平均株價 DW40／DWPIX", "兩個虛構的大盤指數：DW40 是價格加權（仿日經平均），DWPIX 是市值加權（仿 TOPIX）。"],
  ["大量持有報告", "法人持股跨過 5% 時公開的消息，只是揭露，沒有價格效果。"],
  ["進項／銷項稅額", "消費稅 = 賣出時收的稅 − 進貨時付的稅，每季結算。跟沒登錄發票的小供應商進貨，付的稅只能部分扣抵。"],
];

export function Help() {
  const s = state.value;
  const [open, setOpen] = useState<number | null>(null);
  if (!s) return null;
  const hidden = questsHidden(user.value?.id, mallId.value);
  const done = STARTER_QUESTS.filter((q) => s.meta.achievements[q.id] !== undefined).length;
  return (
    <>
      <Card
        title="🌱 新手任務"
        right={
          <span class="row">
            <Chip tone={done === STARTER_QUESTS.length ? "green" : "amber"}>{done}／{STARTER_QUESTS.length}</Chip>
            {done < STARTER_QUESTS.length && (
              <Btn small onClick={() => setQuestsHidden(user.value?.id, mallId.value, !hidden)}>
                {hidden ? "恢復提示" : "不再提示"}
              </Btn>
            )}
          </span>
        }
      >
        <div class="stack">
          {hidden && done < STARTER_QUESTS.length && <p class="small dim">已隱藏：待辦中心不會再提示新手任務（任務仍可在這裡完成並領獎金）。</p>}
          <Meter label="" value={(done / STARTER_QUESTS.length) * 100} hint={`${done}／${STARTER_QUESTS.length}`} tone="green" />
          {STARTER_QUESTS.map((q) => {
            const ok = s.meta.achievements[q.id] !== undefined;
            return (
              <div key={q.id} style={{ opacity: ok ? 0.6 : 1 }}>
                <div class="row between small">
                  <span>
                    {ok ? "✅" : "⬜"} {q.icon} <b>{q.name}</b>
                  </span>
                  <span class="dim">{ok ? "已完成" : `獎金 ${money(q.reward)}`}</span>
                </div>
                {!ok && <p class="small dim" style={{ margin: "2px 0 6px" }}>{q.hint}</p>}
              </div>
            );
          })}
        </div>
      </Card>

      <Card
        title="💡 操作提示"
        right={
          <Btn
            small
            onClick={() => {
              resetHints(user.value?.id, mallId.value);
              toast("提示已重置，會再依狀況提醒你", "ok");
            }}
          >
            重看新手提示
          </Btn>
        }
      >
        <p class="small dim">遊戲會在遇到狀況時（缺貨、客訴、有空地…）提醒你該做什麼。看過或按「不再提示」後就不會再出現，需要時可以在這裡重置。</p>
      </Card>

      <Card title="❓ 常見問題">
        <div class="stack">
          {FAQ.map(([q, a], i) => (
            <div key={q}>
              <button class="linklike" style={{ textAlign: "left" }} onClick={() => setOpen(open === i ? null : i)}>
                {open === i ? "▾" : "▸"} {q}
              </button>
              {open === i && <p class="small dim" style={{ margin: "4px 0 6px 14px" }}>{a}</p>}
            </div>
          ))}
        </div>
      </Card>

      <Card title="📚 名詞表">
        <div class="stack">
          {GLOSSARY.map(([k, v]) => (
            <p class="small" key={k}>
              <b>{k}</b>：<span class="dim">{v}</span>
            </p>
          ))}
        </div>
      </Card>
    </>
  );
}
