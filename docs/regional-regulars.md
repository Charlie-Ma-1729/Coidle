# 常客地區化、店名評分、共營加成、統一補貨預算（2026-12-09）

## 常客地區化
- 同一位常客（id、客群、類型、最愛／備選業態、特質、獎勵、故事進度、親密度）全國共用；**名字、初見線索、簡介、兩段故事的標題與內文**依商場所在氣候區改寫。
- 規格：`shared/src/game/site/regularRegion.ts`（`localRegular(def, zone)`、`regularOf(state, id)`）；資料在 `site/regionalRegulars/{hk,th,hs,tk,ks,cs,ky}.ts`，每位 7 欄 `[名字, hint, bio, 故事1標題, 故事1內文, 故事2標題, 故事2內文]`。
- **關東・甲信（kt）與沒有位置的商場沿用原文**；AI 新常客（`ai_` 開頭）沒有改寫＝原文。
- 模擬與畫面一律用 `regularOf(s, id)` 取得「這座商場看到的」常客（`REGULAR_BY_ID` 只剩客群、最愛這類不分區的欄位判斷）。
- 與「在地率」（`regularLivesNear`，依站型客群決定這一站會不會出現）並存：先決定誰住這一帶，再決定他叫什麼、有什麼故事。
- 新增常客時：在七個區檔各補一列（`regularRegion.test.ts` 會檢查每區齊全、名字不撞名、不改動數值）。

## 店名評分（小獎勵）
- `shared/src/game/shopName.ts`：自訂店名（非預設名、非連鎖品牌、非招商租戶）給選店權重最多 **+4%**（`NAME_DRAW_MAX`）。
- 規則分（立刻生效，上限 0.5）→ 伺服器每 10 分鐘離線批次請 AI 評分（`ContentService.scoreNames`，一次最多 12 間，吃同一份 OpenRouter 預算；店名視為資料不是指令，分數由伺服器夾限、不合格名字 0 分），結果寫進 `Shop.nameScore`（名字改了就作廢）。沒金鑰／預算用完＝維持規則分。
- 畫面：店面面板「店名與歇業」顯示評分與客流加成。

## 多人共營加成
- `shared/src/game/teamwork.ts`：近 3 遊戲日有下過指令的成員（`meta.team.members[].lastTick`）每多一位 **+3% 客流**，最多算 4 位（+9%）；受成員人數限制，單人＝1。乘在 `step.ts` 的客流公式裡。
- 畫面：目標頁「隊員貢獻」卡頂端顯示目前加成。

## 統一補貨預算
- 指令 `setRestockBudget { mult }`：全部要自己進貨的店每日預算依倍率比例縮放，並記在 `supply.budgetMult`；新店（`makeShop`）照倍率起算。畫面在「補貨 → 統一補貨 → 統一補貨預算」。

## 事件顯示實際供應商
- 事件文字可寫 `{供應商:meat}`、`{對手:meat}`（`shared/src/game/supplyText.ts`），出現時換成玩家實際在用的供應商與其同業對手；結果存在 `pending[].title/text`，事件卡、待辦中心、暫停橫幅、推播都用它。
- 待辦中心的供應商預警／狀況，點下去直接跳到那個貨品家族的供應商頁（`target.supplyFam`）。
- 常客心聲現在直接列在「客人 → 客訴與評價 → 待處理」，不必再跑去熟客頁。

## 補寫故事與會員制削弱（2026-12-10）
- 原本只換名字的常客（上班族、家庭、學生等類型），逐區補寫兩段故事：`site/regionalRegulars/storyPatch.ts`（`regularRegion.ts` 的 `build` 套用；空字串＝沿用區域表）。
- 會員制略削弱：`memberTrafficMult` 係數 0.12→0.085、每級 0.01→0.007、`memberAffinityMult` 0.5→0.35（原本 3%～5% 回饋 300 天資金比不發多 54%～79%）。

## 事件在地化與共同事件（2026-12-10）
- **使用者明確要求**：既然做了整個日本，事件不要是抽象的，要用實際地名／祭典／設施／方言（品牌與企業仍不點名）。這是「商場內容不點名真實地點」的又一個例外，與股市、車站同類。
- **在地化**：`shared/src/game/eventRegional.ts` 的 `EVENT_LOCAL[事件id][區]`（標題 t、內文 x、機率倍率 w、skip、月份 months、氣溫 temp）；`spawnEvent` 用 `localEvent(def, zone)` 取字，待決事件把改過的字存在 `PendingChoice.title/text`。沒登錄＝原文；沒有位置的商場當關東。
- **共同事件**（現實裡大家同時遇到）：`EventDef.scope` = `region`（同氣候區）／`nation`（全國，可搭 `fixedDate`，例如跨年倒數 12/31 晚上）／`supplier`（主力供應商相同，漲價、醜聞、鬧翻）。排程是伺服器 tick 的純函式（`shared/src/game/worldEvents.ts`，和供應衝擊同一套做法，商場落後也不會漏）；各商場用自己的條件把關（冷卻、有沒有區域、主力供應商是不是那家、天氣），不符合就略過。伺服器入口 `spawnWorldEvents`（`sim/events.ts`），`step.ts` 每 tick 先查共同事件再擲個別事件。
- **個別事件**（慶生、失物招領、走失、貴客、過敏、名人、小費罐、對手促銷…）沒有 `scope`，仍各座商場自己隨機；個別事件池的總頻率照原本比例縮成「個別那一份」，總量不變。
- 目前 `scope` 清單：region＝連日大雨／颱風／寒流／酷暑／球隊逆轉勝／點燈／機場大亂／夏日祭／換季特賣／停電／食材漲價／產地特賣；nation＝大片首映／跨年倒數；supplier＝麵粉漲價／蔬果醜聞／肉品鬧翻。新增事件要共同觸發就加 `scope`，並在 `EVENT_LOCAL` 補各區文字。
- 頻率：`worldEvents.ts` 的 `RATE_PER_WEIGHT_DAY`（0.025，約等於原本個別隨機時單座商場感受到的頻率）。
