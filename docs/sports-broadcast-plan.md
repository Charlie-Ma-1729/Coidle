# 足球／棒球精選場次轉播（計畫，尚未開工）

狀態：2026-12-28 已實作（分支 news-sports），尚未提交、尚未上線。使用者改為「每一場都直播」（取代下面「各挑 1 場」）：開打時間照現實排（`airHours`：棒球平日 18:00、週末 13／14／18；足球平日 19:00、週末 13／15／17／19），遊戲時間同步播、播完可重播；戰績、消息、收入各隊打完才公開（`server/src/world/sportsVeil.ts`）；各項目留最近 2 個比賽日（`aired`），每天一場標「焦點」。`GET /api/sports/live`、`/live/:id`；畫面 `client/src/screens/sports/MatchesPage.tsx`。版本紀錄與上線待使用者決定。

## 目標
所有玩家（不必有球隊事業）都能看每天的精選球賽重播，像賽馬轉播一樣。

## 做法
- 入口：「個人財務」加「球賽」分頁（賽馬在同一個視窗：`client/src/screens/keiba/KeibaPage.tsx`）。
- 選場：每個遊戲日棒球、足球各 1 場。優先順序：決賽／季後賽 → 玩家球隊 → 球星出賽 → 戰力接近。
- 資料：目前只有含玩家球隊的比賽保留事件（`shared/src/game/sports/world.ts` 的 `playMatch`、`recent`）。精選場次要另外保留事件（可選欄位，例如 `featured`，只留最近幾場；不影響亂數與結果）。
- 畫面：沿用 `client/src/screens/deep/sports/SportsStage.ts` 的 `bb`／`sc` 模式（可選精華），加比分、局數／時間、字卡解說。不要另開 Pixi Application 再 destroy（見 CLAUDE.md、`ui/pixiLife.ts`）。
- API：新增唯讀端點回傳精選場次（要登入）；不開放投注，是賽後重播不是即時。
- 週刊連動：精選場次列入 `server/src/world/sportsPress.ts` 的素材。

## 完成標準
型別檢查與相關測試通過；手機寬度與桌面的實際瀏覽器截圖給使用者看；上線前先問。版本紀錄要不要寫先問使用者。
