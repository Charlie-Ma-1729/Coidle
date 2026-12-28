# Coidle

網頁多人合作經營商場遊戲（約 6 人一座商場、NPC 客人、離線照常模擬；PWA＋桌面）。線上 coidle.imatw.org（Ubuntu、nginx、systemd `coidle.service`、port 2330）。**回覆與文件一律繁體中文。**

## 已定案（不要重新討論）
- 時間：真實 4 小時＝1 遊戲日（`TIME_SCALE=6`），沒有商場能比它快；商場「速度」只是落後時的追趕速度（1/2/3/6×）；暫停＝讓商場落後。
- 平衡用機器人模擬調，不靠真人試玩；真人資料看管理室「平衡數據」。
- 主題：現代科技商場旁的昭和老街；商場內容不點名真實地點，品牌全虛構；日本法規貼近現實（稅、稽查、假日）。**例外：股市內容（新聞、標的介紹）可以提真實地名，但不能用真實品牌／企業名。**
- 不標「簡化版」；不做「代班」。
- AI 內容走 OpenRouter（`anthropic/claude-haiku-5.5`，30 天 ≤ US$3（`.env` 的 `AI_BUDGET_USD=3`），key 只放伺服器 `.env`），事件／常客等遊戲內容要 Claude 審過才上線；社群「町聲」的貼文與藝人新人（`server/src/world/talentNewcomers.ts`，某領域可簽不足 80 人時生成）例外：程式檢查＋AI 自審，貼文由管理室下架、新人用 `npm run admin -- talent-remove` 下架；職業運動的球員新人同樣由 AI 生成、用 `npm run admin -- sports-remove` 下架（町聲見 `docs/frontend-community-plan.md`）。
- NPC 商場不標示是 NPC（對外 key 不透露類型）。
- **集團世界（見 `docs/group-world.md`）**：每個事業都是商場同等級的遊戲內容、深度至少商場的一半；同類事業可多開但門檻極高；資料模型可改但一律熱更新（可選欄位、不遷移）。商場只是集團旗下事業，取代舊原則「商場是核心、UI 不新增頂層入口」。
- **集團控股公司（見 `docs/group-holding.md`，已部署）**：集團是獨立公司（股東、金庫、總部、時鐘），商場只是旗下事業、可有很多座；成立時只放自己的持股；個人與集團第 5 座商場起開辦費遞增。
- **畫面優先（2026-11-29 使用者強調）**：這個遊戲不能只是點點東西、看文字的文字遊戲——當初商場做動態平面圖就是為了這個。**每個事業都必須有 Pixi 動態場景**（人／車／電流在動、狀態用畫面呈現），文字面板只是場景旁的「報表與設定」。事業的驗收一定要附**瀏覽器實際截圖**，沒有場景或沒親眼看過畫面就不算完成。
- **Pixi Application（2026-11-30）**：全站不要為事業／設施另開 Application 再隨手 `destroy`（v8 批次池全域共用，會讓同頁其他場景出錯）；能畫進既有場景就畫進去，必須獨立畫布時用 `ui/pixiLife.ts` 的 `retireApp`。見 `docs/venture-deep-framework.md`。
- **成本與事業規模**：旋鈕全在 `shared/src/game/economy.ts`（`vScale`／`vCap`／`VENTURE_REV`），新事業一律讀它、不要寫死金額。升級節奏目標見下方「調平衡速查」。
- **商場位置（見 `docs/mall-site.md`，已完成上線）**：商場只能在車站站前（真實站名；畫面不寫「JR」；精選 160 站、每站有容量）；位置欄位是「不點名真實地點」的例外；地租月結、搬遷花大錢。新事業先讀 `siteOf(mall)`，沒有位置就當全國均值。總開關 `SITE_FEATURE.enabled`（`shared/src/game/site/assign.ts`）。
- **事件在地化與共同觸發（2026-12-10，見 `docs/regional-regulars.md`）**：事件用實際地名／祭典／設施（品牌不點名，與股市、車站同屬「點名真實地點」的例外）；區域／全國／同供應商事件是共同事件（`EventDef.scope`，`shared/src/game/worldEvents.ts` 排程），慶生等個別事件各自隨機。
- 全面漲價不能是最優解：標價 > 參考價 1.2 倍客人嫌貴走掉（`PRICE_TOLERANCE`）；已驗證各業態最佳都在 ×1.2，數值不調。

## 結構（TypeScript monorepo，Node ≥22.13、Fastify 5、`node:sqlite`、Preact＋signals＋Vite、PixiJS、Vitest）
- `shared/src/game/`：規則與資料（純函式）。`types.ts` 型別、`data.ts` 常數／業態／客群／`LEVELS`、`time.ts`、`commands.ts` 指令定義、`world.ts` NPC 商場。
- `server/src/sim/`：模擬引擎（純、決定性：同 `(seed, tick)` 同結果）。`step.ts` 每 tick（客人流程搜 `serveGroup`、`priceAcceptance`）、`commands.ts` 玩家指令、`events.ts`、`guests.ts`、`report.ts` 日報／損益、`state.ts`（`makeShop`、`createInitialState`）、`migrate.ts` 存檔遷移（狀態版本在這）。
- `server/src/services/mallService.ts`（載入、時鐘、持久化、廣播、管理動作）、`metrics.ts`、`audit.ts`、`balance.ts`、`push.ts`。
- `server/src/world/`：跨商場（alliances、trade、compete、npc/npcActor、market＝股市服務）。
- `shared/src/game/market.ts`（v1 引擎＋共用型別）＋`shared/src/game/market/`（股市 v2：`exchange` 開休市、`engine` 價格引擎、`stocks` 40 檔、`news`＋`news.data.json` 消息庫、`signals`）、`corporate.ts`／`ma.ts`（法人入股與併購規則）。`poolNews.ts` 才 import 消息庫 JSON，不從 `index.ts` 匯出（庫很大）。
- `server/src/api/routes.ts`（全部 HTTP）、`ws.ts`、`auth.ts`；`server/src/db/db.ts`（`MIGRATIONS`）、`repo.ts`（所有 SQL）。
- `server/src/bots/`：平衡模擬 `run.ts`、`pricesweep.ts`（全店倍率）、`catsweep.ts`（分業態倍率）、`ablate.ts`、`world.ts`。`admin/cli.ts`＝`npm run admin`。
- `client/src/`：`store.ts`、`api.ts`、`ws.ts`、`stage/`（PixiJS 主畫面）、`screens/`、`ui/`、`admin/`（Overseer，樣式 `admin.css` 以 `.ad-root` 為範圍）、`serverTime.ts`。
- 測試放在被測程式旁（`*.test.ts(x)`）。

## 事業（集團）程式地圖
- 規格與共用：`shared/src/game/ventures.ts`、`ventureSpecs.ts`（各事業骨架規格）、`ventureKit.ts`；深度模擬：`shared/src/game/deep/<kind>*.ts`（ads／energy／hotel／logistics）→ 伺服器 `server/src/sim/deep/<kind>*.ts`、`sim/ventures.ts`、`ventureKit.ts`、`ventureLab.ts`。
- 畫面：`client/src/screens/VenturePanel.tsx`（通用面板）、`GroupHome.tsx`／`Group.tsx`（集團首頁）、`screens/deep/<Kind>Scene|Stage|Map*.tsx`（Pixi 場景，風格見 `docs/venture-style.md`）、`ui/pixiLife.ts`、`ui/geomap/`（共用日本地圖）。
- 其他：`shared/src/game/tender/`（標案）、`talent/`（藝人）、`geo/`、`world/`；`server/src/sim/deep/index.ts`、`client/src/screens/deep/index.ts` 是各事業的註冊點。
- 新增／改事業先讀 `docs/venture-deep-framework.md`＋該事業文件的「實作紀錄／交接」章節即可，不要整份讀。

## 指令
```
npm test | npm run typecheck | npm run build:client | npm run dev
npm run sim -- <天數> <種子數> <diligent|lazy|periodic|chaotic>
npx tsx --tsconfig tsconfig.json server/src/bots/pricesweep.ts 40 lazy
npx tsx --tsconfig tsconfig.json server/src/bots/catsweep.ts 24 1 kushikatsu,ramen
npm run admin -- create-overseer | rotate-overseer-key | sandbox-mall <帳號> [編號]
```

## ⚠ 環境陷阱
1. **這個資料夾（`Z:\文件\github\Coidle`）就是 Ubuntu 伺服器在跑的那份**（網路共用）：`node_modules` 是 Linux 版，`.env`、`data/coidle.db` 是正式的。**這裡不要 `npm ci`／tsc／vitest／tsx**。改走 Windows 鏡像：`powershell -NoProfile -ExecutionPolicy Bypass -File scripts/mirror.ps1 [-Tests "a.test.ts b.test.tsx"] [-NoTsc]`（同步到 `%TEMP%\coidle-mirror`、必要時 `npm ci`、typecheck、跑指定測試）。要跑 tsx 腳本就 `cd` 進鏡像再執行上面的指令；vitest 別加 `--exclude`（會弄壞 `@coidle/shared` 別名）。
2. 改完程式要上線：伺服器 `npm run build:client`＋`sudo systemctl restart coidle`（DB migration 啟動時套用）。**不要 commit `.env`／`.env.bak`／`data/`**（`.claude/settings.json` 已擋讀）。
3. 看正式資料：複製 `data/coidle.db*` 到 scratchpad，用 `node:sqlite` 唯讀查；商場狀態在 `mall_state.state_json`，平衡數據在 `balance_daily`。
4. 編輯用 Edit／Write 工具。批次改用 `python`（Bash 的 `python3` 是 Windows 佔位程式）並保留原換行；Git Bash 的 `sed -i` 會留下 `.msys*` 暫存檔；含引號的長 heredoc 容易解析失敗。
5. git 要加 `-c safe.directory='*'`；CRLF 警告無害；`deploy/**`、`*.sh` 必須是 LF。
6. 瀏覽器窗格寬約 677px 會觸發手機版版面；縮放到 1280x800 只會變 800x500 縮圖。

## 寫程式的規則
- 每次上線前在 `client/src/changelog.ts` 最上面加一筆版本紀錄（給玩家看的白話，分主要內容與小修改；還沒上線的新內容在開發途中的修正不寫；版本號有新功能進中間位、只修東西進末位），玩家的小鈴鐺會通知。
- 引擎只認 tick，不碰真實時間；新狀態欄位用**可選欄位＋`?? 0`**，必要時才升版並寫 `sim/migrate.ts`。
- DB 結構只能在 `MIGRATIONS` 尾端加新項，不改舊的。
- 跨商場效果用信件 `at_tick`（伺服器 tick），商場自己的時鐘模擬到那刻才套用。
- 給玩家的狀態用 `MallService.pub()`（附 `serverTick`）；sandbox 商場一樣受伺服器時鐘夾限（暫停會落後、追趕）、但不進名錄／賽季／聯名／貿易／搶客，也不記平衡數據。
- 管理 API 走 `requireOverseer` 並用 `note()` 寫稽核；管理室不用 `window.confirm/prompt`，用 `kit.tsx` 的 `confirmBox/promptBox/secretBox`。
- 改規則或數字後：跑機器人模擬確認，結論寫進 `docs/balance-report.md`（開頭有「速查」，新結論加在對應章節）。

## 文件
**先看 `docs/INDEX.md`（索引）與 `docs/settings.md`（現行設定速查）**，再挑一份、Grep 章節讀片段。待辦與「不做」清單在 `docs/next-plan.md`。部署看 `deploy/README.md`。

## 安全（改 API／指令必守）
- 權限判斷用 `req.routeOptions.url`，不可用 `req.url`；玩家輸入有 `shared/src/game/inputGuard.ts` 總檢查；其餘守則見 `docs/settings.md`「安全」。

## 調平衡速查（旋鈕與驗證，省得重新找）
- **旋鈕集中處**：`shared/src/game/economy.ts`——`ECON`（商場蓋店／升級／固定開銷／科技等成本，依業態毛利換算）、`VENTURE`（`scale` 單位價值 ×12、`capMult` 上限 ×3、`openMult` 開辦費 ×2.5）、`vScale`／`vCap`、`VENTURE_REV`（各事業收入係數，每日結算營收乘它、成本不動；要調事業賺錢速度優先動它，不動 `scale`）。升級門檻在 `data.ts` 的 `LEVELS`；NPC 在 `shared/src/game/world.ts`（`npcAmbition`、`npcEntry`）；商場綜合吸引力與聯名導客在 `rivals.ts`。
- **目標**（2026-12-06）：商場 Lv8 約第 1,000 遊戲日、各事業最高階 800–1,200 天（進行中，見 `docs/handoff-1000day.md`）；現行門檻 L2–L8＝0.9／3.2／7.8／25／65／140／280 億、設立集團 45 億，勤勞機器人 L2 d30、L5 d168。事業是商場後期資金的出口、大後期才賺（2026-12-27）：回本要長（約 300–700 遊戲日，藝人養成更久正常），不拉齊各事業收益，但不能有完全回不了本的；建置成本旋鈕 `VENTURE_CAPEX`；NPC 前 30 真實日壓在最強玩家之上。
- **驗證**：鏡像資料夾跑 `npm run sim -- 150 2 diligent`（約 80 秒）；事業用 `server/src/bots/{logistics,hotel,energy,ads,rail,estate}sweep.ts`（sweep 直接呼叫每日函式的要自己乘 `ventureRevMult`，別雙重乘）；改前後對照用 `git archive` 取舊版到另一個資料夾（含 node_modules junction）跑同一支腳本。
- **事業測試的硬編金額**一律用 `vScale(...)` 包，不要寫死；改完先跑受影響測試，全套（約 200 檔、2100+ 項）收尾跑一次。
- **事業 session 與主 session 分工**：事業內部（收入係數、資產、spec）交給事業 session；平衡 session 只動商場／NPC／競爭與 `economy.ts` 的商場部分，避免互相覆蓋。提交只 `git add` 自己的檔案。

## 省 token
- 先 Grep 再 offset/limit 讀片段：`mallService.ts`（99KB）、`routes.ts`、`repo.ts`、`data.ts`（44KB）、`docs/balance-report.md`（59KB，先 Grep `^##`）、`server/src/sim/step.ts`（31KB）、`types.ts`（48KB）、`shared/src/game/supply.ts`（30KB）、`client/src/ui.test.tsx`（73KB），一律 Grep。`docs/` 底下 `img/`、`stage-ui/`、`venture-*-shots/` 是截圖，不要讀（除非要比對畫面）。
- 不要大範圍遞迴搜尋（網路磁碟會逾時）；不要讀 `package-lock.json`、`data/`、`backups/`、`node_modules/`（已設定拒讀）。
- 只跑相關測試；全部（約 200 檔、2100+ 項）留到收尾跑一次。
- 找東西：先看上面「結構」「事業程式地圖」直接定位檔案，不要 Glob 整棵樹；`docs/` 先 `Grep ^#` 看標題。
- 工作區常有未提交的並行修改（git status 非空），別 `git add -A`／`git checkout .`，只動自己的檔案。
- 一次性的實驗腳本與暫存資料放 scratchpad，別放專案裡。
