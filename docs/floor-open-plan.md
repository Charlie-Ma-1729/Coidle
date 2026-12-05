# 樓層空地化與大店（現行規則）

已全服開放（2026-11-30 起，商場載入時自動補 `flags["feature:open_plan"]`）。原設計草案、灰度上線手冊已刪（見 git 歷史）。

## 模型
- **格＝slot**。大店開在一個 slot 上，吸收同區 1 個空 slot（變成 `span: 0` 的墓碑，`into`＝吸收它的店）。樓板面積 `floorArea`＝同區 slot 的 span 總和；resize 只在店與墓碑間搬格子，只有擴建 +1。
- `slot.id === 陣列索引`，永不刪除、重排。遍歷店面用 `liveSlots`（排除墓碑），不要直接用 `s.slots`。
- **只開放 1／2 格**。4 格不做（機器人模擬邊際營收近乎零）；型別與係數保留。
- 沒有「拆除重建」；大店歇業後併格隨舊裝潢保留，清掉或過期才還成空地（改大店、換業態見下節）。
- 只管原有 8 個商業樓層；大型設施有自己的樓層，不走 `Slot`／`span`。

## 規則（`shared/src/game/floor.ts`）
- `slotSpan`、`liveSlots`、`floorArea`／`usedCells`／`freeCells`、`planResize`／`applyResize`（client／server 共用判定）、`FOOTPRINT_BY_CATEGORY`、`SPAN_FACTOR`（容量 1／2／3.6）、`spanDraw`／`spanBasket`／`spanCostFactor`／`spanWageFactor`、`mergeCapacity`。
- 指令 `buildShop` 可帶 `span`／`cells`。建造費與翻新費 ×格數、工期 ×√格數、人事與容量 ×`SPAN_FACTOR`、固定資產評價 ×格數。
- 版面上限：2 格店必須是同一排、同一群內左右相鄰的兩個位置；超過 `mergeCapacity` 拒絕。9 格以上的島型版面放不下現有大店時，改用 2 排長版面（`rowLayout`）；擴建不會因為大店被擋。

## 不用歇業重蓋的做法（2026-12-05）
- **原地擴成大店** `enlargeShop`：費用＝（建造＋已升等級）× (1.7 − 1)；工期＝建造工期 × 0.6（至少 48 tick）。保留等級、庫存、上架品。
- **改建** `convertShop`：同大類、同樓層、放得下目前大小的業態。費用＝重建（建造＋升回原等級）× 0.8＋許認可規費；保留大小與等級、新鮮感全滿，庫存與上架品重來。
- **改招商** `inviteTenant {shopId}`：洽談費＝一般的 2/3，同業態三選一接手原位置、沿用等級；簽約前照常營業。
- **食譜本**：同業態的店共用（`Dish.madeCategory`）；同一道作品在多間上架共用新鮮度，每天只退一次。
- **舊裝潢**（`Slot.legacy`）：租戶撤走或直營歇業後保留 14 遊戲日（含大店 2 格）。同業態同大小自營＝建造費 × 0.4＋升級費 × 0.5＋規費、工期減半、沿用等級；招商洽談費 2/3、租戶沿用等級且裝修減半。可用 `clearLegacy` 提早清掉。防套利：租戶蓋的店建造費只打 9 折；租戶出錢升的級沿用時付 8 折；自行出租店收回自營時撤掉租戶免費升的級；沿用重開不送起始庫存。招商解約／到期留下的（`fromLease`）工期與裝修只要 1/4，地圖用金框標示；品牌進駐也會繼承。改建經試算沒有比直接蓋便宜的路徑（有測試把關）。
- 擴建樓層不再因大店被擋（島型排不下就維持兩排版面）。

## 畫面
- `client/src/stage/floorplan.ts` 的 `layoutFloor(slots, { into })`：店＋墓碑先排到相鄰位置對再併成寬房間。有大店時同區其他店可能重排。
- 寬房間貼圖由 `sprites.ts` 的 `widen` 產生；選大小與併入預覽在 `BuildSheet`＋`screens/SpanPreview.tsx`。
- 示範頁 `#stage-demo` 的 1F 有 2 格大店。

## 測試
`server/src/floor.test.ts`、`client/src/stage/floorplan.test.ts`（沒有大店時排法與舊版逐位相同）。平衡見 `balance-report.md`「大店」。
