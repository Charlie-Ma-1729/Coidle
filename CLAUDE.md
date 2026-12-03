# Coidle

網頁多人合作經營商場遊戲（約 6 人一座商場、NPC 客人、離線照常模擬；PWA＋桌面）。線上 coidle.imatw.org（Ubuntu、nginx、systemd `coidle.service`、port 2330）。**回覆與文件一律繁體中文。**

## 已定案（不要重新討論）
- 時間：真實 4 小時＝1 遊戲日（`TIME_SCALE=6`），沒有商場能比它快；商場「速度」只是落後時的追趕速度（1/2/3/6×）；暫停＝讓商場落後。
- 平衡用機器人模擬調，不靠真人試玩；真人資料看管理室「平衡數據」。
- 主題：現代科技商場旁的昭和老街；商場內容不點名真實地點，品牌全虛構；日本法規貼近現實（稅、稽查、假日）。**例外：股市內容（新聞、標的介紹）可以提真實地名，但不能用真實品牌／企業名。**
- 不標「簡化版」；不做「代班」。
- AI 內容走 OpenRouter（`anthropic/claude-haiku-5.5`，30 天 ≤ US$1，key 只放伺服器 `.env`），產出要 Claude 審過才上線。
- NPC 商場不標示是 NPC（對外 key 不透露類型）。
- **集團世界（2026-11-29 定案，見 `docs/group-world.md`）**：開設集團後，商場只是集團旗下的一個事業，有集團首頁；每個事業都是商場同等級的遊戲內容、深度至少商場的一半（慢慢補）；同類事業可以多開但門檻極高；舊玩家與沒開集團的商場一切照舊（此點已被下面「集團控股公司」取代一部分）；資料模型可改但一律熱更新（可選欄位、不遷移）。**取代**舊原則「商場是核心、UI 不新增頂層入口」。
- **集團控股公司（2026-12-03 定案，見 `docs/group-holding.md`，五期已完成並部署，紀錄見 `docs/group-holding-plan.md`）**：集團是獨立公司（自己的股東、金庫、總部、時鐘），商場只是旗下事業、可有很多座；成立時只放自己的持股；個人與集團第 5 座商場起開辦費遞增。這條取代上一條裡「集團掛在商場上」與「舊玩家一切照舊」中關於開辦費的部分。
- **畫面優先（2026-11-29 使用者強調）**：這個遊戲不能只是點點東西、看文字的文字遊戲——當初商場做動態平面圖就是為了這個。**每個事業都必須有 Pixi 動態場景**（人／車／電流在動、狀態用畫面呈現），文字面板只是場景旁的「報表與設定」。事業的驗收一定要附**瀏覽器實際截圖**，沒有場景或沒親眼看過畫面就不算完成。
- **Pixi Application（2026-11-30）**：全站不要為事業／設施另開 Application 再隨手 `destroy`（v8 批次池全域共用，會讓同頁其他場景出錯）；能畫進既有場景就畫進去，必須獨立畫布時用 `ui/pixiLife.ts` 的 `retireApp`。見 `docs/venture-deep-framework.md`。
- **成本與事業規模（2026-12-01）**：商場升級門檻與成本整組拉高（勤勞玩家 L2 約 d26、L3 d48、L4 d80、L5 d135），NPC 長期壓在最強玩家之上；**所有事業**單位價值 ×12、資產上限 ×3、開辦費再 ×2.5、集團設立 6 億，旋鈕全在 `shared/src/game/economy.ts`（`vScale`／`vCap`），新事業一律讀它、不要寫死金額。見 `docs/balance-report.md` 文末「2026-12 重調」。
- **商場位置（2026-12-01 定案；2026-12-02 進度：7.5 全部完成、旗標已開（`SITE_FEATURE.enabled=true`）、自有地也完成，見 `docs/roadmap-phases.md` 階段 7.5）**：商場只能在車站站前（真實站名；畫面不寫「JR」字樣、精選 160 站、每站有容量）；位置欄位是「不點名真實地點」的例外；地租月結、搬遷花大錢；天氣／日曆／觀光熱度／供應商產地都加區域參數；移除「猜地點（新今宮）」小遊戲。新事業先讀 `siteOf(mall)`，沒有位置就當全國均值。**總開關（2026-12-02）**：`SITE_FEATURE.enabled`（`shared/src/game/site/assign.ts`）7.5k 通過後改為 true；設成 false 時不能選站／搬遷、不自動分配、介面不出現，`siteTick` 會清掉已有的位置與地租帳單（緊急回滾用）。月租 `SITE.rentBase`=1.8M、`rentExp`=1.8（`site/site.ts`），租金占利潤約 10–19%。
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
- 引擎只認 tick，不碰真實時間；新狀態欄位用**可選欄位＋`?? 0`**，必要時才升版並寫 `sim/migrate.ts`。
- DB 結構只能在 `MIGRATIONS` 尾端加新項，不改舊的。
- 跨商場效果用信件 `at_tick`（伺服器 tick），商場自己的時鐘模擬到那刻才套用。
- 給玩家的狀態用 `MallService.pub()`（附 `serverTick`）；sandbox 商場一樣受伺服器時鐘夾限（暫停會落後、追趕）、但不進名錄／賽季／聯名／貿易／搶客，也不記平衡數據。
- 管理 API 走 `requireOverseer` 並用 `note()` 寫稽核；管理室不用 `window.confirm/prompt`，用 `kit.tsx` 的 `confirmBox/promptBox/secretBox`。
- 改規則或數字後：跑機器人模擬確認，結論寫進 `docs/balance-report.md`（開頭有「速查」，新結論加在對應章節）。

## 文件（按需讀；大檔用 Grep，別整檔讀）
`docs/` 下：`next-plan`（**剩餘工作計畫與進度，開工先看這份**）、`workshop-play`（工坊研發：題目＋特性條＋節奏＋精進，已無手動小遊戲；科技立項／實驗事件／數據判讀）、`regulars-patrol`（熟客 45 位與類型／階段／意見、會員制點數卡、巡店隱藏問題與行動點）、`supply`（供應商 84 家 14 族、全服供應衝擊、補貨／倉儲／損耗／智慧補貨）、`finance`（貸款／營業中斷險／重整＝破產保護：三家股市金融企業放款、授信審查與氣候、第六條資金路徑）、`stock-market`（股市 v2：開市時間、引擎、40 檔、預約單、配息、法人入股）、`market-news`（消息庫格式與審核）、`talent-roster`（藝人名冊內容池）、`group-world`（集團世界定案與分期）、`group-holding`（集團控股公司完整規格：股權、成立、權限、開辦費、總部、資金稅、分期）、`roadmap-phases`（階段 0–9 未來計畫，32KB）、`facilities`（大型設施：停車場／電影院／旅館層）、`floor-open-plan`（樓層空地化與店面可變大小，34KB）、`geomap`（共用日本互動地圖）、`venture-style`（事業畫面統一風格）、`group-ma`（集團／併購／入股設計；§11＝股東會議案、證券所得稅與成本、撤資鎖定、解散清算，規則在 `shared/src/game/shareholder.ts`）、`venture-staffing`（階段 3：集團設立與第一個事業「人力派遣・教育」、事業骨架怎麼加）、`delegation`（集團內授權：營運／財務／掌權者、核決額度與待核准）、`ventures-stage4`（通用事業框架與四份規格、七項深度對照、平衡）、`venture-ads`／`venture-energy`／`venture-hotel`／`venture-logistics`（各約 90–100KB，**只能 Grep 章節標題再 offset 讀**，文末有實作紀錄與交接）、`venture-finance`（金融業 8.0–8.2 全部完成：門檻、鎖定準備金、點數卡、保險、證券、玩家放款）、`venture-food`（外食・食品 7.4：自有品牌稀有度／外食分店依車站／食安召回／跨事業接點，含平衡表）、`venture-pharma`（藥妝・醫療 7.2a：流感／花粉訊號、備貨、診所許可；7.2b：研發管線、專利／學名藥、召回、器材、與商場的四條連動；含平衡表）、`venture-tech`（科技 7.3a 電商＋支付＋點數＋資安、7.3b 通信基地台＋館內網路＋大數據客流分析、7.3c 採購中心＋研發費折扣；含平衡表）、`venture-rail`（私鐵・沿線開發：站前導流契約、施工工期、實作紀錄）、`venture-deep-framework`（四個事業平行開發的掛點與檔案所有權）、`fiction-world`（虛構企業登記簿、選舉日程、文案生成，各事業內容池要引用）、`group-interaction`（NPC 集團、標案、跨集團互動，設計底稿）、`venture-jv`（合資事業，J1–J3 已實作）、`future-industries`（未來產業提案）、`balance-report`（平衡紀錄，先讀開頭速查）、`cross-mall`（時間軸＋聯名／貿易／搶客／NPC，14KB）、`stage-ui-feature-map`（畫面對照，17KB）、`stage-ui-dev`、`overseer`（管理室／稽核／指標／sandbox）、`roadmap-extensions`（未來玩法必須遵守的不變量）、`equity`、`calendar`、`weather`、`japan-law`、`tech-leasing`、`concept`、`content-expansion`（業態）、`goals-achievements`、`ai-content`、`accounts-admin-onboarding`；部署看 `deploy/README.md`。

## 調平衡速查（旋鈕與驗證，省得重新找）
- **旋鈕集中處**：`shared/src/game/economy.ts`——`ECON`（商場蓋店／升級／固定開銷／科技等成本，依業態毛利換算）、`VENTURE`（`scale` 單位價值 ×12、`capMult` 上限 ×3、`openMult` 開辦費 ×2.5）、`vScale`／`vCap`、`VENTURE_REV`（各事業收入係數，每日結算營收乘它、成本不動；要調事業賺錢速度優先動它，不動 `scale`）。升級門檻在 `data.ts` 的 `LEVELS`；NPC 在 `shared/src/game/world.ts`（`npcAmbition`、`npcEntry`）；商場綜合吸引力與聯名導客在 `rivals.ts`（4 家固定連鎖對手已於 2026-12-02 移除）。
- **目標**：勤勞機器人 L2 d26、L3 d48、L4 d80、L5 d135；事業起步回收 150–250 遊戲日、滿規模日利潤約 L5 商場（≈6M/日）的 120–200%；NPC 前 30 真實日壓在最強玩家之上。結論與數字表在 `docs/balance-report.md` 文末「2026-12 重調」（檔案大，先 Grep `^##`）。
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
