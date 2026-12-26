# 深度事業地基：四個事業怎麼平行開發而不互相踩

> 狀態（2026-11-29）：**地基已完成**（框架掛點、四個事業的空檔案、登記簿的企業位置、共用動作指令）。各事業的深度內容由各自的子對話在自己的檔案裡長出來。設計看 `venture-logistics.md`／`venture-ads.md`／`venture-hotel.md`／`venture-energy.md`，世界一致性看 `fiction-world.md`，標案看 `group-interaction.md`。

## 畫面優先（使用者 2026-11-29 定案，最高優先）
這個遊戲不能只是點點東西、看文字的文字遊戲——當初商場做動態平面圖就是為了這個。所以：
- **每個事業的主畫面是 Pixi 動態場景**（沿用 `client/src/stage/` 與 `FacilityMapView` 的做法）：人、車、電流、客房燈光、看板輪播這些東西真的在畫面上動，狀態與事件用視覺呈現；文字面板、表格與設定退成場景旁邊的「報表與設定」分頁。
- A–H 的 **G（專屬畫面）不是選項**，每一期都要往上推進；沒有場景的期數，要先補場景再做別的。
- **驗收必須附瀏覽器實際截圖**：用 mirror 建置後在本機起伺服器、用 Browser 看過（桌面寬度與手機寬度約 677px 都要看），單元測試過不算數。
- 場景要有效能意識（物件數量上限、離開事業頁就停止更新）。
- **Pixi Application 規則（使用者 2026-11-30 定案）**：Pixi v8 的批次物件池全域共用，銷毀任何一個 Application，同頁其他 Application 可能下一格出錯（`reading 'clear'`、黑屏）。所以：
  - 能畫在既有場景裡就不要另開 Application（見 `facilities.md` 的 `StageScene.setFacility`）。
  - 必須獨立畫布時，建立前後用 `lifeBegin()`／`lifeEnd(app)`，離開時用 `retireApp(app, true, { children: true })`（`client/src/ui/pixiLife.ts`），**不要自己 `app.destroy()`**：頁面上還有別的 Application 時只封存（停 ticker、移出 DOM），最後一個退場才一起銷毀。
  - 驗收：在事業頁連續切換 4 次（含分頁、回集團首頁、回商場）截圖，主控台沒有錯誤。

## 掛點（框架提供，各事業不用改框架檔案）
| 層 | 掛點 | 說明 |
|---|---|---|
| shared（純資料） | `shared/src/game/deep/index.ts` 的 `DeepModule` | `actions`（玩家能做的動作與職能 ops／fin／authority）、`fx`（對商場的額外影響，仍受 `mergeFx` 上限夾限） |
| server（模擬） | `server/src/sim/deep/index.ts` 的 `DeepSim` | `init`（開辦時）、`daily`（每日，`spec.day` 之後、入帳之前，可改當天的營收／成本／指標）、`act`（處理動作） |
| 指令 | `ventureAct { kind: 實例鍵, action, args? }` | 一個通用指令；action 沒登記在 `DeepModule.actions` 就被擋；職能依動作的 `scope`（預設 ops）；核決額度仍用「現金減少量」估算（含各口袋） |
| 狀態 | `GState.deep?: Record<種類, unknown>` | 各模組自己的專屬狀態，鍵是事業種類；**沒有就用預設**（`?? 預設值`），舊存檔不遷移 |
| client | `client/src/screens/deep/index.ts` 的 `DEEP_SCENES` | 專屬場景元件，事業頁會放在共用面板上方；沒做＝只有共用面板 |
| 登記簿 | `shared/src/game/world/companies/<kind>.ts` | 該事業新增的虛構企業（`co:`），自動併入 `COMPANY_ENTITIES`，由 `validateRegistry` 把關 |

## 每個子對話只擁有這些檔案（互不重疊）
把 `<kind>` 換成 `logistics`／`ads`／`hotel`／`energy`：
- `shared/src/game/deep/<kind>.ts`，以及同資料夾下 `<kind>` 開頭的新檔（例如 `hotelOnsen.ts`、`hotelRates.ts`）
- `server/src/sim/deep/<kind>.ts`，以及同資料夾下 `<kind>` 開頭的新檔
- `client/src/screens/deep/<Kind>Scene.tsx`，以及同資料夾下 `<Kind>` 開頭的新檔
- `shared/src/game/world/companies/<kind>.ts`
- 測試：`shared/src/game/deep/<kind>*.test.ts`、`server/src/<kind>Deep*.test.ts`、`client` 的場景測試放在 `client/src/screens/deep/<Kind>*.test.tsx`
- 平衡腳本：`server/src/bots/<kind>sweep.ts`
- 文件：`docs/venture-<kind>.md`（平衡結論先寫在這份文件的「平衡紀錄」一節，不直接改 `balance-report.md`；由主對話統一整理）
- 文案資料檔：`shared/src/game/deep/<kind>.data.json` 之類（離線生成、Claude 審過）

## 不准碰的檔案（要改先回報主對話）
`shared/src/game/ventureKit.ts`、`ventureSpecs.ts`（現有的規格公式，除非設計文件要求改規格本身，要先說）、`ventures.ts`、`commands.ts`、`permissions.ts`、`valuation.ts`、`server/src/sim/ventureKit.ts`、`sim/ventures.ts`、`sim/commands.ts`、`services/mallService.ts`、`GroupHome.tsx`、`VenturePanel.tsx`、`world/entities.ts`、`client/src/ui.test.tsx`、`CLAUDE.md`。
需要框架多一個掛點（例如新的 `MallFx` 欄位、新的指令職能）→ 停下來，把需求寫給主對話，由主對話一次加好。

## 開發規則
1. **熱更新**：新狀態全是可選欄位（放進 `v.deep[kind]`），舊事業沒有深度狀態也要能算；不升狀態版本、不寫遷移。client 不認得的欄位忽略。
2. **決定性**：同 `(seed, tick)` 同結果，只用 `sim/rng` 與 `hash32`，不碰真實時間與 `Math.random`。
3. **錢**：一律走 `sim/wallet.ts` 的 `credit`／`pay`／`walletOf`，記到 `s.today`；**不新增**進出商場的資金路徑（`equity.md` 原則 4）；系統發放的獲利（NPC 客人、標案）要有上限，並在 `docs/venture-<kind>.md` 的平衡紀錄寫出機器人驗證。
4. **對商場的影響有上限**：疊進 `mergeFx`，不能繞過上限（觀光客合計 +4%、進貨 −3% 等）。
5. **世界一致**：內容池引用登記簿 id，不另編孤立名字；新增企業放自己的 `companies/<kind>.ts`，通過 `validateRegistry`。
6. **文案**：離線用 OpenRouter 生成（腳本放 `server/src/ai/`，沿用既有做法），Claude 審過才進資料檔；執行時不呼叫外部服務。金鑰只放伺服器環境變數，不讀、不印、不提交 `.env`。
7. **每個對話都要自己證明深度達標**：`docs/venture-<kind>.md` 的 A–H 逐項過關清單隨進度打勾；每期結束寫測試與機器人驗證結果。
8. **權限**：動作預設是 ops；牽涉資金調度或規模方向才標 fin／authority，並寫測試。

## 驗證與提交（平行開發要避免互相干擾）
- **每個子對話在自己的 git worktree 上做**（獨立分支，例如 `deep-hotel`），不要直接改 `Z:` 上的 main；這樣別人寫到一半的檔案不會讓你的 typecheck 失敗。
- 驗證：在自己的 worktree 跑 `powershell -NoProfile -ExecutionPolicy Bypass -File scripts/mirror.ps1 -Dir "$env:TEMP\coidle-mirror-<kind>" -Tests "…"`（**必須指定自己的 `-Dir`**，否則多個對話會互相覆蓋鏡像）。第一次會 `npm ci`，要等一下。
- 不要在 `Z:` 正式資料夾跑 npm、tsc、vitest；不要動 `.env` 與 `data/`。
- 提交在自己的分支，訊息結尾加 `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`；**不推送、不合併**。每完成一期就 commit 一次，回報「這期做了什麼、哪些測試過、哪些沒驗證」。
- 合併由主對話在使用者同意後逐一進行（檔案不重疊，衝突應該只會出現在登記簿與文件）。

## 2026-12 平衡基準（所有事業與新事業一律遵守）
- **商場進度**：勤勞玩家 L2 d26、L3 d48、L4 d80、L5 d137、L8 d637（最高 Lv8）；商場後期日淨利約 ¥3–6M。事業的資產上限（`vCap`）在商場 Lv8 到頂，所以**滿規模最早約 d637**；要比商場更慢只能靠資本與工期／升格門檻。
- **事業放大旋鈕**（`shared/src/game/economy.ts`）：`VENTURE.scale`＝12（單位價值）、`capMult`＝3（資產上限）、`openMult`＝2.5（開辦費）；集團設立費 6 億、設立門檻累計營收 20 億。新事業的金額一律用 `vScale(...)`、上限用 `vCap(...)`，**不准寫死金額**；測試的硬編金額也用 `vScale` 包。
- **收入係數** `VENTURE_REV`（`ventureRevMult(kind)`，在 `genericVenturesDaily` 乘一次；純函式掃描腳本要自己乘，不可重複）：物流 0.9、飯店 2.0、電力 1.8、廣告 3.0、私鐵 1.7、不動產 2.0、藝人 1.0、藥妝・醫療 1.12。要調事業賺錢速度優先動它，不動 `scale`。新事業要先在表裡訂係數。
- **目標**：起步組合回收 150–250 遊戲日；**滿規模日利潤 ≈ ¥10–20M**（遠高於單一滿級商場的 3–6M）；到滿規模 ≥ ~600 天（由商場等級上限、資本、工期與升格／許可門檻共同決定）；「滿配不能比半配差」。
- **需求側要隨規模放大**：資產上限乘 `capMult` 時，需求池（客人、貨量、客戶、乘客）也要跟著放大，否則滿配會變成虧損陷阱（物流曾 60 輛虧 ¥5.7M/日，已把 `LG.demand` 乘 `capMult×1.5`）。新事業必須附「小／中／滿配」三檔掃描，確認日利潤單調上升。
- **驗證**：`server/src/bots/{logistics,hotel,energy,ads,rail,estate}sweep.ts`；結論寫進 `docs/balance-report.md`「事業收入係數統一調回收期」「滿配修正」。

## 還沒有的框架能力（需要時由主對話加）
- 新的 `MallFx` 欄位（目前只有進貨、損耗、水電、觀光客、在地客）。
- 事業之間互相委託與內部記帳的共用函式（`group-interaction.md` 的集團內交易）。
- 標案框架（`group-interaction.md`）：先在主對話做通用的公告／投標／開標，各事業再提供自己的標案類型與評分。
- 專屬場景的共用繪圖元件（Pixi 場景的共用基底）：第一個做場景的事業做出來之後再抽。

## 事業主畫面改版（2026-12-26，分支 `nation-and-racing`）

- **主畫面是場景**：外食、製藥、科技、金融、人力派遣從大樓剖面改成一座座分開的店面園區（`screens/cutaway/`），還沒蓋的畫成圍起來的空地；點店面跳出面板。物流、廣告、能源、鐵路、不動產、旅館沿用原本的地圖／場景。
- **下面功能列最多五個**：場景、兩個常用分頁、帳本（其餘分頁收在裡面）、說明。對照表在 `VentureGame.tsx` 的 `DOCK_MAIN`；新增分頁不要直接加到功能列。
- **說明頁與新手任務**：`VentureHelp.tsx`＋`ventureGuide.ts` 的 `stepsOf`。
- **現場狀況**：`shared/src/game/ventureIssues.ts`。有營業的事業每天約 35% 冒一件（一次只留一件），隔天結算前沒處理扣該天營收 2–5%；兩個辦法（處理費＝可能損失的四成、八成；解決大半／完全解決）。指令是 `ventureAct` 的 `issue`。賽馬另有開賽日版本。
- 事業價格與標案出價改成數字輸入框。

尚未做：各事業除了現場狀況外的專屬玩法（例如親手排班、選貨上架）。
