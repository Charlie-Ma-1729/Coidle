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
