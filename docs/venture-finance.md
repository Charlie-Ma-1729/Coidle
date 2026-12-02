# 金融業（finance）事業

階段 8 的玩家事業。分期：**8.0 前置（已完成）** → 8.1a 集團點數／信用卡 → 8.1b 保險 → 8.1c 證券手續費 → 8.2 玩家放款。定案內容見 `roadmap-phases.md` 階段 8，資金路徑見 `equity.md` 第十一條。

## 8.0 前置（2026-12-02 完成）

### 開業門檻（`finBizGate`，`shared/src/game/deep/financeRules.ts`）
全部成立才能開辦（`foundVenture` 用 `finBizGateOf(s)`，介面 `GroupHome.tsx` 的「開辦新事業」顯示缺哪一項）：
1. 已設立集團，且集團是**分配制**（有集團庫，準備金才有出資口袋）；
2. 商場 Lv.7 以上（`FIN.minLevel`）；
3. 目前不在重整中；
4. **360 遊戲日（＝12 遊戲月）內沒有逾期、違約、重整**：用 `FinanceState.troubleTick`（逾期漏繳與進入重整時寫入）加貸款歷史「defaulted」；
5. 360 遊戲日內稅務稽查沒有 `fine`／`suspend` 的重大違規。

### 鎖定準備金
- 開辦時從出資口袋（集團庫優先、不足由商場）同時扣「開辦費＋準備金」（`FIN.reserveBase` ＝ `vScale(25M)`＝¥300M）；只有開辦費計入 `today.fixed`，準備金進事業現金並由 `deep.finance.reserve` 鎖住。
- `server/src/sim/wallet.ts` 的 `walletOf`／`balanceOf` 回傳 `cash − lockedOf`，集團撥款、付款都動不到鎖定部分。
- 動作 `topUpReserve`（`ventureAct`）：自由現金 → 鎖定，總額不變，不能超過可動用現金。
- 撤退事業：現金（含準備金）與資產退款一起回集團庫（守恆）。
- 準備金不足時（低於 `FIN.reserveBase`）畫面金庫閃紅燈；之後 8.1a／8.1b 以準備金水位限制新發點數與新承保。

### 營運（先給一個可運轉的骨架，數字是佔位）
- 資產：`branch` 分行（上限 `finBranchMax = clamp(level−5, 0, 6)`）；價格線：`fee` 手續費倍率。
- 每日（`financeDay`）：需求 = `baseDemand`(42) × 事業規模 × 季節（`finSeason`）× 價格係數；每間分行一天最多辦 `branchCap`(5) 件，辦理件數 = min(容量, 需求)；營收 = 件數 × `feePerCase` × 倍率；成本 = 分行數 × `branchUpkeep`。營收乘 `VENTURE_REV.finance`（目前 1.0）。
- 事件：bank_run、audit、fraud（骨架，影響之後在 8.1 接準備金）。
- 平衡：8.1a 完成後已用 `financesweep.ts` 定案 `VENTURE_REV.finance=2.3`（見 8.1a 一節）；8.1b／c 加入收入後要重掃。開辦費沿用全站 `openMult` 2.5（路線圖寫的 ×2 以實作為準）。

### 畫面（`client/src/screens/deep/`）
`FinanceScene.tsx`（銀行街景卡、營運報表、鎖定準備金卡、之後各期預告）＋ `FinanceStage.ts`／`FinanceStage.sim.ts`／`FinanceStageView.tsx`（Pixi：總行、金庫金條堆＝準備金水位、最多 6 間分行、窗口亮燈＝辦理中、門口排隊＝需求超過容量、硬幣從分行滾向金庫、右上 14 天走勢）。沿用 `st-facmap` 容器與 `pixiLife`，已用瀏覽器看過：桌面、手機寬度、追加準備金後金條變滿、在集團首頁與事業頁來回切 4 次只留 1 個畫布、無新增 console 錯誤。

## 8.1a 集團點數／信用卡（2026-12-02 完成）

### 規則（`shared/src/game/deep/financeCard.ts`，旋鈕在 `CARD`）
- **資產**：`center` 發卡中心（上限 `lv−6` 座×`capMult`，每座撐 8,000 位卡友、每座每日維持費 `vScale(15,000)`）。沒有發卡中心就收不到新卡友。
- **卡友**：每日新增 =（15 ＋ 0.02×商場今日來客組數）× 還元方案招募倍率（0.55／1／1.25／1.4）×（1＋商場會員占比，與商場既有會員制點數卡串接）；每日流失 0.5%；上限＝中心數×8,000；**準備金低於開辦水準（`FIN.reserveBase`）就不收新卡友**。
- **收入**：刷卡額（每位卡友每日 `vScale(700)`×季節）× 商家手續費 1.8%；再乘 `VENTURE_REV.finance`。
- **點數**：還元方案 0／0.5%／1.2%／2.4%。發行額＝刷卡額×還元率，**發行當日認列 80% 為成本**（20% 預期失效），餘額是負債；每日兌換 4%、失效 0.4%（發行＝兌換＋失效＋餘額，有測試）。**負債上限＝準備金×0.3**，超過就當天停發（卡友照刷、照付手續費）；畫面金庫旁水位條變紅閃爍、卡片變灰。
- **對商場**：有發點數、沒停發、卡友 ≥300 時，商場客流加成（`stationTraffic`，最多 +1.2%，方案 1／2／3 為 0.6／1／1.1 倍；疊上其他事業後仍被夾在 +4%）。只動客流，不碰商場現金。
- **資金**：卡友刷卡額與點數都不從商場拿錢，營收／成本照一般事業走每日結算（同 7.3a 點數口徑）；點數負債是帳上數字，不是現金，撤退事業時隨事業消失。守恆測試 `server/src/financeCard.test.ts`（準備金不動、事業現金只因損益變動、撤退不增錢）。
- 動作：`ventureAct finance setCard {tier 0–3}`（需要發卡中心；準備金不足不能發點數）。

### 平衡（`server/src/bots/financesweep.ts`，3 年、商場 20 間店、來客 3,500 組）
`VENTURE_REV.finance`：1.0（8.0 佔位，5 分行回收 818 天）→ **2.3**。

| 組合 | 投入 | 年 3 日利潤 | 回收 |
| --- | --- | --- | --- |
| 5 分行 | 1,080M | 3.66M | 295 天 |
| 5 分行＋1 中心 方案 0／1／2／3 | 1,140M | 6.23／5.95／5.56／4.90M | 238／216／222／244 天 |
| 5 分行＋3 中心 方案 0／1／2／3 | 1,260M | 6.29／8.31／8.59／8.08M | 273／239／235／254 天 |
| 6 分行＋3 中心 方案 1／2（滿配） | 1,296M | 9.04／9.32M | 220／216 天 |
| 滿配 方案 2、準備金 0.5×（停發） | 1,296M | 3.85M | 336 天 |
- 滿配日利潤約 9M ≈ L5 商場（6M/日）的 150%，起步回收 216–240 天，落在目標區間。
- 方案 3（2.4%）不是最優（8.08 < 8.59）；因為 `liabMult` 0.3，方案 3 在準備金 1× 時常被停發，要追加準備金才吃得到全額——**準備金是限制發點數的實際旋鈕**。方案 2 與 1 差不多，方案 2 多給商場 +1.2% 客流。
- 準備金不足（0.5×）→ 收不到新卡友、利潤掉 59%。

### 畫面
`FinanceStage`：總行屋頂的發卡中心機房（每座一個）、天上飄的信用卡（卡友越多越多張，停發變灰）、金庫旁的負債水位條。`FinanceScene` 新增「💳 集團點數卡」卡片（卡友、刷卡額、負債／上限、累計發行兌換失效、四個方案按鈕）。已用瀏覽器驗收：桌面、手機寬度、切方案、集團首頁來回 4 次只留 1 個畫布、無新增 Pixi 錯誤。

## 8.1b 保險（2026-12-02 完成）

### 玩法
金融業開「保險業務」：玩家只決定**開不開放承保**與**承保上限**（`ventureAct finance setIns {open, maxExposure}`；需要準備金 ≥ 開辦水準）。被保商場在「融資與保險」頁的營業中斷險卡片選擇**承保方**：霞生命保険（系統）或玩家保險公司（`POST /api/malls/:id/world/insurance {level, insurer}`，只有管事的人；`GET /world/insurers` 是名錄）。保費率、保額、負擔額、7 天上限都是系統公式（`BIZ_INSURANCE`），不能議價。

### 安全閥（全部有測試，`server/src/insurance.test.ts`）
1. **鎖定準備金才能承保**：承保額度（各保單「單次理賠上限」加總）≤ min(玩家上限, (準備金 − 點數負債)×1)。
2. **賠不起＝系統再保險墊付＋重整**：付款先用可動用現金，不夠的由系統墊（`ins.advance`），重整中不收新單；每天還 `可動用現金×25%＋準備金×5%`（先現金後準備金），還清自動恢復。
3. **不承保關係企業、負責人與同集團**（`MallService.related`）。
4. **理賠只採已發生的停業事件**（`noteClosure`：災害、設備故障、事件），理賠＝店面日營收×比例×停業時間，不會賠超過損失；被保人 7 天內領的總額 ≤ 2×單次上限。
5. 保單與被保人的 `insurerMall` 雙向對帳（`tick`）：被保人改方案或離開、保險公司撤退，保單自動失效，在途保費退回。
6. 管理室稽核：`GET /api/admin/insurance`（目前只有 API，還沒有管理室畫面）。

### 資料與檔案
- 規則／型別：`shared/src/game/deep/financeIns.ts`（`INS`、`InsDeep`、`underwriteBlock`、`splitClaim`、`repayPlan`、`weekRoom`）；被保人側：`FinanceState.insurerMall／insOut／insHist`（`shared/src/game/finance.ts`）、`server/src/sim/finance.ts` 的 `insuranceDaily`。
- 保險公司側：`server/src/sim/deep/financeIns.ts`（`receivePremium／payClaim／insuranceDay`）、`server/src/world/insurance.ts`（`InsuranceService`：名錄存在 meta `ins_registry`／`ins_insured`、投保、結清、tick 對帳）。
- 畫面：`FinanceScene` 的「🛡️ 保險公司」卡；`Finance.tsx` 的承保方選擇；場景在分行上空畫保護傘（每張保單一把；下雨更開；沒開放＝灰；重整＝紅閃）。已用瀏覽器看過三種狀態與 4 次切換。

### 平衡
- 保費率是商場端既有數字（每間直營店每日 700／1,900，**沒有乘 vScale**），所以保險公司的收入規模很小（40 張保單上限、日保費約百萬級以下），主要是風險工具而不是賺錢事業；`VENTURE_REV.finance` 不用為它調。
- 以前系統保險的保費是「離開遊戲」的水槽；改向玩家保險公司後保費在玩家之間流動，會讓全服總資金比以前多一點點（量級小）。賠不起時系統才發錢，且要還。
- 還沒做：NPC 當被保人（NPC 目前仍只用系統保險）；稽核看板畫面；點數負債納入估值。

## 8.1c 證券手續費（2026-12-02 完成）

### 規則（`financeRules.ts` 的 `financeDay`，旋鈕在 `FIN.broker*`）
- **資產** `broker` 證券營業所（開辦價 ¥3M×放大，上限同分行 `finBranchMax`×`capMult`，每日固定費 `vScale(9,000)`；沒委託也照付，休市日也付）。
- **委託量** ＝ 營業所數 × 70 × 事業規模 × **行情熱度** × 價格係數（與分行共用「手續費倍率」）；每間上限 150 筆／日；手續費 ＝ 筆數 × `vScale(200)` × 倍率 × 專攻倍率，再乘 `VENTURE_REV.finance`。
- **行情熱度**（`shared/src/game/market/heat.ts`）＝當天 40 檔股票「收盤對前收」平均絕對漲跌幅 ÷ 0.012，夾 0.4–2.5；**休市日＝0**。伺服器 `MarketService` 啟動時用 `setMarketHeatProvider` 掛上股市引擎（決定性，同種子同結果）；沒掛引擎（單元測試、機器人模擬、引擎起點之前的歷史日）用 `calendarHeat`（依日期的假行情，交易日平均約 1）。引擎只被「讀」，不影響價格。
- 不新增資金路徑（見 `equity.md` 第十一條 3b）：玩家在股市付的手續費與稅照舊離開遊戲，營業所收入是一般事業收益。

### 平衡（`financesweep.ts`，3 年）
`brokerFee` 先試 300 → 滿配日利潤 12.1M（約 L5 商場 200%，偏高）→ 改 **200**：6 分行＋3 中心＋3 營業所 10.15M／回收 209 天、＋6 營業所 10.98M／回收 203 天（≈ L5 商場 170–180%）；只有營業所（無分行）6 間 1.66M／日、回收 747 天——單做證券不划算，要跟分行與發卡一起。`VENTURE_REV.finance` 維持 2.3。

### 畫面
`FinanceStage` 左上天空一排行情看板（每間營業所一塊、最多 6 塊）：熱度高時紅綠 K 棒跳動、越熱越多越高，休市日整塊變暗只剩一條橫線；`FinanceScene` 新增「📈 證券營業所」卡（營業所數、昨日委託、每筆手續費、行情熱度 chip）。已用瀏覽器看過：桌面（熱／休市兩種）、手機寬度、集團首頁與事業頁來回 4 次只留 1 個畫布、無新增錯誤。

## 實作紀錄／交接
- 型別／註冊：`ventures.ts`（`VentureKind += "finance"`）、`ventureSpecs.ts`（`FINANCE_SPEC`）、`deep/index.ts`、伺服器 `sim/deep/finance.ts`、客戶端 `screens/deep/index.ts`。
- 測試：`server/src/financeBiz.test.ts`（門檻、開辦守恆、鎖定、追加、撤退守恆、每日模擬）、`client/src/screens/deep/FinanceStage.sim.test.ts`。
- 還沒做：保費／理賠、點數、放款的守恆測試（各期實作時補，先改 `equity.md` 再寫）；`financesweep.ts`；Overseer 稽核看板。
- 8.1a、8.1b、8.1c 已完成（見上）。**下一步 8.2 玩家放款**（`equity.md` 第十二條要先寫）。
- 未解：點數負債目前不計入事業估值（`mallBookValue`）。
